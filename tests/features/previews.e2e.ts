import type { Locator, Page } from "@playwright/test"
import { IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import {
	brightnessAt,
	colourDistance,
	commonestColour,
	fact,
	holdReads,
	paintedRegion,
	populatedWith,
	releaseReads,
	rowLink,
} from "../support/record-editing"

const recordPreview = (page: Page) => page.getByRole("dialog", { name: "Record", exact: true })
const statementPreview = (page: Page) =>
	page.getByRole("dialog", { name: "Statement", exact: true })
/** Every mounted dialog, the levels hidden behind the top one included. */
const levels = (page: Page) => page.getByRole("dialog", { includeHidden: true })

/** A point on the backdrop to the left of the top dialog, clear of every level. */
async function besideDialog(dialog: Locator) {
	const box = await dialog.boundingBox()
	if (!box || box.x < 4) throw new Error("Expected backdrop to the left of the dialog")
	return { x: box.x / 2, y: box.y + box.height / 2 }
}

/** A box once it stops moving: two reads 100ms apart agree. */
async function settledBox(locator: Locator) {
	let last = await locator.boundingBox()
	await expect
		.poll(async () => {
			await new Promise(resolve => setTimeout(resolve, 100))
			const next = await locator.boundingBox()
			const same = JSON.stringify(next) === JSON.stringify(last)
			last = next
			return same && next !== null
		})
		.toBe(true)
	if (!last) throw new Error("Expected a box")
	return last
}

const centreX = (box: { x: number; width: number }) => box.x + box.width / 2
const centreY = (box: { y: number; height: number }) => box.y + box.height / 2

test("Record preview: a row opens it read-only, Edit swaps in the form in the same modal and Cancel returns unchanged", async ({
	page,
}) => {
	await page.goto("/records")
	await page.getByText("-$84.20", { exact: true }).filter({ visible: true }).click()
	const preview = recordPreview(page)
	await expect(preview).toContainText("FairPrice Run")
	await expect(preview.getByRole("textbox")).toHaveCount(0)
	await expect(preview.getByRole("button", { name: "Save changes" })).toHaveCount(0)
	const edit = preview.getByRole("button", { name: "Edit", exact: true })
	await expect(edit).toBeFocused()

	await edit.click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(editor.getByLabel("Title", { exact: true })).toHaveValue("FairPrice Run")
	await expect(levels(page)).toHaveCount(1)
	await editor.getByLabel("Title", { exact: true }).fill("Not saved")
	await editor.getByLabel("Title", { exact: true }).press("Escape")
	await editor.getByRole("button", { name: "Cancel", exact: true }).click()

	await expect(preview).toContainText("FairPrice Run")
	await expect(preview).not.toContainText("Not saved")
	await expect(edit).toBeFocused()
	await expect(levels(page)).toHaveCount(1)
})

test("previews: Record and Statement previews stack, each level darkens the backdrop again, and a backdrop click closes only the top one (D-018)", async ({
	page,
}) => {
	// Light mode, so each backdrop's darkening shows against a white page.
	await page.emulateMedia({ colorScheme: "light" })
	await page.goto(`/records?record=${IDS.records.groceries}`)
	const record = recordPreview(page)
	await expect(record).toContainText("FairPrice Run")
	const point = await besideDialog(record)
	const one = await brightnessAt(page, point)

	await record.getByRole("button", { name: "Open FairPrice Run · SGD 4412", exact: true }).click()
	const statement = statementPreview(page)
	await expect(statement).toContainText("FairPrice Run · SGD 4412")
	await expect(levels(page)).toHaveCount(2)
	await expect.poll(() => brightnessAt(page, point)).toBeLessThan(one - 10)
	const two = await brightnessAt(page, point)

	await statement.getByRole("button", { name: "Open FairPrice Run", exact: true }).click()
	await expect(levels(page)).toHaveCount(3)
	await expect(record).toContainText("Fully allocated across")
	await expect.poll(() => brightnessAt(page, point)).toBeLessThan(two - 5)

	// The backdrop beside the top level closes that level only.
	await page.mouse.click(point.x, point.y)
	await expect(levels(page)).toHaveCount(2)
	await expect(statement).toBeVisible()
	await page.mouse.click(point.x, point.y)
	await expect(levels(page)).toHaveCount(1)
	await expect(record).toContainText("FairPrice Run")
})

test("previews: the corner X and Escape each close only the top preview", async ({ page }) => {
	const href = `/statements?statement=${IDS.statements.splitPair[0]}`
	await page.goto(href)
	const statement = statementPreview(page)
	await expect(statement).toContainText("Uniqlo Basics · Contactless 1001")
	await statement.getByRole("button", { name: "Open Uniqlo Basics", exact: true }).click()
	const record = recordPreview(page)
	await expect(record).toContainText("Fully allocated across")
	await record
		.getByRole("button", { name: "Open Uniqlo Basics · Contactless 1002", exact: true })
		.click()
	await expect(levels(page)).toHaveCount(3)
	await expect(statement).toContainText("Uniqlo Basics · Contactless 1002")

	await page.keyboard.press("Escape")
	await expect(levels(page)).toHaveCount(2)
	await expect(record).toBeVisible()
	await record.getByRole("button", { name: "Close", exact: true }).click()
	await expect(levels(page)).toHaveCount(1)
	await expect(statement).toContainText("Uniqlo Basics · Contactless 1001")
	await page.keyboard.press("Escape")
	await expect(levels(page)).toHaveCount(0)
})

test("stacked previews: the level behind sinks 4%, lifts 12px and dims, and returns when the top closes", async ({
	page,
}) => {
	await page.goto(`/records?record=${IDS.records.groceries}`)
	const record = recordPreview(page)
	await expect(record).toContainText("FairPrice Run")
	const behind = page.getByRole("dialog", { name: "Record", exact: true, includeHidden: true })
	const alone = await settledBox(behind)
	await record.getByRole("button", { name: "Open FairPrice Run · SGD 4412", exact: true }).click()
	await expect(statementPreview(page)).toBeVisible()
	const sunk = await settledBox(behind)
	expect(sunk.width / alone.width, "4% smaller across").toBeCloseTo(0.96, 2)
	expect(sunk.height / alone.height, "4% smaller down").toBeCloseTo(0.96, 2)
	expect(centreY(sunk) - centreY(alone), "lifted 12px").toBeCloseTo(-12, 0)
	expect(centreX(sunk) - centreX(alone), "not moved sideways").toBeCloseTo(0, 0)
	// It dims under the top level's own backdrop, which the D-018 guard measures.
	await expect(levels(page)).toHaveCount(2)

	await page.keyboard.press("Escape")
	await expect(levels(page)).toHaveCount(1)
	const restored = await settledBox(record)
	for (const side of ["x", "y", "width", "height"] as const)
		expect(restored[side], `back to its ${side}`).toBeCloseTo(alone[side], 0)
})

test("Records and Statements: their old page addresses open the read-only preview over their list, which edits in place (D-015)", async ({
	page,
}) => {
	await page.goto(`/records/${IDS.records.groceries}`)
	await expect(page).toHaveURL(new RegExp(`/records\\?record=${IDS.records.groceries}$`))
	const record = recordPreview(page)
	await expect(record).toContainText("FairPrice Run")
	await expect(record.getByRole("textbox")).toHaveCount(0)
	await record.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(
		page.getByRole("dialog", { name: "Edit Record", exact: true }).getByLabel("Title", {
			exact: true,
		}),
	).toHaveValue("FairPrice Run")
	await expect(page).toHaveURL(new RegExp(`/records\\?record=${IDS.records.groceries}$`))
	await page.keyboard.press("Escape")
	await expect(levels(page)).toHaveCount(0)
	await expect(rowLink(page, "FairPrice Run")).toBeVisible()

	await page.goto(`/statements/${IDS.statements.splitPair[0]}`)
	await expect(page).toHaveURL(
		new RegExp(`/statements\\?statement=${IDS.statements.splitPair[0]}$`),
	)
	await expect(statementPreview(page)).toContainText("Uniqlo Basics · Contactless 1001")
	await page.keyboard.press("Escape")
	await expect(levels(page)).toHaveCount(0)
	await expect(
		page
			.getByRole("main")
			.getByText("Uniqlo Basics · Contactless 1001")
			.filter({ visible: true }),
	).toBeVisible()
})

/**
 * Counts the app's reads of each Record by id, so a test can tell the address it followed, and its
 * open IndexedDB transactions, so a test can wait until every read has finished.
 */
async function countRecordReads(page: Page) {
	await page.evaluate(() => {
		const reads: Record<string, number> = {}
		const open = { transactions: 0 }
		Object.assign(window, { recordReads: reads, openReads: open })
		const transaction = IDBDatabase.prototype.transaction
		IDBDatabase.prototype.transaction = function (
			this: IDBDatabase,
			...args: Parameters<IDBDatabase["transaction"]>
		) {
			const started = transaction.apply(this, args)
			open.transactions++
			for (const end of ["complete", "abort", "error"])
				started.addEventListener(end, () => open.transactions--, { once: true })
			return started
		}
		const get = IDBObjectStore.prototype.get
		IDBObjectStore.prototype.get = function (
			this: IDBObjectStore,
			key: IDBValidKey | IDBKeyRange,
		) {
			if (this.name === "records") reads[String(key)] = (reads[String(key)] ?? 0) + 1
			return get.call(this, key)
		}
	})
}
const recordReads = (page: Page, id: string) =>
	page.evaluate(
		id => (window as unknown as { recordReads: Record<string, number> }).recordReads[id] ?? 0,
		id,
	)
/** Moves the address the way Back or a link does, without reloading the page. */
const moveTo = (page: Page, address: string) =>
	page.evaluate(address => history.pushState(null, "", address), address)
/** Waits until no IndexedDB transaction has been open for three frames, so every read has landed. */
const settled = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<void>(resolve => {
				const open = (window as unknown as { openReads: { transactions: number } })
					.openReads
				let quiet = 0
				const check = () => {
					quiet = open.transactions === 0 ? quiet + 1 : 0
					if (quiet === 3) resolve()
					else requestAnimationFrame(check)
				}
				requestAnimationFrame(check)
			}),
	)

