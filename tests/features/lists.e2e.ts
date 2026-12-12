import { IDS } from "../fixtures"
import { expect, test } from "../support/browser"

test("list rows: clicking a row's amount, not its title, opens it (D-001)", async ({ page }) => {
	const amount = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true })

	await test.step("Records open their preview", async () => {
		await page.goto("/records")
		await amount("-$84.20").click()
		await expect(page.getByRole("dialog", { name: "Record" })).toContainText("FairPrice Run")
	})
	await test.step("Statements open their preview", async () => {
		await page.goto("/statements")
		await amount("-$52.40").click()
		await expect(page.getByRole("dialog", { name: "Statement" })).toContainText("SHENG SIONG")
	})
	await test.step("Budgets open their page", async () => {
		await page.goto("/budgets")
		await amount("of $900.00").click()
		await expect(page).toHaveURL(`/budgets/${IDS.budgets.automatic}`)
	})
	await test.step("Accounts open their page", async () => {
		await page.goto("/accounts")
		await amount("$4,787.80").click()
		await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	})
})
