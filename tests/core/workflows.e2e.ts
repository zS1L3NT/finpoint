import { readFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import type { StatementRule } from "@/types"
import { IDS, learnedCoffee, statementRules } from "../support/data"
import { pickOption } from "../support/editors"
import { expect, seedWorkspace, test } from "../support/fixtures"
import { statementRow } from "../support/tables"

const GOOGLE_RE = /google|gstatic|googleapis/i

const money = (text: string | null) => Number(text?.match(/-?\$[\d,.]+/)?.[0].replace(/[$,]/g, ""))

/**
 * The open preview's allocation line, as signed numbers. The line reads in words with unsigned
 * amounts ("Nothing allocated yet", "Fully allocated across …", "$A of $B allocated · …"), so the
 * sign comes from the header's amount.
 */
async function previewAllocation(page: Page, name: "Record" | "Statement") {
	const dialog = page.getByRole("dialog", { name, exact: true })
	const line = dialog.getByText(
		/^(Nothing allocated yet|Fully allocated across .+|.+ of .+ allocated · .+)$/,
	)
	// A whole allocation is read out to screen readers only, so the line need not be visible.
	await expect(line).toBeAttached()
	const amount = money(
		await dialog.locator('[data-slot="dialog-description"]').first().textContent(),
	)
	const text = (await line.textContent()) ?? ""
	if (text.startsWith("Nothing")) return { allocated: 0, amount }
	if (text.startsWith("Fully")) return { allocated: amount, amount }
	const [allocated = Number.NaN, total = Number.NaN] = (text.match(/\$[\d,.]+/g) ?? []).map(
		value => Number(value.replace(/[$,]/g, "")),
	)
	// The line's total is the header's amount, unsigned.
	expect(total).toBe(Math.abs(amount))
	return { allocated: Math.sign(amount) * allocated, amount }
}

async function blockGoogle(page: Page): Promise<string[]> {
	const attempted: string[] = []
	await page.route(GOOGLE_RE, async route => {
		attempted.push(route.request().url())
		await route.abort()
	})
	return attempted
}

async function countStore(page: Page, store: string): Promise<number> {
	return page.evaluate(async (name: string) => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open("finpoint")
			open.onsuccess = () => resolve(open.result)
			open.onerror = () => reject(open.error ?? new Error("Unable to open database."))
		})
		try {
			return await new Promise<number>((resolve, reject) => {
				const request = database.transaction(name, "readonly").objectStore(name).count()
				request.onsuccess = () => resolve(request.result)
				request.onerror = () =>
					reject(request.error ?? new Error(`Unable to count ${name}.`))
			})
		} finally {
			database.close()
		}
	}, store)
}

async function findRecordId(page: Page, title: string): Promise<string | null> {
	return page.evaluate(async (want: string) => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open("finpoint")
			open.onsuccess = () => resolve(open.result)
			open.onerror = () => reject(open.error ?? new Error("Unable to open database."))
		})
		try {
			const rows = await new Promise<{ id: string; title: string }[]>((resolve, reject) => {
				const request = database
					.transaction("records", "readonly")
					.objectStore("records")
					.getAll()
				request.onsuccess = () => resolve(request.result as never)
				request.onerror = () =>
					reject(request.error ?? new Error("Unable to read records."))
			})
			return rows.find(row => row.title === want)?.id ?? null
		} finally {
			database.close()
		}
	}, title)
}

async function pickCategory(page: Page, name: string) {
	const input = page.locator("#category_id")
	await expect(input).toBeVisible()
	await input.click()
	await input.fill(name)
	const option = page.getByRole("option", { name: new RegExp(name, "i") }).first()
	try {
		await option.waitFor({ timeout: 5000 })
		await option.click()
	} catch {
		await input.press("Enter")
	}
	// Either path must actually choose the category: the input keeps its name.
	await expect(input).toHaveValue(new RegExp(name, "i"))
}

async function selectAllocatorStatements(page: Page, ids: string[]) {
	await page.goto("/allocator?select=1")
	for (const id of ids) {
		const box = page.getByRole("checkbox", {
			name: `Select statement ${id}`,
			exact: true,
		})
		await expect(box).toBeVisible()
		await box.click()
	}
}

async function expectAllocatorSelection(
	page: Page,
	summary: string | RegExp,
	footer: string | RegExp,
) {
	// SelectionBar summary lives in the complementary aside; the table footer
	// summary lives in main. Asserting both keeps the check finite.
	await expect(page.getByRole("complementary").getByText(summary)).toBeVisible()
	await expect(page.locator("main").getByText(footer)).toBeVisible()
}

async function ensureAllocatorDatetime(dialog: ReturnType<Page["getByRole"]>) {
	// Allocator creation infers the earliest statement datetime, so the time
	// input must already hold a value. If the product ever leaves it empty,
	// stamp today at noon like a user would instead of dropping validation.
	const time = dialog.locator("#datetime-time")
	if (!(await time.inputValue())) await time.fill("12:00")
	await expect(time).not.toHaveValue("")
}

