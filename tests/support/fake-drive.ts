// A stand-in for Google Drive and the /api/auth broker at the network boundary, for the T19
// sync tests. Logic runs unchanged: only `fetch` answers differently. Nothing here starts a
// timer; a held upload waits until the test releases it.
import { disconnectDrive } from "@/data/google-drive"

export type DriveFile = { id: string; modifiedTime: string; text: string }

/** A change file beside the backup. */
export type WaitingFile = {
	id: string
	name: string
	createdTime: string
	text: string
	appProperties?: Record<string, string>
}

export type FakeDrive = {
	/** The backup in the appDataFolder, or null before the first upload. */
	file: DriveFile | null
	/** Change files, in the order they were created. */
	changes: WaitingFile[]
	/** The files that turn AI assistants on, in the order they were created. */
	switches: Omit<WaitingFile, "name">[]
	/** Completed uploads. */
	uploads: number
	/** The backup each completed upload carried, in order. */
	bodies: string[]
	/** Upload requests that have reached Drive, held or not. */
	arrived: number
	/** Requests still being answered. */
	inFlight: number
	/** Whether the broker hands out an access token (false: the grant is gone). */
	signedIn: boolean
	/** The broker's logout answer: a status, or "offline" for a request that never arrives. */
	logout: number | "offline"
	/** Google's clock, sent as the Date header; null to send none. */
	serverTime: string | null
	/** While set, uploads wait until `releaseUpload()`. */
	holdUploads: boolean
	/** Called before each Drive request is answered, with its path and method. */
	onRequest: (path: string, method: string) => Promise<void> | void
	/** Called once Drive has done what a request asked, before its answer leaves. */
	onAnswer: (path: string, method: string) => Promise<void> | void
	/** Lets the held upload finish. */
	releaseUpload: () => void
	/** Bodies the broker's exchange route received. */
	exchanges: unknown[]
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", ...headers },
	})

/**
 * A fresh Drive with no backup, a signed-in broker and Drive configured. Call `install()` in
 * the test file's beforeEach and `restore()` in its afterEach. (No bun:test import here, so the
 * browser tsconfig can type-check this file.)
 */
