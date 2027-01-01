// The importer: bank choice, file choice, confirmation modal, rejected files, duplicates, Revolut pending rows,
// and the rate paid for foreign money.
import type { Page } from "@playwright/test"
import * as XLSX from "xlsx"
import { expect, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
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

const reviewDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Review import", exact: true })
const completeDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Import complete", exact: true })
const nothingDialog = (page: Page) =>
	page.getByRole("dialog", { name: "Nothing to import", exact: true })

const revolutFile = (...rows: string[]): Upload => ({
	name: "revolut.csv",
	mimeType: "text/csv",
	buffer: Buffer.from(
		["Type,State,Started Date,Description,Amount,Fee,Currency", ...rows].join("\n"),
	),
})

async function reviewRevolut(page: Page, file: Upload) {
	await page.goto("/importer")
	await bank(page, "Revolut").click()
	await page.getByLabel("Account", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Vault", exact: true }))
	await choose(page, [file])
	await page.getByRole("button", { name: "Review import", exact: true }).click()
}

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
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	await expect(
		page.getByText("Account details are missing from this export.", { exact: true }),
	).toBeVisible()
	await expect(reviewDialog(page)).toHaveCount(0)
	expect(await statementCount(page)).toBe(before)

	await choose(page, [
		{
			name: "garbage.xlsx",
			mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			buffer: Buffer.from("definitely not a workbook"),
		},
	])
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	await expect(
		page
			.getByRole("alert")
			.filter({ hasText: /garbage\.xlsx|could not|missing|Import failed/i }),
	).not.toHaveCount(0)
	expect(await statementCount(page)).toBe(before)
})

test("Importer: a valid DBS export reviews and imports through the confirmation modal without a toast, and importing it again adds nothing", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	await bank(page, "DBS").click()
	await choose(page, [dbs()])
	await page.getByRole("button", { name: "Review import", exact: true }).click()

	const review = reviewDialog(page)
	await expect(review).toBeVisible()
	await expect(review.getByText("WORKFLOW E2E IMPORT", { exact: true })).toBeVisible()
	// Nothing is written before the user confirms inside the modal.
	expect(await statementCount(page)).toBe(before)

	await review.getByRole("button", { name: "Import 1 Statement", exact: true }).click()
	const done = completeDialog(page)
	await expect(done).toBeVisible()
	await expect(done.getByRole("heading", { name: "Import complete", exact: true })).toBeFocused()
	await expect(done.getByRole("term")).toHaveText(["Imported"])
	await expect(done.getByRole("definition")).toHaveText(["1"])
	await expect(
		done.getByRole("link", { name: "Allocate to Records", exact: true }),
	).toHaveAttribute("href", "/allocator")
	await done.getByRole("button", { name: "View changes (1)", exact: true }).click()
	await expect(done.getByText("WORKFLOW E2E IMPORT", { exact: true })).toBeVisible()
	await expect(page.getByText("Import complete.", { exact: true })).toHaveCount(0)
	expect(await statementCount(page)).toBe(before + 1)

	await done.getByRole("button", { name: "Done", exact: true }).click()
	await expect(done).toHaveCount(0)
	await expect(page.getByRole("button", { name: /Drop.*here/ })).toBeFocused()

	// A successful import resets the form, bank included.
	await bank(page, "DBS").click()
	await choose(page, [dbs()])
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	const nothing = nothingDialog(page)
	await expect(
		nothing.getByText("1 Statement is already in Finpoint.", { exact: true }),
	).toBeVisible()
	await expect(nothing.getByRole("listitem")).toHaveCount(0)
	await expect(nothing.getByRole("button", { name: /Import|Confirm|Cancel/ })).toHaveCount(0)
	await nothing.getByRole("button", { name: "Done", exact: true }).click()
	expect(await statementCount(page)).toBe(before + 1)

	await page.goto("/statements?query=WORKFLOW+E2E+IMPORT")
	await expect(
		page
			.getByRole("main")
			.getByRole("link", { name: "WORKFLOW E2E IMPORT", exact: true })
			.filter({ visible: true }),
	).toHaveCount(1)
})

