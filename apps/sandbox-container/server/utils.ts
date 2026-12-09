export function bytesToBase64(bytes: Uint8Array): string {
	let binary = ''
	for (const byte of bytes) {
		binary += String.fromCharCode(byte)
	}
	return btoa(binary)
}

// Used for file related tool calls in case the llm sends a full resource URI
export async function stripProtocolFromFilePath(path: string): Promise<string> {
	return path.startsWith('file://') ? path.replace('file://', '') : path
}

const MAX_PATH_IN_MESSAGE = 200

/** Thrown by toWorkdirPath() when a `..` segment would climb above the working directory. */
export class PathTraversalError extends Error {
	constructor(path: string) {
		const shown =
			path.length > MAX_PATH_IN_MESSAGE ? `${path.slice(0, MAX_PATH_IN_MESSAGE)}…` : path
		super(`Path escapes the working directory: ${shown}`)
		this.name = 'PathTraversalError'
	}
}

/**
 * Resolve a tool's file path against the container's working directory. A leading `/` is
 * dropped, so `file:///notes.txt` and `notes.txt` name the same file, as they always have.
 * Throws PathTraversalError if a `..` segment would resolve outside the working directory,
 * so `../etc/passwd` can't climb out of it the way a leading `/` is allowed to be ignored.
 */
export function toWorkdirPath(path: string): string {
	const segments: string[] = []
	for (const segment of (path.replace(/^\/+/, '') || '.').split('/')) {
		if (segment === '' || segment === '.') {
			continue
		}
		if (segment === '..') {
			if (segments.length === 0) {
				throw new PathTraversalError(path)
			}
			segments.pop()
			continue
		}
		segments.push(segment)
	}
	return segments.length === 0 ? '.' : segments.join('/')
}

/**
 * The lexical check in toWorkdirPath() can't see a symlink: `evil -> /etc` has no `..` segment,
 * but `evil/passwd` still reads /etc/passwd once the shell follows it. This builds the command
 * that prints, with the working directory as cwd, two lines: the working directory's own real
 * path first (resolved fresh rather than assumed, in case the working directory itself is a
 * symlink in the container image), then the real path of `path` itself, via `realpath -m`.
 * `-m` is what makes this correct in every shape path can take: unlike plain `realpath`, it
 * never requires `path` (or any prefix of it) to exist, and it still resolves every symlink
 * actually on disk along the way, dangling or not, rather than only the ones a hand-rolled
 * existence check happens to walk past. That is also what makes the check safe to run before
 * `mkdir -p` creates anything: `evil -> /etc` plus a write to `evil/newdir/x`, or to `evil`
 * itself when `evil` dangles, resolves to where it would really land either way, with nothing
 * created yet to resolve around.
 */
export function buildRealpathCommand(path: string): string[] {
	return ['sh', '-c', 'realpath -- "." && realpath -m -- "$1"', 'sh', path]
}

/**
 * Parses the two lines buildRealpathCommand() prints and says whether the target is the real
 * working directory or stays inside it. Trailing-slash safe, so a sibling that merely starts
 * with the same characters (`/workdir-evil` next to `/workdir`) can't pass by a bare
 * string-prefix check.
 */
export function realpathStaysWithinWorkdir(output: string): boolean {
	const lines = output.trim().split('\n')
	if (lines.length !== 2 || !lines[0] || !lines[1]) {
		return false
	}
	const [root, real] = lines
	return real === root || real.startsWith(`${root}/`)
}
