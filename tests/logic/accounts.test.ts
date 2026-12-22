import { beforeEach, expect, setSystemTime, test } from "bun:test"
import { db } from "@/data/db"
import {
	ACCOUNT_FILTERS,
	ensureAccount,
	getAccount,
	listAccounts,
	parseAccountFilters,
	updateAccount,
} from "@/logic/accounts"
import { clearParams, countFilters } from "@/logic/filter-params"
import { createPendingStatement } from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { NOW, workspace } from "../support/database"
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

/** Saves the Account dialog for `id` with `fields` over an open Account named Everyday. */
const edit = (id: string, fields: Partial<Parameters<typeof updateAccount>[1]>) =>
	updateAccount(id, { name: "Everyday", closed: false, ...fields })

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
	expect((await listAccounts({ query: "  one " })).map(a => a.id)).toEqual(["uob"])
	expect((await listAccounts({ query: "DBS" })).map(a => a.id)).toEqual(["dbs-2", "dbs"])
	expect((await listAccounts({ query: "dbs-2" })).map(a => a.id)).toEqual(["dbs-2"])
	expect(await listAccounts({ query: "nothing" })).toEqual([])
})

test("Account: renaming needs a name, and an import adds a missing Account once without renaming it", async () => {
	expect((await edit("dbs", { name: " Daily " })).name).toBe("Daily")
	await expect(edit("dbs", { name: " " })).rejects.toBeInstanceOf(ValidationError)
	expect((await getAccount("dbs")).name).toBe("Daily")
	await expect(edit("gone", { name: "Ghost" })).rejects.toThrow("Account not found.")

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

test("Account: the balance is the opening balance plus every Statement, Pending ones included", async () => {
	await imported("salary", "2026-10-01 09:00", 5200)
	await imported("rent", "2026-08-01 09:00", -1800.4)
	await imported("elsewhere", "2026-10-10 12:00", -99, "uob")
	await createPendingStatement({
		account_id: "dbs",
		datetime: "2026-10-14T12:00",
		amount: -12.35,
		description: "Hawker lunch",
	})
	expect((await getAccount("dbs")).balance).toBe(3387.25)

	await edit("dbs", { balance: 4387.35 })

	expect((await getAccount("dbs")).balance).toBe(4387.35)
	expect((await listAccounts()).map(a => [a.id, a.opening_balance, a.balance])).toEqual([
		["dbs-2", 0, 0],
		["dbs", 1000.1, 4387.35],
		["uob", 0, -99],
	])
})

test("Account: a current balance is worked back to the opening balance over the Statements held when it saves, and an edit without one keeps it", async () => {
	await imported("rent", "2026-08-01 09:00", -1800.4)
	await imported("elsewhere", "2026-10-10 12:00", -99, "uob")
	await edit("dbs", { balance: 0 })
	expect(await getAccount("dbs")).toMatchObject({ opening_balance: 1800.4, balance: 0 })

	await imported("salary", "2026-10-01 09:00", 5200.15)
	await edit("dbs", { name: "Daily" })
	expect(await getAccount("dbs")).toMatchObject({ opening_balance: 1800.4, balance: 5200.15 })

	await edit("dbs", { balance: 100.1 })
	expect(await getAccount("dbs")).toMatchObject({ opening_balance: -3299.65, balance: 100.1 })
	expect((await getAccount("uob")).opening_balance).toBe(0)
})

test("Account: the dialog needs a valid balance, and a closed Account keeps its first closing time until it opens again", async () => {
	const invalid = await edit("dbs", { balance: Number.NaN }).catch(cause => cause)
	expect(invalid).toBeInstanceOf(ValidationError)
	expect((invalid as ValidationError).errors).toEqual({
		balance: ["Enter a valid amount."],
	})
	expect(await getAccount("dbs")).toMatchObject({ opening_balance: 0, closed_at: null })

	await edit("dbs", { balance: -250.5, closed: true })
	const closed = { opening_balance: -250.5, closed_at: NOW.toISOString() }
	expect(await getAccount("dbs")).toMatchObject(closed)

	setSystemTime(new Date(NOW.getTime() + 86_400_000))
	await edit("dbs", { balance: -250.5, closed: true })
	expect(await getAccount("dbs")).toMatchObject(closed)
	await edit("dbs", { balance: -250.5 })
	expect((await getAccount("dbs")).closed_at).toBeNull()
	await edit("dbs", { closed: true })
	expect((await getAccount("dbs")).closed_at).toBe("2026-10-16T04:00:00.000Z")
})

test("Accounts list: the status filter shows Open or Closed Accounts, alone or with a search, and Clear drops it", async () => {
	await edit("dbs-2", { name: "Bonus", closed: true })
	const list = async (query: string) =>
		(
			await listAccounts({
				...parseAccountFilters(new URLSearchParams(query)),
				query: new URLSearchParams(query).get("query"),
			})
		).map(a => a.id)

	expect(await list("")).toEqual(["dbs-2", "dbs", "uob"])
	expect(await list("is_closed=false")).toEqual(["dbs", "uob"])
	expect(await list("is_closed=true")).toEqual(["dbs-2"])
	expect(await list("is_closed=1")).toEqual(["dbs-2", "dbs", "uob"])
	expect(await list("is_closed=false&query=dbs")).toEqual(["dbs"])
	expect(countFilters(ACCOUNT_FILTERS, new URLSearchParams("query=dbs&is_closed=true"))).toBe(2)
	expect(countFilters(ACCOUNT_FILTERS, new URLSearchParams("is_closed=all"))).toBe(1)
	expect(clearParams(ACCOUNT_FILTERS)).toEqual({ query: null, page: null, is_closed: null })
})
