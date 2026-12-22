import { expect, test } from "bun:test"
import * as XLSX from "xlsx"
import { createManualAccount, listAccounts, updateAccount } from "@/logic/accounts"
import { listStatements } from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { workspace } from "../support/database"
import { importStatements } from "../support/import-statements"
import { validationErrors } from "../support/validation-errors"

// Bank exports as the banks write them, each with one 0.12 deposit on 31 July 2026.
function dbsFile(reference: string, clientReference = "", count = 1) {
	const csv = [
		"Account Details For:,DBS 123-456",
		...Array.from({ length: 7 }, (_, index) => `metadata ${index}`),
		"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
		...Array(count).fill(`31 Jul 2026,Settled,${reference},${clientReference},,,0.12`),
	].join("\n")
	return new File([csv], "dbs.csv", { type: "text/csv" })
}
function uobFile(description: string, accountNumber = "123456") {
	const csv = [
		...Array.from({ length: 4 }, (_, index) => `metadata ${index}`),
		`Account Number:,${accountNumber}`,
		"Account Type:,Savings",
		"Period,July 2026",
		"Transaction Date,Transaction Description,Withdrawal,Deposit",
		`31 Jul 2026,${description},,0.12`,
	].join("\n")
	return new File([csv], "uob.csv", { type: "text/csv" })
}
function ocbcFile(description: string) {
	const csv = [
		"Account details for:,OCBC FRANK Account 987-654",
		"Transaction History",
		"Transaction date,Value date,Description,Withdrawals(SGD),Deposits(SGD)",
		`31/07/2026,31/07/2026,${description},,0.12`,
	].join("\n")
	return new File([csv], "ocbc.csv", { type: "text/csv" })
}
function revolutFile(rows: string[]) {
	return new File(
		[["State,Started Date,Description,Amount,Fee", ...rows].join("\n")],
		"revolut.csv",
		{ type: "text/csv" },
	)
}
const revolutRow = (description: string, state = "COMPLETED") =>
	`${state},2026-07-31 12:00:00,${description},0.12,0`
const edit = async (file: File, from: string, to: string) =>
	new File([(await file.text()).replace(from, to)], file.name, { type: file.type })

const dbs = (...files: File[]) => importStatements({ bank: "DBS", files })
const uob = (...files: File[]) => importStatements({ bank: "UOB", files })
const ocbc = (...files: File[]) => importStatements({ bank: "OCBC", files })
const revolut = (file: File, accountId = "revolut-1") =>
	importStatements({ bank: "Revolut", file, accountId, accountName: "Account" })

const refusal = (promise: Promise<unknown>) =>
	promise.then(
		() => null,
		(error: unknown) => error,
	)
const added = (imported: number, skipped = 0) => ({ imported, reindexed: 0, skipped })
const descriptions = async () => (await listStatements()).map(s => s.description)

// Older Statements as earlier versions of the app stored them.
const saved = (id: string, description: string, datetime: string, index: number) => ({
	id,
	account_id: "123456",
	datetime,
	description,
	amount: 0.12,
	index,
	is_pending: 0,
})
workspace("empty", {
	accounts: [{ id: "123456", name: "Saved", balance: 0, bank: "DBS" }],
	statements: [
		saved("dbs-dash", "-", "2026-07-30 00:00", 1),
		saved("dbs-dash-paynow", "-, PAYNOW", "2026-07-29 00:00", 1),
		saved("uob-dash", "-", "2026-07-28 00:00", 1),
		saved("revolut-spaces", "GRAB  ", "2026-07-27 12:00", 0),
	],
})

test("Import: a dash and a blank description are one Statement across overlapping DBS exports", async () => {
	expect(await dbs(dbsFile("-"))).toEqual(added(1))
	expect(await dbs(dbsFile(""))).toEqual(added(0, 1))
	const imported = (await listStatements()).filter(s => s.datetime === "2026-07-31 00:00")
	expect(imported.map(s => s.description)).toEqual([""])
})

