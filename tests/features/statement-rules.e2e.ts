// Statement Rules: the rules page (order, search, pause and delete), the rule editor (validation,
// preview, actions and suggestions) and how rule cards enter.
import type { Locator, Page } from "@playwright/test"
import { fixture } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { expectVisibleRowCascade } from "../support/motion"
import { asRowSamples, expectPaintedStill, paintedRows } from "../support/painted"
import { pickOption, select } from "../support/record-editing"

/** The populated scenario's rules, by name. */
const RULES = ["Archived travel", "Grab rides", "Groceries", "Raffles coffee", "Starbucks coffee"]

const rules = (page: Page) =>
	page.getByRole("region", { name: "Your Statement Rules", exact: true })
const card = (page: Page, name: string) =>
	rules(page)
		.getByRole("article")
		.filter({ has: page.getByRole("button", { name: `Edit ${name}`, exact: true }) })

async function openNewRule(page: Page) {
	await page.goto("/statement-rules")
	await page.getByRole("button", { name: "Create Statement Rule", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Statement Rule", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

/** The operator select of the condition on `row` (0 for the first). */
const operator = (dialog: Locator, row = 0) =>
	dialog
		.getByRole("combobox")
		.filter({ hasText: /^(contains|is exactly|matches regex)$/ })
		.nth(row)

test("Statement Rules page: no rules shows an empty state that opens the rule editor", async ({
	page,
}) => {
	await seed(page, fixture("empty"))
	await page.goto("/statement-rules")
	await expect(page.getByText("No Statement Rules yet", { exact: true })).toBeVisible()
	// The header and the empty state each carry Create Statement Rule; the empty state's comes last.
	await page.getByRole("button", { name: "Create Statement Rule", exact: true }).last().click()
	await expect(
		page.getByRole("dialog", { name: "Create Statement Rule", exact: true }),
	).toBeVisible()
})

test("Statement Rules page: rules list in name order with their conditions, actions and match counts, and paused rules count nothing", async ({
	page,
}) => {
	await page.goto("/statement-rules")
	const cards = rules(page).getByRole("article")
	await expect(cards).toHaveCount(5)
	for (const [index, name] of RULES.entries())
		await expect(
			cards.nth(index).getByRole("button", { name: `Edit ${name}`, exact: true }),
		).toBeVisible()

	// Starbucks coffee: contains "starbucks", which only STARBUCKS 4455 matches.
	const starbucks = card(page, "Starbucks coffee")
	await expect(starbucks.getByText("contains", { exact: true })).toBeVisible()
	await expect(starbucks.getByText("starbucks", { exact: true })).toBeVisible()
	await expect(starbucks.getByText("1 matching Statement", { exact: true })).toBeVisible()
	await expect(starbucks.getByText("Morning coffee", { exact: true })).toBeVisible()
	await expect(starbucks.getByText("Dining Out", { exact: true })).toBeVisible()
	// Raffles coffee: a regex ending in 4455.
	await expect(
		card(page, "Raffles coffee").getByText("1 matching Statement", { exact: true }),
	).toBeVisible()
	// Groceries: SHENG SIONG 9902 or FairPrice Run, either one.
	const groceries = card(page, "Groceries")
	await expect(groceries.getByText("or", { exact: true })).toBeVisible()
	await expect(groceries.getByText("2 matching Statements", { exact: true })).toBeVisible()

	const grab = card(page, "Grab rides")
	await expect(grab.getByText("Paused", { exact: true })).toBeVisible()
	await expect(grab.getByRole("button", { name: "Resume Grab rides", exact: true })).toBeVisible()
	await expect(grab.getByText(/matching Statement/)).toHaveCount(0)

	const archived = card(page, "Archived travel")
	await expect(archived.getByText("Monthly Budget", { exact: true })).toBeVisible()
	await expect(archived.getByText("Travel", { exact: true })).toBeVisible()
	await expect(archived.getByText("1 matching Statement", { exact: true })).toBeVisible()
})

test("Statement Rules page: the sidebar's Rules link opens it, and pause, resume and delete last after a reload", async ({
	page,
	isMobile,
}) => {
	await page.goto("/records")
	if (isMobile)
		await page.getByRole("button", { name: "Toggle Sidebar", exact: true }).first().click()
	await page
		.getByRole("link", { name: "Statement Rules", exact: true })
		.filter({ visible: true })
		.click()
	await expect(page).toHaveURL(/\/statement-rules$/)
	await expect(
		page.getByRole("heading", { level: 1, name: "Statement Rules", exact: true }),
	).toBeVisible()

	const starbucks = card(page, "Starbucks coffee")
	await page.getByRole("button", { name: "Pause Starbucks coffee", exact: true }).click()
	await expect(starbucks.getByText("Paused", { exact: true })).toBeVisible()
	await page.reload()
	await expect(starbucks.getByText("Paused", { exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Resume Starbucks coffee", exact: true }).click()
	await expect(starbucks.getByText("1 matching Statement", { exact: true })).toBeVisible()
	await page.reload()
	await expect(starbucks.getByText("1 matching Statement", { exact: true })).toBeVisible()

	await page.getByRole("button", { name: "Edit Groceries", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Statement Rule", exact: true })
	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await expect(rules(page).getByRole("article")).toHaveCount(4)
	await expect(page.getByRole("button", { name: "Edit Groceries", exact: true })).toHaveCount(0)
})

test("Statement Rules page: search narrows rules by name, condition text or filled-in value", async ({
	page,
}) => {
	const base = fixture("populated").stores.statement_rules ?? []
	await seed(
		page,
		fixture("populated", {
			statement_rules: [
				...base,
				...base.map(rule => ({
					...rule,
					id: `${rule.id}-copy`,
					name: `${rule.name} copy`,
				})),
			],
		}),
	)
	await page.goto("/statement-rules")
	const cards = rules(page).getByRole("article")
	await expect(cards).toHaveCount(10)
	const search = page.getByRole("searchbox", { name: "Search Statement Rules", exact: true })
	// "fairprice" is a condition of Groceries and its copy only.
	await search.fill("fairprice")
	await expect(cards).toHaveCount(2)
	// "morning coffee" is the Title Starbucks coffee and its copy fill in.
	await search.fill("morning coffee")
	await expect(cards).toHaveCount(2)
	await search.fill("no such rule")
	await expect(
		page.getByText("No Statement Rules match your search.", { exact: true }),
	).toBeVisible()
	await search.fill("")
	await expect(cards).toHaveCount(10)
})

test("Statement Rules page: the search lives in the URL, survives a reload and one Back clears it", async ({
	page,
}) => {
	// The search appears once there are more than five rules.
	const base = fixture("populated").stores.statement_rules ?? []
	await seed(
		page,
		fixture("populated", {
			statement_rules: [...base, { ...base[0], id: "t1-rule-extra", name: "Extra rule" }],
		}),
	)
	await page.goto("/statement-rules")
	const search = page.getByRole("searchbox", { name: "Search Statement Rules", exact: true })
	await search.fill("fairprice")
	await expect(page).toHaveURL(/query=fairprice/)
	await page.reload()
	await expect(search).toHaveValue("fairprice")
	await expect(rules(page).getByRole("article")).toHaveCount(1)
	await page.goBack()
	await expect(page).not.toHaveURL(/query=/)
	await expect(search).toHaveValue("")
	await expect(rules(page).getByRole("article")).toHaveCount(6)
})

test("Statement rule editor: invalid input shows its errors, then a valid rule, a rename and a cancelled edit last after a reload", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	await dialog.getByRole("button", { name: "Create Statement Rule", exact: true }).click()
	await expect(dialog.getByText("Name this Statement Rule.", { exact: true })).toBeVisible()
	await expect(dialog.getByText("Enter text to look for.", { exact: true })).toBeVisible()
	await expect(
		dialog.getByText("Fill in at least one Record field.", { exact: true }),
	).toBeVisible()
	await operator(dialog).click()
	await pickOption(page.getByRole("option", { name: "matches regex", exact: true }))
	const text = dialog.getByLabel("Text to look for", { exact: true })
	await text.fill("(")
	await expect(text).toHaveAttribute("aria-invalid", "true")
	await dialog.getByLabel("Name", { exact: true }).fill("Coffee rule")
	await dialog.getByRole("button", { name: "Create Statement Rule", exact: true }).click()
	await expect(
		dialog.getByText("Enter a valid regular expression.", { exact: true }),
	).toBeVisible()
	await text.fill("starbucks|raffles")
	await dialog.getByLabel("Title", { exact: true }).fill("Coffee")
	// Close the Title suggestions before submitting.
	await page.keyboard.press("Escape")
	await dialog.getByRole("button", { name: "Create Statement Rule", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	const created = card(page, "Coffee rule")
	await expect(created.getByText("starbucks|raffles", { exact: true })).toBeVisible()
	await expect(created.getByText("Coffee", { exact: true })).toBeVisible()

	await page.getByRole("button", { name: "Edit Coffee rule", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Statement Rule", exact: true })
	await editor.getByLabel("Name", { exact: true }).fill("Coffee rules")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await page.reload()
	await expect(page.getByRole("button", { name: "Edit Coffee rules", exact: true })).toBeVisible()

	await page.getByRole("button", { name: "Edit Coffee rules", exact: true }).click()
	await editor.getByLabel("Name", { exact: true }).fill("Discarded name")
	await editor.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await page.reload()
	await expect(page.getByRole("button", { name: "Edit Coffee rules", exact: true })).toBeVisible()
	await expect(
		page.getByRole("button", { name: "Edit Discarded name", exact: true }),
	).toHaveCount(0)
})

test("Statement rule editor: the preview lists matching Statements and combines conditions by all or any", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	await expect(
		dialog.getByText("Enter a condition to preview matching Statements.", {
			exact: true,
		}),
	).toBeVisible()
	const text = dialog.getByLabel("Text to look for", { exact: true })
	// GRAB RIDE 7712 and GRAB RIDE 7713 contain "grab"; the match is marked in each.
	await text.first().fill("grab")
	await expect(
		dialog.getByRole("heading", { name: "2 matching Statements", exact: true }),
	).toBeVisible()
	await expect(dialog.getByRole("mark" as Parameters<Locator["getByRole"]>[0])).toHaveText([
		"GRAB",
		"GRAB",
	])

	await dialog.getByRole("button", { name: "Add condition", exact: true }).click()
	await text.nth(1).fill("7712")
	await expect(
		dialog.getByRole("heading", { name: "1 matching Statement", exact: true }),
	).toBeVisible()
	await expect(dialog.getByText("and", { exact: true })).toBeVisible()
	await dialog.getByRole("radio", { name: "Matches any", exact: true }).click()
	await expect(
		dialog.getByRole("heading", { name: "2 matching Statements", exact: true }),
	).toBeVisible()
	await expect(dialog.getByText("or", { exact: true })).toBeVisible()
	await dialog.getByRole("radio", { name: "Matches all", exact: true }).click()
	await expect(
		dialog.getByRole("heading", { name: "1 matching Statement", exact: true }),
	).toBeVisible()

	await dialog.getByRole("button", { name: "Remove condition", exact: true }).nth(1).click()
	await expect(
		dialog.getByRole("heading", { name: "2 matching Statements", exact: true }),
	).toBeVisible()
	await expect(dialog.getByText("and", { exact: true })).toHaveCount(0)
	await text.first().fill("zzzz")
	await expect(
		dialog.getByText("No Statements match these conditions.", { exact: true }),
	).toBeVisible()
})

test("Statement rule editor: typing more of a condition narrows the preview without preparing the Statements again", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	const text = dialog.getByLabel("Text to look for", { exact: true })
	const matching = (count: string) =>
		expect(dialog.getByRole("heading", { name: count, exact: true })).toBeVisible()
	await text.pressSequentially("s")
	await matching("15 matching Statements")

	await page.evaluate(() => {
		// Dexie answers a repeated read from memory, so count the card numbers masked per Statement.
		const masked = { count: 0 }
		Object.assign(window, { ruleMasked: masked })
		const replace = RegExp.prototype[Symbol.replace] as (...args: unknown[]) => string
		RegExp.prototype[Symbol.replace] = function (this: RegExp, ...args: unknown[]) {
			if (this.source.includes("\\d{4}-\\d{4}")) masked.count++
			return replace.apply(this, args)
		}
	})
	await text.pressSequentially("tarb")
	await matching("1 matching Statement")
	await text.fill("grab")
	await matching("2 matching Statements")
	const masked = () =>
		page.evaluate(
			() => (window as unknown as { ruleMasked: { count: number } }).ruleMasked.count,
		)
	expect(await masked()).toBe(0)
	await text.fill("")
	await text.fill("grab")
	await expect.poll(masked).toBeGreaterThan(0)
})

test("Statement rule editor: typing a name does not look through the Statements again", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	const text = dialog.getByLabel("Text to look for", { exact: true })
	await text.fill("grab")
	await expect(
		dialog.getByRole("heading", { name: "2 matching Statements", exact: true }),
	).toBeVisible()

	await page.evaluate(() => {
		const tests = { count: 0 }
		Object.assign(window, { ruleTests: tests })
		const { test } = RegExp.prototype
		RegExp.prototype.test = function (value) {
			if (this.source.startsWith("grab")) tests.count++
			return test.call(this, value)
		}
	})
	const tested = () =>
		page.evaluate(() => (window as unknown as { ruleTests: { count: number } }).ruleTests.count)
	await dialog.getByLabel("Name", { exact: true }).pressSequentially("Rides")
	await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Rides")
	expect(await tested()).toBe(0)
	await text.fill("grabb")
	await expect.poll(tested).toBeGreaterThan(0)
})

test("Statement rule editor: the preview follows a Statement created in another tab", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	await dialog.getByLabel("Text to look for", { exact: true }).fill("grab")
	await expect(
		dialog.getByRole("heading", { name: "2 matching Statements", exact: true }),
	).toBeVisible()

	const other = await page.context().newPage()
	await other.goto("/statements")
	await other.getByRole("button", { name: "Create Statement", exact: true }).click()
	const creator = other.getByRole("dialog", { name: "Create Statement" })
	await creator.getByLabel("Description", { exact: true }).fill("Grab from another tab")
	await creator.getByLabel("Amount", { exact: true }).fill("-2")
	await creator.getByRole("button", { name: "Create Statement", exact: true }).click()
	await expect(creator).toHaveCount(0)
	await other.close()

	await expect(
		dialog.getByRole("heading", { name: "3 matching Statements", exact: true }),
	).toBeVisible()
	await expect(dialog.getByText("Grab from another tab", { exact: true })).toBeVisible()
})

test("Statement rule editor: Monthly Budget offers Not set and Unbudgeted as different choices and hides archived Monthly Budgets", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	await dialog.getByLabel("Monthly Budget", { exact: true }).click()
	for (const name of ["Not set", "Unbudgeted", "Daily", "Recurring"])
		await expect(page.getByRole("option", { name, exact: true })).toBeVisible()
	// Travel is archived.
	await expect(page.getByRole("option", { name: "Travel", exact: true })).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(page.getByRole("option", { name: "Daily", exact: true })).toHaveCount(0)
	await expect(dialog).toBeVisible()

	await dialog.getByLabel("Name", { exact: true }).fill("Unbudgeted rule")
	await dialog.getByLabel("Text to look for", { exact: true }).fill("grab")
	await dialog.getByLabel("Title", { exact: true }).fill("Grab expense")
	await page.keyboard.press("Escape")
	await select(page, dialog, "Monthly Budget", "Unbudgeted")
	await dialog.getByRole("button", { name: "Create Statement Rule", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	const created = card(page, "Unbudgeted rule")
	await expect(created.getByText("Monthly Budget", { exact: true })).toBeVisible()
	await expect(created.getByText("Unbudgeted", { exact: true })).toBeVisible()
	await expect(created.getByText("Grab expense", { exact: true })).toBeVisible()

	// Not set fills in nothing, so the rule no longer names a Monthly Budget at all.
	await page.getByRole("button", { name: "Edit Unbudgeted rule", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Statement Rule", exact: true })
	await select(page, editor, "Monthly Budget", "Not set")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await page.reload()
	await expect(created.getByText("Grab expense", { exact: true })).toBeVisible()
	await expect(created.getByText("Monthly Budget", { exact: true })).toHaveCount(0)
	await expect(created.getByText("Unbudgeted", { exact: true })).toHaveCount(0)
})

test("Statement rule editor: Title, People and Location suggest values from existing Records", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	for (const [label, typed, option, offer] of [
		["Title", "Hawker", "Hawker Dinner", "Use “Hawker”"],
		["People", "Jia", "Jia Le", "Add “Jia”"],
		["Location", "Tampines", "Tampines Mall", "Use “Tampines”"],
	] as const) {
		const field = dialog.getByLabel(label, { exact: true })
		await field.fill(typed)
		await expect(page.getByRole("option", { name: offer, exact: true })).toBeVisible()
		await pickOption(page.getByRole("option", { name: option, exact: true }))
		// A picked person becomes a chip and leaves the field free for the next one.
		if (label === "People") {
			await expect(dialog.getByText(option, { exact: true })).toBeVisible()
			await expect(field).toHaveValue("")
		} else await expect(field).toHaveValue(option)
	}
})

test("Statement rule editor: the condition box suggests e.g. spotify for plain text and e.g. grab|gojek|tada|ryde for a regex (D-095)", async ({
	page,
}) => {
	const dialog = await openNewRule(page)
	const text = dialog.getByLabel("Text to look for", { exact: true })
	for (const [choice, placeholder] of [
		["contains", "e.g. spotify"],
		["is exactly", "e.g. spotify"],
		["matches regex", "e.g. grab|gojek|tada|ryde"],
		["contains", "e.g. spotify"],
	] as const) {
		if ((await operator(dialog).innerText()).trim() !== choice) {
			await operator(dialog).click()
			await pickOption(page.getByRole("option", { name: choice, exact: true }))
		}
		await expect(operator(dialog)).toHaveText(choice)
		await expect(text).toHaveAttribute("placeholder", placeholder)
	}
	// A second condition starts as contains, with the plain-text example.
	await dialog.getByRole("button", { name: "Add condition", exact: true }).click()
	await expect(text.nth(1)).toHaveAttribute("placeholder", "e.g. spotify")
})

test("Statement rule editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/statement-rule.tsx" },
}, async ({ page }) => {
	await page.goto("/statement-rules")
	const open = page.getByRole("button", { name: "Create Statement Rule", exact: true })
	await expect(open).toBeVisible()
	await expectModalMotion(
		page,
		page.getByRole("dialog", { name: "Create Statement Rule", exact: true }),
		{
			open: () => open.click(),
			close: () => page.keyboard.press("Escape"),
		},
	)
})

test("Statement Rules page: rule cards enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page, isMobile }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/records")
		await expect(
			page.getByRole("heading", { level: 1, name: "Records", exact: true }),
		).toBeVisible()
		if (isMobile)
			await page.getByRole("button", { name: "Toggle Sidebar", exact: true }).first().click()
		const rulesLink = page
			.getByRole("link", { name: "Statement Rules", exact: true })
			.filter({ visible: true })
		const samples = await paintedRows(page, page.getByRole("article"), () => rulesLink.click())
		if (reducedMotion === "reduce") expectPaintedStill(samples, 2)
		else expectVisibleRowCascade(asRowSamples(samples), 2)
	}
})
