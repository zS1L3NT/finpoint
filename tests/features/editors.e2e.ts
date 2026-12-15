import type { Locator, Page } from "@playwright/test"
import { fixture, IDS, type Row } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { record } from "../support/painted"
import {
	brightnessAt,
	chooseCategory,
	computed,
	holdWrites,
	openRecordCreator,
	openRecordEditor,
	pickOption,
	populatedWith,
	releaseWrites,
	storedRows,
} from "../support/record-editing"
import { box } from "../support/shell"

type Box = { x: number; y: number; width: number; height: number }

const longName = "café 日本語 — Long description ".repeat(8).trim()

/** Opens a dialog from a button on a page. */
async function openFrom(page: Page, route: string, trigger: string, title: string) {
	await page.goto(route)
	await page.getByRole("button", { name: trigger, exact: true }).click()
	const dialog = page.getByRole("dialog", { name: title, exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** Clicks a button twice in one task, as a fast double click does before React re-renders. */
const doubleClick = (button: Locator) =>
	button.evaluate(element => {
		;(element as HTMLButtonElement).click()
		;(element as HTMLButtonElement).click()
	})

/** Clicks a button, then twice more 60ms apart, while its dialog is already fading out. */
const clickWhileClosing = (button: Locator) =>
	button.evaluate(async element => {
		for (let i = 0; i < 3; i++) {
			;(element as HTMLButtonElement).click()
			await new Promise(resolve => setTimeout(resolve, 60))
		}
	})

/** Picks a one-day range, 1 October 2026, in the Budget creator's Date range field. */
async function chooseRange(page: Page, dialog: Locator) {
	await dialog.getByLabel("Date range", { exact: true }).click()
	await page.getByRole("button", { name: /October 1(st)?, 2026/ }).click()
	await page.getByRole("button", { name: "Apply", exact: true }).click()
}

/** The toasts on screen. */
const toasts = (page: Page) =>
	page.getByRole("region", { name: /Notifications/ }).getByRole("listitem")

const count = async (page: Page, store: string, field: string, value: string) =>
	(await storedRows(page, store)).filter(row => row[field] === value).length

// ---------------------------------------------------------------------------------------------
// Dialog lifecycle

test("editors: a double submit creates one Pending Statement, Statement rule, Budget and Record", async ({
	page,
}) => {
	const pending = await openFrom(
		page,
		"/statements",
		"Create Pending Statement",
		"Create Pending Statement",
	)
	await pending.getByLabel("Description", { exact: true }).fill("Double submit probe")
	await pending.getByLabel("Amount", { exact: true }).fill("-1.23")
	await doubleClick(pending.getByRole("button", { name: "Create statement", exact: true }))
	await expect(pending).toHaveCount(0)
	await expect.poll(() => count(page, "statements", "description", "Double submit probe")).toBe(1)

	const rule = await openFrom(page, "/statement-rules", "New rule", "New rule")
	await rule.getByLabel("Name", { exact: true }).fill("Double submit rule")
	await rule.getByLabel("Text to look for", { exact: true }).fill("probe")
	await rule.getByLabel("Title", { exact: true }).fill("Probe")
	await rule.getByLabel("Title", { exact: true }).press("Escape")
	await doubleClick(rule.getByRole("button", { name: "Create rule", exact: true }))
	await expect(rule).toHaveCount(0)
	await expect.poll(() => count(page, "statement_rules", "name", "Double submit rule")).toBe(1)

	const budget = await openFrom(page, "/budgets", "New Budget", "Create Budget")
	await budget.getByLabel("Name", { exact: true }).fill("Double submit budget")
	await chooseRange(page, budget)
	await doubleClick(budget.getByRole("button", { name: "Create budget", exact: true }))
	await expect(budget).toHaveCount(0)
	await expect.poll(() => count(page, "budgets", "name", "Double submit budget")).toBe(1)

	const record = await openRecordCreator(page)
	await record.getByLabel("Title", { exact: true }).fill("Double submit record")
	await record.getByLabel("Title", { exact: true }).press("Escape")
	await record.getByLabel("Amount", { exact: true }).fill("-5")
	await record.getByLabel("Time", { exact: true }).fill("12:00")
	await chooseCategory(page, record)
	await doubleClick(record.getByRole("button", { name: "Create Record", exact: true }))
	await expect(record).toHaveCount(0)
	await expect.poll(() => count(page, "records", "title", "Double submit record")).toBe(1)
	await page.waitForTimeout(500)
	expect(await count(page, "records", "title", "Double submit record")).toBe(1)
})

test("editors: a submit while the dialog is closing creates nothing more", async ({ page }) => {
	const budget = await openFrom(page, "/budgets", "New Budget", "Create Budget")
	await budget.getByLabel("Name", { exact: true }).fill("Closing submit budget")
	await chooseRange(page, budget)
	await clickWhileClosing(budget.getByRole("button", { name: "Create budget", exact: true }))
	await expect(budget).toHaveCount(0)

	const record = await openRecordCreator(page)
	await record.getByLabel("Title", { exact: true }).fill("Closing submit record")
	await record.getByLabel("Title", { exact: true }).press("Escape")
	await record.getByLabel("Amount", { exact: true }).fill("-5")
	await record.getByLabel("Time", { exact: true }).fill("12:00")
	await chooseCategory(page, record)
	await clickWhileClosing(record.getByRole("button", { name: "Create Record", exact: true }))
	await expect(record).toHaveCount(0)

	await page.waitForTimeout(500)
	expect(await count(page, "budgets", "name", "Closing submit budget")).toBe(1)
	expect(await count(page, "records", "title", "Closing submit record")).toBe(1)
})

test("Pending Statement creator: reopening it while its save is still held cannot save twice", async ({
	page,
}) => {
	const trigger = page.getByRole("button", { name: "Create Pending Statement", exact: true })
	const dialog = await openFrom(
		page,
		"/statements",
		"Create Pending Statement",
		"Create Pending Statement",
	)
	const fill = async () => {
		await dialog.getByLabel("Description", { exact: true }).fill("Reopen probe")
		await dialog.getByLabel("Amount", { exact: true }).fill("-1.23")
	}
	const create = dialog.getByRole("button", { name: "Create statement", exact: true })
	await fill()
	await holdWrites(page, ["statements"])
	await create.click()
	// The save waits on the held write: dismiss the dialog and open it again.
	await page.keyboard.press("Escape")
	await expect(dialog).toHaveCount(0)
	await trigger.click()
	await expect(dialog).toBeVisible()
	await fill()
	await expect(create).toBeDisabled()
	await releaseWrites(page)
	await expect.poll(() => count(page, "statements", "description", "Reopen probe")).toBe(1)
	await page.waitForTimeout(500)
	expect(await count(page, "statements", "description", "Reopen probe")).toBe(1)
})

test("Category editor: a rejected save releases the lock, so the corrected name saves", async ({
	page,
}) => {
	const dialog = await openFrom(page, "/categories", "Edit Groceries", "Edit Category")
	const name = dialog.getByLabel("Name", { exact: true })
	const save = dialog.getByRole("button", { name: "Save changes", exact: true })
	await name.fill("!!!")
	await save.click()
	await expect(dialog.getByText("The name must contain letters or numbers.")).toBeVisible()
	await expect(save).toBeEnabled()
	await name.fill("Groceries retried")
	await save.click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await expect(
		page.getByRole("button", { name: "Edit Groceries retried", exact: true }),
	).toBeVisible()
})

test("Pending Statement editor: a double delete removes it once and shows no error", async ({
	page,
}) => {
	const free = { ...fixturePending(), id: "free-pending", description: "Free pending" }
	await seed(page, populatedWith({ statements: [free] }))
	await page.goto("/statements?statement=free-pending")
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const dialog = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	await doubleClick(
		dialog.getByRole("button", { name: "Yes, delete Pending Statement", exact: true }),
	)
	await expect(dialog).toHaveCount(0)
	// A second delete would fail and say so in a toast.
	await page.waitForTimeout(1000)
	await expect(toasts(page)).toHaveCount(0)
	expect(await count(page, "statements", "id", "free-pending")).toBe(0)
})

test("editors: a write from another tab does not reset what is typed in an open editor", async ({
	page,
}) => {
	const writeFromAnotherTab = async (description: string) => {
		const other = await page.context().newPage()
		await other.goto("/statements")
		await other.getByRole("button", { name: "Create Pending Statement", exact: true }).click()
		const dialog = other.getByRole("dialog", { name: "Create Pending Statement" })
		await dialog.getByLabel("Description", { exact: true }).fill(description)
		await dialog.getByLabel("Amount", { exact: true }).fill("-2")
		await dialog.getByRole("button", { name: "Create statement", exact: true }).click()
		await expect(dialog).toHaveCount(0)
		await other.close()
		await expect.poll(() => count(page, "statements", "description", description)).toBe(1)
	}

	await page.goto(`/statements?statement=${IDS.statements.pending}`)
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const pending = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await pending.getByLabel("Description", { exact: true }).fill("Typed but unsaved")
	await writeFromAnotherTab("From another tab")
	// Give the live query time to hand the dialog the changed Statements.
	await page.waitForTimeout(1000)
	await expect(pending.getByLabel("Description", { exact: true })).toHaveValue(
		"Typed but unsaved",
	)

	const account = await openFrom(
		page,
		`/accounts/${IDS.accounts.dbs}`,
		"Edit Account",
		"Edit Account",
	)
	await account.getByLabel("Name", { exact: true }).fill("Typed but unsaved")
	const other = await page.context().newPage()
	await other.goto(`/accounts/${IDS.accounts.dbs}`)
	await other.getByRole("button", { name: "Edit Account", exact: true }).click()
	const otherDialog = other.getByRole("dialog", { name: "Edit Account", exact: true })
	await otherDialog.getByLabel("Name", { exact: true }).fill("From another tab")
	await otherDialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(otherDialog).toHaveCount(0)
	await other.close()
	await expect.poll(() => count(page, "accounts", "name", "From another tab")).toBe(1)
	await page.waitForTimeout(1000)
	await expect(account.getByLabel("Name", { exact: true })).toHaveValue("Typed but unsaved")
})

test("Budget detail: a repeated Detach click detaches once, keeps the Record and shows no error", async ({
	page,
}) => {
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	await page.getByRole("checkbox", { name: "Select FairPrice Run", exact: true }).click()
	const detach = page.getByRole("button", { name: "Detach from budget", exact: true })
	await detach.evaluate(element => {
		for (let i = 0; i < 3; i++)
			element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
	})
	await expect(
		page.getByRole("checkbox", { name: "Select FairPrice Run", exact: true }),
	).toHaveCount(0)
	await page.waitForTimeout(1000)
	await expect(toasts(page).filter({ hasText: /unable|error|fail/i })).toHaveCount(0)
	expect(await count(page, "records", "id", IDS.records.groceries)).toBe(1)
})

test("Statement rules page: a double click on Pause pauses the rule and leaves it paused", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith(
			{},
			{
				statement_rules: [
					{
						id: "rule-pause",
						name: "Pause probe",
						enabled: true,
						conditions: {
							mode: "all",
							items: [{ operator: "contains", value: "probe" }],
						},
						actions: { title: { value: "Probe" } },
						created_at: "2026-10-01T00:00:00.000Z",
						updated_at: "2026-10-01T00:00:00.000Z",
					},
				],
			},
		),
	)
	await page.goto("/statement-rules")
	const pause = page
		.getByRole("button", { name: /^Pause/ })
		.filter({ visible: true })
		.first()
	await doubleClick(pause)
	await expect(
		page
			.getByRole("button", { name: /^Resume/ })
			.filter({ visible: true })
			.first(),
	).toBeVisible()
	await page.waitForTimeout(500)
	const [stored] = await storedRows(page, "statement_rules")
	expect(stored?.enabled).toBe(false)
})

// ---------------------------------------------------------------------------------------------
// Popups and long content

test("editor popups: each shows its backdrop and values, has pointer buttons, fits the screen and reopens by keyboard", async ({
	page,
}) => {
	test.setTimeout(120_000)
	const editors = [
		["/accounts", "Rename Everyday Savings", "Edit Account", "Name", "Everyday Savings"],
		["/budgets", "New Budget", "Create Budget", "Name", ""],
		["/categories", "Create Category", "Create Category", "Name", ""],
		["/categories", "Edit Groceries", "Edit Category", "Name", "Groceries"],
		["/?month=October&year=2026", "New", "Create monthly budget", "Name", ""],
		["/?month=October&year=2026", "Edit Daily", "Edit Daily", "Name", "Daily"],
		["/statements", "Create Pending Statement", "Create Pending Statement", "Description", ""],
		["/records", "Create Record", "Create New Record", "Title", ""],
	] as const
	for (const [route, trigger, title, field, value] of editors) {
		await page.goto(route)
		const button = page.getByRole("button", { name: trigger, exact: true })
		await expect(button).toBeVisible()
		const box = await button.boundingBox()
		if (!box) throw new Error(`${title}: the trigger needs a box`)
		const corner = { x: 2, y: 2 }
		const before = await brightnessAt(page, corner)
		await button.click()
		const dialog = page.getByRole("dialog", { name: title, exact: true })
		await expect(dialog.getByLabel(field, { exact: true })).toHaveValue(value)
		await expect
			.poll(() => brightnessAt(page, corner), `${title}: backdrop`)
			.toBeLessThan(before)
		for (const action of await dialog.getByRole("button").all())
			if (await action.isEnabled())
				expect(
					await computed(action, "cursor"),
					`${title}: ${await action.innerText()}`,
				).toBe("pointer")
		const popup = await dialog.boundingBox()
		const viewport = page.viewportSize()
		if (!popup || !viewport) throw new Error(`${title}: the popup needs a box`)
		expect(popup.x, `${title}: fits`).toBeGreaterThanOrEqual(0)
		expect(popup.x + popup.width, `${title}: fits`).toBeLessThanOrEqual(viewport.width)
		expect(popup.y + popup.height, `${title}: fits`).toBeLessThanOrEqual(viewport.height)

		await page.keyboard.press("Escape")
		await expect(dialog).toHaveCount(0)
		await button.focus()
		await page.keyboard.press("Enter")
		await expect(dialog.getByLabel(field, { exact: true })).toHaveValue(value)
		await dialog.getByRole("button", { name: "Close", exact: true }).click()
		await expect(dialog).toHaveCount(0)
	}
})

test("long editor content: Unicode text keeps creators readable, with Cancel and the footer reachable by keyboard", async ({
	page,
}) => {
	const creators = [
		["/budgets", "New Budget", "Create Budget", "Name"],
		["/categories", "Create Category", "Create Category", "Name"],
		["/?month=October&year=2026", "New", "Create monthly budget", "Name"],
		["/statements", "Create Pending Statement", "Create Pending Statement", "Description"],
		["/statement-rules", "New rule", "New rule", "Name"],
	] as const
	for (const [route, trigger, title, field] of creators) {
		const dialog = await openFrom(page, route, trigger, title)
		await dialog.getByLabel(field, { exact: true }).fill(longName)
		await expect(dialog.getByLabel(field, { exact: true })).toHaveValue(longName)
		expect(
			await dialog.evaluate(element => element.scrollWidth - element.clientWidth),
			`${title}: no sideways scroll`,
		).toBeLessThanOrEqual(1)
		const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
		await cancel.scrollIntoViewIfNeeded()
		await expect(cancel).toBeInViewport()
		await cancel.focus()
		await page.keyboard.press("Enter")
		await expect(dialog).toHaveCount(0)
	}
})

test("empty workspace: Category creation stays available and the Record Category list has no options", async ({
	page,
}) => {
	await seed(page, fixture("empty"))
	const dialog = await openRecordCreator(page)
	await dialog.getByLabel("Category", { exact: true }).click()
	await expect(page.getByText("No categories found.", { exact: true })).toBeVisible()
	await expect(page.getByRole("option")).toHaveCount(0)
	await page.keyboard.press("Escape")
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
	await page.goto("/categories")
	await expect(page.getByRole("button", { name: "Create Category", exact: true })).toBeEnabled()
})

// ---------------------------------------------------------------------------------------------
// Fields

test("form fields: suggestions filter as typed, selects, comboboxes and dates commit and clear, and errors read as alerts", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	const title = dialog.getByLabel("Title", { exact: true })
	await title.fill("Fair")
	await expect(page.getByRole("option", { name: "FairPrice Run", exact: true })).toBeVisible()
	await expect(page.getByRole("option", { name: "Kopi Run", exact: true })).toHaveCount(0)
	await page.getByRole("option", { name: "FairPrice Run", exact: true }).click()
	await expect(title).toHaveValue("FairPrice Run")

	await chooseCategory(page, dialog, "Dining Out")
	await expect(dialog.getByLabel("Category", { exact: true })).toHaveValue("Dining Out")
	const clear = dialog.getByRole("button", { name: "Clear Category", exact: true })
	await expect(clear).toBeVisible()
	await clear.click()
	await expect(dialog.getByLabel("Category", { exact: true })).toHaveValue("")

	await dialog.getByLabel("Treatment", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Income", exact: true }))
	await expect(dialog.getByLabel("Treatment", { exact: true })).toHaveText("Income")

	const date = dialog.getByLabel("Date", { exact: true })
	await date.click()
	await page.getByRole("button", { name: /October 3(rd)?, 2026/ }).click()
	await expect(date).toContainText("3 Oct 2026")
	await dialog.getByLabel("Time", { exact: true }).fill("08:15")
	await expect(dialog.getByLabel("Time", { exact: true })).toHaveValue("08:15")

	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog.getByRole("alert").filter({ hasText: /Category/i })).toBeVisible()
})