test("allocator: checkboxes pick Statements, a row click always previews, and page, day, Shift and Escape shortcuts work", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	const [first, , third, fourth] = IDS.statements.unallocated
	const box = (id: string) =>
		page.getByRole("checkbox", { name: `Select statement ${id}`, exact: true })
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	const pageBox = page
		.getByRole("checkbox", { name: "Select all statements on this page", exact: true })
		.filter({ visible: true })

	await page.goto("/allocator")
	// Every row has its checkbox from the start: there is no mode to turn on.
	await expect(box(first)).toBeVisible()
	await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveCount(0)
	await expect(pageBox).not.toBeChecked()

	await box(third).click()
	await expect(box(third)).toBeChecked()
	await expect(preview).toHaveCount(0)
	await expectAllocatorSelection(page, /^1 selected · /, /^1 selected\. Showing /)
	await expect(pageBox).toHaveAttribute("data-state", "indeterminate")

	// With a Statement picked, the row and its title still open the preview and keep the pick.
	await statementRow(page, first).click({ position: { x: 120, y: 8 } })
	await expect(preview).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expect(box(third)).toBeChecked()
	await expect(box(first)).not.toBeChecked()
	await expect(
		page.locator(`main a[href="/statements?statement=${first}"]`).filter({ visible: true }),
	).toHaveCount(1)

	// Shift+click picks every row between the last checkbox clicked and this one.
	await box(fourth).click({ modifiers: ["Shift"] })
	const order = await page
		.getByRole("checkbox", { name: /^Select statement / })
		.filter({ visible: true })
		.evaluateAll(boxes => boxes.map(b => b.getAttribute("aria-label")))
	const from = order.indexOf(`Select statement ${third}`)
	const to = order.indexOf(`Select statement ${fourth}`)
	for (const label of order.slice(Math.min(from, to), Math.max(from, to) + 1))
		await expect(
			page.getByRole("checkbox", { name: label as string, exact: true }),
		).toBeChecked()

	// Escape clears the selection once nothing else is open.
	await page.keyboard.press("Escape")
	await expect(page.getByRole("complementary").getByText(/selected · /)).toHaveCount(0)
	await expect(box(third)).not.toBeChecked()

	// The page checkbox picks every row on the page, and a day checkbox picks its day.
	await pageBox.click()
	await expect(pageBox).toBeChecked()
	for (const label of order)
		await expect(
			page.getByRole("checkbox", { name: label as string, exact: true }),
		).toBeChecked()
	await pageBox.click()
	await expect(page.getByRole("complementary").getByText(/selected · /)).toHaveCount(0)
	const day = page
		.getByRole("checkbox", { name: /^Select all statements on (?!this page)/ })
		.filter({ visible: true })
		.first()
	await day.click()
	await expect(day).toBeChecked()
	await expect(page.getByRole("complementary").getByText(/^\d+ selected · /)).toBeVisible()
})

test("allocator: exact Statements allocate to a new Record and persist across reload", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	const google = await blockGoogle(page)
	const beforeRecords = await (async () => {
		await page.goto("/")
		return countStore(page, "records")
	})()
	expect(beforeRecords).toBe(15)

	await selectAllocatorStatements(page, [
		IDS.statements.unallocated[2],
		IDS.statements.unallocated[3],
	])
	await expectAllocatorSelection(
		page,
		"2 selected · -$59.20",
		"2 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	await ensureAllocatorDatetime(dialog)
	await dialog.locator("#title").fill("Workflow exact supper")
	await pickCategory(page, "Groceries")
	await dialog.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toHaveCount(0)
	await expect(page.getByRole("complementary")).toHaveCount(0)

	const id = await findRecordId(page, "Workflow exact supper")
	expect(id).not.toBeNull()
	await page.goto(`/records?record=${id}`)
	const record = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(record).toContainText("Workflow exact supper")
	await expect(record.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
	await expect(record.getByText("SHENG SIONG 9902", { exact: true })).toBeVisible()
	await expect(record.getByText("Mismatch", { exact: true })).toHaveCount(0)

	await page.goto("/statements?statement=t1-s-free-1")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -6.8, amount: -6.8 })
	await page.reload()
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -6.8, amount: -6.8 })
	expect(await countStore(page, "records")).toBe(16)
	expect(google.length).toBe(0)
})

test("Record creator: an insufficient Allocation warns that the Record stays Pending", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
	await expectAllocatorSelection(
		page,
		"1 selected · -$6.80",
		"1 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	await ensureAllocatorDatetime(dialog)
	await dialog.locator("#title").fill("Workflow short supper")
	await pickCategory(page, "Groceries")
	await dialog.locator("#amount").fill("-20")
	const mismatch = dialog.getByRole("status").filter({ hasText: "has a Mismatch" })
	await expect(mismatch).toContainText("Allocated -$6.80")
	await expect(mismatch).toContainText(
		"This Record has a Mismatch until its amount equals its Allocations.",
	)
	// The one-step fix takes the Allocations' total; put the short amount back to stay Pending.
	await mismatch.getByRole("button", { name: "Use total -$6.80" }).click()
	await expect(mismatch).toHaveCount(0)
	await expect(dialog.locator("#amount")).toHaveValue("-6.80")
	await dialog.locator("#amount").fill("-20")
	await expect(mismatch).toBeVisible()
	await dialog.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toHaveCount(0)

	const id = await findRecordId(page, "Workflow short supper")
	expect(id).not.toBeNull()
	await page.goto(`/records?record=${id}`)
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("Mismatch", { exact: true }),
	).toBeVisible()
	expect((await previewAllocation(page, "Record")).allocated).toBe(-6.8)
	await page.reload()
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("Mismatch", { exact: true }),
	).toBeVisible()
})

test("Record creator: an excessive Allocation is blocked with a useful message and no mutation", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)
	const before = await (async () => {
		await page.goto("/")
		return countStore(page, "records")
	})()

	await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
	await expectAllocatorSelection(
		page,
		"1 selected · -$6.80",
		"1 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	await ensureAllocatorDatetime(dialog)
	await dialog.locator("#title").fill("Workflow greedy supper")
	await pickCategory(page, "Groceries")
	await dialog.locator('input[name="statements[0].amount"]').fill("-60")
	await expect(dialog.locator('input[name="statements[0].amount"]')).toHaveValue("-60")
	await dialog.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog.getByText("This amount exceeds what can be allocated.")).toBeVisible({
		timeout: 10_000,
	})
	await expect(dialog).toBeVisible()
	await expect(await findRecordId(page, "Workflow greedy supper")).toBeNull()
	await page.reload()
	expect(await countStore(page, "records")).toBe(before)
})

