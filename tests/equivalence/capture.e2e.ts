import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { type Browser, expect, type Locator, type Page, type Request, test } from "@playwright/test"
import { type Fixture, fixture } from "../fixtures"
import { CASES, type Case, type CopyChange, IDS, type Sight } from "./cases"

// Captures each case in the base app and the head app side by side, writes the base capture
// as the snapshot and compares the head capture against it. Both apps get the same seed, the
// same pinned date and the same steps, and each must reach the case's expected state before
// anything is captured. The seed is a tests/fixtures snapshot written through the frozen
// Dexie schema; nothing here imports app code or tests/support, which the refactor may reshape.
//
// Each case gives three comparisons: "ARIA" (the whole page's tree) and "pixels" (a screenshot
// of the declared viewport) are taken at the case's own size, the authoritative state;
// "full-page" is a screenshot after the viewport grows to the page's height, so content below
// the fold is compared too. A failed comparison is reported under one of those labels; any
// other failure is a capture error, which run.ts never lets an allowlist excuse.

const URLS = { base: process.env.EQUIVALENCE_BASE_URL, head: process.env.EQUIVALENCE_HEAD_URL }
const NOW = Date.parse("2026-10-15T12:00:00+08:00")
const TIMEOUT = 20_000
/** A region painted over in both screenshots, with the copy change it belongs to. */
type Region = {
	change: CopyChange
	box: { x: number; y: number; width: number; height: number } | null
	text: string
}
type Capture = { aria: string; png: Buffer; full: Buffer; regions: Region[] }

for (const c of CASES) {
	test(c.id, async ({ browser }, testInfo) => {
		if (!URLS.base || !URLS.head) throw new Error("Run through `bun run equivalence`.")
		// The base reports which approved changes it still shows as `from`; the head waits for that.
		const old = Promise.withResolvers<CopyChange[]>()
		old.promise.catch(() => undefined)
		const settled = await Promise.allSettled([
			capture(browser, URLS.base, c, old).catch((error: Error) => {
				old.reject(error)
				throw error
			}),
			capture(browser, URLS.head, c, old),
		])
		// A base that failed leaves the head waiting on it, so the base's error is the one to report.
		const [base, head] = settled.map((s, i) => {
			if (s.status === "fulfilled") return s.value
			const error = s.reason as Error
			error.message = `${i ? "head" : "base"}: ${error.message}`
			throw error
		}) as [Capture, Capture]
		// An approved copy change reads as one name in the ARIA comparison, and nothing else does.
		// A base that already shows `to` has nothing to change.
		const copy = await old.promise
		for (const [name, value] of [
			["aria.txt", approve(base.aria, copy)],
			["page.png", base.png],
			["full-page.png", base.full],
		] as const) {
			const path = testInfo.snapshotPath(name)
			mkdirSync(dirname(path), { recursive: true })
			writeFileSync(path, value)
		}
		expect.soft(head.aria, "ARIA").toMatchSnapshot("aria.txt")
		// What the screenshots paint over must sit in the same place in both apps and read the
		// same once each approved old copy reads as the new.
		expect
			.soft(
				head.regions.map(r => ({ box: r.box, text: r.text })),
				"pixels",
			)
			.toEqual(
				base.regions.map(r => ({
					box: r.box,
					text: r.text.split(r.change.from).join(r.change.to),
				})),
			)
		await pixels("pixels", "page.png", base.png, head.png)
		await pixels("full-page", "full-page.png", base.full, head.full)

		// Pixels must be identical, antialiasing included. One Chromium encodes both PNGs, so
		// identical pixels give identical bytes. Playwright's comparator (which skips
		// antialiased pixels even at zero threshold) only draws the diff image.
		async function pixels(label: string, name: string, expected: Buffer, actual: Buffer) {
			const same = actual.equals(expected)
			if (!same) {
				for (const [side, body] of [
					["base", expected],
					["head", actual],
				] as const) {
					const path = testInfo.outputPath(`${label}-${side}.png`)
					writeFileSync(path, body)
					await testInfo.attach(`${label}-${side}`, { path, contentType: "image/png" })
				}
				try {
					expect(actual).toMatchSnapshot(name, { threshold: 0, maxDiffPixels: 0 })
				} catch {
					// Only the diff image is wanted; the byte comparison below gives the verdict.
				}
			}
			expect.soft(same, label).toBe(true)
		}
	})
}

