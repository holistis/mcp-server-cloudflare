import { describe, expect, it } from 'vitest'

import {
	buildRealpathCommand,
	bytesToBase64,
	PathTraversalError,
	realpathStaysWithinWorkdir,
	stripProtocolFromFilePath,
	toWorkdirPath,
} from './utils'

describe('get_file_name_from_path', () => {
	it('strips file:// protocol from path', async () => {
		const path = await stripProtocolFromFilePath('file:///files/contents/cats')
		expect(path).toBe('/files/contents/cats')
	}),
		it('leaves protocol-less paths untouched', async () => {
			const path = await stripProtocolFromFilePath('/files/contents/cats')
			expect(path).toBe('/files/contents/cats')
		})
})

describe('toWorkdirPath', () => {
	it.each([
		['/notes.txt', 'notes.txt'],
		['notes.txt', 'notes.txt'],
		['//src/app.py', 'src/app.py'],
		['/', '.'],
		['', '.'],
		// An absolute path is treated as relative to the working directory, same as a leading
		// `/` always has been here; it is not itself a traversal.
		['/etc/passwd', 'etc/passwd'],
		// An internal `..` that is cancelled out by an earlier segment must keep working.
		['foo/../bar', 'bar'],
	])('resolves %j to %j', (input, expected) => {
		expect(toWorkdirPath(input)).toBe(expected)
	})

	it.each([
		['../etc/passwd', 'a leading .. with no preceding segment to cancel it'],
		['..', 'the bare parent-directory segment on its own'],
		['foo/../../bar', 'a .. that only escapes once the segment before it is consumed'],
		['a/b/../../../etc/passwd', 'more .. segments than real directories to climb back through'],
	])('rejects %j (%s)', (input) => {
		expect(() => toWorkdirPath(input)).toThrow(PathTraversalError)
	})

	// container_file_read/write/delete receive `path` as a plain MCP tool-call string argument
	// (FilePathParam / FileWrite in ../shared/schema.ts), not a URL path segment matched by a
	// router, so nothing on this call path ever percent-decodes it the way an HTTP framework
	// would. An encoded traversal attempt therefore never becomes a real `/`-separated `..`;
	// it stays one literal, inert segment, same as any other odd-but-legal filename.
	it('treats a percent-encoded traversal attempt as a literal filename, not something to decode', () => {
		expect(toWorkdirPath('..%2f..%2fetc%2fpasswd')).toBe('..%2f..%2fetc%2fpasswd')
	})

	// A rejected path's text reaches both the tool's error response and telemetry (trackTool /
	// recordError), so an attacker-chosen path must not be echoed back unbounded.
	it('truncates a very long rejected path in the error message', () => {
		const hugePath = '../'.repeat(100_000) + 'etc/passwd'
		try {
			toWorkdirPath(hugePath)
			expect.unreachable('expected toWorkdirPath to throw')
		} catch (error) {
			expect(error).toBeInstanceOf(PathTraversalError)
			expect((error as Error).message.length).toBeLessThan(250)
			expect((error as Error).message).toContain('…')
		}
	})
})

describe('bytesToBase64', () => {
	it('encodes binary bytes', () => {
		expect(bytesToBase64(new Uint8Array([0, 255, 137, 80, 78, 71]))).toBe('AP+JUE5H')
	})
})

describe('buildRealpathCommand', () => {
	it('runs the given path as its own positional argument, not interpolated into the script', () => {
		const command = buildRealpathCommand('some file; rm -rf /.txt')
		expect(command.at(-1)).toBe('some file; rm -rf /.txt')
		expect(command.slice(0, -1)).toEqual(['sh', '-c', expect.any(String), 'sh'])
	})
})

// buildRealpathCommand() itself only talks to a real container; what is tested here is the
// parsing half, realpathStaysWithinWorkdir(), against the exact two-line shape the shell script
// prints (a trailing newline, as every line from `realpath`/`printf '%s\n'` has).
describe('realpathStaysWithinWorkdir', () => {
	it.each([
		['/workdir\n/workdir\n', 'the target resolves to the working directory itself'],
		['/workdir\n/workdir/notes.txt\n', 'the target resolves inside the working directory'],
		['/workdir\n/workdir/a/b/c.txt\n', 'the target resolves several levels inside'],
		[
			'/data/real-workdir\n/data/real-workdir/notes.txt\n',
			'the working directory itself is a symlink, so its own real path is not literally "/workdir", and the target still resolves under that real root',
		],
	])('accepts when %j (%s)', (output) => {
		expect(realpathStaysWithinWorkdir(output)).toBe(true)
	})

	it.each([
		['/workdir\n/etc/passwd\n', 'a symlink inside the working directory resolves clean outside it'],
		['/workdir\n/etc\n', 'a symlinked directory resolves to a sibling of the root'],
		[
			'/workdir\n/workdir-evil/notes.txt\n',
			'a path that merely starts with the same characters must not pass a bare string-prefix check',
		],
		['/workdir\n', 'only one line came back (the target half of the script failed)'],
		['', 'no output at all'],
		['/workdir\n\n', 'the second line is blank'],
	])('rejects when %j (%s)', (output) => {
		expect(realpathStaysWithinWorkdir(output)).toBe(false)
	})
})