test("Import: a dash and a blank description are one Statement across overlapping UOB, OCBC and Revolut exports", async () => {
	expect(await uob(uobFile("-"))).toEqual(added(1))
	expect(await uob(uobFile(""))).toEqual(added(0, 1))
	expect(await ocbc(ocbcFile("-"))).toEqual(added(1))
	expect(await ocbc(ocbcFile(""))).toEqual(added(0, 1))
	expect(await revolut(revolutFile([revolutRow("-")]))).toEqual(added(1))
	expect(await revolut(revolutFile([revolutRow("")]))).toEqual(added(0, 1))
	const imported = (await listStatements()).filter(s => s.datetime.startsWith("2026-07-31"))
	expect(imported.map(s => s.description)).toEqual(["", "", ""])
})

test("Import: a blank description matches a Statement saved earlier with a dash, even beside another reference", async () => {
	const before = (await listStatements()).length
	expect(await dbs(await edit(dbsFile(""), "31 Jul 2026", "30 Jul 2026"))).toEqual(added(0, 1))
	expect(await dbs(await edit(dbsFile("", "PAYNOW"), "31 Jul 2026", "29 Jul 2026"))).toEqual(
		added(0, 1),
	)
	expect(await uob(await edit(uobFile(""), "31 Jul 2026", "28 Jul 2026"))).toEqual(added(0, 1))
	expect((await listStatements()).length).toBe(before)
})

test("Import: different real descriptions still import, and repeated blank rows in one export are kept and numbered", async () => {
	expect(await dbs(dbsFile("Salary"))).toEqual(added(1))
	expect(await dbs(dbsFile(""))).toEqual(added(1))
	expect(
		await dbs(
			await edit(dbsFile("", "", 2), /31 Jul 2026/g as unknown as string, "01 Aug 2026"),
		),
	).toEqual(added(2))
	const august = (await listStatements()).filter(s => s.datetime.startsWith("2026-08-01"))
	expect(august.map(s => s.description).sort()).toEqual(["#1", "#2"])
	expect(
		await dbs(
			await edit(dbsFile("", "", 2), /31 Jul 2026/g as unknown as string, "01 Aug 2026"),
		),
	).toEqual(added(0, 2))
})

test("Import: an imported description is stored trimmed and still matches a copy stored with spaces", async () => {
	await revolut(revolutFile(["COMPLETED,2026-07-31 12:00:30,  GRAB  ,-2.00,0"]))
	expect(
		(await listStatements())
			.filter(s => s.datetime === "2026-07-31 12:00")
			.map(s => s.description),
	).toEqual(["GRAB"])

	const before = (await listStatements()).length
	expect(
		await revolut(revolutFile(["COMPLETED,2026-07-27 12:00:00,GRAB,0.12,0"]), "123456"),
	).toEqual(added(0, 1))
	expect((await listStatements()).length).toBe(before)
})

test("Import: a UOB export with a blank account number is refused and writes nothing", async () => {
	const before = {
		accounts: (await listAccounts()).length,
		statements: (await listStatements()).length,
	}

	expect(await refusal(uob(uobFile("SHOP", "   ")))).toBeInstanceOf(ValidationError)
	expect({
		accounts: (await listAccounts()).length,
		statements: (await listStatements()).length,
	}).toEqual(before)
})

test("Import: Revolut keeps a pending and a completed blank Statement apart", async () => {
	expect(await revolut(revolutFile([revolutRow("", "PENDING")]))).toEqual(added(1))
	expect(await revolut(revolutFile([revolutRow("", "COMPLETED")]))).toEqual(added(1))
	const july31 = (await listStatements()).filter(s => s.datetime === "2026-07-31 12:00")
	expect(july31.map(s => s.is_pending).sort()).toEqual([false, true])
})

