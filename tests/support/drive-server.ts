// A stand-in for Google Drive as an HTTP server of its own, for the MCP server's tests: each access token
// is one made-up user with a folder of their own. It runs under Bun and Node, so the domain and the
// production tests share it.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import type { DriveFile, WaitingFile } from "./fake-drive"

export type DriveUser = {
	/** The backup, or null before the first sync. */
	file: DriveFile | null
	/** Change files, in the order they were created. */
	changes: WaitingFile[]
	/** The file that turns assistants on, or null while they are off. */
	connection: string | null
}

export type DriveRequest = { token: string; method: string; path: string }

/** Answers a request in the server's place: a status, or the connection breaks before or during the answer. */
export type Fault = (request: DriveRequest) => number | "hang up" | "cut off" | undefined

export const driveUser = (text: string, timeZone = "Asia/Singapore"): DriveUser => ({
	file: { id: "backup", modifiedTime: "2026-10-15T03:00:00.000Z", text },
	changes: [],
	connection: JSON.stringify({ time_zone: timeZone }),
})

const bytes = (text: string) => String(new TextEncoder().encode(text).length)

const send = (response: ServerResponse, status: number, body: unknown = {}) => {
	response.writeHead(status, { "content-type": "application/json" })
	response.end(typeof body === "string" ? body : JSON.stringify(body))
}

async function textOf(request: IncomingMessage) {
	const chunks: Buffer[] = []
	for await (const chunk of request) chunks.push(chunk as Buffer)
	return Buffer.concat(chunks).toString("utf8")
}

export async function driveServer(users: Map<string, DriveUser>) {
	const requests: DriveRequest[] = []
	const state = {
		fault: (() => undefined) as Fault,
		before: async (_: DriveRequest): Promise<void> => undefined,
	}
	let created = 0

	const listed = (user: DriveUser, query: string) => {
		if (query.includes("name contains 'finpoint-change-'"))
			return user.changes.map(({ text, ...file }) => ({ ...file, size: bytes(text) }))
		if (query.includes("name = 'finpoint-backup.json'"))
			return user.file
				? [
						{
							id: user.file.id,
							modifiedTime: user.file.modifiedTime,
							size: bytes(user.file.text),
						},
					]
				: []
		if (query.includes("name = 'finpoint-mcp.json'"))
			return user.connection === null
				? []
				: [{ id: "connection", modifiedTime: "2026-10-01T00:00:00.000Z" }]
		throw new Error(`The fake Drive does not know this query: ${query}`)
	}

	const textIn = (user: DriveUser, id: string) =>
		id === "connection"
			? user.connection
			: user.file?.id === id
				? user.file.text
				: (user.changes.find(change => change.id === id)?.text ?? null)

	async function answer(request: IncomingMessage, response: ServerResponse) {
		const url = new URL(request.url ?? "", "http://drive")
		const token = request.headers.authorization?.replace("Bearer ", "") ?? ""
		const seen = { token, method: request.method ?? "", path: `${url.pathname}${url.search}` }
		requests.push(seen)
		const body = await textOf(request)
		await state.before(seen)
		const fault = state.fault(seen)
		if (fault === "hang up") return request.socket.destroy()
		if (fault === "cut off") {
			response.writeHead(200, { "content-length": "1000" })
			response.write("{", () => request.socket.destroy())
			return
		}
		if (fault) return send(response, fault, { error: { message: `for ${token}` } })
		const user = users.get(token)
		if (!user) return send(response, 401, { error: { message: `bad token ${token}` } })

		if (seen.method === "POST" && url.pathname === "/upload/drive/v3/files") {
			const [, metadata = "", text = ""] = body.split("\r\n\r\n")
			const { name } = JSON.parse(metadata.split("\r\n--")[0] ?? "")
			const id = `change-made-${++created}`
			user.changes.push({
				id,
				name,
				createdTime: new Date().toISOString(),
				text: text.replace(/\r\n--[^\r\n]*--$/, ""),
			})
			return send(response, 200, { id })
		}
		if (seen.method !== "GET") return send(response, 400)
		if (url.pathname === "/drive/v3/files")
			return send(response, 200, { files: listed(user, url.searchParams.get("q") ?? "") })
		const text = textIn(user, url.pathname.replace("/drive/v3/files/", ""))
		return text === null ? send(response, 404) : send(response, 200, text)
	}

	const server = createServer((request, response) => {
		answer(request, response).catch(cause => send(response, 500, String(cause)))
	})
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
	return {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		users,
		/** Every request so far, in order. */
		requests,
		set: (next: Partial<typeof state>) => Object.assign(state, next),
		reset() {
			requests.length = 0
			Object.assign(state, { fault: () => undefined, before: async () => undefined })
		},
		close: () =>
			new Promise<void>(resolve => {
				server.close(() => resolve())
				server.closeAllConnections()
			}),
	}
}
