// Helpers for the Workflows, Statements and Data feature tests (writer slice T16). Elements are
// found by role, label or visible text; a row is read by where its link sits on screen, never by
// the markup around it.
import type { Locator, Page, Route } from "@playwright/test"
import { fixture } from "../fixtures"
import { expect } from "./browser"

/** A Statement's title link in the main region, which opens its preview. */
export const statementLink = (page: Page, description: string) =>
	page
		.getByRole("main")
		.getByRole("link", { name: description, exact: true })
		.filter({ visible: true })

/**
 * The visible text of the row a link starts, in reading order: everything inside the main
 * region from the link's line down to the next Statement or Record link below it (at most two
 * more lines). Rows are table rows on a desktop and plain grid items on a phone, so the row is
 * the band its link starts, not an element.
 */
export async function rowText(page: Page, link: Locator) {
	await expect(link.first()).toBeVisible()
	const main = await page.getByRole("main").boundingBox()
	if (!main) throw new Error("Expected a main region")
	const links = await page.getByRole("link").elementHandles()
	return link.first().evaluate(
		(start, { main, links }) => {
			const own = start.getBoundingClientRect()
			const rowLinks = (links as HTMLAnchorElement[]).filter(link => {
				const target = new URL(link.href).searchParams
				return target.has("statement") || target.has("record")
			})
			const next = rowLinks
				.map(link => link.getBoundingClientRect())
				.filter(rect => rect.height > 0 && rect.top >= own.bottom - 1)
				.reduce((top, rect) => Math.min(top, rect.top), own.bottom + 44)
			const top = own.top - 6
			const bottom = Math.min(next - 1, own.bottom + 44)
			const parts: { x: number; y: number; text: string }[] = []
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const text = node.textContent?.trim()
				if (!text) continue
				const range = document.createRange()
				range.selectNodeContents(node)
				const rect = range.getBoundingClientRect()
				const middle = rect.top + rect.height / 2
				if (rect.width === 0 || middle < top || middle > bottom) continue
				if (rect.left < main.x - 1 || rect.right > main.x + main.width + 1) continue
				parts.push({ x: rect.left, y: Math.round(rect.top), text })
			}
			parts.sort((a, b) => a.y - b.y || a.x - b.x)
			return parts.map(part => part.text).join(" ")
		},
		{ main, links },
	)
}

/** "-$1,234.50" for -1234.5, the way the app writes money. */
export const money = (amount: number) =>
	`${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	})}`

/** The populated scenario's Statement row with `id`. */
export function statement(id: string) {
	const row = (fixture("populated").stores.statements ?? []).find(row => row.id === id)
	if (!row) throw new Error(`The populated scenario has no Statement ${id}`)
	return row as { id: string; description: string; amount: number; account_id: string }
}

/** The Replace pending queue's search field. */
export const queueSearch = (page: Page) =>
	page
		.getByRole("region", { name: "Pending Statements", exact: true })
		.getByRole("textbox", { name: "Search descriptions...", exact: true })

/** The toasts on screen. */
export const toasts = (page: Page) =>
	page.getByRole("region", { name: /^Notifications/ }).getByRole("listitem")

/**
 * Opens Replace pending with the populated Pending Statement chosen and every unallocated import
 * listed, narrowed to `description`. Returns the one Replace button and the review it opens.
 */
export async function openReplacement(page: Page, description = "SHENG SIONG 9902") {
	const params = new URLSearchParams({
		pending_statement_id: "t1-s-pending",
		candidate_scope: "all",
		candidate_query: description,
	})
	await page.goto(`/allocator/pending?${params}`)
	const replace = page.getByRole("button", { name: "Replace", exact: true })
	await expect(replace).toHaveCount(1)
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	return { replace, review }
}

/** The file id the fake Drive gives the backup. */
export const DRIVE_FILE_ID = "test-file"

/** The backup's file name in Drive. */
const DRIVE_FILE_NAME = "finpoint-backup.json"

/**
 * The tables a whole backup carries: every store the fixture workspaces hold, but for the two a
 * backup keeps elsewhere. `meta` is this browser's own sync state (which Drive file, when it last
 * synced), never part of a backup; `settings` travels as the backup's own `settings` object.
 */
const BACKUP_TABLES = [
	...new Set(
		(["empty", "populated", "dense"] as const).flatMap(scenario =>
			Object.keys(fixture(scenario).stores),
		),
	),
].filter(store => store !== "meta" && store !== "settings")

/**
 * Whether `text` is a whole Finpoint backup: the app's name, a version, its settings and every
 * backup table, each a list.
 */
function isBackup(text: string) {
	try {
		const backup = JSON.parse(text) as {
			app?: unknown
			version?: unknown
			settings?: unknown
			tables?: unknown
		}
		const tables = backup.tables as Record<string, unknown> | undefined
		return (
			backup.app === "finpoint" &&
			typeof backup.version === "number" &&
			typeof backup.settings === "object" &&
			backup.settings !== null &&
			!!tables &&
			BACKUP_TABLES.every(table => Array.isArray(tables[table]))
		)
	} catch {
		return false
	}
}

/**
 * The metadata and media of a multipart/related upload, or null when it is not one: exactly two
 * parts, the first a JSON object.
 */