test("combobox fields: reopening the list while it fades out filters by the new search", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	const category = dialog.getByLabel("Category", { exact: true })
	await category.fill("Gro")
	await expect(page.getByRole("option", { name: "Groceries", exact: true })).toBeVisible()
	// Slow every animation tenfold, so the list is still fading out when typing resumes.
	const session = await page.context().newCDPSession(page)
	await session.send("Animation.enable")
	await session.send("Animation.setPlaybackRate", { playbackRate: 0.1 })
	await category.press("Escape")
	await category.fill("Din")
	await expect(page.getByRole("option", { name: "Dining Out", exact: true })).toBeVisible()
	await expect(page.getByRole("option", { name: "Groceries", exact: true })).toHaveCount(0)
	await session.send("Animation.setPlaybackRate", { playbackRate: 1 })
})

test("select fields: a long list reaches a far option by pointer and by the End key", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	const dialog = await openFrom(
		page,
		"/statements",
		"Create Pending Statement",
		"Create Pending Statement",
	)
	const account = dialog.getByLabel("Account", { exact: true })
	await account.click()
	const options = page.getByRole("option")
	await expect(options.first()).toBeVisible()
	const names = await options.allInnerTexts()
	expect(names.length, "the dense workspace has a long Account list").toBeGreaterThan(20)
	const last = names.at(-1)?.trim() ?? ""
	await page.keyboard.press("End")
	await page.keyboard.press("Enter")
	await expect(account).toContainText(last)

	const first = names[0]?.trim() ?? ""
	await account.click()
	const far = page.getByRole("option", { name: first, exact: true })
	await far.scrollIntoViewIfNeeded()
	await pickOption(far)
	await expect(account).toContainText(first)
})