export function fakeDrive(): FakeDrive & {
	install: () => Promise<void>
	restore: () => void
	drain: () => Promise<void>
} {
	const realFetch = globalThis.fetch
	const realClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
	const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator")
	const drive = {} as FakeDrive & {
		install: () => Promise<void>
		restore: () => void
		drain: () => Promise<void>
	}
	let waiting: (() => void)[] = []
	drive.install = async () => {
		Object.assign(drive, {
			file: null,
			changes: [],
			switches: [],
			uploads: 0,
			bodies: [],
			arrived: 0,
			inFlight: 0,
			signedIn: true,
			logout: 200,
			serverTime: null,
			holdUploads: false,
			onRequest: () => undefined,
			onAnswer: () => undefined,
			exchanges: [],
			releaseUpload: () => {
				const pending = waiting
				waiting = []
				for (const resume of pending) resume()
			},
		} satisfies FakeDrive)
		process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id"
		Object.defineProperty(globalThis, "navigator", {
			value: { onLine: true },
			writable: true,
			configurable: true,
		})
		const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input)
			// The MCP server and its Drive run on this machine.
			if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init)
			if (url === "/api/auth/token")
				return drive.signedIn
					? json({ access_token: "token", expires_in: 3600 })
					: json({ error: "gone" }, 401)
			if (url === "/api/auth/exchange") {
				drive.exchanges.push(JSON.parse(String(init?.body)))
				return json({ access_token: "token", expires_in: 3600 })
			}
			if (url === "/api/auth/logout") {
				if (drive.logout === "offline") throw new TypeError("Failed to fetch")
				return new Response(null, { status: drive.logout })
			}
			const path = url.replace("https://www.googleapis.com", "")
			const method = init?.method ?? "GET"
			const isSwitch = method === "POST" && String(init?.body).includes("finpoint-mcp.json")
			if (path.startsWith("/upload/") && !isSwitch) drive.arrived++
			await drive.onRequest(path, method)
			const date: Record<string, string> = drive.serverTime
				? { date: new Date(drive.serverTime).toUTCString() }
				: {}
			const meta = (file: DriveFile) => ({ id: file.id, modifiedTime: file.modifiedTime })
			if (isSwitch) {
				const text =
					(String(init?.body).split("\r\n\r\n").at(-1) ?? "").split("\r\n--")[0] ?? ""
				const id = `switch-${crypto.randomUUID()}`
				drive.switches.push({ id, createdTime: new Date().toISOString(), text })
				return json({ id }, 200, date)
			}
			if (path.startsWith("/drive/v3/files?") && path.includes("finpoint-mcp.json"))
				return json(
					{
						files: drive.switches.map(file => ({
							id: file.id,
							modifiedTime: file.createdTime,
						})),
					},
					200,
					date,
				)
			if (path.startsWith("/drive/v3/files/switch-")) {
				const file = drive.switches.find(
					({ id }) => id === path.match(/files\/([^?]+)/)?.[1],
				)
				if (!file) return json({ error: "not found" }, 404, date)
				if (method !== "DELETE") return new Response(file.text, { headers: date })
				drive.switches = drive.switches.filter(other => other !== file)
				return new Response(null, { status: 204, headers: date })
			}
			if (path.startsWith("/upload/")) {
				if (drive.holdUploads) await new Promise<void>(resume => waiting.push(resume))
				const body = String(init?.body)
				// A multipart create carries the backup as its last part.
				const text = path.includes("multipart")
					? (body.split("\r\n\r\n").at(-1) ?? "").replace(/\r\n--[^\r\n]*--$/, "")
					: body
				drive.file = {
					id: drive.file?.id ?? "backup",
					modifiedTime: new Date().toISOString(),
					text,
				}
				drive.uploads++
				drive.bodies.push(text)
				return json(meta(drive.file), 200, date)
			}
			if (path.startsWith("/drive/v3/files?") && path.includes("finpoint-change-"))
				return json(
					{
						files: drive.changes.map(({ text, ...file }) => ({
							...file,
							size: String(new TextEncoder().encode(text).length),
						})),
					},
					200,
					date,
				)
			const change = drive.changes.find(({ id }) => id === path.match(/files\/([^?]+)/)?.[1])
			if (change) {
				if (method === "DELETE") {
					drive.changes = drive.changes.filter(file => file !== change)
					return new Response(null, { status: 204, headers: date })
				}
				if (method === "PATCH") {
					const { appProperties } = JSON.parse(String(init?.body))
					change.appProperties = { ...change.appProperties, ...appProperties }
					return json({ id: change.id }, 200, date)
				}
				return new Response(change.text, { headers: date })
			}
			// The backup goes by the id "backup"; any other file is gone.
			if (path.startsWith("/drive/v3/files/change-"))
				return json({ error: "not found" }, 404, date)
			if (path.startsWith("/drive/v3/files?"))
				return json({ files: drive.file ? [meta(drive.file)] : [] }, 200, date)
			if (!drive.file) return json({ error: "not found" }, 404, date)
			if (path.includes("alt=media")) return new Response(drive.file.text, { headers: date })
			return json(meta(drive.file), 200, date)
		}
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			drive.inFlight++
			try {
				const answered = await answer(input, init)
				const url = String(input)
				if (url.startsWith("https://www.googleapis.com"))
					await drive.onAnswer(
						url.replace("https://www.googleapis.com", ""),
						init?.method ?? "GET",
					)
				return answered
			} finally {
				drive.inFlight--
			}
		}) as typeof fetch
		// Forget the access token an earlier test was given.
		await disconnectDrive()
	}
	/** Lets every request still being answered finish, so teardown never pulls `fetch` from
	 * under one. Gives up after ten seconds. */
	drive.drain = async () => {
		drive.releaseUpload()
		const deadline = performance.now() + 10_000
		while (drive.inFlight > 0 && performance.now() < deadline) {
			drive.releaseUpload()
			await new Promise(resolve => setTimeout(resolve, 5))
		}
		if (drive.inFlight > 0) throw new Error(`${drive.inFlight} Drive requests never finished.`)
	}
	drive.restore = () => {
		drive.releaseUpload()
		globalThis.fetch = realFetch
		if (realNavigator) Object.defineProperty(globalThis, "navigator", realNavigator)
		if (realClientId === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
		else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = realClientId
	}
	return drive
}