function multipart(contentType: string | undefined, body: string) {
	const boundary = contentType?.match(/^multipart\/related;\s*boundary="?([^";]+)"?/i)?.[1]
	if (!boundary) return null
	const [preamble, ...rest] = body.split(`--${boundary}`)
	const closing = rest.pop()
	if (preamble?.trim() || closing?.trim() !== "--" || rest.length !== 2) return null
	const [metadata, media] = rest.map(part => {
		const split = part.indexOf("\r\n\r\n")
		return split < 0 ? null : part.slice(split + 4).replace(/\r\n$/, "")
	})
	try {
		const parsed = JSON.parse(metadata ?? "") as unknown
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null
		return { metadata: parsed as Record<string, unknown>, media: media ?? "" }
	} catch {
		return null
	}
}

/**
 * Turns Google Drive on for this page, as a deployment with a Google client ID does, and stands in
 * for Google: the app's own sign-in broker, and a Drive that holds one backup file in the app's
 * folder. Nothing reaches Google.
 *
 * The Drive answers only the requests the app's Drive client makes, each checked: finding the
 * backup, reading its details, downloading it (the stored text, as uploaded), replacing it by id
 * (a media or a multipart upload) and creating it in the app's folder. An upload must carry a
 * whole Finpoint backup, every backup table included. Any other request, an unknown
 * file id, a bad upload or a request to another Google host is refused and listed in `rejected`,
 * so a test asserts that list is empty. `requests` lists every Google request as
 * "METHOD host/path". The returned state is `drive` itself, so a test can sign out or read the
 * Drive copy (`backup`) part way through.
 */
export async function fakeDrive(
	page: Page,
	drive: {
		/** Whether the sign-in broker still has a session. */
		signedIn: boolean
		/** The backup file's last change in Drive, or null for no backup yet. */
		modifiedTime: string | null
		/** The backup file's text in Drive; it must be set when `modifiedTime` is. */
		backup?: string | null
	},
) {
	await page.addInitScript(() => {
		// Next reads public settings through `process.env`; a real `process` takes precedence.
		;(globalThis as unknown as { process: unknown }).process = {
			env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "finpoint-test-client" },
		}
	})
	const state = Object.assign(drive, {
		backup: drive.backup ?? null,
		requests: [] as string[],
		rejected: [] as string[],
	})
	await page.route("**/api/auth/token", route =>
		state.signedIn
			? route.fulfill({ json: { access_token: "test-token", expires_in: 3600 } })
			: route.fulfill({ status: 401, json: { error: "no_session" } }),
	)
	const meta = () => ({
		id: DRIVE_FILE_ID,
		modifiedTime: state.modifiedTime,
		size: String(state.backup?.length ?? 0),
	})
	const store = (text: string) => {
		state.backup = text
		state.modifiedTime = new Date().toISOString()
		return meta()
	}
	await page.route(/^https:\/\/[^/]*(google|gstatic|googleapis)[^/]*\//, (route: Route) => {
		const request = route.request()
		const url = new URL(request.url())
		const method = request.method()
		const call = `${method} ${url.hostname}${url.pathname}`
		state.requests.push(call)
		const refuse = (why: string) => {
			state.rejected.push(`${call}${url.search}: ${why}`)
			return url.hostname === "www.googleapis.com"
				? route.fulfill({ status: 400, json: { error: why } })
				: route.abort()
		}
		if (url.hostname !== "www.googleapis.com") return refuse("not the Drive API")
		if (request.headers().authorization !== "Bearer test-token") return refuse("no token")
		const path = url.pathname
		const params = url.searchParams
		const file = path.match(/^\/(?:upload\/)?drive\/v3\/files\/([^/]+)$/)?.[1]
		if (file !== undefined && (file !== DRIVE_FILE_ID || !state.backup))
			return refuse(`no file ${file}`)
		if (method === "GET" && path === "/drive/v3/files") {
			if (
				params.get("spaces") !== "appDataFolder" ||
				!params.get("q")?.includes("appDataFolder")
			)
				return refuse("lists outside the app's folder")
			return route.fulfill({ json: { files: state.backup ? [meta()] : [] } })
		}
		if (method === "GET" && file && !path.startsWith("/upload/")) {
			if (params.get("alt") === "media")
				return route.fulfill({ contentType: "application/json", body: state.backup ?? "" })
			if (params.get("fields")) return route.fulfill({ json: meta() })
			return refuse("reads an unknown view of the file")
		}
		const body = request.postData() ?? ""
		const parts = multipart(request.headers()["content-type"], body)
		if (method === "PATCH" && file && path.startsWith("/upload/")) {
			// A replacement: the backup alone, or with metadata that leaves the file where it is.
			const uploadType = params.get("uploadType")
			let text = body
			if (uploadType === "multipart") {
				if (!parts) return refuse("not a multipart/related upload")
				const { name, ...other } = parts.metadata
				if ((name !== undefined && name !== DRIVE_FILE_NAME) || Object.keys(other).length)
					return refuse("the update renames or moves the backup file")
				text = parts.media
			} else if (uploadType !== "media") return refuse("not a media or multipart upload")
			if (!isBackup(text)) return refuse("the upload is not a whole backup")
			return route.fulfill({ json: store(text) })
		}
		if (method === "POST" && path === "/upload/drive/v3/files") {
			if (state.backup) return refuse("creates a second backup file")
			if (params.get("uploadType") !== "multipart" || !parts)
				return refuse("not a multipart/related upload")
			const { name, parents } = parts.metadata
			if (
				name !== DRIVE_FILE_NAME ||
				!Array.isArray(parents) ||
				parents.join() !== "appDataFolder"
			)
				return refuse("creates the backup outside the app's folder")
			if (!isBackup(parts.media)) return refuse("the upload is not a whole backup")
			return route.fulfill({ json: store(parts.media) })
		}
		return refuse("an unexpected request")
	})
	return state
}