test("Record preview: when the address moves to another Record while the first is still being read, only the second opens", async ({
	page,
}) => {
	await page.goto("/records")
	await expect(page.getByPlaceholder(/Search title/)).toBeVisible()
	await countRecordReads(page)
	await holdReads(page, "records")
	await moveTo(page, `/records?record=${IDS.records.groceries}`)
	await expect.poll(() => recordReads(page, IDS.records.groceries)).toBeGreaterThan(0)
	await moveTo(page, `/records?record=${IDS.records.salaryIncome}&query=marker`)
	await expect(page.getByPlaceholder(/Search title/)).toHaveValue("marker")
	await releaseReads(page)
	await settled(page)

	await expect(recordPreview(page)).toContainText("Monthly Salary")
	await expect(recordPreview(page)).not.toContainText("FairPrice Run")
	expect(new URL(page.url()).searchParams.get("record")).toBe(IDS.records.salaryIncome)
})

test("Record preview: when the address loses its Record while it is still being read, nothing opens", async ({
	page,
}) => {
	await page.goto("/records")
	await expect(page.getByPlaceholder(/Search title/)).toBeVisible()
	await countRecordReads(page)
	await holdReads(page, "records")
	await moveTo(page, `/records?record=${IDS.records.groceries}`)
	await expect.poll(() => recordReads(page, IDS.records.groceries)).toBeGreaterThan(0)
	await moveTo(page, "/records?query=marker")
	await expect(page.getByPlaceholder(/Search title/)).toHaveValue("marker")
	await releaseReads(page)
	await settled(page)

	await expect(levels(page)).toHaveCount(0)
	expect(new URL(page.url()).searchParams.get("record")).toBeNull()
})

