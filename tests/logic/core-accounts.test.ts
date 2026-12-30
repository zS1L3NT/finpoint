// Statement writes and Account reads and writes run twice here: by the app on IndexedDB, and by core on
// every row of the exported backup. They share the code, so the answers are also worked out by hand.
import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test"
import {
	type AccountInput,
	accountDetail,
	accountList,
	accountUpdate,
	importedAccountEnsure,
	type ManualAccountInput,
	manualAccountCreate,
} from "@/core/accounts"
import {
	type ManualRecordDraft,
	manualRecordCreate,
	type StatementInput,
	statementCreate,
	statementDelete,
	statementUpdate,
} from "@/core/statements"
import { db } from "@/data/db"
import { heldMoney, holdings, setBaseCurrency } from "@/lib/currencies"
import {
	createManualAccount,
	ensureAccount,
	getAccount,
	listAccounts,
	updateAccount,
} from "@/logic/accounts"
import { getSettings, updateSettings } from "@/logic/settings"
import {
	createManualRecord,
	createStatement,
	deleteStatement,
	updateStatement,
} from "@/logic/statements"
import { fixture, IDS } from "../fixtures"
import { backupRows, bothRead, redraws, writeParity } from "../support/core-parity"
import { NOW, seed, workspace } from "../support/database"
import { databaseWork } from "../support/database-work"

/** A backup says where every Account came from; a fixture's Accounts leave it out. */
const sayOrigins = () =>
	db.accounts.toCollection().modify(account => {
		Object.assign(account, { origin: account.origin ?? "imported" })
	})

workspace("populated")
beforeEach(sayOrigins)
afterEach(() => {
	setBaseCurrency("SGD")
	spyOn(crypto, "randomUUID").mockRestore()
})

const { dbs, uob, revolut } = IDS.accounts
const TODAY = "2026-10-15"
const CARD = "POS 4111-2222-3333-4444 KOPI"
const MASKED = "POS XXXX-XXXX-XXXX-4444 KOPI"

async function useBase(base: "KRW") {
	await updateSettings({ ...(await getSettings()), base_currency: base })
	setBaseCurrency(base)
}

test("Core Accounts: the list, its search, balances and activity are the same in both", async () => {
	const core = await backupRows()
	const search = async (query?: string | null) =>
		bothRead(
			() => listAccounts(query),
			() => accountList(core, query, TODAY, "SGD"),
		)
	// Everyday: 12480.55 + 3342.80. One Card: -842.20 - 111.80. Vault: 2310 - 127.13.
	expect(
		(await search()).map(a => [
			a.name,
			a.balance,
			a.statements_count,
			a.unallocated_count,
			a.pending_count,
			a.last_activity,
			a.inflow_30d,
			a.outflow_30d,
		]),
	).toEqual([
		["Everyday Savings", 15823.35, 10, 1, 1, "2026-10-13 18:00", 5203.5, 415.7],
		["One Card", -954, 5, 1, 0, "2026-10-12 15:09", 20, 131.8],
		["Vault", 2182.87, 5, 4, 0, "2026-10-13 10:00", 0, 127.13],
	])
	expect((await search(" one ")).map(a => a.id)).toEqual([uob])
	expect((await search("DBS")).map(a => a.id)).toEqual([dbs])
	expect((await search("ACC-REV")).map(a => a.id)).toEqual([revolut])
	expect(await search("nothing")).toEqual([])
	await bothRead(
		() => getAccount("gone"),
		() => accountDetail(core, "gone", TODAY, "SGD"),
	)
	expect(() => accountDetail(core, "gone", TODAY, "SGD")).toThrow("Account not found.")
})

test("Core Accounts: the last 30 days run to today as given, whatever the time, the same in both", async () => {
	const core = await backupRows()
	const flow = async (today: string, time: string) => {
		setSystemTime(new Date(`${today}T${time}`))
		const read = await bothRead(
			() => getAccount(dbs),
			() => accountDetail(core, dbs, today, "SGD"),
		)
		return [read.inflow_30d, read.outflow_30d]
	}
	try {
		expect(await flow("2026-10-01", "00:00:00")).toEqual([5200, 1400])
		expect(await flow("2026-10-02", "23:59:59")).toEqual([5200, 0])
		expect(await flow("2026-09-30", "23:59:59")).toEqual([0, 1400])
		expect(await flow("2026-08-14", "12:00:00")).toEqual([0, 0])
	} finally {
		setSystemTime(NOW)
	}
})

