// Owns: the Google Drive requests for Finpoint's own files in the user's hidden app folder, for the app
// and the MCP server: where the files are, what they are called and how each is found, read and added.
// Invariants: nothing here keeps a token, a clock or an answer: the caller sends each request, and decides
// what a failed one means.

import { CHANGE_FILE_PREFIX, changeFileName } from "@/core/change-files"

export const BACKUP_FILE = "finpoint-backup.json"
/** Holds an `AssistantSwitch` while the user lets AI assistants in. */
export const ASSISTANTS_FILE = "finpoint-mcp.json"
const FOLDER = "appDataFolder"
const GOOGLE = "https://www.googleapis.com"

/** Sends a request to a Drive path; `null` when the caller accepts that the file is gone. */
export type SendDrive<Answer extends Response | null = Response> = (
	path: string,
	init?: RequestInit,
) => Promise<Answer>

export const driveRequest = (
	token: string,
	path: string,
	init?: RequestInit,
	origin = GOOGLE,
): Promise<Response> =>
	fetch(`${origin}${path}`, {
		...init,
		headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
	})

export type DriveFileMeta = { id: string; modifiedTime: string; size?: string }

async function filesNamed(send: SendDrive, name: string, page: string): Promise<DriveFileMeta[]> {
	const query = encodeURIComponent(
		`name = '${name}' and '${FOLDER}' in parents and trashed = false`,
	)
	const response = await send(
		`/drive/v3/files?q=${query}&spaces=${FOLDER}&fields=files(id,modifiedTime,size)${page}`,
	)
	const parsed = (await response.json()) as { files?: DriveFileMeta[] }
	return parsed.files ?? []
}

export const findFile = async (send: SendDrive, name: string) =>
	(await filesNamed(send, name, "&pageSize=1"))[0] ?? null

/** Every switch file, the one that counts first. Two browsers turning assistants on at once can leave two. */
export const listSwitchFiles = (send: SendDrive) =>
	filesNamed(send, ASSISTANTS_FILE, "&orderBy=createdTime&pageSize=100")

export const downloadFile = <Answer extends Response | null>(send: SendDrive<Answer>, id: string) =>
	send(`/drive/v3/files/${id}?alt=media`)

/** Adds a file to the folder. `answer` is what follows the upload type, such as the fields to return. */
export function createFile<Answer extends Response | null>(
	send: SendDrive<Answer>,
	name: string,
	text: string,
	answer = "",
) {
	const boundary = `finpoint-${crypto.randomUUID()}`
	const metadata = JSON.stringify({ name, parents: [FOLDER] })
	return send(`/upload/drive/v3/files?uploadType=multipart${answer}`, {
		method: "POST",
		headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
		body:
			`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
			`--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`,
	})
}

export const createChangeFile = <Answer extends Response | null>(
	send: SendDrive<Answer>,
	changeId: string,
	text: string,
) => createFile(send, changeFileName(changeId), text)

export type ChangeFile = {
	/** Drive's id of the file, not the change's. */
	id: string
	name: string
	savedAt: string
	bytes: number
	/** When a device was first about to apply it. */
	claimedAt: string | null
}

type ListedFile = {
	id: string
	name?: string
	createdTime?: string
	size?: string
	appProperties?: { claimed_at?: string }
}

/** Every change file, oldest first. */
export async function listChangeFiles(send: SendDrive): Promise<ChangeFile[]> {
	const query = encodeURIComponent(
		`name contains '${CHANGE_FILE_PREFIX}' and '${FOLDER}' in parents and trashed = false`,
	)
	const fields = "nextPageToken,files(id,name,createdTime,size,appProperties)"
	const listed: ListedFile[] = []
	let page = ""
	do {
		const response = await send(
			`/drive/v3/files?q=${query}&spaces=${FOLDER}&orderBy=createdTime&fields=${fields}&pageSize=1000${page}`,
		)
		const body = (await response.json()) as { files?: ListedFile[]; nextPageToken?: string }
		listed.push(...(body.files ?? []))
		page = body.nextPageToken ? `&pageToken=${encodeURIComponent(body.nextPageToken)}` : ""
	} while (page)
	return listed.flatMap(({ id, name, createdTime, size, appProperties }) =>
		name && createdTime && name.startsWith(CHANGE_FILE_PREFIX)
			? [
					{
						id,
						name,
						savedAt: createdTime,
						bytes: Number(size ?? 0),
						claimedAt: appProperties?.claimed_at ?? null,
					},
				]
			: [],
	)
}