test("Record creator: rule autofill fills fields, notes the rule and drops the note when edited", async ({
	page,
}) => {
	await seedWorkspace(page, "populated", { statement_rules: statementRules() })
	await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	const title = dialog.getByLabel("Title", { exact: true })
	await expect(title).toHaveValue("Morning coffee")
	await expect(title).toHaveAttribute("aria-describedby", "title-autopopulated")
	await expect(dialog.locator("#title-autopopulated")).toHaveText(
		"Autofilled by the “Starbucks coffee” rule.",
	)
	const category = dialog.getByLabel("Category", { exact: true })
	await expect(category).toHaveValue("Dining Out")
	await expect(category).toHaveAttribute("aria-describedby", "category_id-autopopulated")
	await expect(dialog.locator("#category_id-autopopulated")).toHaveText(
		"Autofilled by the “Starbucks coffee” rule.",
	)
	await expect(dialog.locator("#datetime-autopopulated")).toHaveText(
		"Copied from the statement date.",
	)
	// The bank gave only a date, so the time stays unmarked.
	await expect(dialog.locator("#datetime-time-autopopulated")).toHaveCount(0)

	await title.fill("Morning coffee, edited")
	await title.press("Escape")
	await expect(page.getByRole("listbox")).toHaveCount(0)
	await expect(dialog.locator("#title-autopopulated")).toHaveCount(0)
	await expect(title).not.toHaveAttribute("aria-describedby", /.+/)
	await expect(dialog.locator("#category_id-autopopulated")).toBeVisible()
	await expect(dialog.locator("#datetime-autopopulated")).toHaveText(
		"Copied from the statement date.",
	)

	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	const id = await findRecordId(page, "Morning coffee, edited")
	expect(id).not.toBeNull()
	await page.goto(`/records?record=${id}`)
	const record = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(record).toContainText("Morning coffee, edited")
	await expect(
		record.getByText("Category", { exact: true }).locator("xpath=following-sibling::dd"),
	).toContainText("Dining Out")
})

test("Record creator: rule autofill of Treatment and Monthly Budget follows the analytics rules", async ({
	page,
}) => {
	const starbucks = (actions: StatementRule["actions"]): StatementRule[] => [
		{
			id: "t1-rule-analytics",
			name: "Coffee analytics",
			enabled: true,
			conditions: { mode: "all", items: [{ operator: "contains", value: "starbucks" }] },
			actions,
			created_at: "2026-10-01T00:01:00.000Z",
			updated_at: "2026-10-01T00:01:00.000Z",
		},
	]
	const open = async (rules: StatementRule[]) => {
		await seedWorkspace(page, "populated", { statement_rules: rules })
		await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
		await page.getByRole("button", { name: "Create Record" }).click()
		const dialog = page.getByRole("dialog", { name: "Create New Record" })
		await expect(dialog).toBeVisible()
		return dialog
	}
	const treatment = page.locator("#analytics_treatment")
	const budget = page.locator("#monthly_budget_id")

	await test.step("autofilled Category: brings its default Monthly Budget without a budget note", async () => {
		const dialog = await open(starbucks({ category_id: { value: "t1-cat-dining" } }))
		await expect(dialog.locator("#category_id-autopopulated")).toBeVisible()
		// The trigger shows the Category's default value, with where it comes from under it.
		await expect(budget).toHaveText("Daily")
		await expect(budget.locator('xpath=ancestor::*[@data-slot="field"][1]')).toContainText(
			"Set by Dining Out",
		)
		await expect(dialog.locator("#monthly_budget_id-autopopulated")).toHaveCount(0)
	})

	await test.step("autofilled Income Treatment: keeps an autofilled Monthly Budget out", async () => {
		const dialog = await open(
			starbucks({
				analytics_treatment: { value: "income" },
				monthly_budget_id: { value: "t1-mb-recurring" },
			}),
		)
		await expect(treatment).toContainText("Income")
		await expect(dialog.locator("#analytics_treatment-autopopulated")).toHaveText(
			"Autofilled by the “Coffee analytics” rule.",
		)
		await expect(budget).toHaveCount(0)
		await expect(dialog.locator("#monthly_budget_id-autopopulated")).toHaveCount(0)
	})

	await test.step("autofilled Monthly Budget: stays when the Category changes", async () => {
		const dialog = await open(starbucks({ monthly_budget_id: { value: "t1-mb-recurring" } }))
		await expect(budget).toContainText("Recurring")
		await expect(dialog.locator("#monthly_budget_id-autopopulated")).toHaveText(
			"Autofilled by the “Coffee analytics” rule.",
		)
		await pickCategory(page, "Groceries")
		await expect(budget).toContainText("Recurring")
	})
})

