// A stand-in for Google as an HTTP server of its own, for the MCP server's tests: signing in, and Drive, where
// each account is one made-up user with a folder of their own, named by its first access token. It also serves
// the documents AI apps describe themselves with. It runs under Bun and Node, so the domain and the
// production tests share it.
import { createHash } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { turnedOn } from "@/core/assistants"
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

/** Answers a request in the server's place: a status, a text, or the connection breaks before or during the answer. */
export type Fault = (
	request: DriveRequest,
) => number | "hang up" | "cut off" | { text: string } | undefined

export const driveUser = (text: string, timeZone = "Asia/Singapore"): DriveUser => ({
	file: { id: "backup", modifiedTime: "2026-10-15T03:00:00.000Z", text },
	changes: [],
	connection: JSON.stringify(turnedOn(crypto.randomUUID(), "2026-10-01T00:00:00.000Z", timeZone)),
})

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata"

/** The account a token belongs to: refreshed ones carry a number after it. */
const accountOf = (token: string) => token.split("~")[0] ?? ""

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
	const google = {
		/** Who signs in next, by account, and whether they allow it. */
		account: "token",
		isDeclined: false,
		/** Changes the next answers to a code or a refresh token. */
		answer: (tokens: Record<string, unknown>): [number, unknown] | "hang up" => [200, tokens],
		/** What it was asked for, in order. */
		asked: [] as { kind: "sign in" | "code" | "refresh"; fields: Record<string, string> }[],
		/** Access tokens that have ended. */
		ended: new Set<string>(),
		/** What each unused code was asked for with. */
		codes: new Map<string, { account: string; challenge: string }>(),
		/** Documents by client id. */
		documents: new Map<string, unknown>(),
	}
	let made = 0
	const state = {
		fault: (() => undefined) as Fault,
		before: async (_: DriveRequest): Promise<void> => undefined,
	}
	let created = 0

	const metaOf = ({ id, modifiedTime, text }: DriveFile) => ({
		id,
		modifiedTime,
		size: bytes(text),
	})

	/** What only the app does: it replaces the backup, claims change files and deletes small ones. */
	function change(
		user: DriveUser,
		method: string,
		path: string,
		body: string,
		response: ServerResponse,
	) {
		const id = path.split("/").at(-1) ?? ""
		if (method === "PATCH" && user.file?.id === id && path.startsWith("/upload/")) {
			user.file = { id, modifiedTime: new Date().toISOString(), text: body }
			return send(response, 200, metaOf(user.file))
		}
		const waiting = user.changes.find(file => file.id === id)
		if (method === "PATCH" && waiting) {
			waiting.appProperties = JSON.parse(body).appProperties
			return send(response, 200, { id })
		}
		if (method === "DELETE" && waiting) user.changes.splice(user.changes.indexOf(waiting), 1)
		else if (method === "DELETE" && id === "connection") user.connection = null
		else return send(response, 400)
		response.writeHead(204).end()
	}

	const listed = (user: DriveUser, query: string) => {
		if (query.includes("name contains 'finpoint-change-'"))
			return user.changes.map(({ text, ...file }) => ({ ...file, size: bytes(text) }))
		if (query.includes("name = 'finpoint-backup.json'"))
			return user.file ? [metaOf(user.file)] : []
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

	function signInPage(url: URL, response: ServerResponse) {
		const fields = Object.fromEntries(url.searchParams)
		google.asked.push({ kind: "sign in", fields })
		const back = new URL(fields.redirect_uri ?? "")
		if (google.isDeclined) back.searchParams.set("error", "access_denied")
		else {
			// `login` is the test's own: it names who signs in when several do at once.
			const account = fields.login ?? google.account
			const code = `google-code-${++made}-of-${account}`
			google.codes.set(code, {
				account,
				challenge: `${fields.code_challenge_method} ${fields.code_challenge}`,
			})
			back.searchParams.set("code", code)
		}
		back.searchParams.set("state", fields.state ?? "")
		response.writeHead(302, { location: back.href })
		response.end()
	}

	/** The account a code was for; it is good once, and only with its verifier. */
	function swapped(code: string, verifier: string) {
		const kept = google.codes.get(code)
		google.codes.delete(code)
		const challenge = createHash("sha256").update(verifier).digest("base64url")
		return kept?.challenge === `S256 ${challenge}` ? kept.account : undefined
	}

	function tokens(body: string, response: ServerResponse) {
		const fields = Object.fromEntries(new URLSearchParams(body))
		const isCode = fields.grant_type === "authorization_code"
		google.asked.push({ kind: isCode ? "code" : "refresh", fields })
		const account = isCode
			? swapped(fields.code ?? "", fields.code_verifier ?? "")
			: fields.refresh_token?.replace(/^refresh-of-/, "")
		if (!account || !users.has(account))
			return send(response, 400, { error: "invalid_grant", error_description: account })
		const answered = google.answer({
			access_token: isCode ? account : `${account}~${++made}`,
			expires_in: 3599,
			scope: DRIVE_SCOPE,
			token_type: "Bearer",
			...(isCode && { refresh_token: `refresh-of-${account}` }),
		})
		if (answered === "hang up") return response.destroy()
		send(response, ...answered)
	}

	async function answer(request: IncomingMessage, response: ServerResponse) {
		const url = new URL(request.url ?? "", "http://drive")
		if (url.pathname === "/o/oauth2/v2/auth") return signInPage(url, response)
		if (url.pathname === "/token") return tokens(await textOf(request), response)
		if (url.pathname === "/client-document") {
			const document = google.documents.get(url.searchParams.get("id") ?? "")
			return send(response, document ? 200 : 404, document)
		}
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
		if (typeof fault === "object") return send(response, 200, fault.text)
		if (fault) return send(response, fault, { error: { message: `for ${token}` } })
		const user = google.ended.has(token) ? undefined : users.get(accountOf(token))
		if (!user) return send(response, 401, { error: { message: `bad token ${token}` } })

		if (seen.method === "POST" && url.pathname === "/upload/drive/v3/files") {
			const [, metadata = "", text = ""] = body.split("\r\n\r\n")
			const { name } = JSON.parse(metadata.split("\r\n--")[0] ?? "")
			const saved = text.replace(/\r\n--[^\r\n]*--$/, "")
			const now = new Date().toISOString()
			if (name === "finpoint-mcp.json") {
				user.connection = saved
				return send(response, 200, { id: "connection" })
			}
			if (name === "finpoint-backup.json") {
				user.file = { id: "backup", modifiedTime: now, text: saved }
				return send(response, 200, metaOf(user.file))
			}
			const id = `change-made-${++created}`
			user.changes.push({ id, name, createdTime: now, text: saved })
			return send(response, 200, { id })
		}
		if (seen.method !== "GET") return change(user, seen.method, url.pathname, body, response)
		if (user.file && url.pathname.endsWith(`/${user.file.id}`) && !url.searchParams.has("alt"))
			return send(response, 200, metaOf(user.file))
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
		google,
		/** Every request to Drive so far, in order. */
		requests,
		set: (next: Partial<typeof state>) => Object.assign(state, next),
		reset() {
			requests.length = 0
			Object.assign(google, {
				account: "token",
				isDeclined: false,
				answer: (answer: Record<string, unknown>) => [200, answer],
				asked: [],
				ended: new Set(),
				codes: new Map(),
				documents: new Map(),
			})
			Object.assign(state, { fault: () => undefined, before: async () => undefined })
		},
		close: () =>
			new Promise<void>(resolve => {
				server.close(() => resolve())
				server.closeAllConnections()
			}),
	}
}
