// Helpers for the T15 slice (record-editor, editors and previews in tests/features): opening the
// Record dialogs, picking options, reading preview facts, holding IndexedDB writes and reading
// what the screen paints. Roles, labels and visible text only.
import type { Locator, Page } from "@playwright/test"
import { fixture, type Row } from "../fixtures"
import { expect } from "./browser"

/** Opens the Record creator from the Records list. */
export async function openRecordCreator(page: Page) {
	await page.goto("/records")
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Record", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** Opens a Record's preview from its address, then its form with Edit. */
export async function openRecordEditor(page: Page, id: string) {
	await page.goto(`/records?record=${id}`)
	await page
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const dialog = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** Ticks Statements in the Allocator and opens the Record creator for them. */
export async function createRecordFor(page: Page, statementIds: string[]) {
	await page.goto("/allocator?select=1")
	for (const id of statementIds) {
		const box = page.getByRole("checkbox", { name: `Select Statement ${id}`, exact: true })
		await expect(box).toBeVisible()
		await box.click()
	}
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Record", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** Types a Category name into the Category field and picks it. */
export async function chooseCategory(page: Page, dialog: Locator, name = "Groceries") {
	// A default that arrives late can replace what was typed, so type again until it holds.
	const field = dialog.getByLabel("Category", { exact: true })
	await expect(async () => {
		await field.fill(name)
		await page.getByRole("option", { name, exact: true }).click({ timeout: 2000 })
		await expect(field).toHaveValue(name, { timeout: 1000 })
	}).toPass({ timeout: 15_000 })
}

/**
 * Clicks an option of an open select until its list closes. Base UI commits a click only on
 * the option the pointer has highlighted, one render after the pointer arrives.
 */
export async function pickOption(option: Locator) {
	await expect(option).toBeVisible()
	let attempt = 0
	await expect(async () => {
		attempt++
		if (await option.count()) {
			await option.hover({ position: { x: 8 + (attempt % 2) * 8, y: 8 } })
			await option.click({ timeout: 1000 })
		}
		await expect(option).toHaveCount(0, { timeout: 500 })
	}).toPass({ timeout: 10_000 })
}

/** Opens a select field in `dialog` by its label and picks `name`. */
export async function select(page: Page, dialog: Locator, label: string, name: string) {
	const trigger = dialog.getByLabel(label, { exact: true })
	await trigger.evaluate(element => element.scrollIntoView({ block: "center" }))
	await trigger.click()
	await pickOption(page.getByRole("option", { name, exact: true }))
}

/** The value beside a preview fact's label ("Date & time", "Location", …). */
export async function fact(dialog: Locator, label: string) {
	await expect(dialog.getByRole("term").filter({ hasText: label }).first()).toBeVisible()
	const labels = await dialog.getByRole("term").allInnerTexts()
	const index = labels.findIndex(text => text.trim() === label)
	if (index < 0) throw new Error(`The preview has no ${label} fact; it has ${labels.join(", ")}.`)
	return dialog.getByRole("definition").nth(index)
}

/** The visible rows in the list behind a preview that open the Record or Statement `title`. */
export function rowLink(page: Page, title: string) {
	return page
		.getByRole("main")
		.getByRole("link", { name: `Open ${title}`, exact: true })
		.filter({ visible: true })
}

/** The populated scenario with whole stores replaced and rows added to others. */
export function populatedWith(add: Record<string, Row[]>, replace: Record<string, Row[]> = {}) {
	const base = fixture("populated").stores
	const stores: Record<string, Row[]> = { ...replace }
	for (const [name, rows] of Object.entries(add)) stores[name] = [...(base[name] ?? []), ...rows]
	return fixture("populated", stores)
}

/**
 * Holds every later app write to `stores` behind an open readwrite transaction of our own
 * until `releaseWrites` runs, as a slow disk would.
 */
export async function holdWrites(page: Page, stores: string[]) {
	await page.evaluate(async stores => {
		const held = window as unknown as { __release?: () => void }
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open("finpoint")
			open.onsuccess = () => resolve(open.result)
			open.onerror = () => reject(open.error)
		})
		await new Promise<void>(resolve => {
			let holding = true
			held.__release = () => {
				holding = false
			}
			const transaction = database.transaction(stores, "readwrite")
			transaction.oncomplete = () => database.close()
			const pump = () => {
				const request = transaction.objectStore(stores[0] as string).count()
				request.onsuccess = () => {
					void resolve()
					if (holding) pump()
				}
			}
			pump()
		})
	}, stores)
}

export async function releaseWrites(page: Page) {
	await page.evaluate(() => (window as unknown as { __release: () => void }).__release())
}

/**
 * The rows of an IndexedDB store, for the storage boundary a screen cannot show: whether a
 * write happened once or not at all while the dialog that made it is gone.
 */
export async function storedRows(page: Page, store: string): Promise<Row[]> {
	return page.evaluate(async name => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open("finpoint")
			open.onsuccess = () => resolve(open.result)
			open.onerror = () => reject(open.error)
		})
		try {
			return await new Promise<Record<string, unknown>[]>((resolve, reject) => {
				const request = database.transaction(name, "readonly").objectStore(name).getAll()
				request.onsuccess = () => resolve(request.result)
				request.onerror = () => reject(request.error)
			})
		} finally {
			database.close()
		}
	}, store)
}

