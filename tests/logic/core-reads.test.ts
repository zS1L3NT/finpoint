// Record and Statement reads run twice here: by the app on IndexedDB, which fetches only the rows a
// read needs, and by core on every row of the exported backup. Both must answer the same. They share
// the code, so the answers are also held to values worked out by hand from the rows, and to recordings.
import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { parseImportFile } from "@/core/backup"
import { type Currency, comparedMoney, formatCurrency, formatMoney } from "@/core/currencies"
import { recordDetail, statementDetail } from "@/core/details"
import {
	duplicateGroups as coreGroups,
	duplicateIds as coreIds,
	duplicateReview as coreReview,
	separateDuplicates,
} from "@/core/duplicates"
import { type RecordFilters, recordList } from "@/core/record-reads"
import type { FinpointSettings, Tables } from "@/core/rows"
import { type StatementFilters, statementList } from "@/core/statement-reads"
import { exportData, importData } from "@/data/export-import"
import { setBaseCurrency } from "@/lib/currencies"
import {
	dismissedDuplicatePairs,
	duplicateGroups,
	duplicateReview,
	duplicateStatementIds,
} from "@/logic/duplicates"
import { getRecord, listRecords } from "@/logic/records"
import { getStatement, listStatements } from "@/logic/statements"
import { type Fixture, fixture, IDS, type Row } from "../fixtures"
import { workspaces as recordedWorkspaces } from "../support/budgets-baseline"
import { seed, workspace } from "../support/database"
import { databaseWork } from "../support/database-work"
import { workspaces as pairingWorkspaces } from "../support/pending-copies-baseline"
import budgetsBase from "./budgets.base.json"
import pairsBase from "./pending-copies.base.json"

workspace("empty")
afterEach(() => setBaseCurrency("SGD"))

type Workspace = Tables & { settings: FinpointSettings }

/** The populated fixture with what it lacks: other currencies, two people, a bank copy, Manual and Closed Accounts. */
function varied(): Fixture {
	const data = fixture("populated")
	const add = (store: string, ...rows: Row[]) => data.stores[store]?.push(...rows)
	const account = { opening_balance: 0, closed_at: null, bank: "DBS", origin: "imported" }
	add(
		"accounts",
		{ ...account, id: "cash", name: "Cash", origin: "manual" },
		{ ...account, id: "old", name: "Old", closed_at: "2026-10-03T00:00:00.000Z" },
	)
	const statement = (id: string, datetime: string, amount: number, extra: Row) => ({
		id: `t1-s-${id}`,
		account_id: IDS.accounts.dbs,
		datetime,
		amount,
		index: 1,
		is_pending: 0,
		...extra,
	})
	add(
		"statements",
		statement("yen", "2026-10-14 10:00", -9, {
			description: "TOKYO LAWSON 4111-2222-3333-4444",
			currency: "JPY",
			native_amount: -1000,
		}),
		statement("wait", "2026-10-14 18:00", -10, {
			description: "Orchid coffee",
			is_pending: 1,
		}),
		statement("copy", "2026-10-15 12:00", -10, { description: "ORCHID COFFEE BUGIS" }),
		statement("closed", "2026-10-02 13:00", -5, { description: "LIBRARY", account_id: "old" }),
		statement("cash-1", "2026-09-15 12:00", -7, { description: "MARKET", account_id: "cash" }),
		statement("cash-2", "2026-09-15 12:00", -7, {
			description: "MARKET",
			account_id: "cash",
			index: 2,
		}),
	)
	const record = {
		description: null,
		people: [],
		location_id: null,
		to_location_id: null,
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	}
	add(
		"records",
		{
			...record,
			id: "t1-r-trip",
			title: "Snack Trip",
			people: ["Alex", "Jia Le"],
			location_id: "t1-l-bedok",
			to_location_id: "t1-l-orchard",
			datetime: "2026-10-14 10:00",
			amount: -4.5,
			currency: "JPY",
			native_amount: -500,
			category_id: IDS.categories.subcategory,
		},
		{
			...record,
			id: "t1-r-withdrawal",
			title: "Vault Withdrawal",
			datetime: "2026-08-01 12:00",
			amount: 50,
			category_id: "t1-cat-saving",
		},
	)
	add("allocations", {
		statement_id: "t1-s-yen",
		record_id: "t1-r-trip",
		amount: -3.6,
		currency: "JPY",
		native_amount: -400,
	})
	return data
}

