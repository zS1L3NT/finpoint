import { beforeEach, expect, setSystemTime, test } from "bun:test"
import { db } from "@/data/db"
import {
	formatBalance,
	formatCurrency,
	formatRate,
	heldMoney,
	moneyIn,
	roundCurrency,
	spentAtRate,
	usualCurrency,
} from "@/lib/currencies"
import {
	createManualAccount,
	ensureAccount,
	getAccount,
	listAccounts,
	searchAccounts,
	updateAccount,
} from "@/logic/accounts"
import { createStatement } from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { NOW, workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { validationFields } from "../support/validation-errors"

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
	await createStatement({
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
		flows_30d: { SGD: { inflow: 5200, outflow: 30.35 } },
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

test("Accounts list: ordered by name whatever the bank, and searched by name, bank or id", async () => {
	await ensureAccount("ocbc", "cash", "OCBC")
	expect((await listAccounts()).map(a => a.id)).toEqual(["dbs-2", "ocbc", "dbs", "uob"])
	expect((await listAccounts("  one ")).map(a => a.id)).toEqual(["uob"])
	expect((await listAccounts("DBS")).map(a => a.id)).toEqual(["dbs-2", "dbs"])
	expect((await listAccounts("dbs-2")).map(a => a.id)).toEqual(["dbs-2"])
	expect(await listAccounts("nothing")).toEqual([])
})

test("Accounts list: searching the loaded Accounts answers as reading them with the search does", async () => {
	await ensureAccount("ocbc", "cash", "OCBC")
	await imported("salary", "2026-10-01 09:00", 5200)
	await edit("uob", { name: "One Card", closed: true })
	const accounts = await listAccounts()
	const loaded = structuredClone(accounts)
	for (const query of [undefined, null, "", "  ", "  one ", "DBS", "dbs-2", "a", "nothing"])
		expect(searchAccounts(accounts, query)).toEqual(await listAccounts(query))
	expect(accounts).toEqual(loaded)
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
	await createStatement({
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

test("Account: matching names and closing or reopening cannot change how an Account was created", async () => {
	await ensureAccount("bank", "Wallet", "DBS")
	const manual = await createManualAccount({ name: "Wallet", balance: 42 })
	expect(manual.id).not.toBe("bank")
	await expect(ensureAccount(manual.id, "Wallet", "DBS")).rejects.toThrow("Manual Account")
	for (const closed of [true, false]) {
		await edit(manual.id, { closed })
		await edit("bank", { closed })
		expect(await getAccount(manual.id)).toMatchObject({ origin: "manual", balance: 42 })
		expect(await getAccount("bank")).toMatchObject({ origin: "imported", balance: 0 })
	}
})

test("Currencies: any Account holds several at once, each with its own balance, and its total is their SGD value", async () => {
	const wallet = await createManualAccount({
		name: "YouTrip",
		balance: 50,
		currencies: [
			{ currency: "KRW", amount: 312.5, native_amount: 350000.4 },
			{ currency: "JPY", amount: 20, native_amount: 2400 },
		],
	})
	const statement = { datetime: "2026-10-14T12:00", description: "Shopping" }
	const spend = { ...statement, account_id: wallet.id }
	await createStatement({ ...spend, amount: -135.42, currency: "KRW", native_amount: -150000 })
	await createStatement({ ...spend, amount: -10, datetime: "2026-10-13T12:00" })
	const read = () => getAccount(wallet.id)
	const held = await read()
	expect(held).toMatchObject({
		balance: 237.08,
		currencies: [
			{ currency: "JPY", amount: 20, native_amount: 2400, statements_count: 0 },
			{ currency: "KRW", amount: 177.08, native_amount: 200000, statements_count: 1 },
		],
		outflow_30d: 145.42,
		flows_30d: {
			KRW: { inflow: 0, outflow: 150000 },
			SGD: { inflow: 0, outflow: 10 },
		},
	})
	expect(heldMoney(held)).toEqual({ amount: 40 })
	expect(formatBalance(held)).toBe("$237.08 ($40.00 · JP¥2,400 · ₩200,000)")
	expect(usualCurrency(held)).toBe("KRW")

	await edit(wallet.id, { name: "Travel" })
	expect(await read()).toMatchObject({ balance: 237.08, currencies: held.currencies })
	await edit(wallet.id, {
		balance: 45,
		currencies: [{ currency: "KRW", amount: 90, native_amount: 100000 }],
	})
	expect(await read()).toMatchObject({
		opening_balance: 55,
		opening_currencies: [{ currency: "KRW", amount: 225.42, native_amount: 250000 }],
		balance: 135,
		currencies: [{ currency: "KRW", amount: 90, native_amount: 100000 }],
	})
	await edit(wallet.id, {
		currencies: [{ currency: "KRW" }, { currency: "USD", amount: 0, native_amount: 0 }],
	})
	expect(await read()).toMatchObject({
		balance: 135,
		currencies: [
			{ currency: "KRW", amount: 90, native_amount: 100000 },
			{ currency: "USD", amount: 0, native_amount: 0 },
		],
	})
	await edit(wallet.id, { currencies: [] })
	expect((await read()).currencies).toMatchObject([
		{ currency: "KRW", amount: 90, native_amount: 100000 },
	])
})

test("Currencies: an Imported Account can hold them too, and one in SGD alone lists none", async () => {
	await createStatement({
		account_id: "dbs",
		datetime: "2026-10-14T12:00",
		description: "Seoul hotel",
		amount: -90,
		currency: "KRW",
		native_amount: -100000,
	})
	await edit("dbs", {
		balance: 500,
		currencies: [{ currency: "KRW", amount: 10, native_amount: 11000 }],
	})
	expect(await getAccount("dbs")).toMatchObject({
		bank: "DBS",
		opening_currencies: [{ currency: "KRW", amount: 100, native_amount: 111000 }],
		balance: 510,
		currencies: [{ currency: "KRW", amount: 10, native_amount: 11000 }],
	})
	const plain = await createManualAccount({ name: "Cash", balance: 5 })
	expect(plain).not.toHaveProperty("opening_currencies")
	const account = await getAccount(plain.id)
	expect(account.currencies).toBeUndefined()
	expect(formatBalance(account)).toBe("$5.00")
	expect(usualCurrency(account)).toBeUndefined()
	const won = await createManualAccount({
		name: "Won cash",
		balance: 0,
		currencies: [{ currency: "KRW", amount: 0, native_amount: 0 }],
	})
	expect(usualCurrency(await getAccount(won.id))).toBe("KRW")
})

test("Currencies: a balance needs an SGD value on its own side of zero, and an empty one has none", async () => {
	const create = (amount: number, native_amount: number, currency = "KRW" as const) =>
		createManualAccount({
			name: "Won wallet",
			balance: 0,
			currencies: [{ currency, amount, native_amount }],
		})
	expect(await validationFields(create(0, 350000))).toEqual(["currencies.KRW.amount"])
	expect(await validationFields(create(-5, 350000))).toEqual(["currencies.KRW.amount"])
	expect(await validationFields(create(5, 0))).toEqual(["currencies.KRW.amount"])
	expect(await validationFields(create(5, Number.NaN))).toEqual(["currencies.KRW.native_amount"])
	expect(await validationFields(create(0, 0, "XXX" as "KRW"))).toEqual(["currencies.XXX"])
	expect(await create(-5, -5500)).toMatchObject({
		opening_currencies: [{ currency: "KRW", amount: -5, native_amount: -5500 }],
	})
})

test("Currencies: whole-unit currencies round to whole units, and the rate paid converts to the last cent", () => {
	expect(roundCurrency(1234.5, "KRW")).toBe(1235)
	expect(roundCurrency(-0.2, "JPY")).toBe(0)
	expect(roundCurrency(12.345, "MYR")).toBe(12.35)
	expect(formatCurrency(-22000, "KRW")).toBe("-₩22,000")
	const held = { amount: 177.08, native_amount: 200000 }
	expect(spentAtRate(-200000, held)).toBe(-177.08)
	expect(spentAtRate(-22000, held)).toBe(-19.48)
	expect(spentAtRate(22000, held)).toBeUndefined()
	expect(spentAtRate(-22000, { amount: 0, native_amount: 0 })).toBeUndefined()
	expect(formatRate({ amount: -12.77, currency: "JPY", native_amount: -1571 })).toBe(
		"$1 = JP¥123.023",
	)
	expect(formatRate({ amount: 0, currency: "KRW", native_amount: -5 })).toBeUndefined()
	expect(moneyIn(-5000, "KRW", native => spentAtRate(native, held))).toEqual({
		amount: -4.43,
		currency: "KRW",
		native_amount: -5000,
	})
	expect(moneyIn(-5000, undefined, () => 1)).toEqual({ amount: -5000 })
})