/** The painted brightness (0 to 255) of the page at a viewport point, from a screenshot. */
export async function brightnessAt(page: Page, point: { x: number; y: number }) {
	const png = await page.screenshot({
		clip: { x: Math.round(point.x), y: Math.round(point.y), width: 1, height: 1 },
		animations: "disabled",
	})
	return page.evaluate(async base64 => {
		const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
		const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
		const canvas = new OffscreenCanvas(1, 1)
		const context = canvas.getContext("2d")
		if (!context) throw new Error("No 2D canvas")
		context.drawImage(bitmap, 0, 0)
		const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
		return 0.2126 * r + 0.7152 * g + 0.0722 * b
	}, png.toString("base64"))
}

/** A computed style of an element, as the browser resolves it. */
export function computed(locator: Locator, property: string) {
	return locator.evaluate(
		(element, property) => getComputedStyle(element).getPropertyValue(property),
		property,
	)
}

/** A computed colour of an element as [r, g, b, alpha], in 0–255 and 0–1, whatever its notation. */
export function colour(locator: Locator, property: string) {
	return locator.evaluate((element, property) => {
		const value = getComputedStyle(element).getPropertyValue(property)
		const context = new OffscreenCanvas(1, 1).getContext("2d")
		if (!context) throw new Error("No 2D canvas")
		context.fillStyle = value
		context.fillRect(0, 0, 1, 1)
		const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data
		return [r, g, b, a / 255] as [number, number, number, number]
	}, property)
}

/**
 * The painted pixels along a field's middle line, from 6px left of it to 6px right of it, as
 * [r, g, b]: its border, wherever the field draws it (on the input or on a wrapper).
 */
export async function borderPixels(page: Page, field: Locator) {
	const box = await field.boundingBox()
	if (!box) throw new Error("The field needs a box")
	const clip = {
		x: Math.max(0, Math.floor(box.x - 6)),
		y: Math.round(box.y + box.height / 2),
		width: Math.ceil(box.width + 12),
		height: 1,
	}
	const png = await page.screenshot({ clip, animations: "disabled" })
	return page.evaluate(async base64 => {
		const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
		const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
		const canvas = new OffscreenCanvas(bitmap.width, 1)
		const context = canvas.getContext("2d")
		if (!context) throw new Error("No 2D canvas")
		context.drawImage(bitmap, 0, 0)
		const data = context.getImageData(0, 0, bitmap.width, 1).data
		const pixels: [number, number, number][] = []
		for (let i = 0; i < data.length; i += 4)
			pixels.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0])
		return pixels
	}, png.toString("base64"))
}

type Clip = { x: number; y: number; width: number; height: number }