function freeze<T>(value: T): T {
	if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze)
	return value
}

/** Seeds `data` as a restored backup would, and answers with that backup's rows for core. */
async function open(data: Fixture, settings: Partial<FinpointSettings> = {}): Promise<Workspace> {
	await seed(data)
	const stored = await exportData()
	await importData({ ...stored, settings: { ...stored.settings, ...settings } })
	const backup = parseImportFile(JSON.stringify(await exportData()), () => {
		throw new Error("A backup of this version needs no new id.")
	})
	setBaseCurrency(backup.settings.base_currency)
	return freeze({ ...backup.tables, settings: backup.settings })
}

/** The same for a recording's rows, which a restore would refuse: some name Categories that are gone. */
async function openRecorded({ stores, ...data }: Fixture): Promise<Workspace> {
	const accounts = (stores.accounts ?? []).map(row => ({ origin: "imported", ...row }))
	await seed({ ...data, stores: { ...stores, accounts } })
	const { tables, settings } = JSON.parse(JSON.stringify(await exportData()))
	return freeze({ ...tables, settings })
}

const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
const refusal = (error: unknown) => ({ refused: (error as Error).message })

/** Reads both ways, expects one answer and returns core's. */
async function both<T>(app: () => Promise<unknown>, core: () => T): Promise<T> {
	const inApp = await app().catch(refusal)
	let inCore: T | ReturnType<typeof refusal>
	try {
		inCore = core()
	} catch (error) {
		inCore = refusal(error)
	}
	expect(plain(inCore)).toEqual(plain(inApp))
	return inCore as T
}

const short = (rows: { id: string }[]) =>
	rows.map(({ id }) => id.replace(/^t1-[rs]-/, "")).join(" ")

type Cases<F> = { [K in keyof Required<F>]: [Pick<F, K> & F, string][] }

const RECORDS =
	"trip split pending unicode partial nulls transfer zero groceries saving refund auto-pos auto-neg salary rent-prior excluded withdrawal"
const without = (list: string, ...ids: string[]) =>
	list
		.split(" ")
		.filter(id => !ids.includes(id))
		.join(" ")

