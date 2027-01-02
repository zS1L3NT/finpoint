// Categories: the grouped Category lists, the Category editor and creator, and the Category
// trend chart's unavailable months.
import type { Locator, Page } from "@playwright/test"
import { fixture } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import {
	brightnessAt,
	colourDistance,
	commonestColour,
	paintedRegion,
	pickOption,
	select,
} from "../support/record-editing"
import { box, inRow } from "../support/shell"

const longText = "Editor café 日本語 - ".repeat(12).trim()

async function openCategory(page: Page, name: string) {
	await page.goto("/categories")
	await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Category", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

const edit = (page: Page, name: string) =>
	page.getByRole("button", { name: `Edit ${name}`, exact: true })

/** The group a top-level Category heads: its row and its subcategories' rows. */
const group = (page: Page, name: string) =>
	page.getByRole("article").filter({ has: edit(page, name) })

test("Category editor: a Spending Category offers active Monthly Budgets only, and switching it to Income drops the Monthly Budget and lasts after a reload", async ({
	page,
}) => {
	const dialog = await openCategory(page, "Groceries")
	await expect(dialog.getByLabel("Treatment", { exact: true })).toContainText("Spending")
	const budget = dialog.getByLabel("Monthly Budget", { exact: true })
	await expect(budget).toContainText("Daily")
	await budget.click()
	await expect(page.getByRole("option", { name: "Daily", exact: true })).toBeVisible()
	// Travel is archived.
	await expect(page.getByRole("option", { name: "Travel", exact: true })).toHaveCount(0)
	// Escape closes the open list and leaves the editor open.
	await page.keyboard.press("Escape")
	await expect(page.getByRole("option", { name: "Daily", exact: true })).toHaveCount(0)
	await expect(dialog).toBeVisible()

	await select(page, dialog, "Treatment", "Income")
	await expect(budget).toHaveCount(0)
	const name = dialog.getByLabel("Name", { exact: true })
	await name.fill("")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(name).toHaveAttribute("aria-invalid", "true")
	await name.fill("Grocery income")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await edit(page, "Grocery income").click()
	await expect(dialog.getByLabel("Treatment", { exact: true })).toContainText("Income")
	await expect(budget).toHaveCount(0)
})

test("Category creator: needs a name, icon and colour, and keeps them with its Treatment and Monthly Budget after a reload", async ({
	page,
}) => {
	await page.goto("/categories")
	await page.getByRole("button", { name: "Create Category", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Category", exact: true })
	const treatment = dialog.getByLabel("Treatment", { exact: true })
	await expect(treatment).toContainText("Automatic")
	await treatment.click()
	await expect(page.getByRole("option", { name: "Automatic", exact: true })).toBeVisible()
	await expect(
		page.getByRole("option", { name: "No default treatment", exact: true }),
	).toHaveCount(0)
	await page.keyboard.press("Escape")

	await dialog.getByRole("button", { name: "Create Category", exact: true }).click()
	for (const label of ["Name", "Icon", "Colour"])
		await expect(dialog.getByLabel(label, { exact: true })).toHaveAttribute(
			"aria-invalid",
			"true",
		)
	await dialog.getByLabel("Name", { exact: true }).fill(longText)
	await dialog.getByLabel("Icon", { exact: true }).fill("apple")
	await pickOption(page.getByRole("option", { name: "apple", exact: true }))
	await dialog.getByLabel("Colour", { exact: true }).fill("#123456")
	await select(page, dialog, "Treatment", "Spending")
	await select(page, dialog, "Monthly Budget", "Daily")
	// A focused submit button submits from the keyboard.
	await dialog.getByRole("button", { name: "Create Category", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await edit(page, longText).click()
	const editor = page.getByRole("dialog", { name: "Edit Category", exact: true })
	await expect(editor.getByLabel("Name", { exact: true })).toHaveValue(longText)
	await expect(editor.getByLabel("Colour", { exact: true })).toHaveValue("#123456")
	await expect(editor.getByLabel("Treatment", { exact: true })).toContainText("Spending")
	await expect(editor.getByLabel("Monthly Budget", { exact: true })).toContainText("Daily")
})

test("Category editor: a Category its Records still use says why Delete is unavailable", async ({
	page,
}) => {
	const dialog = await openCategory(page, "Groceries")
	await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeDisabled()
	await expect(dialog.getByText(/still use this Category/)).toBeVisible()
})

test("Record editor: a long Monthly Budget name can be picked and cleared, and Income Treatment hides the field until Spending brings it back", async ({
	page,
}) => {
	const name = `Daily 早餐 café ${"long plan ".repeat(7)}`.trim()
	const stores = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			monthly_budgets: (stores.monthly_budgets ?? []).map(row =>
				row.id === "t1-mb-daily" ? { ...row, name } : row,
			),
		}),
	)
	await page.goto("/records?record=t1-r-groceries")
	await page
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const dialog = page.getByRole("dialog", { name: "Edit Record", exact: true })
	const budget = dialog.getByLabel("Monthly Budget", { exact: true })
	await budget.click()
	const option = page.getByRole("option", { name, exact: true })
	await expect(option).toHaveText(name)
	// The long option stays inside the screen.
	const list = await box(page.getByRole("listbox"))
	expect(list.x).toBeGreaterThanOrEqual(0)
	expect(list.x + list.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0)
	await pickOption(option)
	await expect(budget).toContainText(name)
	await select(page, dialog, "Monthly Budget", "Unbudgeted")
	await expect(budget).toContainText("Unbudgeted")
	await select(page, dialog, "Treatment", "Income")
	await expect(budget).toHaveCount(0)
	await select(page, dialog, "Treatment", "Spending")
	await expect(budget).toBeVisible()
	await expect(budget).toContainText("Unbudgeted")
})

test("Category trend: a covered month with no spending reads No spending, and months with no coverage read Unavailable with their reason", async ({
	page,
}) => {
	const stores = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			analytics_months: [
				...(stores.analytics_months ?? []),
				{
					month: "2026-07-01",
					coverage: "complete",
					covered_through: "2026-07-31",
					excluded_from_comparisons: false,
				},
			],
		}),
	)
	await page.goto("/?month=October&year=2026&view=summary")
	const main = page.getByRole("main")
	// July is covered and has no Records, so it is a real zero, not an unknown.
	await expect(main.getByText("No spending", { exact: true }).first()).toBeVisible()
	await expect(main.getByText("Unavailable", { exact: true }).first()).toBeVisible()
	await main.getByText(/^\d+ months? unavailable$/).click()
	await expect(main.getByText("No recorded activity; coverage unknown").first()).toBeVisible()
	// The archived Travel budget has no spending in any covered month.
	await page.goto("/?month=October&year=2026&scope=t1-mb-travel&view=summary")
	await expect(
		main.getByText("No spending in the available months.", { exact: true }),
	).toBeVisible()
})