test("Record creator: learned suggestions apply on click and paused or archived rules stay out", async ({
	page,
}) => {
	await seedWorkspace(page, "populated", {
		...learnedCoffee(),
		statement_rules: statementRules(),
	})
	await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	const title = dialog.getByLabel("Title", { exact: true })
	// The rule autofills the title; past Records offer theirs as a chip beside it.
	await expect(title).toHaveValue("Morning coffee")
	const coffee = dialog.getByRole("button", { name: "Coffee with team", exact: true })
	await expect(coffee).toHaveAttribute(
		"title",
		"Learned from 2 past Records like “Coffee with team”",
	)
	const alex = dialog.getByRole("button", { name: "Alex", exact: true })
	await expect(alex).toHaveCount(1)
	await expect(dialog.getByRole("button", { name: "Raffles Place", exact: true })).toHaveCount(1)

	await title.focus()
	await page.keyboard.press("Tab")
	await expect(coffee).toBeFocused()
	await page.keyboard.press("Enter")
	await expect(title).toHaveValue("Coffee with team")
	// A chip that matches the field's value has nothing left to offer.
	await expect(coffee).toHaveCount(0)

	await alex.click()
	await expect(dialog.locator("[data-slot=combobox-chip]")).toHaveText(["Alex"])
	await expect(alex).toHaveCount(0)

	await dialog.getByRole("button", { name: "Close", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	const withSentinel = statementRules()
	withSentinel.push({
		id: "t1-rule-sentinel",
		name: "Sentinel",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "7712" }] },
		actions: { location: { value: { from: "Sentinel Vale", to: null } } },
		created_at: "2026-10-01T00:06:00.000Z",
		updated_at: "2026-10-01T00:06:00.000Z",
	})
	await seedWorkspace(page, "populated", { statement_rules: withSentinel })
	await selectAllocatorStatements(page, [IDS.statements.separatePair[0]])
	await page.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toBeVisible()
	await expect(dialog.getByLabel("Location", { exact: true })).toHaveValue("Sentinel Vale")
	await expect(dialog).not.toContainText("Taxi")
	await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("")
	await dialog.getByRole("button", { name: "Close", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	await selectAllocatorStatements(page, [IDS.statements.unallocated[3]])
	await page.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toBeVisible()
	await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Groceries")
	await expect(dialog.locator("[data-slot=combobox-chip]")).toHaveText(["Sam"])
	const budget = dialog.getByLabel("Monthly budget", { exact: true })
	await expect(budget).toContainText("Recurring")
	await expect(budget).not.toContainText("Travel")
	await dialog.getByRole("button", { name: "Close", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	const withoutGroceries = statementRules().map(rule =>
		rule.id === "t1-rule-groceries" ? { ...rule, enabled: false } : rule,
	)
	await seedWorkspace(page, "populated", { statement_rules: withoutGroceries })
	await selectAllocatorStatements(page, [IDS.statements.unallocated[3]])
	await page.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toBeVisible()
	await expect(dialog.locator("[data-slot=combobox-chip]")).toHaveText(["Sam"])
	const isolatedBudget = dialog.getByLabel("Monthly budget", { exact: true })
	await expect(isolatedBudget).toContainText("Unbudgeted")
	await expect(isolatedBudget).not.toContainText("Travel")
})

test("Record creator: similar Statements each get a Record with the same details", async ({
	page,
}) => {
	await seedWorkspace(page, "populated")
	await selectAllocatorStatements(page, [IDS.statements.separatePair[0]])
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await expect(dialog).toBeVisible()
	await dialog.getByLabel("Also create a Record for 1 similar Statement").check()
	await expect(dialog).toContainText("GRAB RIDE 7713")
	await dialog.getByLabel("Title", { exact: true }).fill("Grab to work")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await pickCategory(page, "Groceries")
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await expect(page.getByText("Created 2 Records.")).toBeVisible()

	const records = await page.evaluate(async () => {
		const request = indexedDB.open("finpoint")
		const db = await new Promise<IDBDatabase>(resolve => {
			request.onsuccess = () => resolve(request.result)
		})
		const read = <T>(store: string) =>
			new Promise<T[]>(resolve => {
				const all = db.transaction(store).objectStore(store).getAll()
				all.onsuccess = () => resolve(all.result as T[])
			})
		const allocations = await read<{ statement_id: string; record_id: string }>("allocations")
		const rows = await read<{ id: string; title: string; amount: number }>("records")
		db.close()
		return ["t1-s-sep-a", "t1-s-sep-b"].map(id => {
			const recordId = allocations.find(a => a.statement_id === id)?.record_id
			return rows.find(r => r.id === recordId)
		})
	})
	expect(records.map(r => [r?.title, r?.amount])).toEqual([
		["Grab to work", -18],
		["Grab to work", -18],
	])
	expect(records[0]?.id).not.toBe(records[1]?.id)
})

test("Statement preview: not, partial and fully allocated states show finite values", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/statements?statement=t1-s-free-2")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: 0, amount: -52.4 })

	await selectAllocatorStatements(page, [IDS.statements.unallocated[2]])
	await expectAllocatorSelection(
		page,
		"1 selected · -$6.80",
		"1 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Create Record" }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record" })
	await ensureAllocatorDatetime(dialog)
	await dialog.locator("#title").fill("Workflow half supper")
	await pickCategory(page, "Groceries")
	await dialog.locator('input[name="statements[0].amount"]').fill("-3")
	await dialog.locator("#amount").fill("-3")
	await dialog.getByRole("button", { name: "Create Record" }).click()
	await expect(dialog).toHaveCount(0)

	await page.goto("/statements?statement=t1-s-free-1")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -3, amount: -6.8 })

	await page.goto("/statements?statement=t1-s-groceries")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -84.2, amount: -84.2 })
})

