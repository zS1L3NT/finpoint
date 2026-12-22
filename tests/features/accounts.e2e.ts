import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { expectVisibleRowCascade } from "../support/motion"
import { asRowSamples, expectPaintedStill, paintedRows } from "../support/painted"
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

test("Accounts page: each card shows the last 30 days' In, Out and Net, its Statement count and its unallocated Statements", async ({
	page,
}) => {
	await page.goto("/accounts")
	// One Card since 15 September: a $20 refund in, and 25 + 60 + 40 + 6.80 out.
	const oneCard = accountCard(page, "One Card")
	for (const text of ["$20.00", "-$131.80", "-$111.80", "5 Statements"])
		await expect(oneCard.getByText(text, { exact: true })).toBeVisible()
	await expect(oneCard.getByRole("link", { name: "1 unallocated" })).toBeVisible()
	// Everyday Savings: 5200 + 3.50 in; 84.20 + 250 + 14.50 + 12.50 + 2.10 + 52.40 out. The
	// September rent and the August top-up are older than 30 days but still counted Statements.
	const savings = accountCard(page, "Everyday Savings")
	for (const text of ["$5,203.50", "-$415.70", "$4,787.80", "10 Statements"])
		await expect(savings.getByText(text, { exact: true })).toBeVisible()
})

test("Accounts page: a card with no money in or out for 30 days says so, and one with only money in shows a plain zero out", async ({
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
	await expect(vault.getByText("No money in or out for 30 days", { exact: true })).toBeVisible()
	await expect(vault.getByText("Net · 30 days", { exact: true })).toHaveCount(0)
	const savings = accountCard(page, "Everyday Savings")
	await expect(savings.getByText("$0.00", { exact: true })).toBeVisible()
	await expect(savings.getByText("-$0.00", { exact: true })).toHaveCount(0)
	await expect(
		savings.getByText(/last activity (today|yesterday|[A-Z][a-z]{2}, \d+ [A-Z][a-z]{2})$/),
	).toBeVisible()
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
		await expect(accountCard(page, name).getByText(balance, { exact: true })).toBeVisible()
})

test("Account editor: a current balance is worked back to the opening balance and shows on the card, and closing moves the Account under Closed with its closing date until it opens again", async ({
	page,
}) => {
	await page.goto("/accounts")
	await page.getByRole("button", { name: "Edit Everyday Savings", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Edit Account", exact: true })
	const balance = dialog.getByLabel("Current balance", { exact: true })
	const close = dialog.getByRole("checkbox", { name: "Close Account", exact: true })
	await expect(balance).toHaveValue("15823.35")
	await expect(dialog.getByText("$12,480.55", { exact: true })).toBeVisible()
	await balance.fill("4342.80")
	await expect(dialog.getByText("$1,000.00", { exact: true })).toBeVisible()
	await close.check()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	await page.reload()
	const savings = accountCard(page, "Everyday Savings")
	await expect(savings.getByText("$4,342.80", { exact: true })).toBeVisible()
	await expect(savings.getByText("Closed", { exact: true })).toBeVisible()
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

test("Accounts page: the status filter shows only Open or only Closed Accounts, and Clear shows them all again", async ({
	page,
}) => {
	await seed(
		page,
		fixture("populated", {
			accounts: (fixture("populated").stores.accounts ?? []).map(account =>
				account.id === IDS.accounts.revolut
					? { ...account, closed_at: "2026-10-02T03:00:00.000Z" }
					: account,
			),
		}),
	)
	await page.goto("/accounts")
	const names = page.getByRole("article").getByRole("heading")
	await expect(names).toHaveText(["Everyday Savings", "One Card", "Vault"])

	for (const [status, shown] of [
		["Closed", ["Vault"]],
		["Open", ["Everyday Savings", "One Card"]],
	] as const) {
		await page.getByRole("main").getByRole("combobox").first().click()
		await page.getByRole("option", { name: status, exact: true }).click()
		await expect(names).toHaveText(shown)
		await expect(page).toHaveURL(`/accounts?is_closed=${status === "Closed"}`)
	}
	await page.getByRole("button", { name: /^Clear/ }).click()
	await expect(names).toHaveText(["Everyday Savings", "One Card", "Vault"])
	await expect(page).toHaveURL("/accounts")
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