/**
 * Whether a button paints a plus: inside the box its ink covers, both the middle row and the
 * middle column carry ink across most of the box, the four corners carry none, and the quadrants
 * between the arms carry none either. An svg, a wrapped icon and a literal "+" all qualify; a
 * minus, a ×, an asterisk, a box, a dot or an empty button do not.
 */
async function paintsPlus(page: Page, button: Locator) {
	await button.scrollIntoViewIfNeeded()
	const area = await box(button)
	const rows = await paintedRegion(page, area)
	const background = commonestColour(rows)
	const ink = rows.map(row => row.map(pixel => colourDistance(pixel, background) > 40))
	const ys = ink.flatMap((row, y) => (row.some(Boolean) ? [y] : []))
	const xs = ink[0]?.flatMap((_, x) => (ink.some(row => row[x]) ? [x] : [])) ?? []
	if (!ys.length || !xs.length) return { plus: false, why: "no ink" }
	const [top, bottom, left, right] = [ys[0] ?? 0, ys.at(-1) ?? 0, xs[0] ?? 0, xs.at(-1) ?? 0]
	const [width, height] = [right - left + 1, bottom - top + 1]
	if (width < 6 || height < 6 || width / height > 1.4 || height / width > 1.4)
		return { plus: false, why: `ink box ${width}x${height} is not a square glyph` }
	const middleY = Math.round((top + bottom) / 2)
	const middleX = Math.round((left + right) / 2)
	// Either of the two middle lines may carry the stroke when it is an even number of pixels.
	const across = Math.max(
		...[middleY - 1, middleY, middleY + 1].map(
			y => (ink[y]?.slice(left, right + 1).filter(Boolean).length ?? 0) / width,
		),
	)
	const down = Math.max(
		...[middleX - 1, middleX, middleX + 1].map(
			x => ink.slice(top, bottom + 1).filter(row => row[x]).length / height,
		),
	)
	const corner = Math.max(1, Math.floor(Math.min(width, height) / 4))
	let cornerInk = 0
	for (const [y0, x0] of [
		[top, left],
		[top, right - corner + 1],
		[bottom - corner + 1, left],
		[bottom - corner + 1, right - corner + 1],
	] as const)
		for (let y = y0; y < y0 + corner; y++)
			for (let x = x0; x < x0 + corner; x++) if (ink[y]?.[x]) cornerInk++
	// The arms' thickness, measured a quarter of the way along each: the unbroken run of ink
	// through the middle line, in the column there for the horizontal arm and in the row there
	// for the vertical arm. A glyph with no arm there, such as an asterisk's spokes, has none.
	// Outside a band that thick around each middle line (a pixel wider each side for
	// anti-aliasing), the four quadrants between the arms carry no ink: that rejects a ×, an
	// asterisk's diagonal spokes and a box. Each arm is also a thin stroke, at most two fifths
	// as thick as the glyph is long: an asterisk's spokes merge into a blob at a quarter of the
	// way along, which no plus does.
	const run = (at: (offset: number) => boolean | undefined) => {
		const start = [0, -1, 1].find(offset => at(offset))
		if (start === undefined) return 0
		let [low, high] = [start, start]
		while (at(low - 1)) low--
		while (at(high + 1)) high++
		return high - low + 1
	}
	const quarterX = left + Math.floor(width / 4)
	const quarterY = top + Math.floor(height / 4)
	const horizontal = run(offset => ink[middleY + offset]?.[quarterX])
	const vertical = run(offset => ink[quarterY]?.[middleX + offset])
	const halfBand = Math.ceil(Math.max(horizontal, vertical) / 2) + 1
	let quadrantInk = 0
	for (let y = top; y <= bottom; y++)
		for (let x = left; x <= right; x++)
			if (ink[y]?.[x] && Math.abs(y - middleY) > halfBand && Math.abs(x - middleX) > halfBand)
				quadrantInk++
	return {
		plus:
			across >= 0.7 &&
			down >= 0.7 &&
			cornerInk === 0 &&
			horizontal > 0 &&
			vertical > 0 &&
			horizontal <= 0.4 * height &&
			vertical <= 0.4 * width &&
			quadrantInk === 0,
		why: `across ${across.toFixed(2)}, down ${down.toFixed(2)}, corner ink ${cornerInk}, arms ${horizontal}/${vertical}px, quadrant ink ${quadrantInk}`,
	}
}