test("Record preview: closing one opened from its address drops it from the URL, so a reload stays on the list", async ({
	page,
}) => {
	await page.goto(`/records?record=${IDS.records.groceries}`)
	await expect(recordPreview(page)).toContainText("FairPrice Run")
	await page.keyboard.press("Escape")
	await expect(recordPreview(page)).toHaveCount(0)
	await expect(page).toHaveURL(/\/records$/)
	await page.reload()
	await expect(rowLink(page, "FairPrice Run")).toBeVisible()
	await expect(levels(page)).toHaveCount(0)
})

test("Record and Statement previews: Back closes one opened from its address, and the editor over it, discarding unsaved edits (D-104)", async ({
	page,
}) => {
	await page.goto("/records")
	await expect(rowLink(page, "FairPrice Run")).toBeVisible()
	await moveTo(page, `/records?record=${IDS.records.groceries}`)
	await expect(recordPreview(page)).toContainText("FairPrice Run")
	await recordPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	await page
		.getByRole("dialog", { name: "Edit Record", exact: true })
		.getByLabel("Title", { exact: true })
		.fill("Not saved")

	await page.goBack()
	await expect(page).toHaveURL(/\/records$/)
	await expect(levels(page)).toHaveCount(0)
	await expect(rowLink(page, "FairPrice Run")).toBeVisible()
	await expect(page.getByText("Not saved")).toHaveCount(0)

	await page.goto("/statements")
	await expect(
		page.getByRole("main").getByText("Pasar malam snacks").filter({ visible: true }),
	).toBeVisible()
	await moveTo(page, `/statements?statement=${IDS.statements.pending}`)
	await statementPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	await page
		.getByRole("dialog", { name: "Edit Statement", exact: true })
		.getByLabel("Description", { exact: true })
		.fill("Not saved")

	await page.goBack()
	await expect(page).toHaveURL(/\/statements$/)
	await expect(levels(page)).toHaveCount(0)
	await expect(page.getByText("Not saved")).toHaveCount(0)
})

