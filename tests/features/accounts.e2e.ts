import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { expectVisibleRowCascade } from "../support/motion"
import { asRowSamples, expectPaintedStill, paintedRows } from "../support/painted"
import {
	chooseCategory,
	openRecordCreator,
	pickOption,
	storedRows,
} from "../support/record-editing"
import { statementLink } from "../support/workflows"

test("Account editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/account.tsx" },
}, async ({ page }) => {
	await page.goto("/accounts")
	const edit = page.getByRole("button", { name: "Edit Everyday Savings" })
	await expect(edit).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Edit Account", exact: true }), {
		open: () => edit.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

const longName = "Editor café 日本語 - ".repeat(12).trim()

/** The Account's card on the Accounts page. */
const accountCard = (page: Page, name: string) =>
	page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) })

/** The balance on an Account's card, which its currencies below can repeat. */
const cardBalance = (page: Page, name: string) =>
	accountCard(page, name)
		.getByRole("paragraph")
		.filter({ hasText: /^-?\$[\d,]+\.\d{2}$/ })
		.first()

/** The Account page's balance, and what its currency buttons say it holds. */
async function expectBalance(page: Page, total: string, held: string[] = []) {
	await expect(
		page
			.getByRole("region", { name: "Balance", includeHidden: true })
			.getByText(total, { exact: true })
			.first(),
	).toBeVisible()
	const currencies = page.getByRole("group", { name: "Currencies", includeHidden: true })
	for (const amount of held)
		await expect(currencies.getByText(amount, { exact: true })).toBeVisible()
}