test("amount display: zero and negative amounts render with correct accounting", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/accounts")
	await expect(page.getByText("One Card")).toBeVisible()
	// The directory shows 30-day In/Out/Net, not the stored balance: One Card
	// inflow is the $20 refund with $131.80 outflow (25 + 60 + 40 + 6.80).
	const oneCard = page.locator("article", {
		has: page.getByRole("heading", { name: "One Card" }),
	})
	await expect(oneCard.getByText("$20.00")).toBeVisible()
	await expect(oneCard.getByText("-$131.80")).toBeVisible()
	await expect(oneCard.getByText("-$111.80")).toBeVisible()
	await expect(oneCard.getByText("5 Statements")).toBeVisible()
	await expect(oneCard.getByRole("link", { name: "1 unallocated" })).toBeVisible()
	// Everyday Savings proves large inflow and multi-statement outflow math.
	const savings = page.locator("article", {
		has: page.getByRole("heading", { name: "Everyday Savings" }),
	})
	await expect(savings.getByText("$5,203.50")).toBeVisible()
	await expect(savings.getByText("-$415.70")).toBeVisible()
	await expect(savings.getByText("$4,787.80")).toBeVisible()
	await expect(savings.getByText("10 Statements")).toBeVisible()

	await page.goto("/records?record=t1-r-zero")
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.locator('[data-slot="dialog-header"]'),
	).toContainText("$0.00")
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("Mismatch", { exact: true }),
	).toBeVisible()

	await page.goto("/statements?statement=t1-s-groceries")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -84.2, amount: -84.2 })
})