test("Core Accounts: several currencies under another base are the same in both", async () => {
	await useBase("KRW")
	await db.accounts.update(uob, {
		opening_balance: 1000,
		opening_currencies: [{ currency: "USD", amount: 1300, native_amount: 1 }],
	})
	const row = { account_id: uob, description: "x", index: 0, is_pending: 0 }
	await db.statements.bulkAdd([
		{ ...row, id: "a", datetime: "2026-10-14 10:00", amount: -5 },
		{
			...row,
			id: "b",
			datetime: "2026-10-14 10:00",
			amount: -650,
			currency: "USD",
			native_amount: -0.5,
		},
		{
			...row,
			id: "c",
			datetime: "2026-10-13 10:00",
			amount: 90.5,
			currency: "JPY",
			native_amount: 10,
		},
	])
	const core = await backupRows()
	const account = await bothRead(
		() => getAccount(uob),
		() => accountDetail(core, uob, TODAY, "KRW"),
	)
	// 1000 + 1300 - 111.80 from the fixture, then -5 - 650 + 90.50.
	expect(account).toMatchObject({
		balance: 1623.7,
		currencies: [
			{ currency: "JPY", amount: 90.5, native_amount: 10, statements_count: 1 },
			{ currency: "USD", amount: 650, native_amount: 0.5, statements_count: 1 },
		],
		last_currency: "USD",
		inflow_30d: 110.5,
		outflow_30d: 786.8,
		flows_30d: {
			KRW: { inflow: 20, outflow: 136.8 },
			USD: { inflow: 0, outflow: 0.5 },
			JPY: { inflow: 10, outflow: 0 },
		},
	})
	expect(heldMoney(account)).toEqual({ amount: 883.2 })
	expect(heldMoney(account, "USD")).toMatchObject({ amount: 650, native_amount: 0.5 })
	expect(heldMoney(account, "EUR")).toEqual({ amount: 0, currency: "EUR", native_amount: 0 })
	const held = (balance: number, amount: number, native_amount: number) =>
		holdings({ balance, currencies: [{ currency: "USD", amount, native_amount }] }).map(
			money => money.currency,
		)
	expect(holdings(account).map(m => m.currency)).toEqual([undefined, "JPY", "USD"])
	expect(held(5, 5, 1)).toEqual(["USD"])
	expect(held(0, 0, 0)).toEqual([undefined])
	expect(held(5, 0, 1)).toEqual([undefined, "USD"])
	expect(holdings({ balance: 0 })).toEqual([{ amount: 0 }])
})

test("Core Accounts: the dense workspace answers the same in both", async () => {
	await seed(fixture("dense"))
	await sayOrigins()
	const core = await backupRows()
	const listed = await bothRead(
		() => listAccounts(),
		() => accountList(core, null, TODAY, "SGD"),
	)
	for (const account of listed)
		expect(
			await bothRead(
				() => getAccount(account.id),
				() => accountDetail(core, account.id, TODAY, "SGD"),
			),
		).toEqual(account)
	expect(listed.reduce((sum, a) => sum + a.statements_count, 0)).toBe(core.statements.length)
})

async function accountSteps() {
	const { rows, step } = await writeParity()
	return {
		rows,
		row: (id: string) => rows().accounts.find(a => a.id === id),
		create: (input: ManualAccountInput) =>
			step(
				() => createManualAccount(input),
				(_, context) => manualAccountCreate(input, context),
			),
		update: (id: string, input: Partial<AccountInput>) => {
			const full = { name: "Everyday", closed: false, ...input }
			return step(
				() => updateAccount(id, full),
				(all, context) => accountUpdate(all, id, full, context),
			)
		},
		ensure: (id: string, name: string, bank: string) =>
			step(
				() => ensureAccount(id, name, bank),
				all => importedAccountEnsure(all, { id, name, bank }),
			),
	}
}