test("Account editor: refuses an empty name and keeps a long Unicode name after a reload", async ({
	page,
}) => {
	await page.goto("/accounts")
	await page.getByRole("button", { name: "Edit Everyday Savings", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Account", exact: true })
	const name = dialog.getByLabel("Name", { exact: true })
	await name.fill("")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(name).toHaveAttribute("aria-invalid", "true")
	await name.fill(longName)
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.reload()
	await expect(page.getByRole("heading", { name: longName, exact: true })).toBeVisible()
	// The long name can push the button off screen, so reopen it from the keyboard.
	await page.getByRole("button", { name: `Edit ${longName}`, exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(name).toHaveValue(longName)
})

test("Accounts page: each card shows the last 30 days' Net, its Statement count and its unallocated Statements", async ({
	page,
}) => {
	await page.goto("/accounts")
	// One Card since 15 September: a $20 refund in, and 25 + 60 + 40 + 6.80 out.
	const oneCard = accountCard(page, "One Card")
	for (const text of ["-$111.80", "5 Statements"])
		await expect(oneCard.getByText(text, { exact: true })).toBeVisible()
	await expect(oneCard.getByRole("link", { name: "1 unallocated" })).toBeVisible()
	// Everyday Savings: 5200 + 3.50 in; 84.20 + 250 + 14.50 + 12.50 + 2.10 + 52.40 out. The
	// September rent and the August top-up are older than 30 days but still counted Statements.
	const savings = accountCard(page, "Everyday Savings")
	for (const text of ["$4,787.80", "10 Statements"])
		await expect(savings.getByText(text, { exact: true })).toBeVisible()
})

test("Accounts page: a card with no money in or out for 30 days leaves Net out, and an Account with only money in shows a plain zero out", async ({
	page,
}) => {
	const { statements = [] } = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			statements: statements.filter(
				({ account_id, amount }) =>
					account_id !== IDS.accounts.revolut &&
					(account_id !== IDS.accounts.dbs || Number(amount) > 0),
			),
		}),
	)
	await page.goto("/accounts")
	const vault = accountCard(page, "Vault")
	await expect(vault.getByText("0 Statements", { exact: true })).toBeVisible()
	await expect(vault.getByText("Net · 30 days", { exact: true })).toHaveCount(0)
	const savings = accountCard(page, "Everyday Savings")
	await expect(
		savings.getByText(/last activity (today|yesterday|[A-Z][a-z]{2}, \d+ [A-Z][a-z]{2})$/),
	).toBeVisible()
	await savings.getByRole("heading").click()
	await expectBalance(page, "$0.00")
	await expect(page.getByText("-$0.00", { exact: true })).toHaveCount(0)
})

test("Accounts page: each card shows its balance, the opening balance plus every one of its Statements", async ({
	page,
}) => {
	await page.goto("/accounts")
	// Everyday Savings: 12,480.55 + 3,342.80; One Card: -842.20 - 111.80; Vault: 2,310 - 127.13.
	for (const [name, balance] of [
		["Everyday Savings", "$15,823.35"],
		["One Card", "-$954.00"],
		["Vault", "$2,182.87"],
	] as const)
		await expect(cardBalance(page, name)).toHaveText(balance)
})

test("Account editor: a current balance is worked back to the opening balance and shows on the card, and closing moves the Account under Closed with its closing date until it opens again", async ({
	page,
}) => {
	await page.goto("/accounts")
	await page.getByRole("button", { name: "Edit Everyday Savings", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Account", exact: true })
	const balance = dialog.getByLabel("SGD balance", { exact: true })
	const close = dialog.getByRole("checkbox", { name: "Close Account", exact: true })
	await expect(balance).toHaveValue("15823.35")
	await balance.fill("4342.80")
	await close.check()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	const stored = await storedRows(page, "accounts")
	expect(stored.find(({ id }) => id === IDS.accounts.dbs)?.opening_balance).toBe(1000)

	await page.reload()
	const savings = accountCard(page, "Everyday Savings")
	await expect(cardBalance(page, "Everyday Savings")).toHaveText("$4,342.80")
	await expect(savings.getByText("DBS · closed 15 Oct 2026", { exact: true })).toBeVisible()
	for (const heading of ["Open · 2", "Closed · 1"])
		await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()

	await page.getByRole("button", { name: "Edit Everyday Savings", exact: true }).click()
	await expect(close).toBeChecked()
	await close.uncheck()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(page.getByRole("heading", { name: "Open · 3", exact: true })).toBeVisible()
	await expect(page.getByRole("heading", { name: /^Closed/ })).toHaveCount(0)
	await expect(savings.getByText(/^DBS · last activity/)).toBeVisible()
})

test("Record preview: a zero-amount Record shows $0.00 and Mismatch, as no Statement backs it", async ({
	page,
}) => {
	await page.goto(`/records?record=${IDS.records.zero}`)
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("Rounding Adjustment")
	await expect(preview).toContainText("$0.00")
	await expect(preview.getByText("Mismatch", { exact: true })).toBeVisible()
})

test("Account and Budget pages: list their own Statements and Records", async ({ page }) => {
	await page.goto(`/accounts/${IDS.accounts.dbs}`)
	await expect(page.getByRole("heading", { name: "Everyday Savings" }).first()).toBeVisible()
	for (const description of ["Monthly Salary · FAST Transfer 5123", "SHENG SIONG 9902"])
		await expect(statementLink(page, description)).toBeVisible()
	// One Card's Statements belong to another Account.
	await expect(statementLink(page, "STARBUCKS 4455")).toHaveCount(0)

	await page.goto(`/budgets/${IDS.budgets.manual}`)
	await expect(page.getByRole("heading", { name: "October Buffer" }).first()).toBeVisible()
	await expect(
		page
			.getByRole("main")
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test("Account page: Statement rows enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1440 })
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/accounts")
		await expect(accountCard(page, "Everyday Savings")).toBeVisible()
		// Each Statement row: a table row that holds its link.
		const rows = page
			.getByRole("main")
			.getByRole("row")
			.filter({ has: page.getByRole("link") })
		const samples = await paintedRows(page, rows, () =>
			page.getByRole("heading", { name: "Everyday Savings", exact: true }).click(),
		)
		if (reducedMotion === "reduce") expectPaintedStill(samples, 2)
		else expectVisibleRowCascade(asRowSamples(samples), 4)
	}
})

test("Manual Account: a purchase creates one confirmed Statement and adjusts the balance", async ({
	page,
}) => {
	await page.goto("/accounts")
	const action = "Create Manual Account"
	await page.getByRole("button", { name: action }).click()
	const dialog = page.getByRole("dialog", { name: action })
	await dialog.getByLabel("Name", { exact: true }).fill("Cash wallet")
	await dialog.getByLabel("SGD balance", { exact: true }).fill("100")
	await dialog.getByRole("button", { name: action }).click()
	await expect(accountCard(page, "Cash wallet")).toContainText("$100.00")
	const creator = await openRecordCreator(page)
	await chooseCategory(page, creator)
	await creator.getByLabel("Title", { exact: true }).fill("Coffee")
	await creator.getByLabel("Amount", { exact: true }).fill("-5")
	const account = creator.getByLabel("Account", { exact: true })
	await expect(account).toHaveText("None (allocate later)")
	await account.click()
	await pickOption(page.getByRole("option", { name: /Cash wallet/ }))
	await expect(creator.getByText("Balance after saving $95.00")).toBeVisible()
	await creator.getByLabel("Amount", { exact: true }).fill("-6")
	await expect(creator.getByText("Balance after saving $94.00")).toBeVisible()
	await account.click()
	await pickOption(page.getByRole("option", { name: "None (allocate later)" }))
	await expect(creator.getByText(/Balance after saving/)).toHaveCount(0)
	await account.click()
	await pickOption(page.getByRole("option", { name: /Cash wallet/ }))
	await creator.getByLabel("Amount", { exact: true }).fill("-5")
	await creator.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator).toHaveCount(0)
	await page.goto("/accounts")
	await expect(accountCard(page, "Cash wallet")).toContainText("$95.00")
	await page.getByRole("heading", { name: "Cash wallet" }).click()
	await statementLink(page, "Coffee").click()
	await expect(page.getByRole("dialog").getByText("Confirmed", { exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(page.getByLabel("Description")).toHaveValue("Coffee")
})

test("Manual Account: enter, edit and delete a confirmed Statement without a Record", async ({
	page,
}) => {
	await page.goto("/accounts")
	const action = "Create Manual Account"
	await page.getByRole("button", { name: action }).click()
	const dialog = page.getByRole("dialog", { name: action })
	await dialog.getByLabel("Name", { exact: true }).fill("Cash wallet")
	await dialog.getByRole("button", { name: action }).click()
	await page.getByRole("heading", { name: "Cash wallet" }).click()
	await page.getByRole("button", { name: "Create Statement" }).click()
	const entry = page.getByRole("dialog")
	await expect(entry.getByText("Pending", { exact: true })).toHaveCount(0)
	await entry.getByLabel("Amount", { exact: true }).fill("50")
	await entry.getByLabel("Description", { exact: true }).fill("Cash deposit")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expectBalance(page, "$50.00")
	await statementLink(page, "Cash deposit").click()
	await entry.getByRole("button", { name: "Edit", exact: true }).click()
	await entry.getByLabel("Amount", { exact: true }).fill("40")
	await entry.getByRole("button", { name: "Save changes" }).click()
	await expectBalance(page, "$40.00")
	await entry.getByRole("button", { name: "Edit", exact: true }).click()
	await entry.getByRole("button", { name: "Delete", exact: true }).click()
	await entry.getByRole("button", { name: "Yes, delete Statement" }).click()
	await expectBalance(page, "$0.00")
	await expect(page.getByText("No Statements found.").filter({ visible: true })).toBeVisible()
})

test("Create Statement: the chosen Account decides whether it is Pending, from the Statements list or a bank Account's page", async ({
	page,
}) => {
	await page.goto("/accounts")
	const action = "Create Manual Account"
	await page.getByRole("button", { name: action }).click()
	const dialog = page.getByRole("dialog", { name: action })
	await dialog.getByLabel("Name", { exact: true }).fill("Pocket cash")
	await dialog.getByRole("button", { name: action }).click()
	await expect(accountCard(page, "Pocket cash")).toBeVisible()
	await page.goto("/statements")
	const create = page.getByRole("button", { name: "Create Statement", exact: true })
	await create.click()
	const entry = page.getByRole("dialog", { name: "Create Statement", exact: true })
	const pending = entry.getByText("Pending", { exact: true })
	await expect(pending).toBeVisible()
	await entry.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: /Pocket cash/ }))
	await expect(pending).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(entry).toHaveCount(0)

	await page.goto(`/accounts/${IDS.accounts.dbs}`)
	await create.click()
	await expect(pending).toBeVisible()
	await entry.getByLabel("Amount", { exact: true }).fill("-7")
	await entry.getByLabel("Description", { exact: true }).fill("Card lunch")
	await entry.getByRole("button", { name: "Create Statement", exact: true }).click()
	await expect(entry).toHaveCount(0)
	await statementLink(page, "Card lunch").click()
	await expect(page.getByRole("dialog").getByText("Awaiting bank import")).toBeVisible()
})

/** Creates a won wallet holding ₩110,000 that cost $100, and leaves the Accounts page open. */
async function createWonWallet(page: Page) {
	await page.goto("/accounts")
	const action = "Create Manual Account"
	await page.getByRole("button", { name: action }).click()
	const dialog = page.getByRole("dialog", { name: action })
	await dialog.getByLabel("Name", { exact: true }).fill("Won wallet")
	await dialog.getByLabel("Add currency", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "KRW · South Korean Won" }))
	await dialog.getByLabel("KRW balance", { exact: true }).fill("110000")
	await dialog.getByRole("button", { name: action }).click()
	await expect(dialog.getByText("Enter a positive SGD value.")).toBeVisible()
	await dialog.getByLabel("SGD value", { exact: true }).fill("100")
	await expect(dialog.getByText("$1 = ₩1,100.00", { exact: true })).toBeVisible()
	await dialog.getByRole("button", { name: action }).click()
	await expect(
		accountCard(page, "Won wallet").getByText("₩110,000", { exact: true }),
	).toBeVisible()
	await expect(
		accountCard(page, "Won wallet")
			.getByRole("paragraph")
			.filter({ hasText: /^\$100\.00$/ }),
	).toBeVisible()
}

test("Currencies: a purchase typed in won fills its SGD value at the rate paid and shows both on its Statement", async ({
	page,
}) => {
	await createWonWallet(page)
	const creator = await openRecordCreator(page)
	await chooseCategory(page, creator)
	await creator.getByLabel("Title", { exact: true }).fill("Tteokbokki")
	const amount = creator.getByLabel("Amount", { exact: true })
	const value = creator.getByLabel("SGD value", { exact: true })
	await creator.getByLabel("Record currency", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "KRW · South Korean Won" }))
	await amount.fill("-5500")
	await expect(value).toHaveValue("")
	await expect(value).toHaveAttribute("placeholder", "Enter SGD")
	await creator.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: /Won wallet · \$100\.00 \(₩110,000\)/ }))
	await expect(amount).toHaveValue("-5500")
	await expect(value).toHaveValue("-$5.00")
	await expect(creator.getByText("Balance after saving $95.00 (₩104,500)")).toBeVisible()
	await amount.fill("-11000")
	await expect(value).toHaveValue("-$10.00")
	await amount.pressSequentially(".5")
	await expect(amount).toHaveValue("-110005")
	await amount.fill("-11000")
	await creator.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator).toHaveCount(0)

	await page.goto("/accounts")
	await page.getByRole("heading", { name: "Won wallet" }).click()
	await expectBalance(page, "$90.00", ["₩99,000"])
	await statementLink(page, "Tteokbokki").click()
	const preview = page.getByRole("dialog")
	// The Statement and the Record that takes all of it.
	await expect(preview.getByText("-₩11,000", { exact: true })).toHaveCount(2)
	await expect(preview.getByText("$1 = ₩1,100.00", { exact: true })).toBeVisible()
	await preview.getByRole("button", { name: "Open Tteokbokki", exact: true }).click()
	await expect(
		page.getByRole("dialog").getByText("-₩11,000", { exact: true }).last(),
	).toBeVisible()
})