const RECORD_CASES: Cases<RecordFilters> = {
	query: [
		[{ query: " JIA " }, "trip pending partial"],
		[{ query: "orchard" }, "trip split"],
		[{ query: "" }, RECORDS],
	],
	location: [
		[{ location: "t1-l-bedok" }, "trip pending groceries"],
		[{ location: "t1-l-orchard" }, "trip split"],
		[{ location: "t1-l-sg" }, "trip split pending unicode partial groceries"],
	],
	exclude_budget_id: [
		[{ exclude_budget_id: IDS.budgets.manual }, without(RECORDS, "groceries", "unicode")],
	],
	start_date: [
		[{ start_date: "2026-10-10" }, "trip split pending unicode"],
		[{ start_date: "2026-10-14" }, "trip"],
	],
	end_date: [
		[{ end_date: "2026-09-01" }, "rent-prior excluded withdrawal"],
		[{ start_date: "2026-10-04", end_date: "2026-10-05" }, "groceries saving refund"],
		[{ start_date: "2026-10-05", end_date: "2026-10-04" }, ""],
		[{ start_date: "2026-10", end_date: "2026-10" }, ""],
	],
	min_amount: [[{ min_amount: 0 }, "zero refund auto-pos salary withdrawal"]],
	max_amount: [[{ max_amount: -250 }, "transfer saving rent-prior"]],
	is_allocated: [
		[
			{ is_allocated: true },
			without(RECORDS, "trip", "pending", "partial", "zero", "saving", "withdrawal"),
		],
		[{ is_allocated: false }, "trip pending partial zero saving withdrawal"],
	],
	status: [
		[{ status: "mismatch" }, "trip partial zero saving withdrawal"],
		[{ status: "pending" }, "pending"],
	],
	category_ids: [
		[{ category_ids: [IDS.categories.dining] }, "trip pending partial"],
		[{ category_ids: [IDS.categories.subcategory, IDS.categories.rent] }, "trip rent-prior"],
	],
	monthly_budget_id: [
		[
			{ monthly_budget_id: IDS.monthlyBudgets.daily },
			"pending unicode partial groceries excluded",
		],
	],
	show_unbudgeted: [[{ show_unbudgeted: true }, "trip split nulls zero refund auto-neg"]],
	effective_income: [[{ effective_income: true }, "auto-pos salary"]],
	effective_spending: [
		[
			{ effective_spending: true },
			"trip split pending unicode partial nulls groceries refund auto-neg rent-prior excluded",
		],
	],
	effective_contributions: [[{ effective_contributions: true }, "saving"]],
	effective_withdrawals: [[{ effective_withdrawals: true }, "withdrawal"]],
	treatment: [
		[{ treatment: "automatic" }, "auto-pos auto-neg"],
		[
			{
				treatment: "spending",
				start_date: "2026-10-01",
				effective_spending: true,
				is_allocated: false,
				status: "mismatch",
				query: "jia",
			},
			"trip partial",
		],
	],
}

const STATEMENTS =
	"copy wait yen free-2 sep-b sep-a split-b split-a pending unicode partial nulls transfer dup-b dup-a groceries refund auto-pos auto-neg closed free-1 salary cash-2 cash-1 rent excluded"

const STATEMENT_CASES: Cases<StatementFilters> = {
	query: [
		[{ query: "xxxx-4444" }, "yen"],
		[{ query: "4111" }, ""],
		[{ query: null }, STATEMENTS],
	],
	account_id: [[{ account_id: IDS.accounts.uob }, "split-b split-a partial refund free-1"]],
	ids: [
		[{ ids: ["t1-s-free-1", "gone", "t1-s-copy"] }, "copy free-1"],
		[{ ids: ["t1-s-wait", "t1-s-salary"], is_unallocated: true }, "wait"],
		[{ ids: [] }, STATEMENTS],
	],
	exclude_ids: [[{ exclude_ids: ["t1-s-copy", "gone"] }, without(STATEMENTS, "copy")]],
	start_date: [[{ start_date: "2026-10-13" }, "copy wait yen free-2 sep-b sep-a"]],
	end_date: [[{ end_date: "2026-09-15" }, "cash-2 cash-1 rent excluded"]],
	min_amount: [[{ min_amount: 3.5 }, "refund auto-pos salary"]],
	max_amount: [[{ max_amount: -250 }, "transfer rent"]],
	is_pending: [
		[{ is_pending: true }, "wait pending"],
		[{ is_pending: false }, without(STATEMENTS, "wait", "pending")],
	],
	is_unallocated: [
		[
			{ is_unallocated: true },
			"copy wait yen free-2 sep-b sep-a dup-b dup-a closed free-1 cash-2 cash-1",
		],
		[
			{
				is_unallocated: true,
				is_pending: false,
				start_date: "2026-10-01",
				end_date: "2026-10-13",
				max_amount: -10,
				query: "r",
			},
			"sep-b sep-a dup-b dup-a",
		],
	],
	exclude_closed: [
		[{ exclude_closed: true }, without(STATEMENTS, "closed")],
		[{ exclude_closed: true, account_id: "old" }, "closed"],
	],
}