test("Core Account writes: a balance entered by hand becomes the opening balance behind it, in each currency", async () => {
	const { row, create, update } = await accountSteps()
	await create({
		name: " Wallet ",
		balance: 50.005,
		currencies: [
			{ currency: "KRW", amount: 10, native_amount: 11000.4 },
			{ currency: "JPY", amount: 0, native_amount: 0 },
		],
	})
	expect(row("id-001")).toEqual({
		id: "id-001",
		name: "Wallet",
		opening_balance: 50.01,
		opening_currencies: [
			{ currency: "JPY", amount: 0, native_amount: 0 },
			{ currency: "KRW", amount: 10, native_amount: 11000 },
		],
		closed_at: null,
		bank: "Manual",
		origin: "manual",
	})
	await create({ name: "Plain", balance: -5 })
	expect(row("id-002")).not.toHaveProperty("opening_currencies")

	await update(dbs, { balance: 100 })
	expect(row(dbs)?.opening_balance).toBe(-3242.8)
	await update(dbs, { name: "Renamed" })
	expect(row(dbs)).toMatchObject({ name: "Renamed", opening_balance: -3242.8 })

	await update("id-001", { name: "Wallet", currencies: [{ currency: "KRW" }] })
	expect(row("id-001")).toMatchObject({
		opening_balance: 50.01,
		opening_currencies: [{ currency: "KRW", amount: 10, native_amount: 11000 }],
	})
	await update("id-001", { name: "Wallet", currencies: [] })
	expect(row("id-001")).not.toHaveProperty("opening_currencies")
})

test("Core Account writes: a currency with Statements stays, and its opening is worked back over them", async () => {
	await db.statements.add({
		id: "won",
		account_id: uob,
		datetime: "2026-10-14 10:00",
		description: "Seoul",
		amount: -20,
		currency: "KRW",
		native_amount: -22000,
		index: 0,
		is_pending: 0,
	})
	const { row, update } = await accountSteps()
	await update(uob, {
		balance: 0,
		currencies: [{ currency: "KRW", amount: 5, native_amount: 5500 }],
	})
	expect(row(uob)).toMatchObject({
		opening_balance: 111.8,
		opening_currencies: [{ currency: "KRW", amount: 25, native_amount: 27500 }],
	})
	await update(uob, { currencies: [] })
	expect(row(uob)?.opening_currencies).toEqual([
		{ currency: "KRW", amount: 25, native_amount: 27500 },
	])
})

test("Core Account writes: closing keeps the first time until it opens again, and an import adds a missing Account once", async () => {
	const { rows, row, create, update, ensure } = await accountSteps()
	try {
		await update(dbs, { closed: true })
		expect(row(dbs)?.closed_at).toBe("2026-10-15T04:00:00.000Z")
		setSystemTime(new Date("2026-10-20T01:02:03.004Z"))
		await update(dbs, { closed: true })
		expect(row(dbs)?.closed_at).toBe("2026-10-15T04:00:00.000Z")
		await update(dbs, {})
		expect(row(dbs)?.closed_at).toBeNull()
		await update(dbs, { closed: true })
		expect(row(dbs)?.closed_at).toBe("2026-10-20T01:02:03.004Z")
	} finally {
		setSystemTime(NOW)
	}

	await ensure("360-1", "360", "OCBC")
	await ensure("360-1", "Other", "DBS")
	expect(row("360-1")).toEqual({
		id: "360-1",
		name: "360",
		opening_balance: 0,
		closed_at: null,
		bank: "OCBC",
		origin: "imported",
	})
	await create({ name: "Cash", balance: 0 })
	expect((await ensure("id-001", "Cash", "DBS"))?.errors).toEqual({
		files: ["Cannot import Statements into a Manual Account."],
	})
	expect(rows().accounts).toHaveLength(5)
})