test("Currencies: money in needs what it cost, an SGD value typed by hand stays, and an edit keeps the Statement's own rate", async ({
	page,
}) => {
	await createWonWallet(page)
	await page.getByRole("heading", { name: "Won wallet" }).click()
	await page.getByRole("button", { name: "Create Statement" }).click()
	const entry = page.getByRole("dialog")
	const amount = entry.getByLabel("Amount", { exact: true })
	const value = entry.getByLabel("SGD value", { exact: true })
	await entry.getByLabel("Description", { exact: true }).fill("Exchange")
	await amount.fill("240000")
	await expect(value).toHaveValue("0")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expect(entry.getByText("Enter a positive SGD value.")).toBeVisible()
	await value.fill("212.50")
	await amount.fill("250000")
	await expect(value).toHaveValue("212.50")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expectBalance(page, "$312.50", ["₩360,000"])

	await statementLink(page, "Exchange").click()
	await entry.getByRole("button", { name: "Edit", exact: true }).click()
	await amount.fill("125000")
	await expect(value).toHaveValue("106.25")
	await entry.getByRole("button", { name: "Save changes" }).click()
	await expectBalance(page, "$206.25", ["₩235,000"])
	await page.keyboard.press("Escape")

	await page.getByRole("button", { name: "Edit Account" }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Account", exact: true })
	// Its Statement is in won, so won cannot be removed.
	await expect(dialog.getByText("1 Statement", { exact: true })).toBeVisible()
	await expect(dialog.getByRole("button", { name: "Remove KRW" })).toBeDisabled()
	await dialog.getByLabel("KRW balance", { exact: true }).fill("0")
	await expect(dialog.getByLabel("SGD value", { exact: true })).toHaveValue("0")
	await dialog.getByRole("button", { name: "Save changes" }).click()
	await expectBalance(page, "$0.00")
})

test("Currencies: one Account holds several, an Imported Account included, and a Statement in any of them moves only its own", async ({
	page,
}) => {
	await createWonWallet(page)
	await page.getByRole("heading", { name: "Won wallet" }).click()
	await page.getByRole("button", { name: "Edit Account" }).click()
	const edit = page.getByRole("dialog", { name: "Edit Account", exact: true })
	await edit.getByLabel("SGD balance", { exact: true }).fill("40")
	const add = async (currency: string) => {
		await edit.getByLabel("Add currency", { exact: true }).click()
		await pickOption(page.getByRole("option", { name: currency }))
	}
	await add("USD · US Dollar")
	await edit.getByRole("button", { name: "Remove USD" }).click()
	await expect(edit.getByLabel("USD balance", { exact: true })).toHaveCount(0)
	await add("JPY · Japanese Yen")
	await edit.getByLabel("JPY balance", { exact: true }).fill("2400")
	await edit.getByLabel("SGD value", { exact: true }).last().fill("20")
	await edit.getByRole("button", { name: "Save changes" }).click()
	await expectBalance(page, "$160.00", ["$40.00", "JP¥2,400", "₩110,000"])

	const entry = page.getByRole("dialog")
	const buy = async (currency: string, amount: string, description: string) => {
		await page.getByRole("button", { name: "Create Statement" }).click()
		await entry.getByLabel("Currency", { exact: true }).click()
		await pickOption(page.getByRole("option", { name: currency }))
		await entry.getByLabel("Amount", { exact: true }).fill(amount)
		await entry.getByLabel("Description", { exact: true }).fill(description)
	}
	await buy("JPY · Japanese Yen", "-1200", "Ramen")
	await expect(entry.getByLabel("SGD value", { exact: true })).toHaveValue("-10")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expectBalance(page, "$150.00", ["$40.00", "JP¥1,200", "₩110,000"])

	await page.goto("/accounts")
	await page.getByRole("heading", { name: "Everyday" }).first().click()
	await buy("KRW · South Korean Won", "-100000", "Seoul hotel")
	await expect(entry.getByText("Pending", { exact: true })).toBeVisible()
	await entry.getByLabel("SGD value", { exact: true }).fill("-90")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await statementLink(page, "Seoul hotel").click()
	await expect(entry.getByText("-₩100,000", { exact: true })).toBeVisible()
})

test("Account page: choosing a currency switches the balance, the 30-day flow and the Statements to it, and survives a reload", async ({
	page,
}) => {
	await createWonWallet(page)
	const wallet = accountCard(page, "Won wallet").getByRole("list", { name: "Currencies" })
	await expect(wallet.getByRole("listitem")).toHaveText(["KRW$100.00₩110,000"])
	await page.getByRole("heading", { name: "Won wallet" }).click()
	const entry = page.getByRole("dialog")
	for (const [currency, amount, description] of [
		["SGD · Singapore Dollar", "30", "Cash from home"],
		["KRW · South Korean Won", "-11000", "Tteokbokki"],
	] as const) {
		await page.getByRole("button", { name: "Create Statement" }).click()
		await entry.getByLabel("Currency", { exact: true }).click()
		await pickOption(page.getByRole("option", { name: currency }))
		await entry.getByLabel("Amount", { exact: true }).fill(amount)
		await entry.getByLabel("Description", { exact: true }).fill(description)
		await entry.getByRole("button", { name: "Create Statement" }).click()
		await expect(entry).toHaveCount(0)
	}
	await expectBalance(page, "$120.00", ["$120.00", "$30.00", "₩99,000"])

	const currencies = page.getByRole("group", { name: "Currencies" })
	const balance = page.getByRole("region", { name: "Balance" })
	await currencies.getByRole("button", { name: /^KRW/ }).click()
	await expect(page).toHaveURL(/currency=KRW/)
	await page.reload()
	await expect(currencies.getByRole("button", { name: /^KRW/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	)
	for (const text of ["KRW balance", "₩99,000", "Worth $90.00", "₩0", "₩11,000"])
		await expect(balance.getByText(text, { exact: true })).toBeVisible()
	await expect(statementLink(page, "Tteokbokki")).toBeVisible()
	await expect(statementLink(page, "Cash from home")).toHaveCount(0)
	// The row and its day's total are both in won, with the SGD value under the row's.
	await expect(page.getByText("-₩11,000", { exact: true }).filter({ visible: true })).toHaveCount(
		2,
	)
	await expect(page.getByText("-$10.00", { exact: true }).filter({ visible: true })).toHaveCount(
		1,
	)

	await currencies.getByRole("button", { name: /^SGD/ }).click()
	await expect(statementLink(page, "Cash from home")).toBeVisible()
	await expect(statementLink(page, "Tteokbokki")).toHaveCount(0)
	await currencies.getByRole("button", { name: /^All/ }).click()
	await expect(statementLink(page, "Tteokbokki")).toBeVisible()
	await expect(balance.getByText("$120.00", { exact: true })).toBeVisible()
})

test("Account page: searches its own Statements, and opens the Workflow for its Unallocated and Pending Statements", async ({
	page,
}) => {
	await page.goto(`/accounts/${IDS.accounts.dbs}`)
	await expect(page.getByRole("group", { name: "Currencies" })).toHaveCount(0)
	await page.getByRole("searchbox", { name: "Search Statements" }).fill("sheng")
	await expect(statementLink(page, "Monthly Salary · FAST Transfer 5123")).toHaveCount(0)
	await expect(statementLink(page, "SHENG SIONG 9902")).toBeVisible()
	for (const [name, path] of [
		[/^\d+ Unallocated Statements?$/, "/allocator"],
		[/^\d+ Pending Statements?$/, "/allocator/pending"],
	] as const) {
		await page.goto(`/accounts/${IDS.accounts.dbs}`)
		await page.getByRole("link", { name }).click()
		await expect(page).toHaveURL(`${path}?account_id=${IDS.accounts.dbs}`)
		await page.getByRole("button", { name: "Back to Everyday Savings" }).click()
		await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	}
})

/** Adds money to the open Account's page; a value left out is the one the form works out. */
async function addWon(
	page: Page,
	{
		description,
		time,
		amount,
		value,
	}: Record<"description" | "time" | "amount", string> & {
		value?: string
	},
) {
	await page.getByRole("button", { name: "Create Statement" }).click()
	const entry = page.getByRole("dialog", { name: "Create Statement", exact: true })
	await entry.getByLabel("Time", { exact: true }).fill(time)
	await entry.getByLabel("Amount", { exact: true }).fill(amount)
	if (value) await entry.getByLabel("SGD value", { exact: true }).fill(value)
	await entry.getByLabel("Description", { exact: true }).fill(description)
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expect(entry).toHaveCount(0)
}

const reviewLink = (page: Page, name: string) =>
	page.getByRole("region", { name: "Review this Account" }).getByRole("button", { name })

/** Opens a won wallet with ₩110,000 for $100, then ₩100,000 more for $80. */
async function openTwoRates(page: Page) {
	await createWonWallet(page)
	await page.getByRole("heading", { name: "Won wallet" }).click()
	await addWon(page, {
		description: "Second exchange",
		time: "02:00",
		amount: "100000",
		value: "80",
	})
}

test("Currencies: a payment across two exchanges shows its split while typing and once saved, and the page lists what is left at each rate", async ({
	page,
}) => {
	await openTwoRates(page)
	await page.getByRole("button", { name: "Create Statement" }).click()
	const entry = page.getByRole("dialog", { name: "Create Statement", exact: true })
	await entry.getByLabel("Time", { exact: true }).fill("05:00")
	await entry.getByLabel("Amount", { exact: true }).fill("-120000")
	await expect(entry.getByLabel("SGD value", { exact: true })).toHaveValue("-108")
	const parts = (dialog: typeof entry) =>
		dialog.getByRole("listitem").filter({ hasText: " for $" })
	await expect(parts(entry)).toHaveText(["₩110,000 for $100.00", "₩10,000 for $8.00"])
	await entry.getByLabel("Description", { exact: true }).fill("Hotel")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expect(entry).toHaveCount(0)

	await statementLink(page, "Hotel").click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(parts(preview)).toHaveText([
		"₩110,000 for $100.00$1 = ₩1,100.00",
		"₩10,000 for $8.00$1 = ₩1,250.00",
	])
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)

	const rates = page.getByRole("region", { name: "Left at each rate" })
	await expect(rates).toHaveCount(0)
	await page
		.getByRole("group", { name: "Currencies" })
		.getByRole("button", { name: /^KRW/ })
		.click()
	await expect(rates.getByRole("listitem")).toHaveText([
		/^\$1 = ₩1,250\.0015 Oct 2026 · Second exchange₩90,000of ₩100,000$/,
	])
})

test("Currencies: a payment added before saved ones offers their new SGD values, which stay until approved", async ({
	page,
}) => {
	await openTwoRates(page)
	await addWon(page, { description: "Dinner", time: "05:00", amount: "-55000" })
	await expect(page.getByRole("button", { name: /SGD value/ })).toHaveCount(0)
	await addWon(page, { description: "Hotel", time: "04:00", amount: "-110000" })
	await expectBalance(page, "$30.00", ["₩45,000"])

	await reviewLink(page, "1 SGD value to review").click()
	const review = page.getByRole("dialog", { name: "Review SGD values", exact: true })
	await expect(
		review.getByRole("region", { name: "Statements" }).getByRole("listitem"),
	).toHaveText([/^Dinner15 Oct 2026 · -₩55,000-\$50\.00 → -\$44\.00$/])
	await review.getByRole("button", { name: "Update 1 Statement" }).click()
	await expect(review).toHaveCount(0)
	await expect(page.getByRole("button", { name: /SGD value/ })).toHaveCount(0)
	await expectBalance(page, "$36.00")

	await addWon(page, { description: "Breakfast", time: "03:00", amount: "-11000" })
	await reviewLink(page, "1 SGD value to review").click()
	await review.getByRole("button", { name: "Keep current values" }).click()
	await expect(review).toHaveCount(0)
	await expect(page.getByRole("button", { name: /SGD value/ })).toHaveCount(0)
	await expectBalance(page, "$26.00")
})

test("Currencies: a payment can use another exchange, and a refund comes back at the rate its payment cost", async ({
	page,
}) => {
	await openTwoRates(page)
	await addWon(page, { description: "Shoes", time: "05:00", amount: "-50000" })
	await statementLink(page, "Shoes").click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await preview.getByRole("button", { name: "Change exchange" }).click()
	const change = page.getByRole("dialog", { name: "Change exchange", exact: true })
	await change.getByLabel("Money from", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: /^15 Oct 2026 · ₩100,000 at/ }))
	await expect(change.getByText("-$45.45 → -$40.00")).toBeVisible()
	await change.getByRole("button", { name: "Save changes" }).click()
	await expect(change).toHaveCount(0)
	await expect(preview.getByText("$1 = ₩1,250.00", { exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)

	await page.getByRole("button", { name: "Create Statement" }).click()
	const entry = page.getByRole("dialog", { name: "Create Statement", exact: true })
	await entry.getByLabel("Time", { exact: true }).fill("06:00")
	await entry.getByLabel("Amount", { exact: true }).fill("25000")
	await entry.getByLabel("Paid back for", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Shoes · 15 Oct 2026 · -₩50,000" }))
	await expect(entry.getByLabel("SGD value", { exact: true })).toHaveValue("20")
	await entry.getByLabel("Amount", { exact: true }).fill("50001")
	await expect(entry.getByLabel("Paid back for", { exact: true })).toHaveCount(0)
	await entry.getByLabel("Amount", { exact: true }).fill("25000")
	await expect(entry.getByLabel("Paid back for", { exact: true })).toHaveText("No payment")
	await entry.getByLabel("Paid back for", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Shoes · 15 Oct 2026 · -₩50,000" }))
	await expect(entry.getByLabel("SGD value", { exact: true })).toHaveValue("20")
	await entry.getByLabel("Description", { exact: true }).fill("Shoes refund")
	await entry.getByRole("button", { name: "Create Statement" }).click()
	await expect(entry).toHaveCount(0)
	await statementLink(page, "Shoes refund").click()
	await expect(preview.getByText("Paid back for Shoes", { exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expectBalance(page, "$160.00", ["₩185,000"])
})

test("Review SGD values: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/foreign-values.tsx" },
}, async ({ page }) => {
	await openTwoRates(page)
	await addWon(page, { description: "Dinner", time: "05:00", amount: "-55000" })
	await addWon(page, { description: "Hotel", time: "04:00", amount: "-110000" })
	const review = reviewLink(page, "1 SGD value to review")
	await expect(review).toBeVisible()
	await expectModalMotion(
		page,
		page.getByRole("dialog", { name: "Review SGD values", exact: true }),
		{ open: () => review.click(), close: () => page.keyboard.press("Escape") },
	)
})
