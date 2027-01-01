import { expect, spyOn, test } from "bun:test"
import Dexie from "dexie"
import { DateTime } from "luxon"
import * as XLSX from "xlsx"
import { db } from "@/data/db"
import { setBaseCurrency } from "@/lib/currencies"
import { createManualAccount, listAccounts, updateAccount } from "@/logic/accounts"
import { listStatements, updateStatement } from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { workspace } from "../support/database"
import {
	commitImport,
	importStatements,
	previewImport,
	type StatementFile,
} from "../support/import-statements"
import { createRecord } from "../support/record-writes"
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
const revolut = (file: File | File[], accountId = "revolut-1") =>
	importStatements({ bank: "Revolut", file, accountId, accountName: "Account" })

const refusal = (promise: Promise<unknown>) =>
	promise.then(
		() => null,
		(error: unknown) => error,
	)
const added = (imported: number, skipped = 0, confirmed = 0) => ({
	imported,
	confirmed,
	reindexed: 0,
	skipped,
})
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
	categories: [
		{
			id: "c",
			name: "Transport",
			icon: "lucide:bus",
			color: "#123456",
			parent_category_id: null,
			analytics_treatment: "automatic",
			default_monthly_budget_id: null,
		},
	],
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

test("Import: Revolut confirms a blank Pending Statement in place when its completed row arrives", async () => {
	expect(await revolut(revolutFile([revolutRow("", "PENDING")]))).toEqual(added(1))
	expect(await revolut(revolutFile([revolutRow("", "COMPLETED")]))).toEqual(added(0, 0, 1))
	const july31 = (await listStatements()).filter(s => s.datetime === "2026-07-31 12:00")
	expect(july31.map(s => s.is_pending)).toEqual([false])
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
	).toEqual(["Select at least one file."])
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
	expect(await dbs(day("Tea", "Coffee"))).toEqual({ ...added(0), reindexed: 2 })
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
	expect(await uob(coffee(2))).toEqual({ ...added(1), reindexed: 1 })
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

// Revolut lists each currency's rows apart, with the two sides of an exchange at one time.
const travelFile = (...rows: string[]) =>
	csv("travel.csv", [
		"Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
		...rows,
	])
const travelRow = (
	started: string,
	description: string,
	amount: number,
	currency = "SGD",
	{ type = "Card Payment", state = "COMPLETED", fee = 0 } = {},
) => `${type},Current,2026-12-${started},,${description},${amount},${fee},${currency},${state},`
const exchange = (started: string, from: [number, string], to: [number, string], fee = 0) => [
	travelRow(started, `Exchanged to ${to[1]}`, to[0], to[1], { type: "Exchange" }),
	travelRow(started, `Exchanged to ${to[1]}`, -from[0], from[1], { type: "Exchange", fee }),
]
const travelled = async () =>
	(await listStatements({ account_id: "revolut-1" }))
		.map(s => [s.datetime.slice(8), s.description, s.amount, s.currency, s.native_amount])
		.reverse()

test("Import: a Revolut file with several currencies values each one at the rate its exchange paid", async () => {
	const file = travelFile(
		travelRow("10 10:10:00", "Transfer from ALEX", 5000, "KRW", { type: "Transfer" }),
		travelRow("10 10:20:00", "Bakery", -3000, "KRW", { state: "PENDING" }),
		...exchange("10 11:00:00", [400, "SGD"], [440000, "KRW"]),
		travelRow("10 11:30:00", "Cafe", -12000, "KRW", { state: "PENDING" }),
		travelRow("10 11:55:00", "Kiosk", -4, "KRW"),
		travelRow("10 09:00:00", "Top Up", 450, "SGD", { type: "Topup" }),
	)

	expect(await revolut(file)).toEqual(added(7))
	expect(await travelled()).toEqual([
		["10 09:00", "Top Up", 450, undefined, undefined],
		["10 10:10", "Transfer from ALEX", 4.55, "KRW", 5000],
		["10 10:20", "Bakery", -2.73, "KRW", -3000],
		["10 11:00", "Exchanged to KRW", 400, "KRW", 440000],
		["10 11:00", "Exchanged to KRW", -400, undefined, undefined],
		["10 11:30", "Cafe", -10.91, "KRW", -12000],
		["10 11:55", "Kiosk", -0.01, "KRW", -4],
	])
	const account = (await listAccounts()).find(a => a.id === "revolut-1")
	expect(account?.balance).toBe(440.9)
	expect(account?.currencies).toEqual([
		{ currency: "KRW", amount: 390.9, native_amount: 429996, statements_count: 5 },
	])
	expect(await revolut(file)).toEqual(added(0, 7))
})

test("Import: an exchange fee is part of the rate, and one between two foreign currencies carries its cost over", async () => {
	await revolut(
		travelFile(
			...exchange("20 10:00:00", [99, "SGD"], [100000, "KRW"], 1),
			...exchange("21 10:00:00", [50000, "KRW"], [36, "USD"]),
			travelRow("22 10:00:00", "Diner", -18, "USD"),
		),
	)

	expect((await travelled()).map(([, , ...money]) => money)).toEqual([
		[100, "KRW", 100000],
		[-100, undefined, undefined],
		[50, "USD", 36],
		[-50, "KRW", -50000],
		[-25, "USD", -18],
	])
})

test("Import: a later Revolut file spends at the Account's average cost, and a completed copy keeps its Pending Statement's value", async () => {
	const bakery = (state: string) => travelRow("20 12:00:00", "Bakery", -10000, "KRW", { state })
	await revolut(
		travelFile(...exchange("20 10:00:00", [100, "SGD"], [100000, "KRW"]), bakery("PENDING")),
	)
	const dearer = exchange("21 10:00:00", [200, "SGD"], [100000, "KRW"])

	expect(await revolut(travelFile(...dearer, bakery("COMPLETED")))).toEqual(added(2, 0, 1))
	expect(await revolut(travelFile(travelRow("22 10:00:00", "Cafe", -9000, "KRW")))).toEqual(
		added(1),
	)
	const values = (await travelled()).filter(([, name]) => name === "Bakery" || name === "Cafe")
	expect(values.map(row => row[2])).toEqual([-10, -13.74])
})

test("Import: foreign money without any rate paid asks for one, writes nothing until then, and an unknown currency is refused", async () => {
	const gift = travelFile(
		travelRow("10 10:10:00", "Transfer from ALEX", 5000, "KRW", { type: "Transfer" }),
	)
	const before = await counts()
	expect(await fieldErrors(revolut(gift))).toEqual({
		"rates.KRW": ["Enter an amount of KRW and what it cost you in SGD."],
	})
	expect(
		await fieldErrors(revolut(travelFile(travelRow("10 10:10:00", "Shop", -5, "XYZ")))),
	).toEqual({ files: ["This export contains an unsupported currency: XYZ."] })
	expect(await counts()).toEqual(before)

	await importStatements({
		bank: "Revolut",
		file: gift,
		accountId: "revolut-1",
		accountName: "Account",
		rates: [{ currency: "KRW", amount: 100, native_amount: 100000 }],
	})
	expect((await travelled()).map(row => row[2])).toEqual([5])
})

test("Import: a Revolut file exported in another time zone matches the stored Statements and keeps their clock", async () => {
	const home = travelFile(
		travelRow("01 10:05:20", "Deposit", 100, "SGD", { type: "Topup" }),
		travelRow("01 14:15:40", "Tea shop", -4.2),
		travelRow("03 09:30:00", "Snacks", -1.5),
	)
	const abroad = travelFile(
		travelRow("01 11:05:20", "Top Up", 100, "SGD", { type: "Topup" }),
		travelRow("01 15:15:40", "Tea shop", -4.2),
		travelRow("03 10:30:00", "Snacks", -1.5),
		travelRow("24 00:20:00", "Taxi", -9),
	)
	await revolut(home)

	expect(await revolut(abroad)).toEqual(added(1, 3))
	expect((await travelled()).at(-1)?.slice(0, 2)).toEqual(["23 23:20", "Taxi"])
	expect(await revolut(abroad)).toEqual(added(0, 4))
})

test("Import: one Revolut row at another hour is a new Statement, not a sign of another time zone", async () => {
	await revolut(travelFile(travelRow("01 08:00:00", "Bus", -2)))
	expect(await revolut(travelFile(travelRow("01 18:00:00", "Bus", -2)))).toEqual(added(1))
	expect((await travelled()).map(([time]) => time)).toEqual(["01 08:00", "01 18:00"])
})

test("Import: Revolut files that each miss rows import together as one, whatever their order or clock", async () => {
	const spent = (hour: number, minute: string, name: string, amount: number, state = "PENDING") =>
		travelRow(`10 ${hour}:${minute}`, name, amount, "KRW", { state })
	const [won = "", dollars = ""] = exchange("10 11:00:00", [400, "SGD"], [440000, "KRW"])
	const [wonHome = "", dollarsHome = ""] = exchange("10 10:00:00", [400, "SGD"], [440000, "KRW"])
	// The combined export is older and on another clock, as Revolut gave it.
	const both = travelFile(won, dollars, spent(11, "30:00", "Cafe", -12000))
	const wonOnly = travelFile(
		wonHome,
		spent(10, "30:00", "Cafe", -12000, "COMPLETED"),
		spent(18, "45:00", "Stationery", -3000),
	)
	const dollarsOnly = travelFile(travelRow("01 10:05:20", "Top Up", 450), dollarsHome)
	await revolut(travelFile(travelRow("01 10:05:20", "Top Up", 450)))

	const expected = [
		["01 10:05", "Top Up", 450, undefined, undefined],
		["10 10:00", "Exchanged to KRW", 400, "KRW", 440000],
		["10 10:00", "Exchanged to KRW", -400, undefined, undefined],
		["10 10:30", "Cafe", -10.91, "KRW", -12000],
		["10 18:45", "Stationery", -2.73, "KRW", -3000],
	]
	expect(await revolut([both, wonOnly, dollarsOnly])).toEqual(added(4, 4))
	expect((await travelled()).sort()).toEqual(expected.sort())
	expect((await listStatements({ is_pending: true })).map(s => s.description)).toEqual([
		"Stationery",
	])
	expect(await revolut([dollarsOnly, wonOnly])).toEqual(added(0, 5))
})

test("Import: the two sides of an exchange in separate Revolut files give its rate, and a reverted row in either file is left out", async () => {
	const [won = "", dollars = ""] = exchange("10 11:00:00", [400, "SGD"], [400000, "KRW"])
	const shop = (state: string) => travelRow("23 13:00:00", "Shop", -1000, "KRW", { state })
	expect(
		await revolut([
			travelFile(won, shop("PENDING")),
			travelFile(dollars),
			travelFile(shop("REVERTED")),
		]),
	).toEqual(added(2, 2))
	expect((await travelled()).map(row => row[2]).sort()).toEqual([-400, 400])
})

test("Import: identical rows inside one Revolut file stay apart when another file repeats them", async () => {
	const tap = travelRow("23 13:00:00", "Bus", -2)
	expect(await revolut([travelFile(tap, tap), travelFile(tap)])).toEqual(added(2, 1))
})

const taps = (...states: string[]) =>
	travelFile(...states.map(state => travelRow("12 08:00:00", "Tram", -3, "SGD", { state })))
const trams = async (): Promise<string[]> =>
	(await listStatements({ account_id: "revolut-1" }))
		.filter(s => s.description === "Tram")
		.map(s => (s.is_pending ? "PENDING" : "COMPLETED"))
		.sort()
const storeTrams = (...rows: [id: string, is_pending: number][]) =>
	db.statements.bulkAdd(
		rows.map(([id, is_pending]) => ({
			...{ ...saved(id, "Tram", "2026-12-12 08:00", 0), account_id: "revolut-1" },
			...{ amount: -3, is_pending },
		})),
	)
const allocate = (title: string, statementId: string, amount = -3) =>
	createRecord({
		title,
		amount,
		datetime: "2026-12-12T08:00",
		categoryId: "c",
		allocations: [{ statementId, amount }],
	})
const allocations = async () =>
	(await db.allocations.toArray()).map(a => [a.statement_id, a.amount]).sort()

test("Import: a completed Revolut row confirms its Pending Statement with the user's value and Allocations", async () => {
	const lunch = (state: string) => travelRow("12 13:00:00", "Noodles", -9000, "KRW", { state })
	const won = exchange("12 10:00:00", [100, "SGD"], [100000, "KRW"])
	await revolut(travelFile(...won, lunch("PENDING")))
	const [pending] = await listStatements({ is_pending: true })
	await updateStatement(pending.id, {
		account_id: "revolut-1",
		datetime: "2026-12-12T13:00",
		description: "Noodles",
		amount: -8.5,
		currency: "KRW",
		native_amount: -9000,
	})
	await allocate("Lunch", pending.id, -8.5)

	expect(await revolut(travelFile(...won, lunch("COMPLETED")))).toEqual(added(0, 2, 1))
	expect((await listStatements()).filter(s => s.description === "Noodles")).toMatchObject([
		{ id: pending.id, is_pending: false, amount: -8.5, native_amount: -9000 },
	])
	expect(await allocations()).toEqual([[pending.id, -8.5]])
	expect((await listAccounts()).find(a => a.id === "revolut-1")?.balance).toBe(-8.5)
})

test("Import: identical Revolut payments both survive while one is pending, and complete one by one", async () => {
	expect(await revolut(taps("PENDING", "COMPLETED"))).toEqual(added(2))
	expect(await revolut(taps("COMPLETED", "PENDING"))).toEqual(added(0, 2))
	expect(await trams()).toEqual(["COMPLETED", "PENDING"])
	expect(await revolut(taps("COMPLETED", "COMPLETED"))).toEqual(added(0, 1, 1))
	expect(await trams()).toEqual(["COMPLETED", "COMPLETED"])
})

test("Import: a Revolut file holding one more identical payment confirms the stored one and adds the other", async () => {
	await revolut(taps("PENDING"))
	expect(await revolut(taps("COMPLETED", "PENDING"))).toEqual(added(1, 0, 1))
	expect(await trams()).toEqual(["COMPLETED", "PENDING"])
})

test("Import: an older Revolut file neither adds a Pending copy back nor makes a Confirmed Statement pending", async () => {
	await revolut(taps("COMPLETED", "COMPLETED"))
	expect(await revolut(taps("PENDING"))).toEqual(added(0, 1))
	expect(await revolut(taps("PENDING", "COMPLETED"))).toEqual(added(0, 2))
	expect(await trams()).toEqual(["COMPLETED", "COMPLETED"])
	expect(await revolut(taps("PENDING", "COMPLETED", "PENDING"))).toEqual(added(1, 2))
	expect(await trams()).toEqual(["COMPLETED", "COMPLETED", "PENDING"])
})

test("Import: Revolut files listing identical payments in different orders keep one pending and one completed", async () => {
	expect(await revolut([taps("COMPLETED", "PENDING"), taps("PENDING", "COMPLETED")])).toEqual(
		added(2, 2),
	)
	expect(await trams()).toEqual(["COMPLETED", "PENDING"])
})

test("Import: importing a Revolut file again clears a leftover Pending copy and keeps the Allocations of either one", async () => {
	await revolut(travelFile(travelRow("11 08:00:00", "Top Up", 50)))
	for (const allocated of ["none", "pending", "confirmed"]) {
		await db.statements.filter(s => s.description === "Tram").delete()
		await db.allocations.clear()
		await storeTrams(["pending", 1], ["confirmed", 0])
		if (allocated !== "none") await allocate("Ride", allocated)

		expect(await revolut(taps("COMPLETED"))).toEqual(added(0, 0, 1))
		const left = (await listStatements()).filter(s => s.description === "Tram")
		expect(left.map(s => [s.id, s.is_pending])).toEqual([["confirmed", false]])
		expect(await allocations()).toEqual(allocated === "none" ? [] : [["confirmed", -3]])
		expect((await listAccounts()).find(a => a.id === "revolut-1")?.balance).toBe(47)
	}
})

test("Import: a leftover Pending copy pairs with the Confirmed Statement that has room for its Allocations", async () => {
	await revolut(travelFile(travelRow("11 08:00:00", "Top Up", 50)))
	await storeTrams(["first", 0], ["pending", 1], ["second", 0])
	await allocate("Ride", "first")
	await allocate("Ride back", "pending")

	expect(await revolut(taps("COMPLETED", "COMPLETED"))).toEqual(added(0, 1, 1))
	expect(await trams()).toEqual(["COMPLETED", "COMPLETED"])
	expect(await allocations()).toEqual([
		["first", -3],
		["second", -3],
	])
})

test("Import: of two Pending copies with one left over, the one without Allocations goes", async () => {
	await revolut(travelFile(travelRow("11 08:00:00", "Top Up", 50)))
	await storeTrams(["first", 0], ["second", 0], ["bare", 1], ["allocated", 1])
	await allocate("Ride", "allocated")

	expect(await revolut(taps("COMPLETED", "COMPLETED", "PENDING"))).toEqual(added(0, 2, 1))
	expect((await listStatements({ is_pending: true })).map(s => s.id)).toEqual(["allocated"])
	expect(await trams()).toEqual(["COMPLETED", "COMPLETED", "PENDING"])
	expect(await allocations()).toEqual([["allocated", -3]])
})

test("Import: a Pending copy stays when both copies have Allocations, their values differ or the file does not settle it", async () => {
	await revolut(travelFile(travelRow("11 08:00:00", "Top Up", 50)))
	await storeTrams(["pending", 1], ["confirmed", 0])
	const both = ["COMPLETED", "PENDING"]

	expect(await revolut(taps("PENDING"))).toEqual(added(0, 1))
	expect(await trams()).toEqual(both)
	expect(await revolut(taps("COMPLETED", "REVERTED"))).toEqual(added(0, 2))
	expect(await trams()).toEqual(both)

	await allocate("Ride", "pending")
	await allocate("Ride again", "confirmed")
	expect(await revolut(taps("COMPLETED"))).toEqual(added(0, 1))
	expect(await trams()).toEqual(both)
	expect(await allocations()).toEqual([
		["confirmed", -3],
		["pending", -3],
	])

	await db.allocations.clear()
	const won = { currency: "KRW" as const, native_amount: -3000 }
	await db.statements.update("pending", { ...won, amount: -2.5 })
	await db.statements.update("confirmed", won)
	const file = travelFile(travelRow("12 08:00:00", "Tram", -3000, "KRW"))
	expect(await revolut(file)).toEqual(added(0, 1))
	expect(await trams()).toEqual(both)
})

test("Importer: with another base currency, a bank that only exports SGD is refused and imports nothing", async () => {
	const before = await db.statements.count()
	try {
		setBaseCurrency("USD")
		expect(await validationErrors(() => dbs(dbsFile("Salary")))).toEqual({
			files: ["This bank's exports are in SGD, but your base currency is USD."],
		})
	} finally {
		setBaseCurrency("SGD")
	}
	expect(await db.statements.count()).toBe(before)
})

/** How many requests of each kind `run` makes to each table. */
async function requests(run: () => Promise<unknown>) {
	const made: Record<string, number> = {}
	const counted =
		<A extends unknown[], R>(name: string, request: (...args: A) => R) =>
		(...args: A) => {
			made[name] = (made[name] ?? 0) + 1
			return request(...args)
		}
	db.close()
	db.use({
		stack: "dbcore",
		name: "count",
		create: core => ({
			...core,
			table: name => {
				const table = core.table(name)
				return {
					...table,
					get: counted(`${name} get`, table.get),
					getMany: counted(`${name} getMany`, table.getMany),
					query: counted(`${name} query`, table.query),
					openCursor: counted(`${name} openCursor`, table.openCursor),
					mutate: counted(`${name} mutate`, table.mutate),
				}
			},
		}),
	})
	await db.open()
	try {
		await run()
		return made
	} finally {
		db.close()
		db.unuse({ stack: "dbcore", name: "count" })
		await db.open()
	}
}

const spending = (count: number, state = "COMPLETED", currency = "SGD") =>
	Array.from({ length: count }, (_, i) => {
		const minute = String(i % 60).padStart(2, "0")
		const hour = String(Math.floor(i / 60) % 24).padStart(2, "0")
		const day = String(11 + Math.floor(i / 1440)).padStart(2, "0")
		return travelRow(`${day} ${hour}:${minute}:00`, `Shop ${i % 9}`, -5, currency, { state })
	})

test("Import: a longer file makes no more database requests, whether its rows are new, known or completed", async () => {
	const imports = async (count: number) => {
		await db.statements.clear()
		const bank = csv("uob.csv", [
			"Account Number:,123456",
			"Account Type:,Savings",
			"Transaction Date,Transaction Description,Withdrawal,Deposit",
			...Array.from({ length: count }, (_, i) => `${1 + (i % 28)} Jul 2026,Shop ${i},4,`),
		])
		const pending = travelFile(...spending(count, "PENDING"))
		const completed = travelFile(...spending(count))
		const made = []
		for (const run of [
			() => uob(bank),
			() => uob(bank),
			() => revolut(pending),
			() => revolut(completed),
			() => revolut(completed),
		])
			made.push(await requests(run))
		return made
	}

	// The first import also opens the Account.
	await imports(1)
	expect(await imports(200)).toEqual(await imports(20))
})

test("Import: reading a long file hands the thread back to the page, and never inside the transaction", {
	timeout: 30_000,
}, async () => {
	const inside: boolean[] = []
	Object.assign(globalThis, {
		scheduler: { yield: async () => void inside.push(Dexie.currentTransaction !== null) },
	})
	try {
		expect(await revolut(travelFile(...spending(4000)))).toEqual(added(4000))
	} finally {
		Reflect.deleteProperty(globalThis, "scheduler")
	}
	expect(inside.length).toBeGreaterThan(0)
	expect(inside).not.toContain(true)
})

test("Import: overlapping Revolut files read each row's date once, and its description a few times, however many rows they hold", async () => {
	const dates = [spyOn(Date, "parse"), spyOn(DateTime, "fromFormat")]
	const descriptions = spyOn(String.prototype, "trim")
	const calls = (...spies: { mock: { calls: unknown[] } }[]) =>
		spies.reduce((sum, { mock }) => sum + mock.calls.length, 0)
	try {
		const rows = Array.from({ length: 30 }, (_, i) =>
			exchange(`${11 + (i % 15)} 09:${10 + i}:00`, [100, "SGD"], [100000, "KRW"]),
		).flat()
		const file = travelFile(...rows, ...spending(300, "COMPLETED", "KRW"))
		expect(await revolut([file, file])).toEqual(added(360, 360))
		expect(calls(...dates)).toBeLessThanOrEqual(720)
		expect(calls(descriptions)).toBeLessThan(720 * 10)
	} finally {
		for (const spy of [...dates, descriptions]) spy.mockRestore()
	}
})

test("Import: a base currency changed while a file is read leaves the file in one currency", {
	timeout: 30_000,
}, async () => {
	let turns = 0
	Object.assign(globalThis, {
		scheduler: {
			yield: async () => {
				if (!turns++) setBaseCurrency("USD")
			},
		},
	})
	try {
		const rates = [{ currency: "SGD" as const, amount: 3, native_amount: 4 }]
		await importStatements({
			bank: "Revolut",
			file: travelFile(...spending(4000)),
			accountId: "revolut-1",
			accountName: "Account",
			rates,
		})
	} finally {
		Reflect.deleteProperty(globalThis, "scheduler")
		setBaseCurrency("SGD")
	}
	expect(turns).toBeGreaterThan(0)
	const imported = await db.statements.where("account_id").equals("revolut-1").toArray()
	expect([...new Set(imported.map(s => `${s.currency} ${s.amount}`))]).toEqual(["undefined -5"])
})

test("Import: a clock that moves a date out of the years 0000 to 9999 refuses the file and writes nothing", async () => {
	const row = (started: string, name: string) =>
		`Card Payment,Current,${started},,${name},-3,0,SGD,COMPLETED,`
	await revolut(travelFile(row("2026-03-01 08:00:01", "Bus"), row("2026-03-02 09:00:02", "Tea")))
	const before = await db.statements.toArray()
	for (const [bus, tea, odd] of [
		["2026-03-01 07:00:01", "2026-03-02 08:00:02", "9999-12-31 23:30:00"],
		["2026-03-01 09:00:01", "2026-03-02 10:00:02", "0000-01-01 00:00:00"],
	] as const)
		expect(
			await fieldErrors(
				revolut(travelFile(row(bus, "Bus"), row(tea, "Tea"), row(odd, "Odd"))),
			),
		).toEqual({ files: ["A Statement date is invalid."] })
	expect(await db.statements.toArray()).toEqual(before)
})

test("Import: an unchanged file announces no change to the workspace", async () => {
	const file = travelFile(...spending(3))
	await revolut(file)
	await uob(uobFile("Salary"))
	const changes: string[] = []
	const heard = (parts: object) => void changes.push(...Object.keys(parts))
	Dexie.on("storagemutated", heard)
	try {
		expect(await revolut(file)).toEqual(added(0, 3))
		expect(await uob(uobFile("Salary"))).toEqual(added(0, 1))
		expect(changes).toEqual([])
		await uob(uobFile("Bonus"))
		expect(changes).not.toEqual([])
	} finally {
		Dexie.on("storagemutated").unsubscribe(heard)
	}
})

test("Import: two overlapping Revolut files that share an impossible date are refused and write nothing", async () => {
	await revolut(travelFile(...spending(2)))
	const before = await db.statements.toArray()
	const row = "Card Payment,Current,2026-02-30 08:00:00,,Bus,-3,0,SGD,COMPLETED,"
	const moved = travelFile(
		travelRow("11 01:00:00", "Shop 0", -5),
		travelRow("11 01:01:00", "Shop 1", -5),
		row,
	)
	expect(await fieldErrors(revolut([moved, moved]))).toEqual({
		files: ["A Statement date is invalid."],
	})
	expect(await db.statements.toArray()).toEqual(before)
})

test("Import preview: dry-run reports counts, masked descriptions, new Accounts and writes nothing", async () => {
	const before = await counts()
	const file = dbsFile("CARD 1111-2222-3333-4444")
	const preview = await previewImport({ bank: "DBS", files: [file, file] })

	expect(await counts()).toEqual(before)
	expect(preview.imported).toBe(1)
	expect(preview.skipped).toBe(1)
	expect(preview.reindexed).toBe(0)
	expect(preview.confirmed).toBe(0)
	expect(preview.accounts).toEqual([{ id: "123456", name: "Saved", is_new: false }])
	expect(preview.rows.map(row => [row.kind, row.reason, row.description])).toEqual([
		["new", undefined, "CARD XXXX-XXXX-XXXX-4444"],
		["skipped", "duplicate_in_files", "CARD XXXX-XXXX-XXXX-4444"],
	])

	const newAccountPreview = await previewImport({
		bank: "OCBC",
		files: [ocbcFile("New Account Coffee")],
	})
	expect(await counts()).toEqual(before)
	expect(newAccountPreview.accounts).toEqual([
		{ id: "987654", name: "FRANK Account", is_new: true },
	])
})

test("Import preview: Revolut reports pending confirmations, reverted rows and missing foreign rates without writing", async () => {
	await revolut(revolutFile([revolutRow("Tram", "PENDING")]))
	const before = await db.statements.toArray()

	const won = new File(
		[
			[
				"Type,State,Started Date,Description,Amount,Fee,Currency",
				"Card Payment,COMPLETED,2026-07-31 12:00:00,Tram,0.12,0,SGD",
				"Card Payment,PENDING,2026-07-31 13:00:00,Cafe,-5000,0,KRW",
				"Card Payment,REVERTED,2026-07-31 14:00:00,Cancelled,-10,0,SGD",
			].join("\n"),
		],
		"revolut-trip.csv",
		{ type: "text/csv" },
	)

	const unrated = await previewImport({
		bank: "Revolut",
		file: won,
		accountId: "revolut-1",
	})
	expect(await db.statements.toArray()).toEqual(before)
	expect(unrated.imported).toBe(1)
	expect(unrated.pending_imported).toBe(1)
	expect(unrated.confirmed).toBe(1)
	expect(unrated.skipped).toBe(1)
	expect(unrated.missing_rates).toEqual(["KRW"])
	expect(unrated.rows.find(r => r.description === "Cafe")?.has_base_value).toBe(false)
	expect(unrated.rows.find(r => r.description === "Tram")?.kind).toBe("confirmed")
	expect(unrated.rows.find(r => r.description === "Cancelled")).toMatchObject({
		kind: "skipped",
		reason: "reverted",
	})

	const rated = await previewImport({
		bank: "Revolut",
		file: won,
		accountId: "revolut-1",
		rates: [{ currency: "KRW", native_amount: 100000, amount: 100 }],
	})
	expect(rated.missing_rates).toEqual([])
	expect(rated.rows.find(r => r.description === "Cafe")).toMatchObject({
		kind: "new",
		is_pending: true,
		has_base_value: true,
		amount: -5,
		currency: "KRW",
		native_amount: -5000,
	})
})

/** Previews and then imports: both must tell the same, and count exactly the rows they list. */
async function reviewed(input: StatementFile) {
	const before = await db.statements.toArray()
	const { missing_rates, rate_errors, ...preview } = await previewImport(input)
	expect(await db.statements.toArray()).toEqual(before)
	const receipt = await commitImport(input)
	expect(preview).toEqual(receipt)
	expect(missing_rates).toEqual([])
	expect(rate_errors).toEqual({})
	const count = (...kinds: string[]) => receipt.rows.filter(r => kinds.includes(r.kind)).length
	expect(receipt).toMatchObject({
		imported: count("new"),
		confirmed: count("confirmed", "removed"),
		removed: count("removed"),
		reindexed: count("reindexed"),
		skipped: count("skipped"),
	})
	return receipt
}
const reviewedRevolut = (...file: File[]) =>
	reviewed({ bank: "Revolut", file, accountId: "revolut-1", accountName: "Account" })

test("Import preview: a Manual Account is refused before the review, with the same reason as the import", async () => {
	const wallet = await createManualAccount({ name: "Cash", balance: 10 })
	const file = revolutFile([revolutRow("Coffee")])
	for (const accountName of [undefined, "Account"]) {
		const input = { bank: "Revolut" as const, file, accountId: wallet.id, accountName }
		const refused = await fieldErrors(previewImport(input))
		expect(refused).toEqual(await fieldErrors(importStatements(input)))
		expect(Object.keys(refused ?? {})).toEqual([accountName ? "files" : "account_select"])
	}
})

test("Import receipt: every row two Revolut files share is listed as repeated, beside those already here and reverted", async () => {
	await revolut(travelFile(travelRow("10 08:00:00", "Bus", -2)))
	const shared = [
		travelRow("10 08:00:00", "Bus", -2),
		travelRow("11 08:00:00", "Tea", -3),
		travelRow("12 08:00:00", "Shop", -1000, "KRW", { state: "REVERTED" }),
	]
	const receipt = await reviewedRevolut(
		travelFile(...shared),
		travelFile(...shared, travelRow("13 08:00:00", "Cake", -4)),
	)
	expect(receipt.rows.map(r => [r.description, r.reason ?? r.kind]).sort()).toEqual([
		["Bus", "already_here"],
		["Bus", "duplicate_in_files"],
		["Cake", "new"],
		["Shop", "duplicate_in_files"],
		["Shop", "reverted"],
		["Tea", "duplicate_in_files"],
		["Tea", "new"],
	])
	const shops = receipt.rows.filter(r => r.description === "Shop")
	expect(shops.map(r => [r.has_base_value, r.native_amount])).toEqual([
		[false, -1000],
		[false, -1000],
	])
})

test("Import receipt: confirming in place keeps Allocations, and removing a Pending copy moves them", async () => {
	await revolut(travelFile(travelRow("11 08:00:00", "Top Up", 50)))
	await storeTrams(["pending", 1])
	await allocate("Ride", "pending")
	const kept = await reviewedRevolut(taps("COMPLETED"))
	expect(kept.rows).toMatchObject([{ kind: "confirmed", allocation_count: 1, is_pending: false }])

	await db.statements.where("id").equals("pending").delete()
	await db.allocations.clear()
	await storeTrams(["copy", 1], ["bank", 0], ["other", 0])
	await allocate("Ride back", "copy")
	const moved = await reviewedRevolut(taps("COMPLETED", "COMPLETED"))
	expect(moved.rows.map(r => [r.kind, r.allocation_count ?? 0]).sort()).toEqual([
		["removed", 1],
		["skipped", 0],
	])
	expect(await allocations()).toEqual([["bank", -3]])
})

test("Import preview: money spent after a Pending copy goes is valued as the import values it", async () => {
	const won = exchange("10 11:00:00", [100, "SGD"], [100000, "KRW"])
	await revolut(travelFile(...won))
	const tram = { currency: "KRW" as const, native_amount: -50000, amount: -10 }
	await storeTrams(["copy", 1], ["bank", 0])
	await db.statements.where("id").anyOf("copy", "bank").modify(tram)
	const receipt = await reviewedRevolut(
		travelFile(
			travelRow("12 08:00:00", "Tram", -50000, "KRW"),
			travelRow("13 08:00:00", "Cafe", -5000, "KRW"),
		),
	)
	expect(receipt.rows.map(r => [r.description, r.kind, r.amount])).toEqual([
		["Cafe", "new", -9],
		["Tram", "removed", -10],
	])
})

test("Import receipt: it tells what was stored, not what an earlier preview expected", async () => {
	const input = { bank: "OCBC" as const, files: [ocbcFile("Coffee")] }
	const preview = await previewImport(input)
	expect(preview).toMatchObject({ imported: 1, accounts: [{ is_new: true }] })

	await ocbc(ocbcFile("Coffee"))
	const receipt = await commitImport(input)
	expect(receipt).toMatchObject({ ...added(0, 1), accounts: [{ is_new: false }] })
	expect(receipt.rows).toMatchObject([{ kind: "skipped", reason: "already_here" }])
})

test("Import receipt: renumbered days and repeated rows across bank files are told once each", async () => {
	const day = (...names: string[]) =>
		csv("uob.csv", [
			"Account Number:,123456",
			"Account Type:,Savings",
			"Transaction Date,Transaction Description,Withdrawal,Deposit",
			...names.map(name => `14 Oct 2026,${name},4,`),
		])
	await uob(day("Lunch", "Tea"))
	const reordered = await reviewed({ bank: "UOB", files: [day("Tea", "Lunch")] })
	expect(reordered.rows.map(r => [r.description, r.kind, r.is_renamed])).toEqual([
		["Tea", "reindexed", false],
		["Lunch", "reindexed", false],
	])

	const numbered = await reviewed({ bank: "UOB", files: [day("Tea", "Tea", "Lunch")] })
	expect(numbered.rows.filter(r => r.is_renamed)).toHaveLength(1)
	expect(numbered).toMatchObject({ imported: 1 })

	const empty = await reviewed({ bank: "UOB", files: [day()] })
	expect(empty).toMatchObject({ ...added(0), rows: [] })
})

test("Import preview: a rate is tried again without reading the file again, and one with opposite signs says why", async () => {
	const gift = travelFile(travelRow("10 10:10:00", "Transfer from ALEX", 5000, "KRW"))
	const read = spyOn(gift, "text")
	const asked = (amount: number, native_amount: number) =>
		previewImport({
			bank: "Revolut",
			file: gift,
			accountId: "revolut-1",
			accountName: "Account",
			rates: [{ currency: "KRW", amount, native_amount }],
		})
	expect((await asked(0, 0)).rate_errors).toEqual({
		"rates.KRW": ["Enter an amount of KRW and what it cost you in SGD."],
	})
	expect((await asked(-100, 100000)).rate_errors).toEqual({
		"rates.KRW": ["The KRW amount and SGD value must have the same sign."],
	})
	expect((await asked(100, 100000)).rows).toMatchObject([{ amount: 5, has_base_value: true }])
	expect(read).toHaveBeenCalledTimes(1)
})

test("Import preview: nothing it does reaches live queries or the table hooks that Drive sync listens to", async () => {
	await revolut(revolutFile([revolutRow("Tram", "PENDING")]))
	const heard: string[] = []
	const hear = () => void heard.push("write")
	Dexie.on("storagemutated", hear)
	db.statements.hook("creating", hear)
	db.statements.hook("updating", hear)
	db.accounts.hook("creating", hear)
	try {
		const file = revolutFile([revolutRow("Tram"), revolutRow("Tea")])
		await previewImport({ bank: "Revolut", file, accountId: "revolut-1" })
		await previewImport({ bank: "OCBC", files: [ocbcFile("Coffee")] })
		expect(heard).toEqual([])
	} finally {
		Dexie.on("storagemutated").unsubscribe(hear)
		db.statements.hook("creating").unsubscribe(hear)
		db.statements.hook("updating").unsubscribe(hear)
		db.accounts.hook("creating").unsubscribe(hear)
	}
})
