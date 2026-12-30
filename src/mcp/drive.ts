// Owns: one user's Finpoint files on Google Drive, as the MCP server may use them.
// Invariants: it reads, and adds change files; it has no way to change or delete a file, the backup
// included; nothing outlives the request: no token, clock or answer is kept or cached; a file is read up to
// a limit, whatever size Drive says it is.

import { WAITING_LIMITS } from "@/core/change-files"
import {
	BACKUP_FILE,
	createChangeFile,
	downloadFile,
	driveRequest,
	findFile,
	listChangeFiles,
} from "@/lib/drive-files"
import { DriveError, ToolError } from "@/mcp/failures"

const CONNECTION_FILE = "finpoint-mcp.json"
const MAX_CONNECTION_BYTES = 10 * 1024
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024
const TIMEOUT_MS = 30_000

/** The body as text, or null once it passes `bytes`. */
async function readUpTo(response: Response, bytes: number) {
	const reader = response.body?.getReader()
	const chunks: Uint8Array[] = []
	let size = 0
	try {
		for (let read = await reader?.read(); read?.value; read = await reader?.read()) {
			size += read.value.byteLength
			if (size > bytes) {
				await reader?.cancel()
				return null
			}
			chunks.push(read.value)
		}
	} catch {
		throw new DriveError(0)
	}
	return Buffer.concat(chunks).toString("utf8")
}

export function openDrive(token: string, origin: string) {
	const send = async (path: string, init?: RequestInit) => {
		const response = await driveRequest(
			token,
			path,
			{ ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) },
			origin,
		).catch(() => {
			throw new DriveError(0)
		})
		if (response.ok) return response
		await response.body?.cancel()
		throw new DriveError(response.status)
	}
	const unlessGone = <T>(request: Promise<T>) =>
		request.catch(cause => {
			if (cause instanceof DriveError && cause.status === 404) return null
			throw cause
		})

	return {
		/** The file that turns assistants on, or null while they are off. */
		async connection() {
			const file = await findFile(send, CONNECTION_FILE)
			const response = file && (await unlessGone(downloadFile(send, file.id)))
			return response && readUpTo(response, MAX_CONNECTION_BYTES)
		},
		findBackup: () => findFile(send, BACKUP_FILE),
		/** The backup's text, or null once the file is gone. */
		async readBackup(id: string) {
			const response = await unlessGone(downloadFile(send, id))
			if (!response) return null
			const text = await readUpTo(response, MAX_BACKUP_BYTES)
			if (text === null)
				throw new ToolError("This Finpoint workspace is too large for assistants to read.")
			return text
		},
		listChanges: () => listChangeFiles(send),
		/** A change file's text, empty when it is too large to be one, or null once it is gone. */
		async readChange(id: string) {
			const response = await unlessGone(downloadFile(send, id))
			return response && ((await readUpTo(response, WAITING_LIMITS.fileBytes)) ?? "")
		},
		async addChange(id: string, text: string) {
			await createChangeFile(send, id, text)
		},
	}
}

export type Drive = ReturnType<typeof openDrive>