const casesOf = <F>(cases: Cases<F>) => Object.values(cases).flat() as [F, string][]

test("Core reads: every Record filter finds the Records worked out by hand, in the app and in core", async () => {
	const core = await open(varied())
	expect(
		short(
			await both(
				() => listRecords(),
				() => recordList(core, {}, "SGD"),
			),
		),
	).toBe(RECORDS)
	for (const [filters, expected] of casesOf(RECORD_CASES)) {
		const listed = await both(
			() => listRecords(filters),
			() => recordList(core, filters, "SGD"),
		)
		expect([filters, short(listed)]).toEqual([filters, expected])
	}
})

test("Core reads: every Statement filter finds the Statements worked out by hand, in the app and in core", async () => {
	const core = await open(varied())
	const all = await both(
		() => listStatements(),
		() => statementList(core, {}, "SGD"),
	)
	expect(short(all)).toBe(STATEMENTS)
	expect(short(all.filter(s => s.is_duplicate))).toBe("dup-b dup-a")
	expect(all.filter(s => s.pending_pair).map(s => [s.id, s.pending_pair])).toEqual([
		["t1-s-copy", "t1-s-wait"],
		["t1-s-wait", "t1-s-wait"],
	])
	for (const [filters, expected] of casesOf(STATEMENT_CASES)) {
		const listed = await both(
			() => listStatements(filters),
			() => statementList(core, filters, "SGD"),
		)
		expect([filters, short(listed)]).toEqual([filters, expected])
	}
})

test("Core reads: one Record shows its People, Locations, money and Statements the same in both", async () => {
	const core = await open(varied())
	for (const { id } of [...core.records, { id: "gone" }])
		await both(
			() => getRecord(id),
			() => recordDetail(core, id, "SGD"),
		)
	expect(() => recordDetail(core, "gone", "SGD")).toThrow("Record not found.")
	const trip = recordDetail(core, "t1-r-trip", "SGD")
	expect(trip).toMatchObject({
		people: ["Jia Le", "Alex"],
		subtitle: "w/ Jia Le, Alex @ Bedok → Orchard",
		location: "Bedok",
		to_location: "Orchard",
		allocated_amount: -3.6,
		allocated_native_amount: -400,
		category: { name: "Dessert" },
		monthly_budget: null,
	})
	expect(trip.statements).toHaveLength(1)
	expect(trip.statements[0]).toMatchObject({
		description: "TOKYO LAWSON XXXX-XXXX-XXXX-4444",
		allocable_amount: -5.4,
		allocable_native_amount: -600,
		pivot: { amount: -3.6, currency: "JPY", native_amount: -400 },
	})
	const split = recordDetail(core, IDS.records.split, "SGD")
	expect(split.statements.map(s => [s.id, s.pivot])).toEqual([
		["t1-s-split-b", { amount: -40 }],
		["t1-s-split-a", { amount: -60 }],
	])
})