test("Import: Revolut skips REVERTED rows and imports PENDING ones as Pending Statements (D-096)", async () => {
	const result = await revolut(
		revolutFile([
			revolutRow("CAFE", "PENDING"),
			revolutRow("SHOP", "COMPLETED"),
			revolutRow("REFUNDED", "REVERTED"),
		]),
	)

	expect(result).toEqual(added(2, 1))
	const july31 = (await listStatements()).filter(s => s.datetime === "2026-07-31 12:00")
	expect(july31.map(s => [s.description, s.is_pending]).sort()).toEqual([
		["CAFE", true],
		["SHOP", false],
	])
	expect((await listStatements({ is_pending: true })).map(s => s.description)).toEqual(["CAFE"])
})

test("Import: DBS, UOB and OCBC exports accept dd/MM/yy dates and comma amounts", async () => {
	await dbs(
		await edit(
			await edit(dbsFile("DBS SHOP"), "31 Jul 2026", "17/10/26"),
			"0.12",
			'"1,234.56"',
		),
	)
	await uob(
		await edit(
			await edit(uobFile("UOB SHOP"), "31 Jul 2026", "17/10/26"),
			"0.12",
			'"1,234.56"',
		),
	)
	await ocbc(
		await edit(
			await edit(ocbcFile("OCBC SHOP"), "31/07/2026", "17/10/26"),
			"0.12",
			'"1,234.56"',
		),
	)

	const imported = (await listStatements()).filter(s => s.description.endsWith("SHOP"))
	expect(imported.map(s => [s.description, s.datetime, s.amount]).sort()).toEqual([
		["DBS SHOP", "2026-10-17 00:00", 1234.56],
		["OCBC SHOP", "2026-10-17 00:00", 1234.56],
		["UOB SHOP", "2026-10-17 00:00", 1234.56],
	])
})

test("Import: Revolut takes comma amounts and subtracts the fee", async () => {
	await revolut(revolutFile(['COMPLETED,2026-07-31 12:00:00,SHOP,"1,234.56",1.56']))

	expect((await listStatements()).find(s => s.description === "SHOP")?.amount).toBe(1233)
})

const counts = async () => ({
	accounts: (await listAccounts()).length,
	statements: (await listStatements()).length,
})

test("Import: an impossible date in any file refuses the whole import and writes nothing", async () => {
	const before = await counts()

	await expect(
		dbs(dbsFile("SHOP"), await edit(dbsFile("SHOP"), "31 Jul 2026", "31/02/26")),
	).rejects.toThrow("date is invalid")
	await expect(
		uob(uobFile("SHOP"), await edit(uobFile("SHOP"), "31 Jul 2026", "31/02/26")),
	).rejects.toThrow("date is invalid")
	await expect(
		ocbc(ocbcFile("SHOP"), await edit(ocbcFile("SHOP"), "31/07/2026", "31/02/26")),
	).rejects.toThrow("date is invalid")
	await expect(
		revolut(await edit(revolutFile([revolutRow("SHOP")]), "2026-07-31", "2026-02-31")),
	).rejects.toThrow("date is invalid")
	expect(await counts()).toEqual(before)
})

test("Import: a non-finite amount refuses the import and writes nothing", async () => {
	const before = await counts()

	await expect(dbs(await edit(dbsFile("SHOP"), "0.12", "Infinity"))).rejects.toThrow(
		"amount is invalid",
	)
	await expect(uob(await edit(uobFile("SHOP"), "0.12", "Infinity"))).rejects.toThrow(
		"amount is invalid",
	)
	await expect(ocbc(await edit(ocbcFile("SHOP"), "0.12", "Infinity"))).rejects.toThrow(
		"amount is invalid",
	)
	expect(await counts()).toEqual(before)
})

test("Import: a bank export missing its header columns is refused and writes nothing", async () => {
	const before = (await listStatements()).length

	expect(
		await refusal(dbs(await edit(dbsFile("SHOP"), "Transaction Date", "Unknown"))),
	).toBeInstanceOf(ValidationError)
	expect(
		await refusal(uob(await edit(uobFile("SHOP"), "Transaction Date", "Unknown"))),
	).toBeInstanceOf(ValidationError)
	expect(
		await refusal(ocbc(await edit(ocbcFile("SHOP"), "Transaction date", "Unknown"))),
	).toBeInstanceOf(ValidationError)
	expect((await listStatements()).length).toBe(before)
})

