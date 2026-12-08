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