// ---------------------------------------------------------------------------------------------
// Locations and suggestion lists

/** The populated workspace plus a climb in Johor Bahru and a taxi there from Home. */
function locationWorkspace() {
	const record = (
		id: string,
		title: string,
		from: string,
		to: string | null,
		datetime: string,
	) => ({
		id,
		title,
		people: [],
		location_id: from,
		to_location_id: to,
		description: null,
		datetime,
		amount: -20,
		category_id: IDS.categories.dining,
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	})
	return populatedWith({
		locations: [
			{ id: "l-my", name: "Malaysia", type: "country", parent_id: null },
			{ id: "l-jb", name: "Johor Bahru", type: "city", parent_id: "l-my" },
			{ id: "l-mall", name: "Paradigm Mall", type: "area", parent_id: "l-jb" },
			{ id: "l-camp5", name: "Camp5", type: "place", parent_id: "l-mall" },
			{ id: "l-timah", name: "Bukit Timah", type: "area", parent_id: "t1-l-sg-city" },
			{ id: "l-home", name: "Home", type: "place", parent_id: "l-timah" },
		],
		records: [
			record("r-climb", "Camp5 Climb", "l-camp5", null, "2026-10-10 15:00"),
			record("r-taxi", "Grab to Mall", "l-home", "l-mall", "2026-10-10 14:30"),
		],
	})
}