test("Importer: cancelling the review modal writes nothing and keeps the chosen files", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	await bank(page, "DBS").click()
	await choose(page, [dbs("CANCELLED IMPORT")])
	await page.getByRole("button", { name: "Review import", exact: true }).click()

	const review = reviewDialog(page)
	await expect(review).toBeVisible()
	await review.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(review).toHaveCount(0)
	expect(await statementCount(page)).toBe(before)
	await expect(page.getByText("CANCELLED IMPORT.csv", { exact: true })).toBeVisible()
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
	await page.getByRole("button", { name: "Review import", exact: true }).focus()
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
	await page.getByRole("button", { name: "Review import", exact: true }).click()

	const review = reviewDialog(page)
	await expect(review).toBeVisible()
	await review.getByRole("button", { name: "Import 3 Statements", exact: true }).click()
	await expect(completeDialog(page)).toBeVisible()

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
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	await reviewDialog(page)
		.getByRole("button", { name: "Import 1 Statement", exact: true })
		.click()
	await expect(completeDialog(page)).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)

	await page.goto("/allocator/pending")
	const queue = page.getByRole("region", { name: "Pending Statements", exact: true })
	await queue
		.getByRole("textbox", { name: "Search descriptions...", exact: true })
		.fill("Workflow pending import")
	await expect(queue.getByRole("button", { name: /Workflow pending import/ })).toBeVisible()
})

test("Importer: a Revolut row that completes confirms its Pending Statement, and the modal summary says so", async ({
	page,
}) => {
	await page.goto("/importer")
	const before = await statementCount(page)
	const openRow = async (state: string) => {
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
		await page.getByRole("button", { name: "Review import", exact: true }).click()
	}
	const ride = async () =>
		(await storedRows(page, "statements")).filter(
			row => row.description === "Workflow tram ride",
		)

	await openRow("PENDING")
	await reviewDialog(page)
		.getByRole("button", { name: "Import 1 Statement", exact: true })
		.click()
	const done = completeDialog(page)
	await expect(done).toBeVisible()
	await expect(done.getByRole("term")).toHaveText(["Imported"])
	await expect(done.getByRole("definition")).toHaveText(["1 Pending 1"])
	await done.getByRole("button", { name: "Done", exact: true }).click()
	const [pending] = await ride()

	await openRow("COMPLETED")
	const review = reviewDialog(page)
	await expect(review).toBeVisible()
	await review.getByRole("button", { name: "Confirm 1 Pending Statement", exact: true }).click()
	await expect(done).toBeVisible()
	await expect(done.getByRole("term")).toHaveText(["Confirmed"])
	await expect(done.getByRole("definition")).toHaveText(["1"])
	await expect(done.getByRole("link", { name: "View Statements", exact: true })).toBeVisible()
	await done.getByRole("button", { name: "View changes (1)", exact: true }).click()
	await expect(
		done
			.getByRole("list", { name: "View changes" })
			.getByText("Confirmed", { exact: true })
			.filter({ visible: true }),
	).toBeVisible()
	expect(await ride()).toEqual([{ ...pending, is_pending: 0 }])
	expect(await statementCount(page)).toBe(before + 1)
})