test("Record search sheet: selected Statements allocate to a Pending Record", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await selectAllocatorStatements(page, [IDS.statements.unallocated[3]])
	await expectAllocatorSelection(
		page,
		"1 selected · -$52.40",
		"1 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Allocate to record" }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate to incomplete Record" })
	await expect(sheet).toBeVisible()
	await expect(sheet.getByText(/Allocating/)).toBeVisible()
	await sheet.getByLabel("Search records").fill("StashAway")
	await sheet.getByRole("button", { name: /StashAway Deposit/ }).click()

	const editor = page.getByRole("dialog", { name: "Edit Record" })
	await expect(editor).toBeVisible()
	await expect(editor.getByText("SHENG SIONG 9902")).toBeVisible()
	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(editor).toHaveCount(0)

	await page.goto("/records?record=t1-r-saving")
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("SHENG SIONG 9902", { exact: true }),
	).toBeVisible()
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("Mismatch", { exact: true }),
	).toBeVisible()
	await page.goto("/allocator?query=SHENG+SIONG")
	// Desktop and mobile render separate empty-state nodes; assert the visible one.
	await expect(
		page
			.locator("main")
			.getByText("No statements found.", { exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test("Statement search sheet: an allocable Statement is appended in the Record editor", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto(`/records?record=${IDS.records.partialPending}`)
	await page.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record" })
	await expect(editor).toBeVisible()
	await editor.getByRole("button", { name: "Allocate statement" }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record" })
	await expect(sheet).toBeVisible()
	await sheet.getByLabel("Search statements").fill("STARBUCKS")
	await sheet.getByRole("button", { name: /STARBUCKS/ }).click()
	// The sheet stays open until Done: the choice only stages the allocation.
	await expect(sheet.getByText("1 Statement selected for allocation")).toBeVisible()
	await sheet.getByRole("button", { name: "Done", exact: true }).click()
	await expect(sheet).toHaveCount(0)
	await expect(editor.getByText("STARBUCKS 4455")).toBeVisible()
	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(editor).toHaveCount(0)

	// Save returns to the Record's preview, which shows both Allocations.
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
	await expect(preview.getByText("Hawker Dinner · UOB ONE 3344", { exact: true })).toBeVisible()
	await expect(preview.getByText("Mismatch", { exact: true })).toBeVisible()
	await page.reload()
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("STARBUCKS 4455", { exact: true }),
	).toBeVisible()
})

test("Record editor: removing an Allocation keeps its sibling identity and persists", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto(`/records?record=${IDS.records.split}`)
	await page.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record" })
	await expect(editor).toBeVisible()
	const firstInput = editor.locator('input[name="statements[0].amount"]')
	const secondInput = editor.locator('input[name="statements[1].amount"]')
	// getRecord sorts statements newest-first, so Contactless 1002 (-40,
	// 15:09) precedes Contactless 1001 (-60, 15:06).
	await expect(firstInput).toHaveValue("-40")
	await expect(secondInput).toHaveValue("-60")

	// Scope removal to the second allocation card: a generic icon scan could hit
	// the category combobox clear instead. The delete button carries the
	// statement description in its accessible name (product aria-label). Cards
	// carry data-slot="card" in app source.
	const sibling = editor.locator('[data-slot="card"]', {
		hasText: "Uniqlo Basics · Contactless 1002",
	})
	await sibling.evaluate(node => {
		;(node as unknown as Record<string, boolean>).__keptSibling = true
	})
	await editor
		.getByRole("button", { name: "Remove Uniqlo Basics · Contactless 1001", exact: true })
		.click()
	await expect(editor.locator('input[name="statements[1].amount"]')).toHaveCount(0)
	await expect(editor.locator('input[name="statements[0].amount"]')).toHaveValue("-40")
	// The sibling card keeps its DOM identity: the same node survives with its
	// marker intact, fully opaque with no replayed entrance fade.
	await expect(
		sibling.evaluate(
			node => (node as unknown as Record<string, boolean>).__keptSibling === true,
		),
	).resolves.toBe(true)
	await expect(editor.getByText("Uniqlo Basics · Contactless 1002")).toBeVisible()
	await expect(sibling.evaluate(node => getComputedStyle(node).opacity)).resolves.toBe("1")
	// The sibling card keeps its identity: same description, kept amount.
	await expect(editor.getByText("Uniqlo Basics · Contactless 1002")).toBeVisible()
	await expect(editor.getByText("Uniqlo Basics · Contactless 1001")).toHaveCount(0)
	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(editor).toHaveCount(0)

	// Save returns to the Record's preview, now Pending with one Allocation.
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.locator('[data-slot="dialog-header"]'),
	).toContainText("Uniqlo Basics")
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("Mismatch", { exact: true }),
	).toBeVisible()
	await page.goto("/allocator?query=1001")
	await expect(
		page
			.locator("main")
			.getByText("Uniqlo Basics · Contactless 1001", { exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test("duplicates: keep moves Allocations and the deleted Statement is gone", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await selectAllocatorStatements(page, [IDS.statements.duplicatePair[0]])
	await expectAllocatorSelection(
		page,
		"1 selected · -$28.90",
		"1 selected. Showing 6 of 6 statements.",
	)
	await page.getByRole("button", { name: "Create Record" }).click()
	const creator = page.getByRole("dialog", { name: "Create New Record" })
	await ensureAllocatorDatetime(creator)
	await creator.locator("#title").fill("Dup allocation dinner")
	await pickCategory(page, "Groceries")
	await creator.getByRole("button", { name: "Create Record" }).click()
	await expect(creator).toHaveCount(0)

	await page.goto("/allocator/duplicates")
	await expect(
		page.locator("main").getByText("DON DON DONKI PURCHASE 8821").first(),
	).toBeVisible()
	await page.getByRole("radio", { name: "Keep DON DON DONKI 8821 PURCHASE", exact: true }).click()
	await page
		.getByRole("radio", { name: "Delete DON DON DONKI PURCHASE 8821", exact: true })
		.click()
	await page.getByRole("button", { name: "Review deletion" }).click()
	const review = page.getByRole("dialog", { name: "Delete duplicate Statements" })
	await expect(review).toBeVisible()
	await expect(
		review.getByText("Move the duplicate’s Allocations to the kept Statement."),
	).toBeVisible()
	await review.getByRole("button", { name: "Delete 1 Statement" }).click()
	await expect(review).toHaveCount(0)

	await page.goto(`/statements?statement=${IDS.statements.duplicatePair[0]}`)
	await expect(page.getByText("Unable to open this Statement.", { exact: true })).toBeVisible()
	await page.goto(`/statements?statement=${IDS.statements.duplicatePair[1]}`)
	const kept = await previewAllocation(page, "Statement")
	expect(kept.allocated).toBe(kept.amount)
	const id = await findRecordId(page, "Dup allocation dinner")
	expect(id).not.toBeNull()
	await page.goto(`/records?record=${id}`)
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("DON DON DONKI 8821 PURCHASE", { exact: true }),
	).toBeVisible()
})

test("duplicates: restoring a Separate pair re-suggests its Statements", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/allocator/duplicates?view=dismissed")
	await expect(page.getByText("GRAB RIDE 7712")).toBeVisible()
	await page.getByRole("button", { name: "Restore suggestion" }).click()
	await expect(page.getByText("Nothing marked separate")).toBeVisible()

	await page.goto("/allocator/duplicates?view=all&query=GRAB+RIDE")
	await expect(page.getByText("GRAB RIDE 7712")).toBeVisible()
	await expect(page.getByText("GRAB RIDE 7713")).toBeVisible()
	await page.reload()
	await expect(page.getByText("GRAB RIDE 7712")).toBeVisible()
})

test("pending queue: replacing a Pending Statement preserves Allocations on the imported Statement", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/allocator/pending")
	const queue = page.locator("section[aria-label='Pending statements']")
	await queue.getByPlaceholder("Search descriptions...").fill("Pasar malam")
	await page.getByRole("button", { name: /Pasar malam/ }).click()
	await expect(page).toHaveURL(/pending_statement_id=t1-s-pending/)
	await expect(page).toHaveURL(/query=Pasar\+malam/)
	await expect(page).toHaveURL(/pending_statement_id=t1-s-pending/)
	await expect(page.getByText("Replacing pending Statement")).toBeVisible()
	await page
		.getByRole("combobox")
		.filter({ hasText: "Suggested replacements", visible: true })
		.click()
	await pickOption(page.getByRole("option", { name: "All unallocated imports" }))
	const candidateSection = page.locator("section[aria-labelledby='candidate-title']")
	await candidateSection.getByPlaceholder("Search descriptions...").fill("SHENG SIONG")
	// A candidate opens its preview before it is chosen, and closing it leaves the choice alone.
	await candidateSection.getByRole("button", { name: "Open Statement", exact: true }).click()
	const candidatePreview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(candidatePreview).toContainText("SHENG SIONG 9902")
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: 0, amount: -52.4 })
	await page.keyboard.press("Escape")
	await expect(candidatePreview).toHaveCount(0)
	await page.getByRole("button", { name: "Replace", exact: true }).click()
	const review = page.getByRole("dialog", { name: "Review Statement replacement" })
	await expect(review).toBeVisible()
	await expect(review.getByText(/Allocation.*ready to move/)).toBeVisible()
	await review.getByRole("button", { name: "Replace pending Statement" }).click()
	await expect(review).toHaveCount(0)
	await expect(page.getByText("Pending Statement replaced.")).toBeVisible()

	await queue.getByPlaceholder("Search descriptions...").fill("Pasar malam")
	await expect(page.getByText("No pending Statements", { exact: true })).toBeVisible()
	await page.goto(`/statements?statement=${IDS.statements.pending}`)
	await expect(page.getByText("Unable to open this Statement.", { exact: true })).toBeVisible()
	await page.goto(`/records?record=${IDS.records.pendingStatement}`)
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("SHENG SIONG 9902", { exact: true }),
	).toBeVisible()
	await page.goto("/statements?statement=t1-s-free-2")
	// The Pending Statement's -$14.50 Allocation moved onto its -$52.40 replacement.
	expect(await previewAllocation(page, "Statement")).toEqual({ allocated: -14.5, amount: -52.4 })
})