test("Import: UOB reads real Excel date cells in xls and xlsx", async () => {
	for (const [bookType, description] of [
		["xls", "XLS SHOP"],
		["xlsx", "XLSX SHOP"],
	] as const) {
		const sheet = XLSX.utils.aoa_to_sheet([
			["Account Number:", "123456"],
			["Account Type:", "Savings"],
			["Transaction Date", "Transaction Description", "Withdrawal", "Deposit"],
			[46312, description, null, 12.34],
		])
		// Serial 46312 is 17 October 2026.
		sheet.A4 = { t: "n", v: 46312, z: "dd/mm/yyyy" }
		const workbook = XLSX.utils.book_new()
		XLSX.utils.book_append_sheet(workbook, sheet, "Statements")
		await uob(new File([XLSX.write(workbook, { type: "array", bookType })], `uob.${bookType}`))
	}

	const imported = (await listStatements()).filter(s => s.description.endsWith("SHOP"))
	expect(imported.map(s => [s.description, s.datetime]).sort()).toEqual([
		["XLS SHOP", "2026-10-17 00:00"],
		["XLSX SHOP", "2026-10-17 00:00"],
	])
})

test("Import: identical Revolut rows in one file all import, a re-import adds nothing, and a longer file adds only the extra", async () => {
	const transit = (count: number) =>
		revolutFile(Array(count).fill("COMPLETED,2026-07-31 12:00:30,Transit,-2.00,0"))
	const transits = async () => (await descriptions()).filter(d => d === "Transit").length

	expect(await revolut(transit(2))).toEqual(added(2))
	expect(await transits()).toBe(2)
	expect(await revolut(transit(2))).toEqual(added(0, 2))
	expect(await transits()).toBe(2)
	expect(await revolut(transit(3))).toEqual(added(1, 2))
	expect(await transits()).toBe(3)
})

const csv = (name: string, lines: string[]) =>
	new File([lines.join("\n")], name, { type: "text/csv" })
const fieldErrors = (promise: Promise<unknown>) => validationErrors(promise, { required: true })
const accounts = async () =>
	(await listAccounts())
		.map(a => [a.id, a.name, a.bank])
		.sort((a, b) => String(a[0]).localeCompare(String(b[0])))

test("Import: an unusable file or bank export is refused with its reason and writes nothing", async () => {
	const before = await descriptions()
	const reason = async (promise: Promise<unknown>) => (await fieldErrors(promise)).files

	expect(await reason(dbs())).toEqual(["Select at least one file."])
	expect(await reason(dbs(new File(["x"], "dbs.txt")))).toEqual(["Unsupported file type."])
	expect(await reason(dbs(csv("dbs.csv", ['a,"b', "c,d"])))).toEqual([
		"Could not read this CSV file.",
	])
	expect(
		await reason(dbs(await edit(dbsFile("Salary"), "Account Details For:", "Account:"))),
	).toEqual(["Account details are missing from this export."])
	expect(await reason(dbs(await edit(dbsFile("Salary"), "DBS 123-456", "DBS")))).toEqual([
		"Account details are missing from this export.",
	])
	expect(await reason(dbs(await edit(dbsFile("Salary"), "Settled", "Pending")))).toEqual([
		"This export contains an unsettled Statement.",
	])
	expect(await reason(dbs(await edit(dbsFile("Salary"), "31 Jul 2026", "")))).toEqual([
		"A Statement date is missing.",
	])
	expect(await reason(uob(await edit(uobFile("Salary"), "Account Type:", "Type:")))).toEqual([
		"The Account type is missing from this export.",
	])
	expect(await reason(ocbc(await edit(ocbcFile("Salary"), "OCBC FRANK", "FRANK")))).toEqual([
		"OCBC Account details are missing from this export.",
	])
	expect(
		await reason(ocbc(await edit(ocbcFile("Salary"), "Account details for:", "Details:"))),
	).toEqual(["OCBC Account details are missing from this export."])
	expect(await reason(revolut(revolutFile([revolutRow("Grab", "DECLINED")])))).toEqual([
		"This export contains a Statement with an unsupported status.",
	])
	expect(
		await reason(importStatements({ bank: "Revolut", file: null, accountId: "123456" })),
	).toEqual(["Select a file."])
	expect(await descriptions()).toEqual(before)
	expect(await accounts()).toEqual([["123456", "Saved", "DBS"]])
})