/** The painted pixels of a viewport region as rows of [r, g, b], from a screenshot. */
export async function paintedRegion(page: Page, region: Clip) {
	const clip = {
		x: Math.max(0, Math.round(region.x)),
		y: Math.max(0, Math.round(region.y)),
		width: Math.max(1, Math.round(region.width)),
		height: Math.max(1, Math.round(region.height)),
	}
	const png = await page.screenshot({ clip, animations: "disabled" })
	return page.evaluate(
		async ({ base64, width, height }) => {
			const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
			const context = canvas.getContext("2d")
			if (!context) throw new Error("No 2D canvas")
			context.drawImage(bitmap, 0, 0)
			// Device pixels may outnumber CSS pixels; read one per CSS pixel.
			const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
			const sx = bitmap.width / width
			const sy = bitmap.height / height
			const rows: [number, number, number][][] = []
			for (let y = 0; y < height; y++) {
				const row: [number, number, number][] = []
				for (let x = 0; x < width; x++) {
					const i = (Math.floor(y * sy) * bitmap.width + Math.floor(x * sx)) * 4
					row.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0])
				}
				rows.push(row)
			}
			return rows
		},
		{ base64: png.toString("base64"), width: clip.width, height: clip.height },
	)
}

/**
 * How many pixels of a viewport region differ from its commonest colour (its background) by over
 * `by`. The count is taken in the page, so the answer is one number: a large region read through
 * `paintedRegion` returns hundreds of thousands of pixels over the protocol, which a loaded
 * machine takes minutes to serialise.
 */
export async function markedPixels(page: Page, region: Clip, by = 6) {
	const clip = {
		x: Math.max(0, Math.round(region.x)),
		y: Math.max(0, Math.round(region.y)),
		width: Math.max(1, Math.round(region.width)),
		height: Math.max(1, Math.round(region.height)),
	}
	const png = await page.screenshot({ clip, animations: "disabled" })
	return page.evaluate(
		async ({ base64, width, height, by }) => {
			const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
			const context = canvas.getContext("2d")
			if (!context) throw new Error("No 2D canvas")
			context.drawImage(bitmap, 0, 0)
			// Device pixels may outnumber CSS pixels; read one per CSS pixel.
			const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
			const sx = bitmap.width / width
			const sy = bitmap.height / height
			const colours: number[][] = []
			const counts = new Map<string, number>()
			for (let y = 0; y < height; y++)
				for (let x = 0; x < width; x++) {
					const i = (Math.floor(y * sy) * bitmap.width + Math.floor(x * sx)) * 4
					const pixel = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]
					colours.push(pixel)
					const key = pixel.join(",")
					counts.set(key, (counts.get(key) ?? 0) + 1)
				}
			const [key = "0,0,0"] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
			const surface = key.split(",").map(Number)
			return colours.filter(pixel =>
				pixel.some((value, channel) => Math.abs(value - (surface[channel] ?? 0)) > by),
			).length
		},
		{ base64: png.toString("base64"), width: clip.width, height: clip.height, by },
	)
}

/** The largest channel difference between two painted colours. */
export function colourDistance(a: readonly number[], b: readonly number[]) {
	return Math.max(...[0, 1, 2].map(i => Math.abs((a[i] ?? 0) - (b[i] ?? 0))))
}

