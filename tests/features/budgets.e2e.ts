// Budgets: the Budget and Monthly Budget editors, the Budget detail page, its Records sheet
// and its Attach Records sheet. Seeded from the populated scenario at 15 October 2026, noon.
//
// Hand derivations from tests/fixtures/populated.json:
// - October Buffer (t1-b-manual, manual, $500, 1 to 31 October) holds FairPrice Run (5 Oct,
//   -84.20, Groceries) and the Kōpi Gathering (10 Oct, -33.33, Groceries): spent 117.53,
//   23.51% of 500, remaining 382.47. Fifteen of its 31 days have passed, so the pace is
//   117.53 / 15 = 7.8353 a day and the projection 117.53 + 16 × 7.8353 = 242.90.
// - October Daily (t1-b-auto, automatic, $900) holds FairPrice Run, Hawker Dinner (9 Oct, -60)
//   and Pasar Malam (11 Oct, -14.50): spent 158.70, remaining 741.30.
// - October Records not in October Buffer: Monthly Salary, MRT Fare, Cashback, Returned
//   Kettle, StashAway Deposit, Rounding Adjustment, Transfer to Vault, Kopi Run, Hawker Dinner,
//   Pasar Malam and Uniqlo Basics. Outside October: Monthly Rent (1 Sep, -1,400) and August
//   Top-up (15 Aug, -45).
import type { Browser, Locator, Page, Request } from "@playwright/test"
import { fixture, IDS, type Row } from "../fixtures"
import { expect, NOW, seed, test } from "../support/browser"
import { card, distance, paintedAt, readout, sheet, sweep } from "../support/dashboard"
import { setDateOnly } from "../support/date-only"
import { expectModalMotion } from "../support/modal-motion"
import { paintedRows, restsThroughout } from "../support/painted"
import {
	colourDistance,
	expectHeldRead,
	heldReadCount,
	holdReads,
	openRecordEditor,
	paintedRegion,
	populatedWith,
	releaseReads,
	storedRows,
} from "../support/record-editing"
import { box, openRecord, settle } from "../support/shell"

const MANUAL = `/budgets/${IDS.budgets.manual}`
const AUTOMATIC = `/budgets/${IDS.budgets.automatic}`
const KOPI = /^Open Kōpi/

const populated = () => fixture("populated").stores

/** The populated scenario with some rows of a store changed. */
function changed(store: string, change: (row: Row) => Row) {
	return fixture("populated", { [store]: (populated()[store] ?? []).map(change) })
}

