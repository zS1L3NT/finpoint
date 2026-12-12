// Helpers for the Workflows, Statements and Data feature tests (writer slice T16). Elements are
// found by role, label or visible text; a row is read by where its link sits on screen, never by
// the markup around it.
import type { Locator, Page, Route } from "@playwright/test"
import { fixture } from "../fixtures"
import { expect } from "./browser"
import type { PaintedSample } from "./shell"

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
	return link.first().evaluate((start, main) => {
		const own = start.getBoundingClientRect()
		const rowLinks = [...document.links].filter(link => {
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
	}, main)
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
		.getByRole("region", { name: "Pending statements", exact: true })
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

/**
 * A painted recording of one visible text, with the times it was not on screen at all and, for
 * every frame, the painted opacity of each rendered copy of it.
 */
export type TextSample = PaintedSample & {
	missing: number[]
	copies: { time: number; opacities: number[] }[]
}

/**
 * Records, frame by frame from just before `reveal` until `duration` ms after it, the painted
 * motion of each text in `texts`: the first visible element whose whole text it is. Opacity is
 * the element's own times every ancestor's, scale and rotation are composed the same way, and
 * the box is where it paints, so which wrapper the app animates does not matter. A text split
 * across elements, as a search highlight splits it, is still one text. `missing`
 * lists the frames where the text was not on screen, and `copies` every rendered copy's opacity;
 * a copy that is not rendered (display: none, hidden, zero size or off screen) never counts. Text inside `outside`, such as a list that
 * also names the texts, is never recorded. The recording ends if `reveal` loads another page.
 */
export async function paintedTexts(
	page: Page,
	texts: string[],
	reveal: () => Promise<unknown>,
	duration = 1500,
	outside?: Locator,
): Promise<TextSample[]> {
	const excluded = outside ? await outside.elementHandle() : null
	await page.evaluate(
		([texts, excluded]) => {
			type Frame = PaintedSample["frames"][number]
			const tracks = texts.map(text => ({
				text,
				frames: [] as Frame[],
				missing: [] as number[],
				copies: [] as { time: number; opacities: number[] }[],
			}))
			const own = (style: CSSStyleDeclaration) => {
				const matrix = new DOMMatrix()
				const rotate = style.rotate.match(/^(-?[\d.]+)deg$/)
				if (rotate) matrix.rotateSelf(Number(rotate[1]))
				if (style.scale !== "none") {
					const [x = 1, y = x] = style.scale.split(" ").map(Number)
					matrix.scaleSelf(x, y)
				}
				if (style.transform !== "none") matrix.multiplySelf(new DOMMatrix(style.transform))
				return matrix
			}
			const paint = (element: Element | null): { opacity: number; matrix: DOMMatrix } => {
				if (!element) return { opacity: 1, matrix: new DOMMatrix() }
				const style = getComputedStyle(element)
				const parent = paint(element.parentElement)
				return {
					opacity: Number(style.opacity) * parent.opacity,
					matrix: parent.matrix.multiply(own(style)),
				}
			}
			const find = (text: string) => {
				// The innermost elements whose whole text it is, so a text split by a highlight
				// counts, that are rendered on screen.
				const found: Element[] = []
				const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					const element = node as Element
					if (element.textContent?.trim() !== text || excluded?.contains(element))
						continue
					if ([...element.children].some(child => child.textContent?.trim() === text))
						continue
					const rect = element.getBoundingClientRect()
					if (
						rect.width > 0 &&
						rect.height > 0 &&
						rect.bottom > 0 &&
						rect.top < innerHeight &&
						getComputedStyle(element).visibility !== "hidden"
					)
						found.push(element)
				}
				return found
			}
			// The scheduled starts of opacity animations on the text and on wrappers that hold no
			// other tracked text: a fade shared with the others (the page's) is not its entrance.
			const starts = (element: Element, items: Element[]) => {
				const found: number[] = []
				for (
					let node: Element | null = element;
					node && items.every(item => item === element || !node?.contains(item));
					node = node.parentElement
				)
					for (const animation of node.getAnimations()) {
						const effect = animation.effect
						if (!(effect instanceof KeyframeEffect)) continue
						if (!effect.getKeyframes().some(frame => "opacity" in frame)) continue
						if (typeof animation.startTime !== "number") continue
						found.push(animation.startTime + Number(effect.getComputedTiming().delay))
					}
				return found
			}
			let stop = false
			const tick = (time: number) => {
				if (stop) return
				const current = tracks.map(track => find(track.text))
				const items = current.flatMap(found => found.slice(0, 1))
				for (const [index, track] of tracks.entries()) {
					const found = current[index] ?? []
					track.copies.push({
						time,
						opacities: found.map(element => paint(element).opacity),
					})
					const [element] = found
					if (!element) {
						track.missing.push(time)
						continue
					}
					const rect = element.getBoundingClientRect()
					const { opacity, matrix } = paint(element)
					track.frames.push({
						time,
						opacity,
						x: rect.x,
						y: rect.y,
						width: rect.width,
						height: rect.height,
						scaleX: Math.hypot(matrix.a, matrix.b),
						scaleY: Math.hypot(matrix.c, matrix.d),
						angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
						starts: starts(element, items),
					})
				}
				requestAnimationFrame(tick)
			}
			requestAnimationFrame(tick)
			Reflect.set(window, "__paintedTexts", () => {
				stop = true
				return tracks
			})
		},
		[texts, excluded] as const,
	)
	await reveal()
	await page.waitForTimeout(duration)
	return page.evaluate(() => Reflect.get(window, "__paintedTexts")())
}

/**
 * How many times a text comes into view: each rise of its painted opacity through one half,
 * counting a frame where it is not on screen as fully transparent.
 */
export function entrances(sample: TextSample) {
	const timeline = [
		...sample.frames.map(frame => ({ time: frame.time, opacity: frame.opacity })),
		...sample.missing.map(time => ({ time, opacity: 0 })),
	].sort((a, b) => a.time - b.time)
	let count = 0
	for (const [index, frame] of timeline.entries())
		if (frame.opacity >= 0.5 && (index === 0 ? 0 : (timeline[index - 1]?.opacity ?? 0)) < 0.5)
			count++
	return count
}