/** The text of the first visible copy of `text` on the row `row` starts, or undefined. */
async function onRow(page: Page, row: Locator, text: string) {
	return (await inRow(page.getByRole("main"), row, text))[0]
}

test("Categories: grouped lists with full-width subcategory rows, each row showing its default Monthly Budget and a plain + to add a subcategory, with no Records button or count (D-093)", async ({
	page,
}) => {
	await page.goto("/categories")
	// One list per Treatment, Spending first.
	const headings = page.getByRole("main").getByRole("heading", { level: 3 })
	await expect(headings.first()).toContainText("Spending")
	for (const section of [
		"Spending",
		"Income",
		"Saving / investment",
		"Transfer / excluded",
		"Automatic",
	])
		await expect(headings.filter({ hasText: section })).toHaveCount(1)

	// Each row shows its Category's default Monthly Budget, or Unbudgeted.
	for (const [name, budget] of [
		["Groceries", "Daily"],
		["Dining Out", "Daily"],
		["Housing", "Recurring"],
		["Shopping", "Unbudgeted"],
		["Dessert", "Unbudgeted"],
	] as const)
		expect(await onRow(page, edit(page, name), budget), `${name} shows ${budget}`).toBeTruthy()

	// A top-level row ends in a plain +: a button painting a plus, with no words.
	await page.mouse.move(0, 0)
	for (const name of ["Groceries", "Dining Out", "Income", "Transfer"]) {
		const add = page.getByRole("button", { name: `Add Subcategory to ${name}`, exact: true })
		await expect(add).toBeVisible()
		expect(["", "+"]).toContain((await add.innerText()).trim())
		const glyph = await paintsPlus(page, add)
		expect(glyph.plus, `${name}'s button paints a plus (${glyph.why})`).toBe(true)
	}
	// A subcategory row has no + of its own.
	await expect(
		page.getByRole("button", { name: "Add Subcategory to Dessert", exact: true }),
	).toHaveCount(0)

	// Dessert's row spans the whole list: pressing it paints both of the list's edges level with
	// Dessert, and a click at either edge opens Dessert.
	await edit(page, "Dessert").scrollIntoViewIfNeeded()
	const list = await box(group(page, "Dining Out"))
	const dessert = await box(edit(page, "Dessert"))
	expect(dessert.y).toBeGreaterThan((await box(edit(page, "Dining Out"))).y)
	const y = dessert.y + dessert.height / 2
	const edges = [list.x + 6, list.x + list.width - 6]
	await page.mouse.move(0, 0)
	const before = await Promise.all(edges.map(x => brightnessAt(page, { x, y })))
	await page.mouse.move(list.x + list.width / 2, y)
	await page.mouse.down()
	for (const [index, x] of edges.entries())
		await expect
			.poll(
				() => brightnessAt(page, { x, y }),
				`the pressed row paints the list's edge at ${x}`,
			)
			.not.toBeCloseTo(before[index] ?? 0, 0)
	await page.mouse.up()
	const dialog = page.getByRole("dialog", { name: "Edit Category", exact: true })
	await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Dessert")
	await page.keyboard.press("Escape")
	await expect(dialog).toHaveCount(0)
	for (const side of ["left", "right"] as const) {
		await edit(page, "Dessert").scrollIntoViewIfNeeded()
		const bounds = await box(group(page, "Dining Out"))
		const row = await box(edit(page, "Dessert"))
		const x = side === "left" ? bounds.x + 6 : bounds.x + bounds.width - 6
		await page.mouse.click(x, row.y + row.height / 2)
		await expect(
			dialog.getByLabel("Name", { exact: true }),
			`a click at the ${side} edge`,
		).toHaveValue("Dessert")
		await page.keyboard.press("Escape")
		await expect(dialog).toHaveCount(0)
	}

	// No Category row offers its Records or counts them.
	const lists = page.getByRole("main").getByRole("article")
	await expect(lists.first()).toBeVisible()
	await expect(lists.getByRole("button", { name: /records?/i })).toHaveCount(0)
	await expect(lists.getByRole("link", { name: /records?/i })).toHaveCount(0)
	await expect(lists.getByText(/\d+\s+records?/i)).toHaveCount(0)
})

test("Category editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/category.tsx" },
}, async ({ page }) => {
	await page.goto("/categories")
	const open = edit(page, "Groceries")
	await expect(open).toBeVisible()
	await expectModalMotion(
		page,
		page.getByRole("dialog", { name: "Edit Category", exact: true }),
		{
			open: () => open.click(),
			close: () => page.keyboard.press("Escape"),
		},
	)
})