test("Locations: typing in a Location field shows where each part is stored, level by level", async ({
	page,
}) => {
	await seed(page, locationWorkspace())
	const dialog = await openRecordCreator(page)
	const input = dialog.getByLabel("Location", { exact: true })
	const levels = page.locator('[aria-label="Stored as"]').getByRole("definition")

	await input.focus()
	await expect(page.getByRole("option")).toHaveCount(0)
	await expect(levels).toHaveCount(0)
	// Inner to outer: Place, Area, City, Country. An empty level names itself.
	await input.fill("Phuket, Thailand")
	await expect(levels).toHaveText(["Place", "Area", "PhuketNew", "ThailandNew"])
	await input.fill("Kopitiam, Bukit Timah")
	await expect(levels).toHaveText([
		"KopitiamNew",
		"Bukit Timah",
		"SingaporeDefault",
		"SingaporeDefault",
	])
	await input.fill("A, B, C, D, E")
	await expect(
		page.getByRole("alert").filter({ hasText: "Use at most four parts" }),
	).toBeVisible()
	await expect(levels).toHaveCount(0)
})

test("Location fields: focusing a filled box puts the caret at its end and lists its own Location first, over one row per level (D-073)", async ({
	page,
}) => {
	await seed(page, locationWorkspace())
	const dialog = await openRecordCreator(page)
	const input = dialog.getByLabel("Location", { exact: true })
	await input.fill("Home, Bukit Timah")
	await input.press("Tab")
	await expect(page.getByRole("option")).toHaveCount(0)
	await input.click({ position: { x: 4, y: 4 } })
	await expect
		.poll(() => input.evaluate(element => (element as HTMLInputElement).selectionStart))
		.toBe("Home, Bukit Timah".length)
	await expect(page.getByRole("option").first()).toContainText("Home, Bukit Timah")
	await expect(page.getByRole("option").filter({ hasNotText: "Bukit Timah" })).toHaveCount(0)
	await expect(page.locator('[aria-label="Stored as"]').getByRole("term")).toHaveCount(4)
})