async function capture(
	browser: Browser,
	baseURL: string,
	c: Case,
	old: PromiseWithResolvers<CopyChange[]>,
): Promise<Capture> {
	const context = await browser.newContext({
		baseURL,
		viewport: c.variant.viewport,
		isMobile: c.variant.mobile,
		hasTouch: c.variant.mobile,
		colorScheme: c.variant.colorScheme,
		reducedMotion: "reduce",
		locale: "en-GB",
		timezoneId: "Asia/Singapore",
	})
	try {
		await context.addInitScript(pinDate, NOW)
		await context.addInitScript(watchToasts)
		// Next.js prefetches sidebar routes in the background. Under load those responses can
		// stay open for many seconds and hold every connection, so the page's own chunks and
		// fonts queue behind them. Prefetching only speeds up a later navigation and never
		// changes what a screen shows, so both apps go without it.
		await context.route("**/*", route =>
			route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback(),
		)
		const page = await context.newPage()
		const thrown: string[] = []
		page.on("pageerror", error => thrown.push(error.message))
		track(page)
		await seed(page, fixture(c.scenario))

		const path = c.path.replace(
			/\{(\w+)\}/g,
			(_, key: keyof (typeof IDS)["empty"]) => IDS[c.scenario][key],
		)
		const response = await page.goto(path)
		if (response?.status() !== (c.status ?? 200))
			throw new Error(`${path} answered ${response?.status()}, not ${c.status ?? 200}.`)
		if (new URL(page.url()).pathname !== new URL(path, baseURL).pathname)
			throw new Error(`${path} redirected to ${page.url()}.`)
		if (c.toast && !c.click) await hold(page, c.toast)
		// A Sight marked `on` applies to that viewport only.
		const fits = (s: Sight) => !s.on || (s.on === "mobile") === c.variant.mobile
		const ready = [...(c.ready.all ?? []), ...(c.ready[c.scenario] ?? [])]
		await see(page, ready.filter(fits), "ready")
		await settle(page)
		if (c.click) {
			const opens = (c.opens ?? []).filter(fits)
			// An expectation that already holds cannot show that the click did anything. A
			// notification case's toast is part of what its click must produce.
			const toast = page.locator("[data-sonner-toast]").filter({ hasText: c.toast ?? "" })
			const shown = (await holds(page, opens)) && (!c.toast || (await toast.count()) > 0)
			if (!c.already && shown)
				throw new Error("Everything the click should open already shows before the click.")
			await find(page, c.click).first().click({ timeout: TIMEOUT })
			if (c.toast) await hold(page, c.toast)
			await see(page, opens, "after the click")
			await settle(page)
		}
		// Toasts close on a real-time timer, so whether one is still open depends on machine
		// load. Outside notification cases, compare the text of each toast the case raised and
		// capture once they have closed.
		if (!c.toast) {
			await expect
				.poll(() => page.locator("[data-sonner-toast]").count(), { timeout: TIMEOUT })
				.toBe(0)
			await settle(page)
		}
		await steady(page)
		const isBase = baseURL === URLS.base
		const { active, changes } = await showsCopy(
			page,
			c.copy ?? [],
			isBase ? undefined : await old.promise,
		)
		if (isBase) old.resolve(active)
		const regions = await Promise.all(
			changes.map(async ({ change, mask }) => ({
				change,
				box: await mask.boundingBox(),
				text: await mask.innerText(),
			})),
		)
		await paint(page, changes)

		// The authoritative state, at the case's own viewport.
		const { aria, png } = await still(page, false)
		if (thrown.length) throw new Error(`The app threw: ${thrown.join(" | ")}`)
		const toasts = await page.evaluate(
			() => (globalThis as { equivalenceToasts?: string[][] }).equivalenceToasts,
		)

		// Then the whole page: grown to its height, the viewport is already the full-page
		// screenshot, so taking it resizes nothing (Playwright's own full-page capture fires a
		// resize, which closed open selects and set the mobile selection bar's spring moving).
		// Growing may still close a select or move a toast; both apps grow the same way.
		if (await fit(page, c.variant.viewport)) {
			if (c.toast) await hold(page, c.toast)
			await settle(page)
			await paint(page, changes)
		}
		const full = (await still(page, true)).png
		if (thrown.length) throw new Error(`The app threw: ${thrown.join(" | ")}`)
		return { aria: `${aria}\n# Toasts raised: ${JSON.stringify(toasts)}`, png, full, regions }
	} finally {
		await context.close()
	}
}