test("Core Account writes: each refusal is the same in both, and names the base currency given", async () => {
	await useBase("KRW")
	const { create, update } = await accountSteps()
	const bad = {
		name: " ",
		balance: Number.NaN,
		currencies: [
			{ currency: "USD" as const, amount: 0, native_amount: 5 },
			{ currency: "JPY" as const, amount: 5, native_amount: 0 },
			{ currency: "KRW" as const, amount: 1, native_amount: 1 },
			{ currency: "EUR" as const, amount: 1, native_amount: Number.NaN },
		],
	}
	const errors = {
		name: ["The name field is required."],
		balance: ["Enter a valid amount."],
		"currencies.USD.amount": ["Enter a positive KRW value."],
		"currencies.JPY.amount": ["An empty balance has no KRW value."],
		"currencies.KRW": ["Select a currency."],
		"currencies.EUR.native_amount": ["Enter a valid amount."],
	}
	expect((await create(bad))?.errors).toEqual(errors)
	expect((await update(dbs, bad))?.errors).toEqual(errors)
	const half = { currencies: [{ currency: "CNY" as const, native_amount: 5 }] }
	expect((await update(dbs, half))?.errors).toEqual({
		"currencies.CNY.amount": ["Enter a valid amount."],
	})
	expect((await update("gone", bad))?.message).toBe("Account not found.")
})

async function statementSteps() {
	const { rows, step } = await writeParity()
	const full = (input: Partial<StatementInput>): StatementInput => ({
		account_id: dbs,
		datetime: "2026-10-14T12:00",
		description: "Kopi",
		amount: -10,
		...input,
	})
	return {
		rows,
		step,
		row: (id: string) => rows().statements.find(s => s.id === id),
		create: (input: Partial<StatementInput> = {}) =>
			step(
				() => createStatement(full(input)),
				(all, context) => statementCreate(all, full(input), context),
			),
		update: (id: string, input: Partial<StatementInput> = {}) =>
			step(
				() => updateStatement(id, full(input)),
				(all, context) => statementUpdate(all, id, full(input), context),
			),
		remove: (id: string) =>
			step(
				() => deleteStatement(id),
				all => statementDelete(all, id),
			),
	}
}

const wallet = (id: string, closed_at: string | null = null) =>
	db.accounts.add({
		id,
		name: id,
		opening_balance: 0,
		closed_at,
		bank: "Manual",
		origin: "manual",
	})

test("Core Statement writes: the Account decides the status, and an edit moves it only between open Accounts of one kind", async () => {
	await wallet("cash")
	await wallet("purse")
	await wallet("shut", "2026-01-01T00:00:00.000Z")
	const { row, create, update } = await statementSteps()
	await create({ description: ` ${CARD} ` })
	expect(row("id-001")).toEqual({
		id: "id-001",
		account_id: dbs,
		datetime: "2026-10-14 12:00",
		description: CARD,
		amount: -10,
		index: 0,
		is_pending: 1,
	})
	await create({ account_id: "cash", amount: -1.006, currency: "KRW", native_amount: -1100.4 })
	expect(row("id-002")).toMatchObject({
		is_pending: 0,
		amount: -1.01,
		currency: "KRW",
		native_amount: -1100,
	})

	await update("id-001", { account_id: ` ${uob} `, description: MASKED })
	expect(row("id-001")).toMatchObject({ account_id: uob, description: CARD, is_pending: 1 })
	await update("id-002", { account_id: "purse" })
	expect(row("id-002")).toEqual({
		id: "id-002",
		account_id: "purse",
		datetime: "2026-10-14 12:00",
		description: "Kopi",
		amount: -10,
		index: 0,
		is_pending: 0,
	})

	const account = { account_id: ["Select an Account."] }
	expect((await update("id-001", { account_id: "cash" }))?.errors).toEqual(account)
	expect((await update("id-002", { account_id: dbs }))?.errors).toEqual(account)
	for (const account_id of ["shut", "gone"]) {
		expect((await create({ account_id }))?.errors).toEqual(account)
		expect((await update("id-002", { account_id }))?.errors).toEqual(account)
	}

	await db.accounts.update("purse", { closed_at: "2026-10-15T00:00:00.000Z" })
	const closed = await statementSteps()
	expect(await closed.update("id-002", { account_id: "purse", amount: -3 })).toBeUndefined()
	expect(closed.row("id-002")?.amount).toBe(-3)
})