test("Location fields: the input has no description text, only its placeholder (D-074)", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	const input = dialog.getByLabel("Location", { exact: true })
	await expect(input).toHaveAttribute("placeholder", "e.g. Shop, Area, City")
	await expect(input).toHaveAccessibleDescription("")
	// Between the Location label and the Date label sit only the format toggle's two options.
	const text = await dialog.innerText()
	const between = text.slice(text.indexOf("Location"), text.indexOf("\nDate"))
	expect(between.replace(/\s+/g, " ").trim()).toBe("Location One place From to")
})

test("Location fields: a labelled two-option toggle splits the Location into From and To in the Record editor and the rule editor", async ({
	page,
}) => {
	const record = await openRecordEditor(page, IDS.records.groceries)
	const format = record.getByRole("group", { name: "Location format" })
	await expect(format.getByRole("radio")).toHaveCount(2)
	await expect(format.getByRole("radio", { name: "One place" })).toBeChecked()
	await format.getByRole("radio", { name: "From and to" }).click()
	await expect(record.getByLabel("From location", { exact: true })).toBeVisible()
	await expect(record.getByLabel("To location", { exact: true })).toBeVisible()

	const rule = await openFrom(page, "/statement-rules", "New rule", "New rule")
	const ruleFormat = rule.getByRole("group", { name: "Location format" })
	await expect(ruleFormat.getByRole("radio")).toHaveCount(2)
	await expect(ruleFormat.getByRole("radio", { name: "One place" })).toBeChecked()
	await ruleFormat.getByRole("radio", { name: "From and to" }).click()
	await expect(rule.getByLabel("From location", { exact: true })).toBeVisible()
	await expect(rule.getByLabel("To location", { exact: true })).toBeVisible()
})