test("Import: a Revolut file goes to a chosen account, or to a new one that needs a name", async () => {
	const into = (accountId: string, accountName?: string) =>
		importStatements({
			bank: "Revolut",
			file: revolutFile([revolutRow("Grab")]),
			accountId,
			accountName,
		})

	expect(await fieldErrors(into(" ", "Travel"))).toEqual({ account_id: ["Select an Account."] })
	expect(await fieldErrors(into(" "))).toEqual({ account_select: ["Select an Account."] })
	expect(await fieldErrors(into("missing"))).toEqual({ account_select: ["Select an Account."] })
	expect(await fieldErrors(into("rev-9", "  "))).toEqual({
		account_name: ["Enter an Account name."],
	})

	expect(await into(" 123456 ")).toEqual(added(1))
	expect(await into("rev-9", " Travel ")).toEqual(added(1))
	expect(await accounts()).toEqual([
		["123456", "Saved", "DBS"],
		["rev-9", "Travel", "Revolut"],
	])
	expect(
		(await listStatements())
			.filter(s => s.description === "Grab")
			.map(s => [s.account.id, s.datetime, s.amount])
			.sort(),
	).toEqual([
		["123456", "2026-07-31 12:00", 0.12],
		["rev-9", "2026-07-31 12:00", 0.12],
	])
})

test("Import: each bank export opens its account under the bank's name, with withdrawals negative and deposits positive", async () => {
	const dbsExport = csv("dbs.csv", [
		"Account Details For:,Multiplier 777-888",
		"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
		"5 August 2026,Settled,NETS,  ,-,5.50,",
		"06/08/26,Settled,PAYNOW,Rent,Flat,,1200",
	])
	const uobExport = csv("uob.csv", [
		"Account Number:, 555 ",
		"Account Type:,One Account",
		"Transaction Date,Transaction Description,Withdrawal,Deposit",
		"7 Aug 2026,Bus,2.10,",
	])
	const ocbcExport = csv("ocbc.csv", [
		"Account details for:,OCBC 360 Account 111-222",
		"Transaction date,Value date,Description,Withdrawals(SGD),Deposits(SGD)",
		'08/08/2026,08/08/2026,"Coffee   at\n  Bugis",3,',
	])

	expect(await dbs(dbsExport)).toEqual(added(2))
	expect(await uob(uobExport)).toEqual(added(1))
	expect(await ocbc(ocbcExport)).toEqual(added(1))
	expect(await accounts()).toEqual([
		["111222", "360 Account", "OCBC"],
		["123456", "Saved", "DBS"],
		["555", "One Account", "UOB"],
		["777888", "Multiplier", "DBS"],
	])
	expect(
		(await listStatements())
			.filter(s => s.datetime >= "2026-08-01")
			.map(s => [s.account.id, s.datetime, s.description, s.amount])
			.sort(),
	).toEqual([
		["111222", "2026-08-08 00:00", "Coffee at Bugis", -3],
		["555", "2026-08-07 00:00", "Bus", -2.1],
		["777888", "2026-08-05 00:00", "NETS", -5.5],
		["777888", "2026-08-06 00:00", "PAYNOW, Rent, Flat", 1200],
	])
})