test("Statement preview: an imported one is read-only; a Pending one edits in place, lists its Records read-only and warns that Delete removes them", async ({
	page,
}) => {
	await page.goto(`/statements?statement=${IDS.statements.splitPair[0]}`)
	const preview = statementPreview(page)
	await expect(preview).toContainText("Uniqlo Basics · Contactless 1001")
	await expect(preview.getByRole("textbox")).toHaveCount(0)
	await expect(preview.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
	await expect(preview).toBeFocused()

	await page.goto(`/statements?statement=${IDS.statements.pending}`)
	const edit = preview.getByRole("button", { name: "Edit", exact: true })
	await expect(edit).toBeFocused()
	await edit.click()
	const editor = page.getByRole("dialog", { name: "Edit Statement", exact: true })
	await expect(levels(page)).toHaveCount(1)
	await expect(editor).toContainText("Pasar Malam")
	await expect(editor.getByRole("button", { name: "Open Pasar Malam", exact: true })).toHaveCount(
		0,
	)
	await expect(
		editor
			.getByText("Deleting also removes it from its Records.", { exact: true })
			.filter({ visible: true }),
	).toBeVisible()

	await editor.getByLabel("Description", { exact: true }).fill("Not saved")
	await editor.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(preview).not.toContainText("Not saved")
	await expect(edit).toBeFocused()
	await edit.click()
	await editor.getByLabel("Description", { exact: true }).fill("Pasar malam snacks and drinks")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(preview).toContainText("Pasar malam snacks and drinks")
	await expect(edit).toBeFocused()
	await page.reload()
	await expect(preview).toContainText("Pasar malam snacks and drinks")
})

test("Statement preview: not, partly and fully allocated Statements state what is allocated", async ({
	page,
}) => {
	// STARBUCKS 4455 is -$6.80; a -$3.00 Record takes part of it, leaving $3.80.
	await seed(
		page,
		populatedWith({
			records: [
				{
					id: "r-half",
					title: "Half a coffee",
					people: [],
					location_id: null,
					to_location_id: null,
					description: null,
					datetime: "2026-10-02 12:00",
					amount: -3,
					category_id: IDS.categories.dining,
					treatment_choice: { kind: "category" },
					monthly_budget_choice: { kind: "category" },
					revision: 1,
				},
			],
			allocations: [{ statement_id: "t1-s-free-1", record_id: "r-half", amount: -3 }],
		}),
	)
	const preview = statementPreview(page)

	await page.goto("/statements?statement=t1-s-free-2")
	await expect(preview).toContainText("-$52.40")
	await expect(preview).toContainText("Nothing allocated yet")

	await page.goto("/statements?statement=t1-s-free-1")
	await expect(preview).toContainText("$3.00 of $6.80 allocated")
	await expect(preview).toContainText("$3.80 left")
	await expect(preview.getByRole("button", { name: "Open Half a coffee" })).toContainText(
		"-$3.00",
	)

	await page.goto("/statements?statement=t1-s-groceries")
	await expect(preview).toContainText("Fully allocated across 1 Record")
	await expect(preview).not.toContainText(/NaN|Infinity/)
})

test("previews: information, then Analytics, then allocations, in one column (D-050)", async ({
	page,
}) => {
	await page.goto(`/records?record=${IDS.records.split}`)
	const record = recordPreview(page)
	const headings = record.getByRole("heading", { level: 3 })
	await expect(headings).toHaveText(["Record information", "Analytics", "Statement Allocations"])
	const boxes = await Promise.all(
		(await headings.all()).map(async heading => (await heading.boundingBox()) ?? null),
	)
	const [info, analytics, allocations] = boxes
	if (!info || !analytics || !allocations) throw new Error("Every section needs a heading box")
	// One column: every section starts at the same left edge, each below the last.
	expect(Math.abs(analytics.x - info.x)).toBeLessThan(1)
	expect(Math.abs(allocations.x - info.x)).toBeLessThan(1)
	expect(analytics.y).toBeGreaterThan(info.y)
	expect(allocations.y).toBeGreaterThan(analytics.y)
	// The allocation list spans the column, as wide as the facts above it.
	const facts = await record.getByRole("term").first().boundingBox()
	const list = await record.getByRole("list").last().boundingBox()
	if (!facts || !list) throw new Error("Facts and allocations need boxes")
	expect(Math.abs(list.x - facts.x)).toBeLessThan(1)

	await page.goto(`/statements?statement=${IDS.statements.splitPair[0]}`)
	const statement = statementPreview(page)
	const sections = statement.getByRole("heading", { level: 3 })
	await expect(sections).toHaveText(["Statement information", "Record Allocations"])
	const [first, second] = await Promise.all(
		(await sections.all()).map(async heading => (await heading.boundingBox()) ?? null),
	)
	if (!first || !second) throw new Error("Every section needs a heading box")
	expect(Math.abs(second.x - first.x)).toBeLessThan(1)
	expect(second.y).toBeGreaterThan(first.y)
})

test("preview headers: show the title and amount, not the date & time, Category, Account or Description (D-051)", async ({
	page,
}) => {
	await page.goto(`/records?record=${IDS.records.salaryIncome}`)
	const record = recordPreview(page)
	await expect(record).toContainText("Record information")
	const recordHeader = (await record.innerText()).split("Record information")[0] ?? ""
	expect(recordHeader).toContain("Monthly Salary")
	expect(recordHeader).toContain("$5,200.00")
	for (const repeated of ["Thursday", "1 October 2026", "9:00", "Income", "Payroll credit"])
		expect(recordHeader).not.toContain(repeated)
	// They live in the details instead.
	await expect(await fact(record, "Category")).toContainText("Income")
	await expect(await fact(record, "Description")).toHaveText("Payroll credit")

	await page.goto("/statements?statement=t1-s-salary")
	const statement = statementPreview(page)
	await expect(statement).toContainText("Statement information")
	const statementHeader = (await statement.innerText()).split("Statement information")[0] ?? ""
	expect(statementHeader).toContain("Monthly Salary · FAST Transfer 5123")
	for (const repeated of ["Thursday", "1 October 2026", "9:02", "Everyday Savings"])
		expect(statementHeader).not.toContain(repeated)
	await expect(await fact(statement, "Account")).toContainText("Everyday Savings")
})

type Pixel = readonly number[]

/**
 * What a fact label paints at its start: the leading icon's painted extent (its first run of
 * columns that differ from the dialog's surface, and the rows that do), and that surface.
 */
async function leadingIcon(page: Page, label: Locator, frame: { x: number }) {
	const box = await label.boundingBox()
	if (!box) throw new Error("The label needs a box")
	// The dialog's own paint, from its padding beside this label.
	const [[surface = [0, 0, 0]] = []] = await paintedRegion(page, {
		x: frame.x + 6,
		y: box.y + box.height / 2,
		width: 1,
		height: 1,
	})
	// The icon leads the label: read the square at its start, a little wider than an icon.
	const square = await paintedRegion(page, {
		x: box.x - 2,
		y: box.y - 2,
		width: box.height + 4,
		height: box.height + 4,
	})
	const marked = (pixel: Pixel | undefined) => colourDistance(pixel ?? surface, surface) > 2
	const columns = square[0]?.map((_, x) => square.some(row => marked(row[x]))) ?? []
	const first = columns.indexOf(true)
	const gap = columns.indexOf(false, first)
	const last = (gap === -1 ? columns.length : gap) - 1
	const extent = square
		.map(row => row.slice(first, last + 1))
		.filter(row => row.some(pixel => marked(pixel)))
	return { surface, extent, first, width: last - first + 1 }
}

/**
 * The pixels a fact label still paints off the dialog's surface once its ink is gone: the label
 * and every element inside it stop filling and stroking, and their text stops filling, whatever
 * colour that ink came from. Colour itself is left alone, so backgrounds, borders, rings and
 * pseudo-element boxes keep their paint, even in currentColor, and are all that can remain.
 * Boundary: a rect inside the SVG drawn in the icon's own ink is ink here, so it cannot be told
 * apart from a square glyph.
 */
async function paintBehindGlyph(page: Page, label: Locator, surface: Pixel) {
	await label.evaluate(element => {
		const clear = (node: Element) => {
			const style = (node as HTMLElement).style
			style.setProperty("fill", "transparent", "important")
			style.setProperty("stroke", "transparent", "important")
			style.setProperty("-webkit-text-fill-color", "transparent", "important")
			for (const child of node.children) clear(child)
		}
		clear(element)
	})
	const box = await label.boundingBox()
	if (!box) throw new Error("The label needs a box")
	const region = await paintedRegion(page, {
		x: box.x - 2,
		y: box.y - 2,
		width: box.width + 4,
		height: box.height + 4,
	})
	return region.flat().filter(pixel => colourDistance(pixel, surface) > 2).length
}

/** Redraws a fact label's icon for a control, as `variant` says. */
async function redrawIcon(label: Locator, variant: string, surface: Pixel) {
	await label.evaluate(
		(element, { variant, surface }) => {
			// The icon leads the label: its first element.
			const svg = element.firstElementChild
			if (!svg) throw new Error("The label needs an icon")
			const ns = "http://www.w3.org/2000/svg"
			const shapes = (markup: string) => {
				svg.replaceChildren()
				const holder = document.createElementNS(ns, "svg")
				holder.innerHTML = markup
				svg.append(...holder.childNodes)
			}
			if (variant === "filled document") {
				shapes(
					'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/>',
				)
				svg.setAttribute("fill", "currentColor")
			} else if (variant === "filled circle") {
				shapes('<circle cx="12" cy="12" r="10"/>')
				svg.setAttribute("fill", "currentColor")
			} else if (variant === "neutral wrapper") {
				const wrapper = document.createElement("span")
				wrapper.setAttribute("aria-hidden", "true")
				svg.replaceWith(wrapper)
				wrapper.append(svg)
			} else if (variant === "subtle box") {
				svg.setAttribute(
					"style",
					"background: var(--muted); border-radius: 4px; padding: 2px",
				)
			} else if (variant === "high-contrast box") {
				svg.setAttribute("style", "background: rgb(200, 200, 200)")
			} else if (variant === "currentColor border") {
				svg.setAttribute("style", "border: 2px solid currentColor")
			} else if (variant === "currentColor ring") {
				svg.setAttribute("style", "box-shadow: 0 0 0 2px currentColor")
			} else if (variant === "currentColor pseudo-element box") {
				const sheet = document.createElement("style")
				sheet.textContent = `[aria-description="D-052 control"] { position: relative; isolation: isolate; display: inline-flex } [aria-description="D-052 control"]::before { content: ""; position: absolute; inset: -2px; z-index: -1; border-radius: 4px; background: currentColor; opacity: 0.3 }`
				document.head.append(sheet)
				const wrapper = document.createElement("span")
				wrapper.setAttribute("aria-hidden", "true")
				wrapper.setAttribute("aria-description", "D-052 control")
				svg.replaceWith(wrapper)
				wrapper.append(svg)
			} else if (variant === "fixed-stroke calendar") {
				svg.setAttribute("stroke", "#00a0dc")
			} else if (variant === "fixed-fill circle") {
				shapes('<circle cx="12" cy="12" r="10"/>')
				svg.setAttribute("fill", "#00a0dc")
			} else if (variant === "knockout box") {
				svg.setAttribute("style", "background: rgb(200, 200, 200); border-radius: 4px")
				svg.setAttribute("stroke", `rgb(${surface.join(", ")})`)
				svg.setAttribute("stroke-width", "3")
			}
		},
		{ variant, surface: [...surface] },
	)
}

test("preview facts: each label carries a small icon with no box behind it (D-052)", async ({
	page,
}) => {
	for (const [address, name] of [
		[`/records?record=${IDS.records.groceries}`, "Record"],
		["/statements?statement=t1-s-groceries", "Statement"],
	] as const) {
		await page.goto(address)
		const dialog = page.getByRole("dialog", { name, exact: true })
		const labels = dialog.getByRole("term")
		await expect(labels.first()).toBeVisible()
		const frame = await settledBox(dialog)
		for (const label of await labels.all()) {
			const text = await label.innerText()
			const icon = await leadingIcon(page, label, frame)
			expect(icon.first, `${text}: an icon starts the label`).toBeGreaterThanOrEqual(0)
			expect(icon.width, `${text}: the icon is small`).toBeLessThanOrEqual(16)
			expect(
				await paintBehindGlyph(page, label, icon.surface),
				`${text}: no box behind its icon`,
			).toBe(0)
		}
	}

	// Controls for the oracle, on a fresh Record preview each: bare glyphs (outline or filled, in
	// currentColor or a fixed colour) and a neutral wrapper leave nothing behind; a box, border,
	// ring or pseudo-element box does, whatever colour it or its glyph is.
	for (const [variant, boxed] of [
		["bare outline", false],
		["filled document", false],
		["filled circle", false],
		["neutral wrapper", false],
		["fixed-stroke calendar", false],
		["fixed-fill circle", false],
		["subtle box", true],
		["high-contrast box", true],
		["knockout box", true],
		["currentColor border", true],
		["currentColor ring", true],
		["currentColor pseudo-element box", true],
	] as const) {
		await page.goto(`/records?record=${IDS.records.groceries}`)
		const dialog = recordPreview(page)
		const label = dialog.getByRole("term").filter({ hasText: "Date & time" })
		await expect(label).toBeVisible()
		const frame = await settledBox(dialog)
		const { surface } = await leadingIcon(page, label, frame)
		await redrawIcon(label, variant, surface)
		const left = await paintBehindGlyph(page, label, surface)
		if (boxed) expect(left, `control: a ${variant} is caught`).toBeGreaterThan(0)
		else expect(left, `control: a ${variant} passes`).toBe(0)
	}
})

test("preview allocations: the list is lightly tinted so its rows read as clickable (D-053)", async ({
	page,
}) => {
	for (const scheme of ["dark", "light"] as const) {
		await page.emulateMedia({ colorScheme: scheme })
		await page.goto(`/records?record=${IDS.records.split}`)
		const record = recordPreview(page)
		const list = record.getByRole("list").filter({ hasText: "Contactless 1001" })
		await expect(list).toBeVisible()
		await list.scrollIntoViewIfNeeded()
		const frame = await settledBox(record)
		const box = await list.boundingBox()
		if (!box) throw new Error("The list needs a box")
		// What the list region paints, whichever layer draws it, against the dialog beside it.
		const tint = commonestColour(await paintedRegion(page, box))
		const surface = commonestColour(
			await paintedRegion(page, {
				x: frame.x + 2,
				y: box.y,
				width: box.x - frame.x - 4,
				height: box.height,
			}),
		)
		const difference = colourDistance(tint, surface)
		expect(difference, `${scheme}: the list paints a tint of its own`).toBeGreaterThan(2)
		expect(difference, `${scheme}: the tint stays light`).toBeLessThan(60)
	}
})

test("Record preview: Location is plain text with the full Location, flush with Description, and an empty one shows - (D-055)", async ({
	page,
}) => {
	// A climb in Johor Bahru, away from the default Singapore, so every level of it shows.
	await seed(
		page,
		populatedWith({
			locations: [
				{ id: "l-my", name: "Malaysia", type: "country", parent_id: null },
				{ id: "l-jb", name: "Johor Bahru", type: "city", parent_id: "l-my" },
				{ id: "l-mall", name: "Paradigm Mall", type: "area", parent_id: "l-jb" },
				{ id: "l-camp5", name: "Camp5", type: "place", parent_id: "l-mall" },
			],
			records: [
				{
					id: "r-climb",
					title: "Camp5 Climb",
					people: [],
					location_id: "l-camp5",
					to_location_id: null,
					description: "Bouldering",
					datetime: "2026-10-10 15:00",
					amount: -20,
					category_id: IDS.categories.dining,
					treatment_choice: { kind: "category" },
					monthly_budget_choice: { kind: "category" },
					revision: 1,
				},
			],
		}),
	)
	await page.goto("/records?record=r-climb")
	const record = recordPreview(page)
	const location = await fact(record, "Location")
	// Place and Area, with the City and Country beneath.
	await expect(location).toHaveText("Camp5, Paradigm MallJohor Bahru, Malaysia")
	await expect(location.getByRole("link")).toHaveCount(0)
	await expect(location.getByRole("button")).toHaveCount(0)
	const description = await fact(record, "Description")
	const [where, notes] = [await location.boundingBox(), await description.boundingBox()]
	if (!where || !notes) throw new Error("Both facts need boxes")
	expect(Math.abs(where.x - notes.x)).toBeLessThan(1)

	await page.goto(`/records?record=${IDS.records.nulls}`)
	await expect(await fact(recordPreview(page), "Location")).toHaveText("-")
})

test("previews: the date fact is labelled Date & time (D-057)", async ({ page }) => {
	await page.goto(`/records?record=${IDS.records.groceries}`)
	const record = recordPreview(page)
	await expect(record.getByRole("term").first()).toHaveText("Date & time")
	await expect(await fact(record, "Date & time")).toContainText("Monday, 5 October 2026")

	await page.goto("/statements?statement=t1-s-groceries")
	const statement = statementPreview(page)
	await expect(statement.getByRole("term").first()).toHaveText("Date & time")
	await expect(await fact(statement, "Date & time")).toContainText("6:26 PM")
})