/** Whether `a` sits wholly left of `b`, on the same line. */
function leftOf(a: Box, b: Box) {
	return a.x + a.width <= b.x + 1 && a.y < b.y + b.height && b.y < a.y + a.height
}

/** Whether two boxes share a centre line. */
function level(a: Box, b: Box) {
	return Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < 6
}

test("Statement rule editor: the Location format toggle sits level with the Location label on a phone and a desktop", async ({
	page,
}) => {
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 })
		const rule = await openFrom(page, "/statement-rules", "New rule", "New rule")
		const toggle = await box(rule.getByRole("group", { name: "Location format" }))
		const label = await box(rule.getByText("Location", { exact: true }))
		expect(level(toggle, label), `${width}px: the toggle's centre line`).toBe(true)
		expect(toggle.x, `${width}px: the toggle sits after its label`).toBeGreaterThan(label.x)
		await page.keyboard.press("Escape")
		await expect(rule).toHaveCount(0)
	}
})

// Both editors place the toggle on the label's line, above the Location input, as the operator
// approved (C-025); "left of the Location input" comes from issue #80 before that design. D-068
// stays broken, to restore, until the operator rules on the placement.
test.fixme("Location fields: a labelled two-option toggle left of the Location input splits it, and the rule editor's compact toggle sits level with its label (D-068)", async ({
	page,
}) => {
	const record = await openRecordEditor(page, IDS.records.groceries)
	const format = record.getByRole("group", { name: "Location format" })
	await expect(format.getByRole("radio")).toHaveCount(2)
	const recordToggle = await format.boundingBox()
	const recordInput = await record.getByLabel("Location", { exact: true }).boundingBox()
	if (!recordToggle || !recordInput) throw new Error("The toggle and its input need boxes")
	expect(leftOf(recordToggle, recordInput)).toBe(true)
	await format.getByRole("radio", { name: "From and to" }).click()
	await expect(record.getByLabel("From location", { exact: true })).toBeVisible()
	await expect(record.getByLabel("To location", { exact: true })).toBeVisible()

	const rule = await openFrom(page, "/statement-rules", "New rule", "New rule")
	const ruleFormat = rule.getByRole("group", { name: "Location format" })
	await expect(ruleFormat.getByRole("radio")).toHaveCount(2)
	const ruleToggle = await ruleFormat.boundingBox()
	const ruleInput = await rule.getByLabel("Location", { exact: true }).boundingBox()
	const ruleLabel = await rule.getByText("Location", { exact: true }).boundingBox()
	if (!ruleToggle || !ruleInput || !ruleLabel)
		throw new Error("The toggle, its input and its label need boxes")
	expect(ruleToggle.height).toBeLessThanOrEqual(recordToggle.height + 1)
	expect(leftOf(ruleToggle, ruleInput)).toBe(true)
	expect(level(ruleToggle, ruleLabel)).toBe(true)
	await ruleFormat.getByRole("radio", { name: "From and to" }).click()
	await expect(rule.getByLabel("From location", { exact: true })).toBeVisible()
	await expect(rule.getByLabel("To location", { exact: true })).toBeVisible()
})

