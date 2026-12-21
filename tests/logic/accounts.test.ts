import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import { ensureAccount, getAccount, listAccounts, updateAccount } from "@/logic/accounts"
import { createPendingStatement } from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

// Today is 15 October 2026, so the last 30 days run from 15 September.
workspace("empty")

beforeEach(async () => {
	await db.accounts.bulkAdd([
		{ id: "dbs", name: "Everyday", opening_balance: 0, closed_at: null, bank: "DBS" },
		{ id: "uob", name: "One Card", opening_balance: 0, closed_at: null, bank: "UOB" },
		{ id: "dbs-2", name: "Bonus", opening_balance: 0, closed_at: null, bank: "DBS" },
	])
	await db.categories.add({
		id: "misc",
		name: "Misc",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

const imported = (id: string, datetime: string, amount: number, account_id = "dbs") =>
	db.statements.add({
		id,
		account_id,
		datetime,
		description: id,
		amount,
		index: 0,
		is_pending: 0,
	})

test("Account: the 30-day figures ignore future Pending Statements", async () => {
	await createPendingStatement({
		account_id: "dbs",
		datetime: "2026-11-04T12:00",
		amount: -50,
		description: "Concert tickets",
	})
	const account = await getAccount("dbs")
	expect(account).toMatchObject({
		outflow_30d: 0,
		inflow_30d: 0,
		pending_count: 1,
		statements_count: 1,
	})
})

test("Account: counts, last activity and money in and out over the last 30 days", async () => {
	await imported("old", "2026-09-14 23:59", -1000) // a day before the window
	await imported("first-day", "2026-09-15 00:00", -10.1)
	await imported("salary", "2026-10-01 09:00", 5200)
	await imported("lunch", "2026-10-15 12:00", -20.25)
	await imported("elsewhere", "2026-10-10 12:00", -99, "uob")
	await createRecord({
		title: "Lunch",
		amount: -20.25,
		datetime: "2026-10-15T12:00",
		categoryId: "misc",
		allocations: [{ statementId: "lunch", amount: -20.25 }],
	})

	const dbs = await getAccount("dbs")
	expect(dbs).toMatchObject({
		statements_count: 4,
		unallocated_count: 3,
		pending_count: 0,
		last_activity: "2026-10-15 12:00",
		inflow_30d: 5200,
		outflow_30d: 30.35,
	})
	expect((await listAccounts()).find(a => a.id === "dbs")).toMatchObject(dbs)
	expect(await getAccount("dbs-2")).toMatchObject({
		statements_count: 0,
		unallocated_count: 0,
		last_activity: null,
		outflow_30d: 0,
	})
	expect((await getAccount("uob")).outflow_30d).toBe(99)
	await expect(getAccount("gone")).rejects.toThrow("Account not found.")
})

test("Accounts list: ordered by bank then name, and searched by name, bank or id", async () => {
	expect((await listAccounts()).map(a => a.id)).toEqual(["dbs-2", "dbs", "uob"])
	expect((await listAccounts("  one ")).map(a => a.id)).toEqual(["uob"])
	expect((await listAccounts("DBS")).map(a => a.id)).toEqual(["dbs-2", "dbs"])
	expect((await listAccounts("dbs-2")).map(a => a.id)).toEqual(["dbs-2"])
	expect(await listAccounts("nothing")).toEqual([])
})

test("Account: renaming needs a name, and an import adds a missing Account once without renaming it", async () => {
	expect((await updateAccount("dbs", { name: " Daily " })).name).toBe("Daily")
	await expect(updateAccount("dbs", { name: " " })).rejects.toBeInstanceOf(ValidationError)
	expect((await getAccount("dbs")).name).toBe("Daily")
	await expect(updateAccount("gone", { name: "Ghost" })).rejects.toThrow("Account not found.")

	await ensureAccount("ocbc", "360", "OCBC")
	await ensureAccount("ocbc", "Renamed", "OCBC")
	await ensureAccount("dbs", "Other", "DBS")
	expect(await getAccount("ocbc")).toMatchObject({
		name: "360",
		bank: "OCBC",
		opening_balance: 0,
		closed_at: null,
	})
	expect((await getAccount("dbs")).name).toBe("Daily")
})