const DBS_VALID = [
	"Account Details For:,Everyday Savings t1-acc-dbs",
	...Array.from({ length: 7 }, (_, index) => `metadata ${index}`),
	"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
	"14 Oct 2026,Settled,WORKFLOW E2E IMPORT,,,-9.99,",
].join("\n")

test("importer: invalid files are rejected without mutation and duplicates are skipped", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)
	await page.goto("/importer")
	const before = await countStore(page, "statements")

	await page.getByRole("radio", { name: /DBS/ }).click()
	let [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles([
		{ name: "broken.csv", mimeType: "text/csv", buffer: Buffer.from("nope,not,bank\n1,2\n") },
	])
	await page.getByRole("button", { name: /Import 1 file/ }).click()
	await expect(page.getByText("Account details are missing from this export.")).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before)

	;[chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles([
		{
			name: "garbage.xlsx",
			mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			buffer: Buffer.from("definitely not a workbook"),
		},
	])
	await page.getByRole("button", { name: /Import 1 file/ }).click()
	// A non-workbook XLSX is rejected without mutation; the surfaced files
	// alert names the actual problem (missing account details for an empty
	// sheet, missing worksheets, unreadable CSV, or a generic import failure).
	await expect(
		page.getByText(
			/Account details are missing|no worksheets|Could not read|Unsupported|Import failed/i,
		),
	).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before)

	const valid = { name: "dbs-valid.csv", mimeType: "text/csv", buffer: Buffer.from(DBS_VALID) }
	;[chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles([valid])
	await page.getByRole("button", { name: /Import 1 file/ }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before + 1)

	// A successful import resets the form (bank included), so re-choose DBS
	// before re-importing the same file to prove duplicates are skipped.
	await page.getByRole("radio", { name: /DBS/ }).click()
	;[chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles([valid])
	await page.getByRole("button", { name: /Import 1 file/ }).click()
	await expect(page.getByText("0 new statements imported")).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before + 1)
})

test("importer: switching to a one-file bank trims the selection to one file", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)
	await page.goto("/importer")

	await page.getByRole("radio", { name: /DBS/ }).click()
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles(
		["first.csv", "second.csv"].map(name => ({
			name,
			mimeType: "text/csv",
			buffer: Buffer.from("a,b\n1,2\n"),
		})),
	)
	await expect(page.getByRole("button", { name: "Import 2 files" })).toBeVisible()

	await page.getByRole("radio", { name: /Revolut/ }).click()
	await expect(page.getByRole("button", { name: "Import 1 file" })).toBeVisible()
	await expect(page.getByText("first.csv")).toBeVisible()
	await expect(page.getByText("second.csv")).toHaveCount(0)

	await page.getByRole("radio", { name: /DBS/ }).click()
	await expect(page.getByRole("button", { name: "Import 1 file" })).toBeVisible()
})

test("importer: files trimmed by a bank switch are not imported", async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)
	await page.goto("/importer")
	const before = await countStore(page, "statements")

	await page.getByRole("radio", { name: /DBS/ }).click()
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles(
		["TRIM FIRST", "TRIM SECOND"].map((description, index) => ({
			name: `${index}.csv`,
			mimeType: "text/csv",
			buffer: Buffer.from(DBS_VALID.replace("WORKFLOW E2E IMPORT", description)),
		})),
	)
	await expect(page.getByRole("button", { name: "Import 2 files" })).toBeVisible()

	await page.getByRole("radio", { name: /Revolut/ }).click()
	await page.getByRole("radio", { name: /DBS/ }).click()
	await page.getByRole("button", { name: "Import 1 file" }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before + 1)
})

test("importer: a Revolut pending import surfaces in the pending queue", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)
	await page.goto("/importer")
	const before = await countStore(page, "statements")

	await page.getByRole("radio", { name: /Revolut/ }).click()
	await page.locator("#account_select").click()
	await pickOption(page.getByRole("option", { name: "Vault" }))
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles([
		{
			name: "revolut-pending.csv",
			mimeType: "text/csv",
			buffer: Buffer.from(
				"State,Started Date,Description,Amount,Fee\nPENDING,2026-10-14 12:00:00,Workflow pending import,-9.99,0",
			),
		},
	])
	await page.getByRole("button", { name: /Import 1 file/ }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await countStore(page, "statements")).toBe(before + 1)

	await page.goto("/allocator/pending")
	const queue = page.locator("section[aria-label='Pending statements']")
	await queue.getByPlaceholder("Search descriptions...").fill("Workflow pending import")
	await expect(page.getByRole("button", { name: /Workflow pending import/ })).toBeVisible()
})

test("settings: default filters validate, persist and reload", async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/settings")
	const save = page.getByRole("button", { name: "Save default filters" })
	await expect(page.locator("#default_filter_start_date")).toContainText("1 Oct 2026")
	await expect(save).toBeDisabled()

	await page.locator("#default_filter_end_date").click()
	await pickOption(page.getByRole("option", { name: "Today" }))
	await expect(save).toBeEnabled()
	await save.click()
	await expect(page.getByText("Default filters saved.")).toBeVisible()
	await page.reload()
	await expect(page.locator("#default_filter_end_date")).toContainText("Today")
	await expect(page.locator("#default_filter_start_date")).toContainText("1 Oct 2026")

	await page.getByRole("button", { name: "Clear date" }).click()
	await expect(save).toBeEnabled()
	await save.click()
	await expect(page.getByText("Default filters saved.")).toBeVisible()
	await page.reload()
	await expect(page.locator("#default_filter_start_date")).toContainText("No default start date")
})