/** The colour painted most often in a region. */
export function commonestColour(rows: readonly (readonly number[])[][]) {
	const counts = new Map<string, number>()
	for (const row of rows)
		for (const pixel of row) {
			const key = pixel.slice(0, 3).join(",")
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
	const [key = "0,0,0"] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? []
	return key.split(",").map(Number)
}

type ReadHold = {
	holding: boolean
	pumps: number
	error: string | null
	store: string
	reads: { store: string; request: IDBRequest }[]
}

/**
 * Holds the app's next reads of `store` pending. A readwrite keeper transaction on every domain
 * store queues the app's later transactions behind it, and the app's own native read requests
 * are recorded so a test can see they are still pending. Dexie answers warm queries from memory,
 * so the store's cache is invalidated through Dexie's storage-mutation protocol, which forces a
 * real reread without changing any stored row or rendered result.
 */
export async function holdReads(page: Page, store: string) {
	await page.evaluate(async store => {
		const w = window as unknown as { __readHold?: ReadHold; __readKeeper?: IDBDatabase }
		if (!w.__readHold) {
			const hold: ReadHold = { holding: false, pumps: 0, error: null, store, reads: [] }
			w.__readHold = hold
			for (const prototype of [IDBObjectStore.prototype, IDBIndex.prototype])
				for (const method of [
					"get",
					"getAll",
					"getAllKeys",
					"count",
					"openCursor",
					"openKeyCursor",
				] as const) {
					const original = (
						prototype as unknown as Record<string, (...args: unknown[]) => IDBRequest>
					)[method]
					if (!original) continue
					;(prototype as unknown as Record<string, unknown>)[method] = function (
						this: IDBObjectStore | IDBIndex,
						...args: unknown[]
					) {
						const request = original.apply(this, args)
						const owner = "objectStore" in this ? this.objectStore : this
						if (hold.holding && owner.transaction.db !== w.__readKeeper)
							hold.reads.push({ store: owner.name, request })
						return request
					}
				}
		}
		const hold = w.__readHold
		if (!w.__readKeeper)
			w.__readKeeper = await new Promise<IDBDatabase>((resolve, reject) => {
				const open = indexedDB.open("finpoint")
				open.onsuccess = () => resolve(open.result)
				open.onerror = () => reject(open.error)
			})
		const keeper = w.__readKeeper
		hold.reads.length = 0
		hold.store = store
		hold.error = null
		hold.holding = true
		await new Promise<void>((resolve, reject) => {
			const transaction = keeper.transaction(Array.from(keeper.objectStoreNames), "readwrite")
			transaction.onerror = transaction.onabort = () => {
				hold.error = transaction.error?.message ?? "The keeper transaction failed."
				reject(new Error(hold.error))
			}
			transaction.oncomplete = () => {
				if (hold.holding) hold.error = "The keeper completed before release."
			}
			const pump = () => {
				const request = transaction.objectStore(store).count()
				request.onsuccess = () => {
					hold.pumps += 1
					resolve()
					if (hold.holding) pump()
				}
			}
			pump()
		})
		dispatchEvent(
			new CustomEvent("x-storagemutated-1", {
				detail: { [`idb://finpoint/${store}/`]: { d: 1, from: -Infinity, to: [[]] } },
			}),
		)
	}, store)
}

/** Waits until the app has asked for the held store, and checks its read is still pending. */
export async function expectHeldRead(page: Page) {
	const state = () =>
		page.evaluate(() => {
			const hold = (window as unknown as { __readHold: ReadHold }).__readHold
			return {
				holding: hold.holding,
				pumps: hold.pumps,
				error: hold.error,
				reads: hold.reads
					.filter(read => read.store === hold.store)
					.map(read => read.request.readyState),
			}
		})
	await expect.poll(async () => (await state()).reads.length).toBeGreaterThan(0)
	const before = await state()
	await page.waitForTimeout(400)
	const after = await state()
	expect(after.error).toBeNull()
	expect(after.pumps, "the keeper is still holding").toBeGreaterThan(before.pumps)
	expect(
		after.reads.every(read => read === "pending"),
		"the app's reads are pending",
	).toBe(true)
}

/** How many reads of the held store the app has asked for since `holdReads`. */
export function heldReadCount(page: Page) {
	return page.evaluate(() => {
		const hold = (window as unknown as { __readHold: ReadHold }).__readHold
		return hold.reads.filter(read => read.store === hold.store).length
	})
}

/** Releases held reads and waits until the app's held reads have all answered. */
export async function releaseReads(page: Page) {
	await page.evaluate(() => {
		;(window as unknown as { __readHold: ReadHold }).__readHold.holding = false
	})
	await expect
		.poll(() =>
			page.evaluate(() =>
				(window as unknown as { __readHold: ReadHold }).__readHold.reads.every(
					({ request }) => request.readyState === "done" && request.error === null,
				),
			),
		)
		.toBe(true)
}