test("Core reads: one Statement shows its Records and what is left the same in both", async () => {
	const core = await open(varied())
	for (const { id } of [...core.statements, { id: "gone" }])
		await both(
			() => getStatement(id),
			() => statementDetail(core, id, "SGD"),
		)
	expect(() => statementDetail(core, "gone", "SGD")).toThrow("Statement not found.")
	const pending = statementDetail(core, IDS.statements.pending, "SGD")
	expect(pending).toMatchObject({ is_pending: true, is_unallocated: false, allocable_amount: 0 })
	expect(pending.records.map(r => [r.title, r.pivot, r.incomplete_reasons])).toEqual([
		[
			"Pasar Malam",
			{ amount: -14.5 },
			[{ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" }],
		],
	])
	const yen = statementDetail(core, "t1-s-yen", "SGD")
	expect(yen.records.map(r => r.people)).toEqual([["Jia Le", "Alex"]])
})

test("Core reads: another base currency and default Location change the text the same in both", async () => {
	const reasons = (rows: ReturnType<typeof recordList>) =>
		Object.fromEntries(rows.map(r => [r.id.slice(5), r.incomplete_reasons[0]?.reason]))
	const listed = async (base: Currency, settings: Partial<FinpointSettings>) => {
		const core = await open(varied(), { ...settings, base_currency: base })
		for (const { id } of core.records)
			await both(
				() => getRecord(id),
				() => recordDetail(core, id, base),
			)
		return both(
			() => listRecords({ status: "mismatch" }),
			() => recordList(core, { status: "mismatch" }, base),
		)
	}
	expect(reasons(await listed("SGD", {}))).toMatchObject({
		partial: "-$25.00 of -$60.00 allocated",
		trip: `${formatCurrency(-400, "JPY", "SGD")} of ${formatCurrency(-500, "JPY", "SGD")} allocated`,
	})
	const abroad = await listed("KRW", {
		default_location_country: "Malaysia",
		default_location_city: null,
	})
	expect(reasons(abroad).partial).toBe("-₩25.00 of -₩60.00 allocated")
	expect(abroad.find(r => r.id === "t1-r-partial")?.location).toBe(
		"Maxwell Food Centre, Singapore",
	)
})

test("Core reads: a dated Records list reads only its own Records, and every one only to order several People", async () => {
	await open(varied())
	const plainDays = { start_date: "2026-10-04", end_date: "2026-10-05" }
	const { result, rows } = await databaseWork(() => listRecords(plainDays))
	expect([result.length, rows.records]).toEqual([3, 3])
	const withTrip = await databaseWork(() => listRecords({ start_date: "2026-10-14" }))
	expect([withTrip.result.length, withTrip.rows.records]).toEqual([1, 1 + 17])
	const filteredOut = { start_date: "2026-10-14", treatment: "income" }
	expect((await databaseWork(() => listRecords(filteredOut))).rows.records).toBe(1)
})

test("Core money: a currency's decimals follow the base given, whichever base was asked first", () => {
	for (const _ of [1, 2]) {
		expect(formatCurrency(1234.5, "KRW", "KRW")).toBe("₩1,234.50")
		expect(formatCurrency(1234, "KRW", "SGD")).toBe("₩1,234")
		expect(formatCurrency(1234.5, "SGD", "KRW")).toBe("$1,234.50")
	}
	const won = { amount: -4.5, currency: "KRW", native_amount: -5000 } as const
	expect(formatMoney(won, "SGD")).toBe("-₩5,000")
	expect(formatMoney({ amount: 3 }, "KRW")).toBe("₩3.00")
	expect(comparedMoney(won, { ...won, native_amount: -4000 }, "SGD")).toEqual([
		"-₩5,000",
		"-₩4,000",
	])
	expect(comparedMoney(won, { ...won, amount: -4 }, "SGD")).toEqual(["-$4.50", "-$4.00"])
})

test("Core reads: Duplicates, Separate pairs and a review answer the same in both", async () => {
	const core = await open(varied())
	const pair: [string, string] = [...IDS.statements.duplicatePair]
	const groups = await both(
		() => duplicateGroups(),
		() => coreGroups(core),
	)
	expect(groups.map(g => [g.pairs, g.allocationCounts])).toEqual([
		[[pair], { "t1-s-dup-a": 0, "t1-s-dup-b": 0 }],
	])
	const alike = await both(
		() => duplicateGroups(true),
		() => coreGroups(core, true),
	)
	expect(alike.map(g => g.pairs)).toEqual([[[...IDS.statements.separatePair]], [pair]])
	await both(
		async () => [...(await duplicateStatementIds())],
		() => [...coreIds(core)],
	)
	const separate = await both(dismissedDuplicatePairs, () => separateDuplicates(core))
	expect(separate.map(p => p.statements.map(s => s.id))).toEqual([
		[...IDS.statements.separatePair],
	])
	const ids = ["t1-s-yen", "gone", "t1-s-split-b", "t1-s-split-a"]
	const review = await both(
		() => duplicateReview(ids),
		() => coreReview(core, ids),
	)
	expect(short(review.statements)).toBe("yen split-b split-a")
	expect(review.statements[0]?.description).toBe("TOKYO LAWSON XXXX-XXXX-XXXX-4444")
	expect(short(review.records)).toBe("split trip")
	expect(review.allocations.map(a => a.amount)).toEqual([-60, -40, -3.6])
})

test("Core reads: every filter and detail of the dense workspace answers the same in both", async () => {
	const core = await open(fixture("dense"), { base_currency: "USD" })
	const some = <T>(rows: T[]) => rows.filter((_, i) => i % 7 === 0)
	const records: RecordFilters[] = [
		...casesOf(RECORD_CASES).map(([filters]) => filters),
		...some(core.locations).map(l => ({ location: l.id })),
		...some(core.categories).map(c => ({ category_ids: [c.id] })),
		...core.monthly_budgets.map(b => ({ monthly_budget_id: b.id })),
		...some(core.budgets).map(b => ({ exclude_budget_id: b.id })),
	]
	for (const filters of records)
		await both(
			() => listRecords(filters),
			() => recordList(core, filters, "USD"),
		)
	const statements: StatementFilters[] = [
		...casesOf(STATEMENT_CASES).map(([filters]) => filters),
		...some(core.accounts).map(a => ({ account_id: a.id })),
		{ ids: some(core.statements).map(s => s.id) },
		{ exclude_ids: some(core.statements).map(s => s.id) },
	]
	for (const filters of statements)
		await both(
			() => listStatements(filters),
			() => statementList(core, filters, "USD"),
		)
	for (const { id } of core.records)
		await both(
			() => getRecord(id),
			() => recordDetail(core, id, "USD"),
		)
	for (const { id } of core.statements)
		await both(
			() => getStatement(id),
			() => statementDetail(core, id, "USD"),
		)
	expect(recordList(core, {}, "USD")).toHaveLength(60)
	expect(statementList(core, {}, "USD")).toHaveLength(63)
})

test("Core reads: the Records list answers what main's recording holds", async () => {
	const base = budgetsBase as unknown as {
		outputs: unknown[]
		workspaces: Record<string, { method: string; args: unknown[]; output: number }[]>
	}
	let compared = 0
	for (const [name, data] of Object.entries(recordedWorkspaces())) {
		const core = await openRecorded(data)
		for (const { method, args, output } of base.workspaces[name] ?? []) {
			if (method !== "listRecords") continue
			const result = plain(recordList(core, (args[0] ?? {}) as RecordFilters, "SGD"))
			const sha256 = createHash("sha256").update(JSON.stringify(result)).digest("hex")
			expect(name === "empty" ? result : { sha256 }).toEqual(base.outputs[output] as never)
			compared++
		}
	}
	expect(compared).toBeGreaterThan(50)
})

test("Core reads: bank copies in core are the pairs main's recording holds, rare words included", async () => {
	const base = pairsBase as unknown as Record<string, { pairs: string[][] }>
	for (const [name, data] of Object.entries(pairingWorkspaces())) {
		const core = await openRecorded(data)
		const listed = await both(
			() => listStatements(),
			() => statementList(core, {}, "SGD"),
		)
		const pairs = listed
			.filter(s => s.pending_pair && s.pending_pair !== s.id)
			.map(s => [s.pending_pair, s.id])
			.sort()
		expect(pairs as string[][]).toEqual([...(base[name]?.pairs ?? [])].sort())
		const paired = listed.filter(s => s.pending_pair).slice(0, 10)
		for (const { id } of paired)
			await both(
				() => getStatement(id),
				() => statementDetail(core, id, "SGD"),
			)
	}
})