test("Import: an ePOSB Kids DBS export names its account in several words and joins its references from Ref1-3", async () => {
	const kidsExport = csv("transaction_history.csv", [
		'"Account Details For:","ePOSBkids Account 123-45678-9",,,,,,,',
		'"Statement as at:","16 Dec 2026",,,,,,,',
		'"",,,,,,,,',
		'"Transaction Date","Transaction Code","Description","Transaction Ref1","Transaction Ref2","Transaction Ref3","Status","Debit Amount","Credit Amount"',
		'"01 Dec 2026","ICT","PayNow Transfer 1234567 To: SHOP OTHR PayNow transfer","PayNow Transfer 1234567","To: SHOP","OTHR PayNow transfer","Settled",12.34,""',
		'"30 Nov 2026","INT","  ","","","","Settled","",0.56',
	])

	expect(await dbs(kidsExport)).toEqual(added(2))
	expect(await accounts()).toContainEqual(["123456789", "ePOSBkids Account", "DBS"])
	expect(
		(await listStatements())
			.filter(s => s.account.id === "123456789")
			.map(s => [s.datetime, s.description, s.amount])
			.sort(),
	).toEqual([
		["2026-11-30 00:00", "", 0.56],
		["2026-12-01 00:00", "PayNow Transfer 1234567, To: SHOP, OTHR PayNow transfer", -12.34],
	])
	expect(await dbs(kidsExport)).toEqual(added(0, 2))
})

test("Import: a re-export that lists a day's rows in another order renumbers them instead of adding them", async () => {
	const day = (...references: string[]) =>
		csv("dbs.csv", [
			"Account Details For:,DBS 123-456",
			"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
			...references.map(reference => `31 Jul 2026,Settled,${reference},,,,0.12`),
		])
	const order = async () =>
		(await listStatements())
			.filter(s => s.datetime === "2026-07-31 00:00")
			.sort((a, b) => b.index - a.index)
			.map(s => s.description)

	expect(await dbs(day("Coffee", "Tea"))).toEqual(added(2))
	expect(await order()).toEqual(["Coffee", "Tea"])
	expect(await dbs(day("Tea", "Coffee"))).toEqual({ imported: 0, reindexed: 2, skipped: 0 })
	expect(await order()).toEqual(["Tea", "Coffee"])
	expect(await dbs(day("Tea", "Coffee"))).toEqual(added(0, 2))
})

test("Import: a row stored once and then exported twice keeps the stored Statement as one of the two", async () => {
	const coffee = (count: number) =>
		csv("uob.csv", [
			"Account Number:,123456",
			"Account Type:,Savings",
			"Transaction Date,Transaction Description,Withdrawal,Deposit",
			...Array(count).fill("31 Jul 2026,Coffee,4,"),
		])

	expect(await uob(coffee(1))).toEqual(added(1))
	const [stored] = (await listStatements()).filter(s => s.description === "Coffee")
	expect(await uob(coffee(2))).toEqual({ imported: 1, reindexed: 1, skipped: 0 })
	const after = (await listStatements()).filter(s => s.datetime === "2026-07-31 00:00")
	expect(after.map(s => [s.description, s.index]).sort()).toEqual([
		["Coffee #1", 1],
		["Coffee #2", 2],
	])
	expect(after.map(s => s.id)).toContain(stored.id)
	expect(await uob(coffee(2))).toEqual(added(0, 2))
})

test("Import: neither selecting a Manual Account nor reusing its ID admits bank Statements", async () => {
	const wallet = await createManualAccount({ name: "Cash", balance: 10 })
	await updateAccount(wallet.id, { name: "Revolut", closed: false })
	const file = revolutFile([revolutRow("Coffee")])
	const before = await descriptions()
	expect(
		await fieldErrors(importStatements({ bank: "Revolut", file, accountId: wallet.id })),
	).toEqual({ account_select: ["Select an Account."] })
	expect(await fieldErrors(revolut(file, wallet.id))).toEqual({
		files: ["Cannot import Statements into a Manual Account."],
	})
	expect(await descriptions()).toEqual(before)
	expect(await listAccounts("Revolut")).toMatchObject([{ origin: "manual", balance: 10 }])
})