test("Core Statement writes: an edit may not over-allocate it or flip it, and leaves its Record alone", async () => {
	const { rows, row, update } = await statementSteps()
	const { pending } = IDS.statements
	const records = rows().records
	const over = { amount: ["The amount would over-allocate this Statement."] }
	expect((await update(pending, { amount: -14.49 }))?.errors).toEqual(over)
	expect((await update(pending, { amount: 14.5 }))?.errors).toEqual(over)
	expect(await update(pending, { amount: -14.5 })).toBeUndefined()
	expect(await update(pending, { amount: -20 })).toBeUndefined()
	expect(row(pending)).toMatchObject({ amount: -20, index: 1, is_pending: 1 })
	expect(await update(pending, { amount: -14.5 })).toBeUndefined()
	expect(rows().records).toEqual(records)
	expect(rows().allocations).toHaveLength(14)
})

test("Core Statement writes: a delete takes its Allocations and Separate pairs only, and imported ones are read-only", async () => {
	const { pending, separatePair } = IDS.statements
	await db.duplicate_dismissals.bulkAdd([
		{ statement_id: "t1-s-partial", other_statement_id: pending },
		{ statement_id: pending, other_statement_id: "t1-s-rent" },
	])
	const { rows, row, update, remove } = await statementSteps()
	const readOnly = { statement: ["Imported Statements are read-only."] }
	expect((await update("t1-s-rent", { amount: Number.NaN }))?.errors).toEqual(readOnly)
	expect((await remove("t1-s-rent"))?.errors).toEqual(readOnly)
	expect((await update("gone", { amount: 0 }))?.message).toBe("Statement not found.")
	expect((await remove("gone"))?.message).toBe("Statement not found.")

	// A backup leaves out a pair whose Statement is gone, so what is removed is read directly.
	expect(statementDelete(rows(), pending).remove.duplicate_dismissals).toEqual([
		["t1-s-partial", pending],
		[pending, "t1-s-rent"],
	])
	const { records } = rows()
	await remove(pending)
	expect(row(pending)).toBeUndefined()
	expect(rows().allocations).toHaveLength(13)
	expect(rows().records).toEqual(records)
	expect(await db.duplicate_dismissals.toArray()).toEqual([
		{ statement_id: separatePair[0], other_statement_id: separatePair[1] },
	])
})

test("Core Statement writes: each validation error is the same in both, and names the base currency given", async () => {
	await useBase("KRW")
	const { create, update } = await statementSteps()
	for (const [input, errors] of [
		[
			{ account_id: " ", datetime: "2026-02-30T12:00", description: " ", amount: Number.NaN },
			{
				account_id: ["Select an Account."],
				datetime: ["Enter a valid date and time."],
				description: ["Enter a description."],
				amount: ["Enter a valid amount."],
			},
		],
		[{ amount: 0 }, { amount: ["Amount must not be zero."] }],
		[{ currency: "USD", native_amount: 0 }, { native_amount: ["Amount must not be zero."] }],
		[{ currency: "USD", native_amount: 5 }, { amount: ["Enter a positive KRW value."] }],
		[{ currency: "USD" }, { native_amount: ["Enter a valid amount."] }],
		[{ currency: "KRW", native_amount: -10 }, { currency: ["Select a currency."] }],
	] satisfies [Partial<StatementInput>, Record<string, string[]>][]) {
		expect((await create(input))?.errors).toEqual(errors)
		expect((await update(IDS.statements.pending, input))?.errors).toEqual(errors)
	}
})