test("Importer: won with no exchange in the file asks what it cost inside the modal, then imports at that rate", async ({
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
	await page.getByRole("button", { name: "Review import", exact: true }).click()

	const review = reviewDialog(page)
	await expect(review).toBeVisible()
	await expect(
		review.getByText("Enter an amount of KRW and what it cost you in SGD.", { exact: true }),
	).toBeVisible()
	const confirm = review.getByRole("button", { name: "Import 1 Statement", exact: true })
	await expect(confirm).toBeDisabled()

	await review.getByLabel("KRW amount", { exact: true }).fill("100000")
	await review.getByLabel("SGD value", { exact: true }).fill("-100")
	await expect(
		review.getByText("The KRW amount and SGD value must have the same sign.", { exact: true }),
	).toBeVisible()
	await expect(confirm).toBeDisabled()

	await review.getByLabel("SGD value", { exact: true }).fill("100")
	await expect(confirm).toBeEnabled()
	await expect(review.getByText("$7.00", { exact: true })).toBeVisible()

	await confirm.click()
	await expect(completeDialog(page)).toBeVisible()
	expect(
		(await storedRows(page, "statements")).find(row => row.description === "Won from a friend"),
	).toMatchObject({ amount: 7, currency: "KRW", native_amount: 7000 })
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
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	await reviewDialog(page)
		.getByRole("button", { name: "Import 1 Statement", exact: true })
		.click()
	await expect(completeDialog(page)).toBeVisible()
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
	const submit = page.getByRole("button", { name: "Review import", exact: true })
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
	await reviewDialog(page)
		.getByRole("button", { name: "Import 1 Statement", exact: true })
		.click()
	await expect(completeDialog(page)).toBeVisible()
	expect(await statementCount(page)).toBe(before + 1)
})

test("Importer: a mixed import reviews its changes by outcome and tucks reverted rows behind a disclosure", async ({
	page,
}) => {
	const row = (state: string, time: string, name: string) =>
		`Card Payment,${state},2026-10-14 ${time}:00,${name},-9.99,0,SGD`
	await reviewRevolut(page, revolutFile(row("PENDING", "12:00", "Workflow tram ride")))
	await reviewDialog(page)
		.getByRole("button", { name: "Import 1 Statement", exact: true })
		.click()
	await expect(completeDialog(page)).toBeVisible()

	await reviewRevolut(
		page,
		revolutFile(
			row("COMPLETED", "12:00", "Workflow tram ride"),
			row("PENDING", "13:00", "Workflow cafe"),
			row("REVERTED", "14:00", "Workflow refund"),
		),
	)
	const review = reviewDialog(page)
	await expect(review.getByRole("term")).toHaveText(["New", "To confirm", "Skipped"])
	await expect(review.getByRole("definition")).toHaveText(["1 1 Pending", "1", "1"])
	await expect(review.getByRole("list", { name: "Changes" }).getByRole("listitem")).toHaveCount(2)

	await review.getByLabel("Outcome", { exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Confirmed", exact: true }))
	await expect(review.getByRole("list", { name: "Changes" }).getByRole("listitem")).toHaveCount(1)
	await expect(review.getByText("Workflow cafe", { exact: true })).toHaveCount(0)

	await review.getByRole("button", { name: "View reverted Statements (1)", exact: true }).click()
	await expect(review.getByText("Workflow refund", { exact: true })).toBeVisible()
	await expect(review.getByRole("button", { name: "Confirm changes", exact: true })).toBeEnabled()
})

test("Importer: an already-imported 99-row export shows a compact summary with no list and clears the file on Done", async ({
	page,
}) => {
	const file: Upload = {
		name: "dbs-99.csv",
		mimeType: "text/csv",
		buffer: Buffer.from(
			[
				"Account Details For:,Everyday Savings t1-acc-dbs-99",
				...Array.from({ length: 7 }, (_, index) => `metadata ${index}`),
				"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
				...Array.from(
					{ length: 99 },
					(_, i) => `14 Oct 2026,Settled,ROW ${i + 1},,,-${(i + 1).toFixed(2)},`,
				),
			].join("\n"),
		),
	}

	await page.goto("/importer")
	await bank(page, "DBS").click()
	await choose(page, [file])
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	await reviewDialog(page)
		.getByRole("button", { name: "Import 99 Statements", exact: true })
		.click()
	await completeDialog(page).getByRole("button", { name: "Done", exact: true }).click()

	await bank(page, "DBS").click()
	await choose(page, [file])
	await page.getByRole("button", { name: "Review import", exact: true }).click()
	const nothing = nothingDialog(page)
	await expect(
		nothing.getByText("All 99 Statements are already in Finpoint.", { exact: true }),
	).toBeVisible()
	await expect(nothing.getByRole("listitem")).toHaveCount(0)
	await expect(nothing.getByRole("button", { name: /View/ })).toHaveCount(0)

	await nothing.getByRole("button", { name: "Done", exact: true }).click()
	await expect(nothing).toHaveCount(0)
	await expect(bank(page, "DBS")).toBeChecked()
	await expect(page.getByText("dbs-99.csv", { exact: true })).toHaveCount(0)
})

test("Importer: a long import shows a short preview first and reveals the rest in batches", async ({
	page,
}) => {
	await reviewRevolut(
		page,
		revolutFile(
			...Array.from({ length: 117 }, (_, i) => {
				const time = `${String(8 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`
				return `Card Payment,COMPLETED,2026-10-14 ${time}:00,Workflow stop ${i},-1,0,SGD`
			}),
		),
	)
	const rows = reviewDialog(page).getByRole("list", { name: "Changes" }).getByRole("listitem")
	await expect(rows).toHaveCount(10)
	await reviewDialog(page)
		.getByRole("button", { name: "Show 100 more Statements", exact: true })
		.click()
	await expect(rows).toHaveCount(110)
	await reviewDialog(page)
		.getByRole("button", { name: "Show 7 more Statements", exact: true })
		.click()
	await expect(rows).toHaveCount(117)
})

test("Importer: review modal animates cleanly on open and close", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/import-review.tsx" },
}, async ({ page }) => {
	await page.goto("/importer")
	await bank(page, "DBS").click()
	await choose(page, [dbs("MOTION IMPORT")])
	const submit = page.getByRole("button", { name: "Review import", exact: true })
	await expect(submit).toBeEnabled()
	await expectModalMotion(page, reviewDialog(page), {
		open: () => submit.click(),
		close: () =>
			reviewDialog(page).getByRole("button", { name: "Cancel", exact: true }).click(),
	})
})
