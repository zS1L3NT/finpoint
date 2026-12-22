// Statements: the Statements list and Account Statement rows, the Statement preview, and the
// Pending Statement creator and editor.
import type { Locator, Page } from "@playwright/test"
import { fixture, IDS, type Row } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { fact, populatedWith, select, storedRows } from "../support/record-editing"
import { box } from "../support/shell"
import { rowText, statement, statementLink, toasts } from "../support/workflows"

const pending = statement(IDS.statements.pending)
const longText = "Editor café 日本語 - ".repeat(12).trim()

/** The element stays inside the screen's width. */
async function expectOnScreen(page: Page, element: Locator) {
	const rect = await box(element)
	expect(rect.x).toBeGreaterThanOrEqual(0)
	expect(rect.x + rect.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1)
}

async function openCreator(page: Page) {
	await page.goto("/statements")
	await page.getByRole("button", { name: "Create Pending Statement", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Pending Statement", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

async function openPendingEditor(page: Page, id: string = pending.id) {
	await page.goto(`/statements?statement=${id}`)
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const dialog = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await expect(dialog).toBeVisible()
	return dialog
}

test("Pending Statement creator: starts on the first Account, needs a description, and keeps a long description and a one-cent amount after a reload", async ({
	page,
}) => {
	const dialog = await openCreator(page)
	await dialog.getByRole("button", { name: "Create Pending Statement", exact: true }).click()
	const account = dialog.getByLabel("Account", { exact: true })
	await expect(account).toContainText("Everyday Savings")
	await expect(account).not.toHaveAttribute("aria-invalid", "true")
	await expect(dialog.getByLabel("Description", { exact: true })).toHaveAttribute(
		"aria-invalid",
		"true",
	)
	await select(page, dialog, "Account", "One Card · UOB")
	await dialog.getByLabel("Description", { exact: true }).fill(longText)
	await dialog.getByLabel("Amount", { exact: true }).fill("-0.01")
	await dialog.getByRole("button", { name: "Create Pending Statement", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	const link = statementLink(page, longText)
	await expect(link).toBeVisible()
	const text = await rowText(page, link)
	expect(text).toContain("-$0.01")
	expect(text).toContain("Pending")
})

test("Pending Statement editor: opens with its values, refuses a zero amount, and keeps a new description and amount after a reload", async ({
	page,
}) => {
	const dialog = await openPendingEditor(page)
	const description = dialog.getByLabel("Description", { exact: true })
	const amount = dialog.getByLabel("Amount", { exact: true })
	await expect(description).toHaveValue("Pasar malam snacks")
	await expect(amount).toHaveValue("-14.50")
	// It has an Allocation, and can still be deleted.
	await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeEnabled()
	await description.fill("Updated pending activity")
	await amount.fill("0")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(amount).toHaveAttribute("aria-invalid", "true")
	await expect(dialog.getByText("Amount must not be zero.", { exact: true })).toBeVisible()
	await amount.fill("-14.51")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	await expect(amount).toHaveValue("-14.51")
	await expect(description).toHaveValue("Updated pending activity")
})

test("Pending Statement editor: deleting one with an Allocation removes it and its Allocation and keeps its Record", async ({
	page,
}) => {
	// Pasar malam snacks carries one -14.50 Allocation to the Pasar Malam Record.
	const dialog = await openPendingEditor(page)
	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	await dialog.getByRole("button", { name: "Yes, delete Pending Statement", exact: true }).click()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await page.reload()

	await page.goto(`/statements?statement=${IDS.statements.pending}`)
	await expect(page.getByText("Unable to open this Statement.", { exact: true })).toBeVisible()
	await page.goto(`/records?record=${IDS.records.pendingStatement}`)
	const record = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(record).toContainText("Pasar Malam")
	await expect(record.getByText("Pasar malam snacks", { exact: true })).toHaveCount(0)
	expect((await storedRows(page, "statements")).map(row => row.id)).not.toContain(
		IDS.statements.pending,
	)
	expect((await storedRows(page, "records")).map(row => row.id)).toContain(
		IDS.records.pendingStatement,
	)
	expect(
		(await storedRows(page, "allocations")).filter(
			row => row.statement_id === IDS.statements.pending,
		),
	).toEqual([])
})

test("Pending Statement editor: deleting one opened from an Account page deletes it and returns to that page", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [{ ...pending, id: "free-pending", description: "Free pending snack" }],
		}),
	)
	await page.goto(`/accounts/${IDS.accounts.dbs}`)
	await statementLink(page, "Free pending snack").click()
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const editor = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await editor.getByRole("button", { name: "Delete", exact: true }).click()
	await editor.getByRole("button", { name: "Yes, delete Pending Statement", exact: true }).click()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(page).toHaveURL(new RegExp(`/accounts/${IDS.accounts.dbs}$`))
	await expect(statementLink(page, "Pasar malam snacks")).toBeVisible()
	await expect(statementLink(page, "Free pending snack")).toHaveCount(0)
	expect((await storedRows(page, "statements")).some(row => row.id === "free-pending")).toBe(
		false,
	)
})

test("Pending Statement editor: the Account option names the bank in capitals, not its stored code", async ({
	page,
}) => {
	const accounts = fixture("populated").stores.accounts ?? []
	await seed(
		page,
		fixture("populated", { accounts: accounts.map(row => ({ ...row, bank: "dbs" })) }),
	)
	const dialog = await openPendingEditor(page)
	await expect(dialog.getByLabel("Account", { exact: true })).toHaveText(
		/Everyday Savings · DBS$/,
	)
})

test("Pending Statement dialog: creating and deleting one show no success toast", async ({
	page,
}) => {
	const dialog = await openCreator(page)
	await dialog.getByLabel("Description", { exact: true }).fill("No toast statement")
	await dialog.getByLabel("Amount", { exact: true }).fill("-2")
	await dialog.getByRole("button", { name: "Create Pending Statement", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await expect(statementLink(page, "No toast statement")).toBeVisible()
	await page.waitForTimeout(500)
	await expect(toasts(page)).toHaveCount(0)

	await statementLink(page, "No toast statement").click()
	await page
		.getByRole("dialog", { name: "Statement", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const editor = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await editor.getByRole("button", { name: "Delete", exact: true }).click()
	await editor.getByRole("button", { name: "Yes, delete Pending Statement", exact: true }).click()
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(statementLink(page, "No toast statement")).toHaveCount(0)
	await page.waitForTimeout(500)
	await expect(toasts(page)).toHaveCount(0)
})

test("Statements list: Statements on the same day show their signed subtotal on the day's row", async ({
	page,
}) => {
	const stores = fixture("populated").stores
	const moved: Record<string, Row> = {
		"t1-s-dup-a": { datetime: "2026-10-14 10:00", amount: -25 },
		"t1-s-dup-b": { datetime: "2026-10-14 11:00", amount: 10 },
	}
	await seed(
		page,
		fixture("populated", {
			statements: (stores.statements ?? []).map(row => ({
				...row,
				...moved[row.id as string],
			})),
		}),
	)
	await page.goto("/statements?start_date=2026-10-14&end_date=2026-10-14&per_page=100")
	expect(await rowText(page, statementLink(page, "DON DON DONKI PURCHASE 8821"))).toContain(
		"-$25.00",
	)
	expect(await rowText(page, statementLink(page, "DON DON DONKI 8821 PURCHASE"))).toContain(
		"$10.00",
	)
	// -25 + 10.
	const day = page
		.getByRole("main")
		.getByText("2 Statements", { exact: true })
		.filter({ visible: true })
	await expect(day).toHaveCount(1)
	expect(await rowText(page, day)).toContain("-$15.00")
	await expectOnScreen(page, day)
})

test("Account Statements: the Pending Statement is marked Pending and only its preview offers Edit", async ({
	page,
}) => {
	await page.goto(`/accounts/${IDS.accounts.dbs}?per_page=100`)
	await expect(page.getByText("1 Pending Statement", { exact: true })).toBeVisible()
	await expect(page.getByText("Imported and Pending Statements", { exact: true })).toBeVisible()
	expect(await rowText(page, statementLink(page, pending.description))).toContain("Pending")
	expect(
		await rowText(page, statementLink(page, "Monthly Salary · FAST Transfer 5123")),
	).not.toContain("Pending")
	// Rows carry no buttons: Edit lives in a Pending Statement's preview.
	await expect(
		page.getByRole("main").getByRole("button", { name: "Edit", exact: true }),
	).toHaveCount(0)

	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await statementLink(page, "Monthly Salary · FAST Transfer 5123").click()
	await expect(preview).toContainText("Monthly Salary")
	await expect(preview.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await statementLink(page, pending.description).click()
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(
		page.getByRole("dialog", { name: "Edit Pending Statement", exact: true }),
	).toBeVisible()
})

test("Statements list: each row keeps its pending mark, signed amount, zero and what is left to allocate", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [
				{
					id: "t1-s-zero",
					account_id: "t1-acc-dbs",
					datetime: "2026-10-15 11:00",
					description: "Zero imported balance row",
					amount: 0,
					index: 1,
					is_pending: 0,
				},
				// -60 with -25 allocated leaves -35.
				{
					id: "t1-s-part-alloc",
					account_id: "t1-acc-dbs",
					datetime: "2026-10-14 12:00",
					description: "Partly allocated groceries",
					amount: -60,
					index: 1,
					is_pending: 0,
				},
			],
			allocations: [
				{ statement_id: "t1-s-part-alloc", record_id: "t1-r-groceries", amount: -25 },
			],
		}),
	)
	await page.goto("/statements?per_page=100")
	for (const [description, has, hasNot] of [
		["Pasar malam snacks", ["-$14.50", "Pending"], ["allocable"]],
		// Fully allocated, so nothing left and nothing unallocated.
		["Hawker Dinner · UOB ONE 3344", ["-$25.00"], ["Pending", "Unallocated", "allocable"]],
		["Returned Kettle · Refund 9090", ["$20.00"], ["-$20.00", "Pending", "Unallocated"]],
		["Zero imported balance row", ["$0.00"], ["Pending", "allocable"]],
		["Partly allocated groceries", ["-$60.00", "-$35.00 allocable"], ["Pending"]],
	] as const) {
		const link = statementLink(page, description)
		const text = await rowText(page, link)
		for (const part of has) expect(text, `${description} shows ${part}`).toContain(part)
		for (const part of hasNot) expect(text, `${description} has no ${part}`).not.toContain(part)
		await expect(link).toHaveCSS("cursor", "pointer")
	}
})

test("Statement preview: a split Statement shows its share of the Record, and an unallocated one says so and has no Edit", async ({
	page,
}) => {
	await page.goto(`/statements?statement=${IDS.statements.splitPair[0]}`)
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toContainText("Uniqlo Basics · Contactless 1001")
	await expect(preview).toContainText("-$60.00")
	const account = await fact(preview, "Account")
	await expect(account).toContainText("One Card")
	await expect(account).toContainText("UOB")
	await expect(preview.getByText("Confirmed", { exact: true })).toBeVisible()
	// -60 of the Record's -100 is 60%.
	const record = preview.getByRole("button", { name: "Open Uniqlo Basics", exact: true })
	await expect(record).toContainText("-$60.00")
	await expect(record).toContainText("of -$100.00")
	await expect(record).toContainText("60%")

	await page.goto(`/statements?statement=${IDS.statements.unallocated[0]}`)
	await expect(preview).toContainText("DON DON DONKI PURCHASE 8821")
	await expect(preview.getByText("No Records allocated.", { exact: true })).toBeVisible()
	await expect(preview.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
})

test("Statement preview: a long pending description stays readable in the list, the preview and its editor, and only a Pending Statement awaits confirmation and offers Edit", async ({
	page,
}) => {
	const description = `Pending café 早餐 ${"description ".repeat(22)}`.trim()
	const stores = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			statements: (stores.statements ?? []).map(row =>
				row.id === pending.id ? { ...row, description } : row,
			),
		}),
	)
	await page.goto("/statements?per_page=100")
	const link = statementLink(page, description)
	expect(await rowText(page, link)).toContain("Pending")
	await expectOnScreen(page, link)
	await link.click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toContainText(description)
	await expect(preview.getByText("Awaiting confirmation", { exact: true })).toBeVisible()
	await expectOnScreen(page, preview.getByRole("button", { name: "Edit", exact: true }))
	await expect(
		preview.getByRole("button", { name: "Open Pasar Malam", exact: true }),
	).toBeVisible()
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Pending Statement", exact: true })
	await expect(editor.getByLabel("Description", { exact: true })).toHaveValue(description)
	await expectOnScreen(page, editor.getByRole("button", { name: "Save changes", exact: true }))
	await expectOnScreen(page, editor.getByRole("button", { name: "Cancel", exact: true }))

	await page.goto(`/statements?statement=${IDS.statements.splitPair[0]}`)
	await expect(preview.getByText("Confirmed", { exact: true })).toBeVisible()
	await expect(preview.getByText("Awaiting confirmation", { exact: true })).toHaveCount(0)
	await expect(preview.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
})

test("Statement preview: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/statement.tsx" },
}, async ({ page }) => {
	await page.goto("/statements")
	const link = statementLink(page, "SHENG SIONG 9902")
	await expect(link).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Statement", exact: true }), {
		open: () => link.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Pending Statement editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/pending-statement.tsx" },
}, async ({ page }) => {
	await page.goto("/statements")
	const create = page.getByRole("button", { name: "Create Pending Statement", exact: true })
	await expect(create).toBeVisible()
	await expectModalMotion(
		page,
		page.getByRole("dialog", { name: "Create Pending Statement", exact: true }),
		{
			open: () => create.click(),
			close: () => page.keyboard.press("Escape"),
		},
	)
})

