// The importer: bank choice, file choice, rejected files, duplicates, Revolut pending rows, and the rate paid
// for foreign money.
import type { Page } from "@playwright/test"
import * as XLSX from "xlsx"
import { expect, test } from "../support/browser"
import { pickOption, storedRows } from "../support/record-editing"

type Upload = { name: string; mimeType: string; buffer: Buffer }

/** A DBS export for Everyday Savings with one settled row of -9.99 on 14 October 2026. */
const dbs = (description = "WORKFLOW E2E IMPORT"): Upload => ({
	name: `${description}.csv`,
	mimeType: "text/csv",
	buffer: Buffer.from(
		[
			"Account Details For:,Everyday Savings t1-acc-dbs",
			...Array.from({ length: 7 }, (_, index) => `metadata ${index}`),
			"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
			`14 Oct 2026,Settled,${description},,,-9.99,`,
		].join("\n"),
	),
})

/** A UOB workbook for t1-acc-uob with one row of -9.99 on 14 October 2026. */
function workbook(): Upload {
	const book = XLSX.utils.book_new()
	const sheet = XLSX.utils.aoa_to_sheet([
		["Account Number:", "t1-acc-uob"],
		["Account Type:", "Savings"],
		["Transaction Date", "Transaction Description", "Withdrawal", "Deposit"],
		["14 Oct 2026", "WORKBOOK E2E IMPORT", 9.99, null],
	])
	XLSX.utils.book_append_sheet(book, sheet, "Statements")
	return {
		name: "uob.xlsx",
		mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
	}
}

const bank = (page: Page, name: "DBS" | "UOB" | "Revolut") =>
	page.getByRole("radiogroup", { name: "Bank" }).getByRole("radio", { name: new RegExp(name) })

async function choose(page: Page, files: Upload[]) {
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Drop.*here/ }).click(),
	])
	await chooser.setFiles(files)
}

const statementCount = async (page: Page) => (await storedRows(page, "statements")).length

test("Importer: a file without account details and a file that is not a workbook are refused and change nothing", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	await bank(page, "DBS").click()
	await choose(page, [
		{ name: "broken.csv", mimeType: "text/csv", buffer: Buffer.from("nope,not,bank\n1,2\n") },
	])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(
		page.getByText("Account details are missing from this export.", { exact: true }),
	).toBeVisible()
	expect(await statementCount(page)).toBe(before)

	await choose(page, [
		{
			name: "garbage.xlsx",
			mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			buffer: Buffer.from("definitely not a workbook"),
		},
	])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(
		page.getByRole("alert").filter({ hasText: /garbage\.xlsx|could not|missing/i }),
	).not.toHaveCount(0)
	expect(await statementCount(page)).toBe(before)
})

test("Importer: a valid DBS export imports its one row, and importing it again adds nothing", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	await bank(page, "DBS").click()
	await choose(page, [dbs()])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)

	// A successful import resets the form, bank included.
	await bank(page, "DBS").click()
	await choose(page, [dbs()])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(page.getByText("0 new statements imported")).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)

	await page.goto("/statements?query=WORKFLOW+E2E+IMPORT")
	await expect(
		page
			.getByRole("main")
			.getByRole("link", { name: "WORKFLOW E2E IMPORT", exact: true })
			.filter({ visible: true }),
	).toHaveCount(1)
})

test("Importer: the bank and an invalid file can be chosen and imported from the keyboard", async ({
	page,
}) => {
	await page.goto("/importer")
	await bank(page, "DBS").focus()
	await page.keyboard.press("Space")
	await expect(bank(page, "DBS")).toBeChecked()
	await page.getByRole("button", { name: /Drop.*here/ }).focus()
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.keyboard.press("Enter"),
	])
	await chooser.setFiles([
		{ name: "broken.csv", mimeType: "text/csv", buffer: Buffer.from("nope,not,bank\n1,2\n") },
	])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(
		page.getByText("Account details are missing from this export.", { exact: true }),
	).toBeVisible()
})

test("Importer: Revolut takes several files at once, and switching banks keeps the chosen files", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	const revolut = (name: string, rows: string[]): Upload => ({
		name,
		mimeType: "text/csv",
		buffer: Buffer.from(
			["Type,State,Started Date,Description,Amount,Fee,Currency", ...rows].join("\n"),
		),
	})
	const won = "Exchange,COMPLETED,2026-10-14 12:00:00,Exchanged to KRW,100000,0,KRW"
	await bank(page, "DBS").click()
	await choose(page, [
		revolut("won.csv", [won, "Card Payment,PENDING,2026-10-14 13:00:00,Won cafe,-5000,0,KRW"]),
		revolut("both.csv", [
			won,
			"Exchange,COMPLETED,2026-10-14 12:00:00,Exchanged to KRW,-100,0,SGD",
		]),
	])
	await bank(page, "Revolut").click()
	await page.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Vault", exact: true }))
	await page.getByRole("button", { name: "Import 2 files", exact: true }).click()
	await expect(page.getByText("3 new statements imported")).toBeVisible()
	const rows = await storedRows(page, "statements")
	expect(rows).toHaveLength(before + 3)
	expect(rows.find(row => row.description === "Won cafe")).toMatchObject({
		amount: -5,
		native_amount: -5000,
	})
})