/**
 * Fails unless this app shows each approved copy change's own copy exactly. The base shows
 * `from` or `to`; the head shows `to`, and `old` names the changes the base showed as `from`.
 * Returns those changes as `active` (a base already showing `to` has nothing to change) and the
 * regions the screenshots paint over for them. An open modal hides the page behind it from
 * assistive technology, so hidden elements count.
 */
async function showsCopy(page: Page, changes: CopyChange[], old?: CopyChange[]) {
	const active: CopyChange[] = []
	const regions: { change: CopyChange; mask: Locator }[] = []
	const named = (change: CopyChange, name: string) =>
		page.getByRole(change.role, { name, exact: true, includeHidden: true }).first()
	for (const change of changes) {
		const from = named(change, change.from)
		const to = named(change, change.to)
		const element = old ? to : from.or(to).first()
		await expect(
			element,
			`${change.decision}: ${change.role} "${old ? change.to : `${change.from}" or "${change.to}`}"`,
		).toBeVisible({ timeout: TIMEOUT })
		if (old ? !old.includes(change) : !(await from.isVisible())) continue
		active.push(change)
		if (change.mask === false) continue
		const mask = change.mask ? page.getByLabel(change.mask.label, { exact: true }) : element
		regions.push({ change, mask })
	}
	return { active, changes: regions }
}

/**
 * Paints over each approved copy change's region, grown by its `pad`, in one flat colour above
 * everything, the same way in both apps. Painting again replaces the earlier paint. The paint
 * is hidden from assistive technology, so the ARIA snapshot never sees it.
 */
async function paint(page: Page, regions: { change: CopyChange; mask: Locator }[]) {
	const boxes = await Promise.all(
		regions.map(async ({ change, mask }) => {
			const box = await mask.boundingBox()
			if (!box)
				throw new Error(`${change.decision}: the region for "${change.to}" has no box.`)
			return { ...box, pad: (change.mask && change.mask.pad) || 0 }
		}),
	)
	await page.evaluate(boxes => {
		const painted = globalThis as { equivalencePaint?: HTMLElement[] }
		for (const old of painted.equivalencePaint ?? []) old.remove()
		painted.equivalencePaint = boxes.map(({ x, y, width, height, pad }) => {
			const cover = document.createElement("div")
			cover.setAttribute("aria-hidden", "true")
			Object.assign(cover.style, {
				position: "absolute",
				left: `${x + scrollX - pad}px`,
				top: `${y + scrollY - pad}px`,
				width: `${width + 2 * pad}px`,
				height: `${height + 2 * pad}px`,
				background: "#ff00ff",
				zIndex: "2147483647",
				pointerEvents: "none",
			})
			document.body.append(cover)
			return cover
		})
	}, boxes)
}

/** The base's ARIA snapshot with each approved change's exact role and old name read as new. */
function approve(aria: string, changes: CopyChange[]) {
	return changes.reduce((text, { role, from, to }) => {
		const old = JSON.stringify(from).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
		return text.replace(
			new RegExp(`^(\\s*- ${role} )${old}(?=[: [\\n]|$)`, "gm"),
			`$1${JSON.stringify(to).replaceAll("$", "$$$$")}`,
		)
	}, aria)
}

/** The elements a Sight or Click names. */
function find(page: Page, s: Exclude<Sight, { url: RegExp }>) {
	const located =
		"role" in s
			? page.getByRole(s.role, {
					name: s.name,
					exact: typeof s.name === "string",
					...("checked" in s && s.checked !== undefined ? { checked: s.checked } : {}),
				})
			: page.getByText(s.text, { exact: typeof s.text === "string" })
	return "role" in s && s.text ? located.filter({ hasText: s.text }) : located
}

/** Fails unless every Sight shows, naming the first that does not. */
async function see(page: Page, sights: Sight[], when: string) {
	for (const s of sights) {
		const what = `${when}, expected ${JSON.stringify(s, (_, v) => (v instanceof RegExp ? String(v) : v))}`
		if ("url" in s)
			await expect
				.poll(() => new URL(page.url()).pathname + new URL(page.url()).search, {
					message: what,
					timeout: TIMEOUT,
				})
				.toMatch(s.url)
		else
			await expect(find(page, s).filter({ visible: true }).first(), what).toBeVisible({
				timeout: TIMEOUT,
			})
	}
}