test("Core purchases: a Manual Account takes a Statement and the Record that uses all of it, or neither", async () => {
	await wallet("cash")
	await wallet("shut", "2026-01-01T00:00:00.000Z")
	const { rows, row, step } = await statementSteps()
	const draft: ManualRecordDraft = {
		title: " Tteokbokki ",
		people: ["Sam", "Sam"],
		location: "Myeongdong, Seoul, South Korea",
		to_location: null,
		description: null,
		datetime: "2026-10-12T19:30",
		amount: -5,
		currency: "KRW",
		native_amount: -5500,
		category_id: IDS.categories.dining,
		treatment: { kind: "category" },
		monthly_budget: { kind: "category" },
	}
	const buy = (account: string, input: Partial<ManualRecordDraft> = {}) =>
		step(
			() => createManualRecord(account, { ...draft, ...input }),
			(all, context) => manualRecordCreate(all, account, { ...draft, ...input }, context),
		)
	const money = { amount: -5, currency: "KRW" as const, native_amount: -5500 }
	await buy("cash")
	expect(row("id-001")).toEqual({
		id: "id-001",
		account_id: "cash",
		datetime: "2026-10-12 19:30",
		description: "Tteokbokki",
		...money,
		index: 0,
		is_pending: 0,
	})
	const record = rows().records.find(r => r.title === "Tteokbokki")
	expect(record).toMatchObject({ people: ["Sam"], ...money, revision: 1 })
	expect(rows().allocations.filter(a => a.statement_id === "id-001")).toEqual([
		{ statement_id: "id-001", record_id: record?.id ?? "", ...money },
	])
	expect(rows().budget_records).toContainEqual({
		budget_id: IDS.budgets.automatic,
		record_id: record?.id ?? "",
	})

	const saved = rows()
	const errors = async (account: string, input?: Partial<ManualRecordDraft>) =>
		(await buy(account, input))?.errors
	const account = { account_id: ["Select an Account."] }
	for (const id of [dbs, "shut", "gone"])
		expect(await errors(id, { amount: 0, category_id: "" })).toEqual(account)
	expect(await errors("gone", { title: " " })).toEqual({
		title: ["The title field is required."],
	})
	expect(await errors("cash", { native_amount: 0, category_id: "" })).toEqual({
		native_amount: ["Amount must not be zero."],
	})
	expect(await errors("cash", { category_id: " " })).toEqual({
		category_id: ["Select a Category."],
	})
	expect(await errors("cash", { category_id: "gone" })).toEqual({
		category_id: ["Select a Category."],
	})
	const archived = { kind: "explicit" as const, id: IDS.monthlyBudgets.travelArchived }
	expect(await errors("cash", { monthly_budget: archived })).toEqual({
		monthly_budget_id: ["Select an active Monthly Budget."],
	})
	expect(rows()).toEqual(saved)
})

test("Purchase: a failed Allocation leaves neither the Statement nor the Record", async () => {
	await wallet("cash")
	const before = await backupRows()
	const fail = () => {
		throw new Error("The Allocation could not be written.")
	}
	db.allocations.hook("creating", fail)
	try {
		await expect(
			createManualRecord("cash", {
				title: "Kopi",
				people: [],
				location: "Toa Payoh",
				to_location: null,
				description: null,
				datetime: "2026-10-12T19:30",
				amount: -5,
				category_id: IDS.categories.dining,
				treatment: { kind: "category" },
				monthly_budget: { kind: "category" },
			}),
		).rejects.toThrow("The Allocation could not be written.")
	} finally {
		db.allocations.hook("creating").unsubscribe(fail)
	}
	expect(await backupRows()).toEqual(before)
})

test("Statements and Accounts: each reads only what it needs, and a save that changes nothing redraws nothing", async () => {
	await wallet("cash")
	const everyday = await databaseWork(() => getAccount(dbs))
	expect(everyday.rows.statements).toBe(10)
	const edit = { name: "Everyday Savings", closed: false }
	const renamed = await databaseWork(() => updateAccount(dbs, edit))
	expect(renamed.rows.statements).toBeUndefined()
	const refused = await databaseWork(() =>
		updateAccount(dbs, { ...edit, balance: Number.NaN }).catch(() => "refused"),
	)
	expect(refused.result).toBe("refused")
	expect(refused.rows.statements).toBeUndefined()
	const purchase = await databaseWork(() =>
		createManualRecord("cash", {
			title: "Kopi",
			people: [],
			location: null,
			to_location: null,
			description: null,
			datetime: "2026-10-12T19:30",
			amount: -5,
			category_id: " ",
			treatment: { kind: "category" },
			monthly_budget: { kind: "category" },
		}).catch(() => "refused"),
	)
	expect([purchase.result, purchase.requests]).toEqual(["refused", 1])

	expect(await redraws(listAccounts, () => updateAccount(dbs, edit))).toBe(0)
	const same = {
		account_id: dbs,
		datetime: "2026-10-11T20:20",
		description: "Pasar malam snacks",
		amount: -14.5,
	}
	const saveAgain = () => updateStatement(IDS.statements.pending, same)
	expect(await redraws(() => db.statements.toArray(), saveAgain)).toBe(0)
})