test("suggestion lists: Title and Location offer a new value as Use “…” and People as Add “…”, all flat with no groups (D-078)", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	const list = page.getByRole("listbox")

	await dialog.getByLabel("Title", { exact: true }).fill("Run")
	await expect(page.getByRole("option").last()).toHaveText("Use “Run”")
	await expect(page.getByRole("option", { name: "FairPrice Run", exact: true })).toBeVisible()
	await expect(list.getByRole("group")).toHaveCount(0)
	await dialog.getByLabel("Title", { exact: true }).press("Escape")

	await dialog.getByLabel("Location", { exact: true }).fill("Bed")
	await expect(page.getByRole("option").last()).toHaveText("Use “Bed”")
	await expect(list.getByRole("group")).toHaveCount(0)
	await dialog.getByLabel("Location", { exact: true }).press("Escape")

	await dialog.getByLabel("People", { exact: true }).fill("Ji")
	await expect(page.getByRole("option").last()).toHaveText("Add “Ji”")
	await expect(page.getByRole("option", { name: "Jia Le", exact: true })).toBeVisible()
	await expect(list.getByRole("group")).toHaveCount(0)
})

// ---------------------------------------------------------------------------------------------
// Fixture rows

function fixturePending(): Row {
	return {
		id: IDS.statements.pending,
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-11 20:20",
		description: "Pasar malam snacks",
		amount: -14.5,
		index: 1,
		is_pending: 1,
	}
}