/** Whether every Sight shows right now, without waiting. */
async function holds(page: Page, sights: Sight[]) {
	for (const s of sights) {
		if ("url" in s) {
			const url = new URL(page.url())
			if (!s.url.test(url.pathname + url.search)) return false
		} else if (!(await find(page, s).filter({ visible: true }).count())) return false
	}
	return true
}

// Holds a notification open: sonner pauses a toast's close timer while the pointer is on it.
async function hold(page: Page, text: string) {
	await page
		.locator("[data-sonner-toast]")
		.filter({ hasText: text })
		.first()
		.hover({ timeout: TIMEOUT })
}

// Seeds through the frozen Dexie schema: once the app has opened and seeded its database,
// replace every store's rows with the fixture's, then drop the visit from browser storage.
async function seed(page: Page, fixture: Fixture) {
	await page.goto("/")
	await expect.poll(() => page.evaluate(seeded, fixture.database), { timeout: 30_000 }).toBe(true)
	await page.evaluate(replaceStores, fixture)
	// Leave only once this document's own requests are done: a request still open when the
	// page navigates away never reports an end.
	await quiet(page)
}

// Waits for fonts and for the network to go quiet (icons load as lazy chunks, which the ARIA
// snapshot cannot see), then until two ARIA snapshots 300 ms apart match.
async function settle(page: Page) {
	await quiet(page)
	await page.evaluate(() => document.fonts.ready.then(() => undefined))
	let previous = await snapshot(page)
	for (let i = 0; i < 50; i++) {
		await page.waitForTimeout(300)
		const current = await snapshot(page)
		if (current === previous) return
		previous = current
	}
	throw new Error("The page never settled: its ARIA snapshot kept changing for 15 s.")
}

// Tracks each page's requests in flight and when the last one started or ended.
const network = new WeakMap<Page, { pending: Map<Request, string>; changed: number }>()
function track(page: Page) {
	const state = { pending: new Map<Request, string>(), changed: Date.now() }
	network.set(page, state)
	const done = (r: Request) => {
		if (state.pending.delete(r)) state.changed = Date.now()
	}
	page.on("request", r => {
		state.pending.set(r, r.url())
		state.changed = Date.now()
	})
	page.on("requestfinished", done)
	page.on("requestfailed", done)
}

// Resolves once no request has been in flight for 500 ms; fails naming the stuck requests.
async function quiet(page: Page) {
	const state = network.get(page)
	if (!state) throw new Error("The page's requests are not tracked.")
	const deadline = Date.now() + 15_000
	while (Date.now() < deadline) {
		if (state.pending.size === 0 && Date.now() - state.changed >= 500) return
		await page.waitForTimeout(100)
	}
	throw new Error(`The network never went quiet: ${[...state.pending.values()].join(", ")}`)
}

// Grows the viewport to the page's full height (never below the case's own). Returns whether
// it resized.
async function fit(page: Page, viewport: { width: number; height: number }) {
	let resized = false
	for (let i = 0; i < 3; i++) {
		const height = Math.max(
			viewport.height,
			await page.evaluate(() => document.documentElement.scrollHeight),
		)
		if (height === page.viewportSize()?.height) return resized
		await page.setViewportSize({ width: viewport.width, height })
		resized = true
	}
	return resized
}

// The whole page's ARIA snapshot, open modal or not, so a background a modal fails to hide is
// a difference.
function snapshot(page: Page) {
	return page.locator("body").ariaSnapshot()
}

// An open modal layer hides the background nodes that exist when it opens: Radix through the
// aria-hidden package, marking them data-aria-hidden, and Base UI marking them
// data-base-ui-inert. Waits until the set of hidden nodes stops changing, so the ARIA snapshot
// sees the modal's final hiding.
const HIDDEN = [
	'[data-aria-hidden="true"][aria-hidden="true"]',
	'[data-base-ui-inert][aria-hidden="true"]',
	"[data-base-ui-inert][inert]",
].join(", ")
async function steady(page: Page) {
	const marked = () =>
		page.evaluate(
			selector =>
				[...document.querySelectorAll(selector)]
					.map(node => `${node.tagName}.${node.className}#${node.childElementCount}`)
					.join("|"),
			HIDDEN,
		)
	let previous = await marked()
	for (let same = 0, i = 0; i < 25; i++) {
		await page.waitForTimeout(200)
		const current = await marked()
		same = current === previous ? same + 1 : 0
		if (same === 3) return
		previous = current
	}
	throw new Error("The nodes an open modal hides kept changing for 5 s.")
}