test("Importer: a PENDING Revolut row imports as a Pending Statement that the Replace pending queue lists", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	await bank(page, "Revolut").click()
	await page.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Vault", exact: true }))
	await choose(page, [
		{
			name: "revolut-pending.csv",
			mimeType: "text/csv",
			buffer: Buffer.from(
				"State,Started Date,Description,Amount,Fee\nPENDING,2026-10-14 12:00:00,Workflow pending import,-9.99,0",
			),
		},
	])
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)

	await page.goto("/allocator/pending")
	const queue = page.getByRole("region", { name: "Pending Statements", exact: true })
	await queue
		.getByRole("textbox", { name: "Search descriptions...", exact: true })
		.fill("Workflow pending import")
	await expect(queue.getByRole("button", { name: /Workflow pending import/ })).toBeVisible()
})

test("Importer: a Revolut row that completes confirms its Pending Statement, and the result says so", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	const importRow = async (state: string) => {
		await bank(page, "Revolut").click()
		await page.getByLabel("Account", { exact: true }).click()
		await pickOption(page.getByRole("option", { name: "Vault", exact: true }))
		await choose(page, [
			{
				name: "revolut.csv",
				mimeType: "text/csv",
				buffer: Buffer.from(
					`State,Started Date,Description,Amount,Fee\n${state},2026-10-14 12:00:00,Workflow tram ride,-9.99,0`,
				),
			},
		])
		await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	}
	const ride = async () =>
		(await storedRows(page, "statements")).filter(
			row => row.description === "Workflow tram ride",
		)

	await importRow("PENDING")
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	await expect(page.getByText("0 re-indexed · 0 already here", { exact: true })).toBeVisible()
	const [pending] = await ride()

	await importRow("COMPLETED")
	await expect(
		page.getByText("1 Pending Statement confirmed · 0 re-indexed · 0 already here", {
			exact: true,
		}),
	).toBeVisible()
	await expect(page.getByText("Confirmed 1 Pending Statement.", { exact: true })).toBeVisible()
	expect(await ride()).toEqual([{ ...pending, is_pending: 0 }])
	expect(await statementCount(page)).toBe(before + 1)
})

test("Importer: won with no exchange in the file asks what it cost, then imports at that rate", async ({
	page,
}) => {
	await page.goto("/importer")
	await bank(page, "Revolut").click()
	await page.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Vault", exact: true }))
	await choose(page, [
		{
			name: "revolut-won.csv",
			mimeType: "text/csv",
			buffer: Buffer.from(
				"Type,State,Started Date,Description,Amount,Fee,Currency\nTransfer,COMPLETED,2026-10-14 12:00:00,Won from a friend,7000,0,KRW",
			),
		},
	])
	const submit = page.getByRole("button", { name: "Import 1 file", exact: true })
	await submit.click()
	await expect(
		page.getByText("Enter an amount of KRW and what it cost you in SGD."),
	).toBeVisible()

	await page.getByLabel("KRW amount", { exact: true }).fill("100000")
	await page.getByLabel("SGD value", { exact: true }).fill("100")
	await submit.click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(
		(await storedRows(page, "statements")).find(row => row.description === "Won from a friend"),
	).toMatchObject({ amount: 7, currency: "KRW", native_amount: 7000 })
	await expect(page.getByLabel("KRW amount", { exact: true })).toHaveCount(0)
})

test("Importer: the spreadsheet reader loads when a workbook is chosen, not with the page or for a CSV file", async ({
	page,
}) => {
	const readers: string[] = []
	page.on("response", async response => {
		if (!new URL(response.url()).pathname.endsWith(".js")) return
		const script = await response.text().catch(() => "")
		if (script.includes("Unsupported ZIP Compression method")) readers.push(response.url())
	})
	await page.goto("/importer")
	await bank(page, "UOB").click()
	await choose(page, [dbs()])
	await page.waitForLoadState("networkidle")
	expect(readers).toEqual([])

	await choose(page, [workbook()])
	await expect.poll(() => readers.length).toBeGreaterThan(0)
	await page.getByRole("button", { name: "Import 1 file", exact: true }).click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(
		(await storedRows(page, "statements")).find(
			row => row.description === "WORKBOOK E2E IMPORT",
		),
	).toMatchObject({ account_id: "t1-acc-uob", amount: -9.99, datetime: "2026-10-14 00:00" })
})

test("Importer: with no connection to load the spreadsheet reader it says so, and the same file imports once it is back", async ({
	page,
	context,
}) => {
	await page.goto("/importer")
	await bank(page, "UOB").click()
	await page.waitForLoadState("networkidle")
	const before = await statementCount(page)

	await context.setOffline(true)
	await choose(page, [workbook()])
	const submit = page.getByRole("button", { name: "Import 1 file", exact: true })
	await submit.click()
	await expect(
		page.getByText(
			"The spreadsheet reader could not be loaded. Check your connection and try again.",
			{ exact: true },
		),
	).toBeVisible()
	expect(await statementCount(page)).toBe(before)

	await context.setOffline(false)
	await submit.click()
	await expect(page.getByText("1 new statement imported")).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)
})