test("Closed Accounts: their Statements stay off the Statements list until asked for, and Account filters leave them out unless one is already chosen", async ({
	page,
}) => {
	const { accounts = [], statements = [] } = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			accounts: accounts.map(row =>
				row.id === IDS.accounts.uob
					? { ...row, closed_at: "2026-10-02T03:00:00.000Z" }
					: row,
			),
			statements: statements.map(row =>
				row.id === IDS.statements.pending ? { ...row, account_id: IDS.accounts.uob } : row,
			),
		}),
	)
	const main = page.getByRole("main")
	const closed = main.getByRole("button", { name: "Closed Accounts", exact: true })
	const oneCard = page.getByRole("option", { name: "One Card", exact: true })
	const openAccounts = async () => {
		await main
			.getByRole("combobox")
			.filter({ hasText: /All Accounts|One Card/ })
			.click()
		await expect(
			page.getByRole("option", { name: "Everyday Savings", exact: true }),
		).toBeVisible()
	}

	await page.goto("/statements?per_page=100")
	await expect(statementLink(page, "SHENG SIONG 9902")).toBeVisible()
	await expect(statementLink(page, "STARBUCKS 4455")).toHaveCount(0)
	await openAccounts()
	await expect(oneCard).toHaveCount(0)
	await page.keyboard.press("Escape")

	await closed.click()
	await expect(closed).toHaveAttribute("aria-pressed", "true")
	await expect(page).toHaveURL(/include_closed=true/)
	await expect(statementLink(page, "STARBUCKS 4455")).toBeVisible()
	await main.getByRole("button", { name: /^Clear/ }).click()
	await expect(statementLink(page, "STARBUCKS 4455")).toHaveCount(0)

	// A link that names the Closed Account still lists it and shows its name in the filter.
	await page.goto(`/statements?account_id=${IDS.accounts.uob}`)
	await expect(statementLink(page, "STARBUCKS 4455")).toBeVisible()
	await openAccounts()
	await expect(oneCard).toBeVisible()

	for (const path of ["/allocator", "/allocator/pending", "/allocator/duplicates"]) {
		await page.goto(path)
		await openAccounts()
		await expect(oneCard, path).toHaveCount(0)
	}

	// The Dashboard counts the Closed Account's Pending Statement, so its link shows it.
	await page.goto("/")
	await page.getByRole("link", { name: "1 Pending Statement", exact: true }).click()
	await expect(page).toHaveURL(/include_closed=true/)
	await expect(statementLink(page, String(pending.description))).toBeVisible()
})

test("Statements list: with every Account open there is no Closed Accounts toggle", async ({
	page,
}) => {
	await page.goto("/")
	await page.getByRole("link", { name: "1 Pending Statement", exact: true }).click()
	await expect(statementLink(page, String(pending.description))).toBeVisible()
	await expect(page.getByRole("button", { name: "Closed Accounts", exact: true })).toHaveCount(0)
	await expect(page).not.toHaveURL(/include_closed/)
})