// ---------------------------------------------------------------------------------------------
// Motion

test("Monthly Budget editor: choosing Override one month reveals the Monthly amount through in-between frames and slides the fields below down", {
	tag: "@motion",
}, async ({ page }) => {
	await page.goto("/?month=October&year=2026")
	await page.getByRole("button", { name: "Edit Daily", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Daily", exact: true })
	// The amount section mounts once the amount's source has loaded.
	await expect(dialog.getByText("Amount for October 2026", { exact: true })).toBeVisible()
	const rule = dialog.getByRole("group", { name: "Amount rule", exact: true })
	await rule.getByRole("radio", { name: "Default", exact: true }).check()
	const amount = dialog.getByLabel("Monthly amount", { exact: true })
	await expect(amount).toHaveCount(0)
	// The Archive checkbox sits below the amount, so the reveal pushes it down.
	const archive = dialog.getByRole("checkbox", { name: "Archive monthly budget", exact: true })
	const { targets } = await record(page, [amount, archive], () =>
		rule.getByRole("radio", { name: "Override one month", exact: true }).check(),
	)
	await expect(amount).toBeVisible()
	const revealed = targets[0]?.[0]?.frames ?? []
	const below = targets[1]?.[0]?.frames ?? []
	// The amount rests dimmed while No monthly amount is ticked, so read it against its rest.
	const rest = revealed.at(-1)?.opacity ?? 0
	expect(rest, "the Monthly amount shows").toBeGreaterThan(0.3)
	expect(revealed[0]?.opacity ?? 1, "the Monthly amount starts hidden").toBeLessThan(rest * 0.5)
	expect(
		revealed.filter(frame => frame.opacity > rest * 0.02 && frame.opacity < rest * 0.98).length,
		"the Monthly amount fades in through in-between frames",
	).toBeGreaterThan(1)
	const tops = below.map(frame => Math.round(frame.y))
	expect(tops.at(-1) ?? 0, "the fields below move down").toBeGreaterThan(tops[0] ?? 0)
	expect(new Set(tops).size, `the fields below slide: ${tops.join(", ")}`).toBeGreaterThan(2)
})