test("settings: a write from another tab keeps the default filter you are editing", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/settings")
	await expect(page.locator("#default_filter_start_date")).toContainText("1 Oct 2026")
	await page.getByRole("button", { name: "Clear date" }).click()
	await expect(page.locator("#default_filter_start_date")).toContainText("No default start date")

	const other = await page.context().newPage()
	await blockGoogle(other)
	await other.goto("/settings")
	await other.locator("#default_filter_end_date").click()
	await pickOption(other.getByRole("option", { name: "Today" }))
	await other.getByRole("button", { name: "Save default filters" }).click()
	await expect(other.getByText("Default filters saved.")).toBeVisible()
	await other.close()

	// The saved end date arrives live; the unsaved start date stays cleared.
	await expect(page.locator("#default_filter_end_date")).toContainText("Today")
	await page.waitForTimeout(500)
	await expect(page.locator("#default_filter_start_date")).toContainText("No default start date")
})

test("settings: an edit put back to the saved value follows another tab's save", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/settings")
	const endDate = page.locator("#default_filter_end_date")
	const save = page.getByRole("button", { name: "Save default filters" })
	await expect(endDate).toContainText("No default end date")
	await endDate.click()
	await pickOption(page.getByRole("option", { name: "Today" }))
	await expect(save).toBeEnabled()
	await endDate.click()
	await pickOption(page.getByRole("option", { name: "No default end date" }))
	await expect(save).toBeDisabled()

	const other = await page.context().newPage()
	await blockGoogle(other)
	await other.goto("/settings")
	await other.locator("#default_filter_end_date").click()
	await pickOption(other.getByRole("option", { name: "Today" }))
	await other.getByRole("button", { name: "Save default filters" }).click()
	await expect(other.getByText("Default filters saved.")).toBeVisible()
	await other.close()

	await expect(endDate).toContainText("Today")
	await expect(save).toBeDisabled()
})

test("sync: signed-out data stays local with no external Google calls", {
	tag: ["@desktop-only"],
}, async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	const google = await blockGoogle(page)

	await page.goto("/sync")
	await expect(page.getByText("Saved in this browser only")).toBeVisible()
	await expect(page.getByRole("button", { name: /Download backup/ })).toBeVisible()
	expect(google.length).toBe(0)
	await page.reload()
	await expect(page.getByText("Saved in this browser only")).toBeVisible()
	expect(google.length).toBe(0)
})

test("backup: a downloaded backup round-trips and restores the workspace", {
	tag: ["@desktop-only"],
}, async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/sync")
	const [download] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: /Download backup/ }).click(),
	])
	expect(download.suggestedFilename()).toMatch(/^finpoint-backup-.*\.json$/)
	const backupPath = await download.path()
	expect(backupPath).not.toBeNull()
	const backup = JSON.parse(await readFile(backupPath as string, "utf8")) as {
		app: string
		tables: { records: unknown[]; statements: unknown[] }
	}
	expect(backup.app).toBe("finpoint")
	expect(backup.tables.records.length).toBe(15)
	expect(backup.tables.statements.length).toBe(20)
	await expect(page.getByText("Backup file downloaded.")).toBeVisible()

	await seedWorkspace(page, "empty")
	await page.goto("/sync")
	expect(await countStore(page, "records")).toBe(0)
	await expect(page.getByRole("button", { name: /Download backup/ })).toBeDisabled()

	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Restore from a backup file/ }).click(),
	])
	await chooser.setFiles([
		{
			name: "finpoint-backup.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(backup)),
		},
	])
	await page.getByRole("button", { name: "Restore", exact: true }).click()
	await expect(page.getByText("Backup file restored.")).toBeVisible()
	expect(await countStore(page, "records")).toBe(15)
	const id = await findRecordId(page, "Monthly Salary")
	expect(id).toBe(IDS.records.salaryIncome)
})

test("reset: a cancelled reset preserves workspace data", async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/sync")
	const before = await countStore(page, "records")
	expect(before).toBe(15)
	await page.getByRole("button", { name: "Clear all data" }).click()
	await expect(page.getByRole("button", { name: "Yes, clear everything" })).toBeVisible()
	await page.getByRole("button", { name: "Cancel" }).click()
	await expect(page.getByRole("button", { name: "Clear all data" })).toBeVisible()
	expect(await countStore(page, "records")).toBe(before)
	await page.goto("/records")
	await expect(
		page.locator("main").getByText("Monthly Salary", { exact: true }).filter({ visible: true }),
	).toBeVisible()
})

test("reset: arming one destructive button disarms the others", async ({ page, workspace }) => {
	expect(workspace).toBe("populated")
	await blockGoogle(page)

	await page.goto("/sync")
	await page.getByRole("button", { name: "Load demo data" }).click()
	await expect(page.getByRole("button", { name: "Replace with demo data" })).toBeVisible()
	await page.getByRole("button", { name: "Clear all data" }).click()
	await expect(page.getByRole("button", { name: "Yes, clear everything" })).toBeVisible()
	await expect(page.getByRole("button", { name: "Load demo data" })).toBeVisible()
	await expect(page.getByRole("button", { name: "Replace with demo data" })).toHaveCount(0)
	expect(await countStore(page, "records")).toBe(15)
})
