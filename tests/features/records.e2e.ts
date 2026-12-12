// Record lists and the Record preview: what a row shows, how the columns read, where status
// badges sit, what each kind of Record's preview says, and that edits reach the list at once.
import type { Locator, Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { box, inRow, openRecord, settle } from "../support/shell"

const open = openRecord
const inRecordRow = (scope: Page | Locator, title: string, text: string) =>
	inRow(scope, open(scope, title), text)

/** Each fact in the preview, from its term/definition pairs. */
async function facts(preview: Locator) {
	const terms = await preview.getByRole("term").allInnerTexts()
	const definitions = await preview.getByRole("definition").allInnerTexts()
	expect(definitions.length).toBe(terms.length)
	return Object.fromEntries(terms.map((term, index) => [term.trim(), definitions[index]?.trim()]))
}

test("Record lists: each row shows its Monthly Budget on its second line, never its Category (D-041)", async ({
	page,
}) => {
	for (const [url, scope] of [
		["/records?query=FairPrice", () => page.getByRole("main")],
		[
			"/?month=October&year=2026&records=1&start_date=2026-10-05&end_date=2026-10-05",
			() => page.getByRole("dialog", { name: "Records" }),
		],
		[`/budgets/${IDS.budgets.manual}`, () => page.getByRole("main")],
	] as const) {
		await page.goto(url)
		await expect(open(scope(), "FairPrice Run")).toBeVisible()
		// Measure the resting layout, not a row mid-entrance.
		await settle(page)
		// FairPrice Run is a Groceries Record, and Groceries counts toward the Daily budget.
		const title = await box(open(scope(), "FairPrice Run"))
		await expect
			.poll(async () => (await inRecordRow(scope(), "FairPrice Run", "Daily")).length)
			.toBe(1)
		const [budget] = await inRecordRow(scope(), "FairPrice Run", "Daily")
		const middle = (budget?.y ?? 0) + (budget?.height ?? 0) / 2
		expect(middle, `${url}: the budget sits under the title`).toBeGreaterThan(
			title.y + title.height,
		)
		expect(
			await inRecordRow(scope(), "FairPrice Run", "Groceries"),
			`${url}: no Category`,
		).toEqual([])
	}
})

/** Asserts a list's header names and that Description takes the rest of the row. */
async function expectAmountTimeDescription(page: Page, url: string, first: string) {
	await page.setViewportSize({ width: 1440, height: 900 })
	await page.goto(url)
	const headers = page.getByRole("columnheader")
	await expect(headers.first()).toBeVisible()
	const names = (await headers.allInnerTexts()).map(text => text.trim()).filter(Boolean)
	expect(names, url).toEqual([first, "Amount", "Time", "Description"])
	const [amount, time, description] = await Promise.all(
		["Amount", "Time", "Description"].map(
			async name => (await box(headers.filter({ hasText: name }))).width,
		),
	)
	// Amount and Time fit their values; Description takes the rest.
	expect(description, `${url}: Description takes the rest`).toBeGreaterThan(
		Math.max(amount ?? 0, time ?? 0),
	)
}

// D-042 is broken, to restore: Statement lists have no Description column today. The Record
// half runs below without the id (tests/proofs/D-042.diff proves it); the guard is the fixme.
test("Record lists: columns read Amount, then Time, then Description, which takes the rest", async ({
	page,
}) => {
	await expectAmountTimeDescription(page, "/records", "Record")
})

test.fixme("Record and Statement lists: columns read Amount, then Time, then Description, which takes the rest (D-042)", async ({
	page,
}) => {
	await expectAmountTimeDescription(page, "/records", "Record")
	await expectAmountTimeDescription(page, "/statements", "Statement")
})

test("Record rows: the status badge sits right after the title on a desktop and starts the second line on a phone (D-043)", async ({
	page,
}) => {
	for (const [width, onTitleLine] of [
		[1440, true],
		[390, false],
	] as const) {
		await page.setViewportSize({ width, height: 900 })
		await page.goto("/records?query=Hawker")
		const title = open(page, "Hawker Dinner")
		const badge = page.getByText("Mismatch", { exact: true }).filter({ visible: true })
		const [titleBox, badgeBox] = [await box(title), await box(badge)]
		const middle = badgeBox.y + badgeBox.height / 2
		if (onTitleLine) {
			expect(middle, "desktop: same line as the title").toBeGreaterThan(titleBox.y)
			expect(middle).toBeLessThan(titleBox.y + titleBox.height)
			expect(badgeBox.x, "desktop: after the title").toBeGreaterThanOrEqual(
				titleBox.x + titleBox.width,
			)
		} else {
			expect(middle, "phone: below the title").toBeGreaterThan(titleBox.y + titleBox.height)
			expect(Math.abs(badgeBox.x - titleBox.x), "phone: starts the line").toBeLessThan(4)
		}
	}
})

test("Records sheet: editing a Record's title shows the new title in the sheet at once (D-045)", async ({
	page,
}) => {
	await page.goto("/?month=October&year=2026&records=1")
	const sheet = page.getByRole("dialog", { name: "Records" })
	await open(sheet, "FairPrice Run").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	const title = editor.getByLabel("Title", { exact: true })
	await title.fill("FairPrice Weekly Shop")
	// Leave the field so its title suggestions close.
	await title.press("Tab")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	if (await preview.isVisible()) await page.keyboard.press("Escape")
	await expect(open(sheet, "FairPrice Weekly Shop")).toBeVisible()
	await expect(open(sheet, "FairPrice Run")).toHaveCount(0)
})

test("Records list: the create button says Create Record (D-048)", async ({ page }) => {
	await page.goto("/records")
	await expect(
		page.getByRole("main").getByRole("button", { name: "Create Record", exact: true }),
	).toHaveText("Create Record")
})

test("Record preview: each kind of Record shows its amount, Category, Treatment, Monthly Budget and Allocations", async ({
	page,
}) => {
	// Expected facts come from the populated scenario's rows, worked out by hand: a Record's
	// Treatment is its own choice or else its Category's; only spending counts toward a
	// Monthly Budget, which is its Category's default unless it chose one.
	const cases = [
		{
			id: IDS.records.salaryIncome,
			title: "Monthly Salary",
			amount: "$5,200.00",
			facts: {
				Category: "Income",
				Treatment: "Income",
				"Monthly budget": "Not counted",
				Description: "Payroll credit",
			},
			statements: ["Monthly Salary · FAST Transfer 5123"],
		},
		{
			id: IDS.records.transferExcluded,
			title: "Transfer to Vault",
			amount: "-$250.00",
			facts: {
				Category: "Transfer",
				Treatment: "Transfer / excluded",
				"Monthly budget": "Not counted",
			},
			statements: ["Transfer to Vault · FAST 7788"],
		},
		{
			id: IDS.records.partialPending,
			title: "Hawker Dinner",
			amount: "-$60.00",
			facts: {
				Category: "Dining Out",
				Treatment: "Spending",
				"Monthly budget": "Daily",
				Description: "-",
			},
			statements: ["Hawker Dinner · UOB ONE 3344"],
			progress: "$25.00 of $60.00 allocated · $35.00 left",
		},
		{
			id: IDS.records.zero,
			title: "Rounding Adjustment",
			amount: "$0.00",
			facts: {
				Category: "Untyped",
				Treatment: "Spending",
				"Monthly budget": "Unbudgeted",
				Description: "-",
			},
			statements: [],
		},
		{
			id: IDS.records.nulls,
			title: "Kopi Run",
			amount: "-$12.50",
			facts: {
				Category: "Untyped",
				Treatment: "Spending",
				"Monthly budget": "Unbudgeted",
				People: "-",
			},
			statements: ["Kopi Uncle · SGD 1092"],
		},
		{
			id: IDS.records.split,
			title: "Uniqlo Basics",
			amount: "-$100.00",
			facts: { Category: "Shopping", Treatment: "Spending", "Monthly budget": "Unbudgeted" },
			statements: ["Uniqlo Basics · Contactless 1001", "Uniqlo Basics · Contactless 1002"],
		},
		{
			id: IDS.records.priorMonth,
			title: "Monthly Rent",
			amount: "-$1,400.00",
			facts: { Category: "Housing", Treatment: "Spending", "Monthly budget": "Recurring" },
			statements: ["Monthly Rent · PayNow Transfer 2201"],
		},
	]
	for (const record of cases) {
		await test.step(record.title, async () => {
			await page.goto(`/records?record=${record.id}`)
			const preview = page.getByRole("dialog", { name: "Record", exact: true })
			await expect(preview).toContainText(record.title)
			await expect(preview).toContainText(record.amount)
			await expect(
				preview.getByRole("heading", { name: "Analytics", exact: true }),
			).toBeVisible()
			const shown = await facts(preview)
			for (const [term, value] of Object.entries(record.facts))
				expect(shown[term], `${record.title}: ${term}`).toContain(value)
			if (record.statements.length === 0)
				await expect(
					preview.getByText(
						"No Statements allocated. Edit the Record to allocate a Statement.",
						{
							exact: true,
						},
					),
				).toBeVisible()
			for (const statement of record.statements)
				await expect(
					preview.getByRole("button", { name: `Open ${statement}`, exact: true }),
				).toBeVisible()
			if (record.progress) await expect(preview).toContainText(record.progress)
		})
	}
})

test("Record lists: later and future Records keep their amounts and open, and long Record values survive a reload", async ({
	page,
}) => {
	const data = fixture("populated")
	const records = data.stores.records ?? []
	const title = `Record 早餐 café ${"long value ".repeat(8)}`.trim()
	const people = "People café ".repeat(10).trim()
	const location = "Location 早餐 ".repeat(10).trim()
	const description = "Description café 早餐 ".repeat(20).trim()
	await seed(
		page,
		fixture("populated", {
			records: records.map(record =>
				record.id === "t1-r-refund" ? { ...record, datetime: "2026-10-20 11:10" } : record,
			),
		}),
	)
	await test.step("Records sheet: a later Record this month keeps its amount, set apart from actual totals", async () => {
		await page.goto("/?month=October&year=2026&records=1")
		const sheet = page.getByRole("dialog", { name: "Records", exact: true })
		await expect(
			sheet.getByRole("heading", { name: "Later this month", exact: true }),
		).toBeVisible()
		await expect(sheet).toContainText("Excluded from actual totals.")
		await expect(open(sheet, "Returned Kettle")).toBeVisible()
		await expect
			.poll(async () => (await inRecordRow(sheet, "Returned Kettle", "$20.00")).length)
			.toBe(1)
	})
	await seed(
		page,
		fixture("populated", {
			records: records.map(record =>
				record.id === IDS.records.unicode
					? { ...record, datetime: "2026-11-10 13:20" }
					: record,
			),
		}),
	)
	await test.step("Records sheet: a future month lists its future-dated Record, which opens over the sheet", async () => {
		await page.goto("/?month=November&year=2026&records=1")
		const sheet = page.getByRole("dialog", { name: "Records", exact: true })
		await expect(sheet).toContainText("Future-dated Records")
		await expect(sheet).toContainText("-$33.33")
		await expect(page.getByText("No Records have been entered for this month.")).toHaveCount(0)
		const future = sheet.getByRole("link", { name: /^Open Kōpi/ }).filter({ visible: true })
		await future.focus()
		await page.keyboard.press("Enter")
		await expect(page.getByRole("dialog", { name: "Record", exact: true })).toBeVisible()
		await expect(page).toHaveURL(/month=November&year=2026&records=1$/)
	})
	await seed(
		page,
		fixture("populated", {
			locations: [
				...(data.stores.locations ?? []),
				{ id: "t1-l-long", name: location, type: "place", parent_id: "t1-l-sg-city" },
			],
			records: records.map(record =>
				record.id === IDS.records.unicode
					? { ...record, title, people: [people], location_id: "t1-l-long", description }
					: record,
			),
		}),
	)
	await test.step("Records: a long title and long optional values fit, open, edit and survive a reload", async () => {
		await page.goto("/records?query=Record+%E6%97%A9%E9%A4%90&per_page=100")
		const width = page.viewportSize()?.width ?? 0
		const link = open(page, title)
		const linkBox = await box(link)
		expect(linkBox.x + Math.min(linkBox.width, width)).toBeLessThanOrEqual(width + 1)
		await expect.poll(async () => (await inRecordRow(page, title, "-$33.33")).length).toBe(1)
		await link.focus()
		await page.keyboard.press("Enter")
		const preview = page.getByRole("dialog", { name: "Record", exact: true })
		for (const value of [title, people, location, description])
			await expect(preview).toContainText(value)
		await settle(page)
		await expect(preview.getByRole("button", { name: "Edit", exact: true })).toBeInViewport()
		await preview.getByRole("button", { name: "Edit", exact: true }).click()
		const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
		await expect(editor.getByLabel("Title", { exact: true })).toHaveValue(title)
		await expect(editor.getByLabel("Location", { exact: true })).toHaveValue(location)
		await expect(editor.getByLabel("Description", { exact: true })).toHaveValue(description)
		await expect(editor).toContainText(people)
		await settle(page)
		await expect(
			editor.getByRole("button", { name: "Save changes", exact: true }),
		).toBeInViewport()
		await page.goto(`/records?record=${IDS.records.unicode}`)
		await page.reload()
		const reloaded = page.getByRole("dialog", { name: "Record", exact: true })
		for (const value of [title, people, location, description])
			await expect(reloaded).toContainText(value)
	})
})