// The ARIA snapshot and screenshot of one settled state: two screenshots in a row must be
// identical, with the same ARIA snapshot just before and after them. `animations:
// "disabled"` stops CSS and Web Animations only; JavaScript-driven motion can take a second
// or two to come to rest. `fullPage` only after `fit`, so it never resizes.
async function still(page: Page, fullPage: boolean) {
	const take = () =>
		page.screenshot({ fullPage, animations: "disabled", caret: "hide", scale: "css" })
	const deadline = Date.now() + 15_000
	let previous = await take()
	// The two frames are taken back to back, so motion that has not come to rest cannot
	// pass for still in the pause an ARIA snapshot takes.
	while (Date.now() < deadline) {
		await quiet(page)
		const aria = await snapshot(page)
		previous = await take()
		const png = await take()
		if (png.equals(previous) && (await snapshot(page)) === aria) return { aria, png }
		await page.waitForTimeout(100)
	}
	// Keep the last two frames, named by the app's port, to show what kept moving.
	const port = new URL(page.url()).port
	for (const [i, body] of [previous, await take()].entries()) {
		const path = test.info().outputPath(`unsettled-${port}-${i + 1}.png`)
		writeFileSync(path, body)
		await test.info().attach(`unsettled-${port}-${i + 1}`, { path, contentType: "image/png" })
	}
	throw new Error("The page never settled: its screenshots kept changing for 15 s.")
}

// Runs in the browser. Pins calendar time while leaving the native clocks that CSS and
// requestAnimationFrame use, as tests/support/date-only.ts does.
function pinDate(now: number) {
	const NativeDate = globalThis.Date
	globalThis.Date = new Proxy(NativeDate, {
		apply: () => Reflect.apply(NativeDate.prototype.toString, new NativeDate(now), []),
		construct: (target, args, newTarget) =>
			Reflect.construct(target, args.length === 0 ? [now] : args, newTarget),
		get: (target, key, receiver) =>
			key === "now" ? () => now : Reflect.get(target, key, receiver),
	})
}

// Runs in the browser. Records every toast (sonner's `data-sonner-toast`) this document shows,
// as the list of texts it showed in turn, so a loading toast that becomes an error counts too.
function watchToasts() {
	const toasts = new Map<Element, string[]>()
	Object.defineProperty(globalThis, "equivalenceToasts", { get: () => [...toasts.values()] })
	new MutationObserver(() => {
		for (const toast of document.querySelectorAll("[data-sonner-toast]")) {
			const texts = toasts.get(toast) ?? []
			const text = toast.textContent ?? ""
			if (texts.at(-1) !== text) toasts.set(toast, [...texts, text])
		}
	}).observe(document, { childList: true, subtree: true, characterData: true })
}

// Runs in the browser: whether the app has finished opening and seeding its database.
async function seeded(database: string) {
	if (!(await indexedDB.databases()).some(d => d.name === database)) return false
	const db = await open(database)
	try {
		if (!db.objectStoreNames.contains("meta")) return false
		const marker = await request(db.transaction("meta").objectStore("meta").get("seeded_v2"))
		return (marker as { value?: string } | undefined)?.value === "1"
	} finally {
		db.close()
	}

	function open(name: string) {
		return request(indexedDB.open(name)) as Promise<IDBDatabase>
	}
	function request(r: IDBRequest) {
		return new Promise((resolve, reject) => {
			r.onsuccess = () => resolve(r.result)
			r.onerror = () => reject(r.error)
		})
	}
}

// Runs in the browser: replaces every store's rows in one transaction.
async function replaceStores({ database, stores }: Fixture) {
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const r = indexedDB.open(database)
		r.onsuccess = () => resolve(r.result)
		r.onerror = () => reject(r.error)
	})
	try {
		const missing = Object.keys(stores).filter(name => !db.objectStoreNames.contains(name))
		if (missing.length) throw new Error(`The database has no ${missing.join(", ")} store.`)
		await new Promise<void>((resolve, reject) => {
			const transaction = db.transaction(Object.keys(stores), "readwrite")
			transaction.oncomplete = () => resolve()
			transaction.onabort = () => reject(transaction.error)
			for (const [name, rows] of Object.entries(stores)) {
				const store = transaction.objectStore(name)
				store.clear()
				for (const row of rows) store.put(row)
			}
		})
	} finally {
		db.close()
	}
	localStorage.clear()
	sessionStorage.clear()
}