/** Opens a dialog from a button on `url` and returns it. */
async function openDialog(page: Page, url: string, trigger: string, title: string) {
	await page.goto(url)
	await page.getByRole("button", { name: trigger, exact: true }).click()
	const dialog = page.getByRole("dialog", { name: title, exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** Picks the one-day range 1 October 2026 in a Date range field. */
async function chooseRange(page: Page, dialog: Locator) {
	await dialog.getByLabel("Date range", { exact: true }).click()
	await page.getByRole("button", { name: /October 1(st)?, 2026/ }).click()
	await page.getByRole("button", { name: "Apply", exact: true }).click()
}

/** The Budget detail's metric tile that starts with `label` and ends with its detail line. */
const metric = (page: Page, label: string, detail: string | RegExp) =>
	card(page.getByRole("main"), label, detail)

/** The open Attach Records sheet. */
const attachSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Attach Records to Budget", exact: true })

/** The All dates toggle: "All dates" on wider screens, "All" on phones. */
const allDates = (scope: Locator) => scope.getByRole("button", { name: /^(All dates|All)$/ })

/** A Record option in the Attach Records sheet. */
const option = (scope: Locator, title: string) =>
	scope.getByRole("checkbox", { name: new RegExp(`^${title}`) })

/** A page in a mouse-only context, so hover styles apply, seeded with `data`. */
async function mousePage(
	browser: Browser,
	width: number,
	height: number,
	data = fixture("populated"),
) {
	const context = await browser.newContext({
		viewport: { width, height },
		colorScheme: "dark",
		hasTouch: false,
		isMobile: false,
	})
	const page = await context.newPage()
	await setDateOnly(page, NOW)
	await seed(page, data)
	return page
}

// ---------------------------------------------------------------------------------------------
// Budget editors

test("Budget creator: rejects a blank name and a missing range, keeps the amount at zero or more, and saves zero over a single day", async ({
	page,
}) => {
	const dialog = await openDialog(page, "/budgets", "Create Budget", "Create Budget")
	const create = dialog.getByRole("button", { name: "Create Budget", exact: true })
	await create.click()
	await expect(
		dialog.getByText("The name field is required.", { exact: true }).first(),
	).toBeVisible()
	await expect(dialog.getByText("Enter a valid start date.", { exact: true })).toBeVisible()
	await expect(dialog.getByLabel("Date range", { exact: true })).toHaveAttribute(
		"aria-invalid",
		"true",
	)
	// A minus sign cannot make the amount negative.
	await dialog.getByLabel("Amount", { exact: true }).fill("-20")
	await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("0")
	await dialog.getByLabel("Name", { exact: true }).fill("  Single Day  ")
	await chooseRange(page, dialog)
	await create.click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	const created = page.getByRole("article").filter({ hasText: "Single Day" })
	await expect(created).toContainText("1 Oct 2026 - 1 Oct 2026")
	await expect(created).toContainText("$0.00 of $0.00")
	// Automatic attach is on by default, so 1 October's Record (Monthly Salary) joined it.
	await created.getByRole("link", { name: "Single Day", exact: true }).click()
	await expect(page.getByRole("heading", { name: "Single Day", exact: true })).toBeVisible()
	await expect(openRecord(page.getByRole("main"), "Monthly Salary")).toBeVisible()
})

test("Budget editor: opens with the Budget's values, rejects a cleared range, and saves its changes", async ({
	page,
}) => {
	const dialog = await openDialog(page, MANUAL, "Edit Budget", "Edit Budget")
	await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("October Buffer")
	await expect(dialog.getByLabel("Amount", { exact: true })).toHaveValue("500")
	await expect(dialog.getByLabel("Date range", { exact: true })).toContainText(/Oct/)
	await dialog.getByLabel("Date range", { exact: true }).click()
	await page.getByRole("button", { name: "Clear", exact: true }).click()
	await expect(dialog.getByLabel("Date range", { exact: true })).toContainText("Any date")
	const save = dialog.getByRole("button", { name: "Save changes", exact: true })
	await save.click()
	await expect(dialog.getByText("Enter a valid start date.", { exact: true })).toBeVisible()
	await chooseRange(page, dialog)
	await dialog.getByLabel("Name", { exact: true }).fill("Buffer Day")
	await dialog.getByLabel("Amount", { exact: true }).fill("0")
	await save.click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await expect(page.getByRole("heading", { name: "Buffer Day", exact: true })).toBeVisible()
	// Spent stays 117.53: the Records stay attached, and a zero amount reads as 0% of $0.00.
	await expect(metric(page, "Spent", /of \$0\.00$/)).toContainText("$117.53")
	await page.getByRole("button", { name: "Edit Budget", exact: true }).click()
	const reopened = page.getByRole("dialog", { name: "Edit Budget", exact: true })
	await expect(reopened.getByLabel("Name", { exact: true })).toHaveValue("Buffer Day")
	await expect(reopened.getByLabel("Amount", { exact: true })).toHaveValue("0")
})

// ---------------------------------------------------------------------------------------------
// Monthly Budget editors

test("Monthly Budget creator: rejects a blank name, and a zero amount and no amount stay distinct", async ({
	page,
}) => {
	const dialog = await openDialog(
		page,
		"/?month=October&year=2026&view=summary",
		"Create Monthly Budget",
		"Create Monthly Budget",
	)
	const create = dialog.getByRole("button", { name: "Create Monthly Budget", exact: true })
	await create.click()
	await expect(
		dialog.getByText("The name field is required.", { exact: true }).first(),
	).toBeVisible()
	await dialog.getByLabel("Name", { exact: true }).fill("Pets")
	await dialog.getByLabel("Monthly amount", { exact: true }).fill("-12")
	await expect(dialog.getByLabel("Monthly amount", { exact: true })).toHaveValue("0")
	await create.click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	const edit = page.getByRole("button", { name: "Edit Pets", exact: true })
	await edit.click()
	const editor = page.getByRole("dialog", { name: "Edit Pets", exact: true })
	await expect(editor.getByLabel("Monthly amount", { exact: true })).toHaveValue("0")
	await expect(
		editor.getByRole("checkbox", { name: "No monthly amount", exact: true }),
	).not.toBeChecked()
	// No amount is a different state from zero: the amount field turns off.
	await editor.getByRole("checkbox", { name: "No monthly amount", exact: true }).check()
	await expect(editor.getByLabel("Monthly amount", { exact: true })).toBeDisabled()
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await page.reload()
	await page.getByRole("button", { name: "Edit Pets", exact: true }).click()
	await expect(
		page
			.getByRole("dialog", { name: "Edit Pets", exact: true })
			.getByRole("checkbox", { name: "No monthly amount", exact: true }),
	).toBeChecked()
})

test("Monthly Budget editor: a zero override for one month persists", async ({ page }) => {
	const dialog = await openDialog(
		page,
		"/?month=October&year=2026&view=summary",
		"Edit Daily",
		"Edit Daily",
	)
	await expect(dialog.getByText("Amount for October 2026", { exact: true })).toBeVisible()
	const rule = dialog.getByRole("group", { name: "Amount rule", exact: true })
	await rule.getByRole("radio", { name: "Override one month", exact: true }).check()
	// Daily has no October amount, so the override starts as No monthly amount.
	await dialog.getByRole("checkbox", { name: "No monthly amount", exact: true }).uncheck()
	await dialog.getByLabel("Monthly amount", { exact: true }).fill("0")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await page.getByRole("button", { name: "Edit Daily", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Daily", exact: true })
	await expect(
		editor
			.getByRole("group", { name: "Amount rule", exact: true })
			.getByRole("radio", { name: "Override one month", exact: true }),
	).toBeChecked()
	await expect(editor.getByLabel("Monthly amount", { exact: true })).toHaveValue("0")
})

test("Monthly Budget editor: preset and custom colours persist, and Default is unavailable with No earlier default", async ({
	page,
}) => {
	const dialog = await openDialog(
		page,
		"/?month=October&year=2026&view=summary",
		"Create Monthly Budget",
		"Create Monthly Budget",
	)
	await dialog.getByLabel("Name", { exact: true }).fill("Teal probe")
	await dialog.getByRole("button", { name: "Teal", exact: true }).click()
	await expect(dialog.getByRole("button", { name: "Teal", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	)
	await dialog.getByRole("button", { name: "Create Monthly Budget", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await page.getByRole("button", { name: "Edit Teal probe", exact: true }).click()
	const teal = page.getByRole("dialog", { name: "Edit Teal probe", exact: true })
	await expect(teal.getByRole("button", { name: "Teal", exact: true })).toHaveAttribute(
		"aria-pressed",
		"true",
	)
	// A new Monthly Budget has no earlier default to fall back on.
	await expect(teal.getByRole("radio", { name: "Default", exact: true })).toBeDisabled()
	await expect(teal).toContainText("No earlier default")
	// A custom colour replaces the preset and persists too.
	await teal.getByLabel("Custom colour", { exact: true }).fill("#123456")
	await expect(teal.getByRole("button", { name: "Teal", exact: true })).toHaveAttribute(
		"aria-pressed",
		"false",
	)
	await teal.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(teal).toHaveCount(0)
	await page.reload()
	await page.getByRole("button", { name: "Edit Teal probe", exact: true }).click()
	const custom = page.getByRole("dialog", { name: "Edit Teal probe", exact: true })
	await expect(custom.getByLabel("Custom colour", { exact: true })).toHaveValue("#123456")
	for (const preset of ["Slate", "Sky", "Teal", "Green", "Amber", "Rose", "Violet", "Pink"])
		await expect(custom.getByRole("button", { name: preset, exact: true })).toHaveAttribute(
			"aria-pressed",
			"false",
		)
})

test("archived Monthly Budgets: archiving refuses while a Category defaults to it, then keeps past Records on it with a disabled option", async ({
	page,
}) => {
	// Groceries defaults to Daily, so Daily cannot be archived yet.
	const blocked = await openDialog(
		page,
		"/?month=October&year=2026&view=summary",
		"Edit Daily",
		"Edit Daily",
	)
	await blocked.getByRole("checkbox", { name: "Archive Monthly Budget", exact: true }).check()
	await blocked.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(
		blocked.getByText(/^This Monthly Budget is still used by .*the Category Groceries/),
	).toBeVisible()

	// With no Category defaulting to Daily, and the Kōpi Gathering assigned to it directly,
	// archiving goes through and the Record keeps its Monthly Budget.
	const stores = populated()
	await seed(
		page,
		fixture("populated", {
			categories: (stores.categories ?? []).map(category =>
				category.default_monthly_budget_id === IDS.monthlyBudgets.daily
					? { ...category, default_monthly_budget_id: null }
					: category,
			),
			records: (stores.records ?? []).map(record =>
				record.id === IDS.records.unicode
					? {
							...record,
							monthly_budget_choice: {
								kind: "explicit",
								id: IDS.monthlyBudgets.daily,
							},
						}
					: record,
			),
		}),
	)
	const dialog = await openDialog(
		page,
		"/?month=October&year=2026&view=summary",
		"Edit Daily",
		"Edit Daily",
	)
	await dialog.getByRole("checkbox", { name: "Archive Monthly Budget", exact: true }).check()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.goto(`/records?record=${IDS.records.unicode}`)
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText(/Monthly Budget\s*Daily/)
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	const choice = editor.getByRole("combobox").filter({ hasText: /^Daily$/ })
	await expect(choice).toBeVisible()
	await choice.click()
	await expect(page.getByRole("option", { name: "Daily", exact: true })).toBeDisabled()
	await page.keyboard.press("Escape")
	await expect(editor).toBeVisible()
	await page.keyboard.press("Escape")
	// The Dashboard's Daily drill still totals the Record: 33.33 spent.
	await page.goto(
		`/?month=October&year=2026&records=1&monthly_budget_id=${IDS.monthlyBudgets.daily}`,
	)
	const records = sheet(page)
	await expect(records.getByRole("link", { name: KOPI }).filter({ visible: true })).toBeVisible()
	await expect(records).toContainText("-$33.33")
})

test("archived Monthly Budgets: a Category default, a rule action and a Records filter that point at one still show its name", async ({
	page,
}) => {
	await seed(
		page,
		changed("categories", category =>
			category.id === IDS.categories.groceries
				? { ...category, default_monthly_budget_id: IDS.monthlyBudgets.travelArchived }
				: category,
		),
	)
	const category = await openDialog(page, "/categories", "Edit Groceries", "Edit Category")
	await expect(category.getByLabel("Monthly Budget", { exact: true })).toContainText("Travel")
	// The "Archived travel" rule's action already names Travel.
	const rule = await openDialog(
		page,
		"/statement-rules",
		"Edit Archived travel",
		"Edit Statement Rule",
	)
	await expect(rule.getByLabel("Monthly Budget", { exact: true })).toContainText("Travel")
	await page.goto(`/records?monthly_budget_id=${IDS.monthlyBudgets.travelArchived}`)
	await expect(page.getByRole("combobox").filter({ hasText: /^Travel$/ })).toBeVisible()
})

// ---------------------------------------------------------------------------------------------
// Attach Records sheet

test("Attach Records sheet: says when nothing matches, attaches the pick, and closes on Escape and reopens", async ({
	page,
}) => {
	await page.goto(MANUAL)
	const trigger = page.getByRole("button", { name: "Attach Records", exact: true })
	await trigger.click()
	const search = attachSheet(page)
	await expect(option(search, "Hawker Dinner")).toBeVisible()
	await search.getByLabel("Search Records").fill("no such record")
	await expect(search.getByText(/^No matching Records\./)).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(search).toHaveCount(0)
	// Reopened, it starts afresh.
	await trigger.click()
	await expect(search.getByLabel("Search Records")).toHaveValue("")
	await option(search, "Kopi Run").click()
	await search.getByRole("button", { name: "Attach 1 Record", exact: true }).click()
	await expect(search).toHaveCount(0)
	const main = page.getByRole("main")
	await expect(openRecord(main, "Kopi Run")).toBeVisible()
	// Spent grows by 12.50 to 130.03.
	await expect(metric(page, "Spent", /of \$500\.00$/)).toContainText("$130.03")
	await page.reload()
	await expect(openRecord(main, "Kopi Run")).toBeVisible()
	// An attached Record is no longer offered.
	await trigger.click()
	await expect(option(search, "Hawker Dinner")).toBeVisible()
	await expect(option(search, "Kopi Run")).toHaveCount(0)
})

test("Attach Records sheet: lists the Budget's period first, and All dates widens it with an active filter's look, not a filled button (D-086)", async ({
	page,
}) => {
	await page.goto(MANUAL)
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	// October's unattached Records, and nothing from September or August.
	await expect(option(search, "Hawker Dinner")).toBeVisible()
	await expect(option(search, "Uniqlo Basics")).toBeVisible()
	await expect(option(search, "Monthly Rent")).toHaveCount(0)
	await expect(option(search, "August Top-up")).toHaveCount(0)
	const toggle = allDates(search)
	await expect(toggle).toHaveAttribute("aria-pressed", "false")

	// The toggle beside the search, idle, and the sheet's filled button, for comparison.
	await expect(async () => {
		const field = await box(search.getByLabel("Search Records"))
		const at = await box(toggle)
		expect(Math.abs(at.y + at.height / 2 - (field.y + field.height / 2))).toBeLessThan(4)
		expect(at.x).toBeGreaterThan(field.x + field.width - 1)
	}, "the toggle sits beside the search").toPass({ timeout: 5000 })
	await settle(page)
	const idle = await paint(page, toggle)

	await toggle.click()
	await expect(toggle).toHaveAttribute("aria-pressed", "true")
	await expect(option(search, "Monthly Rent")).toBeVisible()
	await expect(option(search, "August Top-up")).toBeVisible()
	await option(search, "Hawker Dinner").click()
	const filled = search.getByRole("button", { name: "Attach 1 Record", exact: true })
	await page.mouse.move(2, 2)
	await settle(page)
	const active = await paint(page, toggle)
	const button = await paint(page, filled)

	// Controls: the filled button is far from the sheet's surface, so the measure can see one.
	expect(
		colourDistance(button.fill, button.surface),
		"a filled button stands out",
	).toBeGreaterThan(120)
	// Active, the toggle keeps a light tint of the surface, not a filled button's solid fill...
	expect(
		colourDistance(active.fill, active.surface),
		"the active toggle is tinted, not filled",
	).toBeLessThan(60)
	expect(
		colourDistance(active.fill, button.fill),
		"the active toggle is not the filled button",
	).toBeGreaterThan(80)
	// ...and still looks different from its idle self, as an active filter does.
	expect(
		Math.max(colourDistance(active.fill, idle.fill), colourDistance(active.edge, idle.edge)),
		"pressing it marks it active",
	).toBeGreaterThan(12)

	// Pressing it again returns to the Budget's period.
	await toggle.click()
	await expect(toggle).toHaveAttribute("aria-pressed", "false")
	await expect(option(search, "Monthly Rent")).toHaveCount(0)
	// With nothing in the period matching, the empty list offers all dates too.
	await search.getByLabel("Search Records").fill("Monthly Rent")
	await expect(search.getByText(/^No matching Records\./)).toBeVisible()
	await search.getByRole("button", { name: "Search Records from all dates", exact: true }).click()
	await expect(option(search, "Monthly Rent")).toBeVisible()
	await expect(toggle).toHaveAttribute("aria-pressed", "true")
})

/**
 * The painted look of a button: its fill (inside, off its label), its brightest-contrast edge
 * pixel, and the surface just outside it.
 */
async function paint(page: Page, button: Locator) {
	const at = await box(button)
	const middle = at.y + at.height / 2
	const [row = []] = await paintedRegion(page, { x: at.x - 4, y: middle, width: 12, height: 1 })
	const surface = row[0] ?? [0, 0, 0]
	const fill = await paintedAt(page, { x: at.x + 5, y: at.y + 4 })
	const edge = row
		.slice(3, 7)
		.reduce(
			(best, pixel) =>
				colourDistance(pixel, surface) > colourDistance(best, surface) ? pixel : best,
			surface,
		)
	return { surface, fill, edge }
}

test("Attach Records sheet: picks stay across searches and attach in one batch", async ({
	page,
}) => {
	await page.goto(MANUAL)
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	await expect(search.getByRole("button", { name: "Attach Records", exact: true })).toBeDisabled()
	await search.getByLabel("Search Records").fill("Hawker")
	await option(search, "Hawker Dinner").click()
	await expect(search.getByText("1 selected · -$60.00", { exact: true })).toBeVisible()
	await search.getByLabel("Search Records").fill("Uniqlo")
	await expect(option(search, "Hawker Dinner")).toHaveCount(0)
	await option(search, "Uniqlo Basics").click()
	await expect(search.getByText("2 selected · -$160.00", { exact: true })).toBeVisible()
	// Back to the first search: the first pick is still ticked.
	await search.getByLabel("Search Records").fill("Hawker")
	await expect(option(search, "Hawker Dinner")).toHaveAttribute("aria-checked", "true")
	await search.getByRole("button", { name: "Attach 2 Records", exact: true }).click()
	await expect(search).toHaveCount(0)
	// 117.53 + 60 + 100 = 277.53.
	await expect(metric(page, "Spent", /of \$500\.00$/)).toContainText("$277.53")
	await page.reload()
	const main = page.getByRole("main")
	await expect(openRecord(main, "Hawker Dinner")).toBeVisible()
	await expect(openRecord(main, "Uniqlo Basics")).toBeVisible()
	await expect(card(main, "Attached Records", "Attach Records")).toContainText(
		/Attached Records\s*4/,
	)
})

test("Attach Records sheet: a changed search answers from the loaded Records without reading them again, and another tab's edit still reaches the results", async ({
	page,
}) => {
	await page.goto(MANUAL)
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	await expect(option(search, "Hawker Dinner")).toBeVisible()

	await holdReads(page, "records")
	await expectHeldRead(page)
	const reads = await heldReadCount(page)
	await search.getByLabel("Search Records").fill("kopi")
	await expect(option(search, "Kopi Run")).toBeVisible()
	await expect(option(search, "Hawker Dinner")).toHaveCount(0)
	await search.getByLabel("Search Records").fill("no such record")
	await expect(search.getByText(/^No matching Records\./)).toBeVisible()
	await search.getByLabel("Search Records").fill("kopi")
	await expect(option(search, "Kopi Run")).toBeVisible()
	expect(await heldReadCount(page), "no further read of the Records").toBe(reads)
	await releaseReads(page)

	const other = await page.context().newPage()
	const editor = await openRecordEditor(other, IDS.records.nulls)
	await editor.getByLabel("Title", { exact: true }).fill("Kopi Round")
	await editor.getByLabel("Title", { exact: true }).press("Escape")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await other.close()
	await expect(option(search, "Kopi Round")).toBeVisible()
	await expect(option(search, "Kopi Run")).toHaveCount(0)
})

test("Attach Records sheet: keeps the earlier rows while All dates resolves", async ({ page }) => {
	await page.goto(MANUAL)
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	await expect(option(search, "Hawker Dinner")).toBeVisible()
	await holdReads(page, "records")
	await allDates(search).click()
	await expectHeldRead(page)
	await expect(option(search, "Hawker Dinner")).toBeVisible()
	await expect(option(search, "Monthly Rent")).toHaveCount(0)
	await expect(search.getByText(/^No matching Records\./)).toHaveCount(0)
	await releaseReads(page)
	await expect(option(search, "Monthly Rent")).toBeVisible()
	await expect(option(search, "Hawker Dinner")).toBeVisible()
})

test("Attach Records sheet: Show more adds 40 rows at a time, keeps picks and the keyboard's place, and a new search starts from 40 again", async ({
	page,
}) => {
	const many = Array.from({ length: 100 }, (_, i) => ({
		...(populated().records?.[0] as Row),
		id: `many-${i}`,
		title: `Many ${String(i).padStart(3, "0")}`,
		datetime: `2026-10-01 ${String(23 - Math.floor(i / 60)).padStart(2, "0")}:${String(59 - (i % 60)).padStart(2, "0")}`,
		amount: -1,
	}))
	await seed(page, populatedWith({ records: many }))
	await page.goto(MANUAL)
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	const options = search.getByRole("checkbox")
	await search.getByLabel("Search Records").fill("Many")
	await expect(options).toHaveCount(40)
	await expect(options.first()).toHaveAccessibleName(/^Many 000/)
	await option(search, "Many 039").click()
	await search.getByRole("button", { name: "Show more (60 left)", exact: true }).click()
	await expect(options).toHaveCount(80)
	await expect(option(search, "Many 039")).toHaveAttribute("aria-checked", "true")
	// Tab goes on from the last row shown before to the first one added, and Space ticks it.
	await option(search, "Many 039").focus()
	await page.keyboard.press("Tab")
	await expect(option(search, "Many 040")).toBeFocused()
	await page.keyboard.press("Space")
	await expect(search.getByText("2 selected · -$2.00", { exact: true })).toBeVisible()
	await search.getByRole("button", { name: "Show more (20 left)", exact: true }).click()
	await expect(options).toHaveCount(100)
	await expect(search.getByRole("button", { name: /^Show more/ })).toHaveCount(0)
	await option(search, "Many 099").click()
	await expect(search.getByText("3 selected · -$3.00", { exact: true })).toBeVisible()
	await search.getByLabel("Search Records").fill("Man")
	await expect(options).toHaveCount(40)
	await expect(search.getByText("3 selected · -$3.00", { exact: true })).toBeVisible()
	await expect(option(search, "Many 039")).toHaveAttribute("aria-checked", "true")
})

// ---------------------------------------------------------------------------------------------
// Budget detail

test("Budget detail: Records attach and detach through leading checkboxes and the Selection Bar, and rows have no Detach button (D-087)", async ({
	page,
}) => {
	await page.goto(MANUAL)
	const main = page.getByRole("main")
	await expect(openRecord(main, "FairPrice Run")).toBeVisible()
	// No row carries its own Detach button.
	await expect(main.getByRole("button", { name: /detach/i })).toHaveCount(0)
	await expect(main.getByRole("link", { name: /detach/i })).toHaveCount(0)
	// Each row leads with its own checkbox, to the left of the Record's title.
	for (const title of ["FairPrice Run"]) {
		const tick = main
			.getByRole("checkbox", { name: `Select ${title}`, exact: true })
			.filter({ visible: true })
		await expect(tick).toBeVisible()
		expect((await box(tick)).x).toBeLessThan((await box(openRecord(main, title))).x)
	}
	await expect(
		main.getByRole("checkbox", { name: KOPI_SELECT }).filter({ visible: true }),
	).toBeVisible()
	await expect(
		main
			.getByRole("checkbox", { name: "Select all attached Records", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
	// Ticking one shows the shared Selection Bar with its count and sum, and the bar detaches.
	await main
		.getByRole("checkbox", { name: "Select FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	await expect(page.getByText("1 selected · -$84.20", { exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Detach from Budget", exact: true }).click()
	await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)
	await expect(page.getByText(/^1 selected/)).toHaveCount(0)
	await expect(metric(page, "Spent", /of \$500\.00$/)).toContainText("$33.33")
	// Attaching is the Attach Records sheet's checkboxes, confirmed in one batch.
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	const search = attachSheet(page)
	await option(search, "FairPrice Run").click()
	await search.getByRole("button", { name: "Attach 1 Record", exact: true }).click()
	await expect(openRecord(main, "FairPrice Run")).toBeVisible()
	await expect(metric(page, "Spent", /of \$500\.00$/)).toContainText("$117.53")
})

const KOPI_SELECT = /^Select Kōpi/

test("Budget detail: detaching a Record persists, and the other row stays on screen throughout", async ({
	page,
}) => {
	await page.goto(MANUAL)
	const main = page.getByRole("main")
	const kept = main.getByRole("link", { name: KOPI }).filter({ visible: true })
	await expect(kept).toBeVisible()
	await settle(page)
	// Watch the kept row every frame while the other Record leaves.
	await kept.evaluate(element => {
		const seen: boolean[] = []
		const tick = () => {
			const rect = element.getBoundingClientRect()
			seen.push(element.isConnected && rect.height > 0)
			if (seen.length < 60) requestAnimationFrame(tick)
		}
		requestAnimationFrame(tick)
		Reflect.set(window, "__t17Kept", seen)
	})
	await main
		.getByRole("checkbox", { name: "Select FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	await page.getByRole("button", { name: "Detach from Budget", exact: true }).click()
	await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)
	await expect
		.poll(() => page.evaluate(() => (Reflect.get(window, "__t17Kept") as boolean[]).length))
		.toBe(60)
	expect(
		await page.evaluate(() => (Reflect.get(window, "__t17Kept") as boolean[]).every(Boolean)),
		"the kept row never left",
	).toBe(true)
	await page.reload()
	await expect(kept).toBeVisible()
	await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)
	expect(
		(await storedRows(page, "budget_records")).filter(
			row => row.budget_id === IDS.budgets.manual,
		),
	).toEqual([{ budget_id: IDS.budgets.manual, record_id: IDS.records.unicode }])
})

test("Budget detail: Escape clears the selection, Select all detaches everything at once, and the preview detaches its Record", async ({
	page,
}) => {
	await page.goto(MANUAL)
	const main = page.getByRole("main")
	const all = main
		.getByRole("checkbox", { name: "Select all attached Records", exact: true })
		.filter({ visible: true })
	await all.click()
	await expect(page.getByText("2 selected · -$117.53", { exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(page.getByText(/^2 selected/)).toHaveCount(0)
	await expect(all).not.toBeChecked()

	// A row opens its preview, which detaches that Record.
	await openRecord(main, "FairPrice Run").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await preview.getByRole("button", { name: "Detach from Budget", exact: true }).click()
	await expect(preview).toHaveCount(0)
	await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)
	await page.reload()
	await expect(main.getByRole("link", { name: KOPI }).filter({ visible: true })).toBeVisible()
	await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)

	// Select all on October Daily detaches its three Records in one action.
	await page.goto(AUTOMATIC)
	await main
		.getByRole("checkbox", { name: "Select all attached Records", exact: true })
		.filter({ visible: true })
		.click()
	await expect(page.getByText("3 selected · -$158.70", { exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Detach from Budget", exact: true }).click()
	await expect(
		main.getByText("No Records attached.", { exact: true }).filter({ visible: true }),
	).toBeVisible()
	await page.reload()
	await expect(
		main.getByText("No Records attached.", { exact: true }).filter({ visible: true }),
	).toBeVisible()
	await expect(metric(page, "Spent", /of \$900\.00$/)).toContainText("$0.00")
})

test("Budget detail: manual and automatic Budgets sum their own Records", async ({ page }) => {
	await page.goto(MANUAL)
	const main = page.getByRole("main")
	await expect(main.getByText("Manual Record attachment", { exact: true })).toBeVisible()
	await expect(metric(page, "Spent", "23.51% of $500.00")).toContainText("$117.53")
	await expect(metric(page, "Remaining", /left in window$/)).toContainText("$382.47")
	await expect(card(main, "Attached Records", "Attach Records")).toContainText(
		/Attached Records\s*2/,
	)
	await page.goto(AUTOMATIC)
	await expect(main.getByText("Automatic Record attachment", { exact: true })).toBeVisible()
	// 158.70 / 900 = 17.63%.
	await expect(metric(page, "Spent", "17.63% of $900.00")).toContainText("$158.70")
	await expect(metric(page, "Remaining", /left in window$/)).toContainText("$741.30")
	await expect(card(main, "Attached Records", "Attach Records")).toContainText(
		/Attached Records\s*3/,
	)
	// The Budgets list agrees.
	await page.goto("/budgets")
	await expect(page.getByRole("article").filter({ hasText: "October Buffer" })).toContainText(
		"$117.53 of $500.00",
	)
	await expect(page.getByRole("article").filter({ hasText: "October Daily" })).toContainText(
		"$158.70 of $900.00",
	)
})

test("Budget detail: the usage reading reconciles actual and projected spending, even with a zero plan", async ({
	page,
}) => {
	for (const amount of [500, 0]) {
		await seed(
			page,
			changed("budgets", budget =>
				budget.id === IDS.budgets.manual ? { ...budget, amount } : budget,
			),
		)
		await page.goto(MANUAL)
		const main = page.getByRole("main")
		await expect(metric(page, "Spent", new RegExp(`of \\$${amount}\\.00$`))).toContainText(
			"$117.53",
		)
		const chart = main.getByRole("application", {
			name: "Cumulative Budget spending by day",
			exact: true,
		})
		// Home is 1 October; four steps on is 5 October.
		await sweep(chart, "Home", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight")
		await expect(readout(page, "5 Oct 2026")).toContainText(/Usage\s*\$84\.20/)
		await sweep(chart, "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight")
		await expect(readout(page, "10 Oct 2026")).toContainText(/Usage\s*\$117\.53/)
		await sweep(chart, "End")
		await expect(readout(page, "31 Oct 2026")).toContainText(/Usage \(projection\)\s*\$242\.90/)
		await expect(metric(page, "Projected", /Budget amount$/)).toContainText("$242.90")
		await expect(main).not.toContainText(/NaN|Infinity/)
	}
})

test("Budget charts: spending before and after the window shows as Before and After points, and a click opens the Records sheet (D-038)", async ({
	page,
}) => {
	// A September window holding Monthly Rent (1 Sep, before it) and FairPrice Run (5 Oct,
	// after it): Before reads 1,400.00, and After 1,400.00 + 84.20 = 1,484.20.
	await seed(
		page,
		populatedWith({
			budgets: [
				{
					id: "t17-b-window",
					name: "Mid September",
					amount: 2000,
					start_date: "2026-09-10",
					end_date: "2026-09-20",
					automatic: false,
				},
			],
			budget_records: [
				{ budget_id: "t17-b-window", record_id: IDS.records.priorMonth },
				{ budget_id: "t17-b-window", record_id: IDS.records.groceries },
			],
		}),
	)
	await page.goto("/budgets/t17-b-window")
	const main = page.getByRole("main")
	const chart = main.getByRole("application", {
		name: "Cumulative Budget spending by day",
		exact: true,
	})
	await expect(chart).toBeVisible()
	await sweep(chart, "Home")
	await expect(readout(page, "Before the window")).toContainText(/Usage\s*\$1,400\.00/)
	await sweep(chart, "ArrowRight")
	await expect(readout(page, "10 Sept 2026").or(readout(page, "10 Sep 2026"))).toContainText(
		/Usage\s*\$1,400\.00/,
	)
	await sweep(chart, "End")
	await expect(readout(page, "After the window")).toContainText(/Usage\s*\$1,484\.20/)
	// Control: a Budget with nothing outside its window has no Before or After point.
	await page.goto(MANUAL)
	await sweep(chart, "Home")
	await expect(readout(page, "1 Oct 2026")).toContainText("Usage")
	await expect(readout(page, "Before the window")).toHaveCount(0)
	await sweep(chart, "End")
	await expect(readout(page, "31 Oct 2026")).toContainText("Usage")
	await expect(readout(page, "After the window")).toHaveCount(0)

	// Clicking the Before point opens its Records in the sheet, as the Dashboard's drills do.
	await page.goto("/budgets/t17-b-window")
	await expect(chart).toBeVisible()
	await page.mouse.move(2, 2)
	const area = await box(chart)
	await chart.click({ position: { x: 2, y: area.height / 2 } })
	const records = sheet(page)
	await expect(
		records.getByRole("heading", { name: "Before the window", exact: true }),
	).toBeVisible()
	await expect(records).toContainText("Mid September · 1 Record · $1,400.00")
	await expect(openRecord(records, "Monthly Rent")).toBeVisible()
	await expect(page).toHaveURL(/records=1/)
	await expect(page).toHaveURL(/day=before/)
	await page.goBack()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	// So does a Category in Spending by Category.
	await main.getByRole("link", { name: /^Groceries/ }).click()
	await expect(records.getByRole("heading", { name: "Groceries", exact: true })).toBeVisible()
	await expect(records).toContainText("Mid September · 1 Record · $84.20")
})

test("Budget detail: category and day drills open the Budget's Records in a sheet that Back closes", async ({
	page,
}) => {
	await page.goto(MANUAL)
	const main = page.getByRole("main")
	await card(main, "Spending by Category", "100%")
		.getByRole("link", { name: /^Groceries/ })
		.click()
	await expect(page).toHaveURL(
		new RegExp(`${MANUAL}\\?records=1&category=${IDS.categories.groceries}$`),
	)
	const records = sheet(page)
	await expect(records.getByRole("heading", { name: "Groceries", exact: true })).toBeVisible()
	await expect(records).toContainText("October Buffer · 2 Records · $117.53")
	await expect(openRecord(records, "FairPrice Run")).toBeVisible()
	await expect(records.getByRole("link", { name: KOPI }).filter({ visible: true })).toBeVisible()
	// A Record opens in its preview over the sheet; Escape closes the preview first.
	await openRecord(records, "FairPrice Run").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("FairPrice Run")
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expect(records).toContainText("October Buffer · 2 Records · $117.53")
	await page.goBack()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(page).toHaveURL(new RegExp(`${MANUAL}$`))
	await page.goForward()
	await expect(records).toContainText("October Buffer · 2 Records · $117.53")
	await page.goBack()
	await expect(page.getByRole("dialog")).toHaveCount(0)

	// Enter on 5 October in the chart opens that day's Records; Escape closes it.
	const chart = main.getByRole("application", {
		name: "Cumulative Budget spending by day",
		exact: true,
	})
	await sweep(chart, "Home", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "Enter")
	await expect(page).toHaveURL(/day=2026-10-05/)
	await expect(
		records.getByRole("heading", { name: "Monday, 5 October 2026", exact: true }),
	).toBeVisible()
	await expect(records).toContainText("October Buffer · 1 Record · $84.20")
	await expect(records.getByRole("link", { name: KOPI })).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(page).toHaveURL(new RegExp(`${MANUAL}$`))
	// Reloaded with the drill in the address, the sheet opens straight away.
	await page.goto(`${MANUAL}?records=1&category=${IDS.categories.groceries}`)
	await expect(records).toContainText("October Buffer · 2 Records · $117.53")
})

test("Budget Records sheet: Escape closes a Record preview that focus has not reached yet, and the sheet stays", async ({
	page,
}) => {
	await page.goto(`${MANUAL}?records=1&category=${IDS.categories.groceries}`)
	const records = sheet(page)
	const row = openRecord(records, "FairPrice Run")
	await expect(row).toBeVisible()
	// The preview moves focus into itself on the next animation frame. Holding frames keeps focus
	// on the row, as a busy machine does, so Escape lands before focus moves.
	await page.evaluate(() => {
		const held: FrameRequestCallback[] = []
		const request = window.requestAnimationFrame
		window.requestAnimationFrame = callback => held.push(callback)
		Object.assign(window, {
			releaseFrames: () => {
				window.requestAnimationFrame = request
				for (const callback of held) request(callback)
			},
		})
	})
	await row.focus()
	await page.keyboard.press("Enter")
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("FairPrice Run")
	// The page hides the row from the accessibility tree behind the preview, so ask for focus by name.
	expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
		"Open FairPrice Run",
	)
	await page.keyboard.press("Escape")
	await page.evaluate(() => (window as unknown as { releaseFrames: () => void }).releaseFrames())
	await expect(preview).toHaveCount(0)
	await expect(records).toContainText("October Buffer · 2 Records · $117.53")
})

test("Budgets: a Budget opens from the list without another route request, and its Records sheet opens without waiting for the network (D-088)", async ({
	page,
}) => {
	const detail = (url: string) => new URL(url).pathname === MANUAL
	// Every RSC request for the detail that the list starts, and which of them have finished.
	const prefetches: Request[] = []
	const done = new Set<Request>()
	page.on("request", request => {
		if (detail(request.url()) && request.headers().rsc === "1") prefetches.push(request)
	})
	page.on("requestfinished", request => done.add(request))
	page.on("requestfailed", request => done.add(request))
	await page.goto("/budgets?query=October+Buffer")
	await expect(page.getByRole("link", { name: "October Buffer", exact: true })).toBeVisible()
	// The list prefetches in two steps: the route tree, then the page's data. The barrier is
	// that data request, the one navigation would otherwise make: it has finished, body and all,
	// and succeeded, as has every other prefetch of the detail started by then.
	const data = (request: Request) =>
		request.headers()["next-router-segment-prefetch"] !== "/_tree"
	await expect
		.poll(() => prefetches.filter(request => data(request) && done.has(request)).length, {
			message: "the list prefetches the Budget's data, and it finishes",
			timeout: 15_000,
		})
		.toBeGreaterThan(0)
	await expect
		.poll(() => prefetches.filter(request => !done.has(request)).length, {
			message: "every prefetch of the Budget finishes",
			timeout: 10_000,
		})
		.toBe(0)
	for (const request of prefetches)
		expect((await request.response())?.ok(), "the prefetch succeeded").toBe(true)

	// From here on every request for the detail fails, so it must open from what was prefetched.
	const failed: string[] = []
	await page.route(
		url => detail(url.href),
		route => {
			// Prefetches of links on the detail page may fail; a navigation request may not happen.
			if (!route.request().headers()["next-router-prefetch"])
				failed.push(route.request().url())
			return route.abort()
		},
	)
	await page.getByRole("link", { name: "October Buffer", exact: true }).click()
	await expect(page.getByRole("heading", { name: "October Buffer", exact: true })).toBeVisible()
	await expect(openRecord(page.getByRole("main"), "FairPrice Run")).toBeVisible()
	expect(failed, "no route request after the prefetch").toEqual([])
	await page.unrouteAll()

	// The Records sheet opens without the network: its address change goes through the browser's
	// history and requests nothing, and any request it did make would be held here, slow, so the
	// sheet could not wait for one.
	const heldRequests: string[] = []
	let release: () => void = () => undefined
	const held = new Promise<void>(resolve => {
		release = resolve
	})
	await page.route(
		url => detail(url.href) && url.searchParams.has("records"),
		async route => {
			// The chart's links to this address may be prefetched; only a navigation counts.
			if (!route.request().headers()["next-router-prefetch"])
				heldRequests.push(route.request().url())
			await held
			await new Promise(resolve => setTimeout(resolve, 1000))
			await route.continue().catch(() => undefined)
		},
	)
	// Count rendered frames in the page: the frame the click lands in, and the first frame in
	// which the sheet's title is painted on screen with the Record in it, the first in which the
	// Record's link is painted (opacity through every ancestor above 0), and the one it settles. The entrance slide is
	// the modal motion tests' concern; here reduced motion keeps it from hiding a slow open.
	await page.emulateMedia({ reducedMotion: "reduce" })
	await page.evaluate(() => {
		const state = { frame: 0, clicked: -1, opened: -1, painted: -1, settled: -1 }
		document.addEventListener(
			"click",
			() => {
				if (state.clicked < 0) state.clicked = state.frame
			},
			true,
		)
		/** The opacity a person sees: the element's own times every ancestor's. */
		const opacity = (element: Element) => {
			let value = 1
			for (let node: Element | null = element; node; node = node.parentElement)
				value *= Number(getComputedStyle(node).opacity)
			return value
		}
		const inView = (element: Element) => {
			const rect = element.getBoundingClientRect()
			return (
				rect.width > 0 &&
				rect.height > 0 &&
				rect.right > 0 &&
				rect.bottom > 0 &&
				rect.left < innerWidth &&
				rect.top < innerHeight
			)
		}
		const tick = () => {
			state.frame++
			if (state.clicked >= 0 && state.settled < 0)
				for (const dialog of document.querySelectorAll('[role="dialog"]')) {
					const title = document.getElementById(
						dialog.getAttribute("aria-labelledby") ?? "",
					)
					if (title?.textContent !== "Groceries") continue
					// The Record itself, by its link's name; the copy laid out on screen.
					const record = [
						...dialog.querySelectorAll('[aria-label="Open FairPrice Run"]'),
					].find(element => inView(element))
					if (!record || !inView(dialog) || !inView(title) || !(opacity(title) > 0))
						continue
					if (state.opened < 0) state.opened = state.frame
					const seen = opacity(record)
					if (state.painted < 0 && seen > 0) state.painted = state.frame
					if (seen > 0.99) state.settled = state.frame
				}
			if (state.settled < 0 || state.frame < state.settled + 5) requestAnimationFrame(tick)
		}
		requestAnimationFrame(tick)
		Reflect.set(window, "__t17Open", state)
	})
	const opened = () =>
		page.evaluate(
			() =>
				Reflect.get(window, "__t17Open") as {
					clicked: number
					opened: number
					painted: number
					settled: number
				},
		)
	try {
		await card(page.getByRole("main"), "Spending by Category", "100%")
			.getByRole("link", { name: /^Groceries/ })
			.click()
		await expect
			.poll(async () => (await opened()).settled, {
				message: "the Record ends fully painted",
				timeout: 5000,
			})
			.toBeGreaterThan(-1)
		const { clicked, opened: open, painted } = await opened()
		expect(clicked, "the click landed").toBeGreaterThan(-1)
		// Within 2 frames the sheet is on screen with its title painted and the Record laid out
		// in it. The Record's row then fades in with the list's row entrance, after its stagger
		// delay (under 0.1 s), so it must start painting within 6 frames.
		expect(open - clicked, "the sheet opens within 2 frames of the click").toBeLessThanOrEqual(
			2,
		)
		expect(painted - clicked, "the Record starts painting within 6 frames").toBeLessThanOrEqual(
			6,
		)
		expect(heldRequests, "the address change makes no navigation request").toEqual([])
		await expect(openRecord(sheet(page), "FairPrice Run")).toBeVisible()
	} finally {
		release()
	}
	await expect(page).toHaveURL(/category=t1-cat-groceries/)
	await page.getByRole("button", { name: "Close", exact: true }).click()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await page.getByRole("button", { name: "Back to Budgets", exact: true }).click()
	await expect(page).toHaveURL(/\/budgets\?query=October\+Buffer$/)
})

test("Budget Records sheet: its rows answer the pointer with hover feedback", async ({
	browser,
}) => {
	for (const [width, height] of [
		[1440, 900],
		[390, 844],
	] as const) {
		const page = await mousePage(browser, width, height)
		try {
			await page.goto(`${MANUAL}?records=1&category=${IDS.categories.groceries}`)
			const link = openRecord(sheet(page), "FairPrice Run")
			await expect(link).toBeVisible()
			await settle(page)
			const linkBox = await box(link)
			const point = { x: linkBox.x - 4, y: linkBox.y + linkBox.height / 2 }
			await page.mouse.move(2, 2)
			await settle(page)
			const rest = await paintedAt(page, point)
			await page.mouse.move(point.x, point.y)
			await expect
				.poll(
					async () => distance(await paintedAt(page, point), rest),
					`${width}px: the hovered row changes colour`,
				)
				.toBeGreaterThan(3)
			await page.mouse.move(2, 2)
			await expect
				.poll(async () => distance(await paintedAt(page, point), rest))
				.toBeLessThanOrEqual(1)
		} finally {
			await page.context().close()
		}
	}
})

// ---------------------------------------------------------------------------------------------
// Motion

test("Budget detail: its Records enter as a cascade, and the row left after a detach does not enter again", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1200 })
	await page.goto("/budgets")
	await expect(page.getByRole("link", { name: "October Buffer", exact: true })).toBeVisible()
	await settle(page)
	const recordLinks = page.getByRole("main").getByRole("link", { name: /^Open / })
	const entering = await paintedRows(page, recordLinks, () =>
		page.getByRole("link", { name: "October Buffer", exact: true }).click(),
	)
	// The Records cascade top to bottom.
	const records = entering.filter(sample => sample.text.startsWith("Open "))
	expect(records.map(sample => sample.text.startsWith("Open Kōpi"))).toEqual([true, false])
	expect(records[1]?.text).toBe("Open FairPrice Run")
	// Each enters from nothing and settles fully painted.
	for (const sample of records) {
		expect(sample.frames[0]?.opacity, `${sample.text}: starts hidden`).toBeLessThan(0.95)
		expect(sample.frames.at(-1)?.opacity, `${sample.text}: settles`).toBeGreaterThan(0.99)
	}
	// One after the other: in every frame both are painted, the upper row is at least as far in
	// as the lower one, and in some frame clearly ahead. Compared frame by frame, so a dropped
	// frame under load cannot merge their starts into one.
	const [upper, lower] = records
	const pairs = (upper?.frames ?? []).flatMap(frame => {
		const other = lower?.frames.find(candidate => candidate.time === frame.time)
		return other ? [[frame.opacity, other.opacity] as const] : []
	})
	expect(pairs.length, "frames of both rows").toBeGreaterThan(5)
	for (const [ahead, behind] of pairs)
		expect(ahead + 0.02, "the upper row is never behind").toBeGreaterThanOrEqual(behind)
	expect(
		Math.max(...pairs.map(([ahead, behind]) => ahead - behind)),
		"the upper row enters first",
	).toBeGreaterThan(0.1)

	await settle(page)
	const main = page.getByRole("main")
	await main
		.getByRole("checkbox", { name: "Select FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	const after = await paintedRows(page, recordLinks, async () => {
		await page.getByRole("button", { name: "Detach from Budget", exact: true }).click()
		await expect(openRecord(main, "FairPrice Run")).toHaveCount(0)
	})
	const kept = after.filter(sample => sample.text.startsWith("Open Kōpi"))
	expect(kept.length).toBe(1)
	for (const sample of kept) {
		expect(
			sample.frames.every(frame => frame.opacity > 0.99),
			"the kept row never fades",
		).toBe(true)
		expect(restsThroughout(sample), "the kept row never rises again").toBe(true)
	}
})

test("Budget creator: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/budget.tsx" },
}, async ({ page }) => {
	await page.goto("/budgets")
	const trigger = page.getByRole("button", { name: "Create Budget", exact: true })
	await expect(trigger).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => trigger.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Budget editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/budget.tsx" },
}, async ({ page }) => {
	await page.goto(MANUAL)
	const trigger = page.getByRole("button", { name: "Edit Budget", exact: true })
	await expect(trigger).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => trigger.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Budget Records sheet: opens and closes with motion, by Escape and by its close button, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/sheets/budget-records-sheet.tsx" },
}, async ({ page }) => {
	await page.goto(MANUAL)
	const category = card(page.getByRole("main"), "Spending by Category", "100%").getByRole(
		"link",
		{ name: /^Groceries/ },
	)
	await expect(category).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => category.click(),
		close: () => page.keyboard.press("Escape"),
	})
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => category.click(),
		close: () => page.getByRole("button", { name: "Close", exact: true }).click(),
	})
})

test("Attach Records sheet: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/sheets/search-sheet-shell.tsx" },
}, async ({ page }) => {
	await page.goto(MANUAL)
	const trigger = page.getByRole("button", { name: "Attach Records", exact: true })
	await expect(trigger).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => trigger.click(),
		close: () => page.keyboard.press("Escape"),
	})
})
