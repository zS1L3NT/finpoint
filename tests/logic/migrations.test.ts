import { afterEach, beforeEach, expect, test } from "bun:test"
import Dexie from "dexie"
import { db } from "@/data/db"
import { exportData } from "@/data/export-import"
import { getSyncSnapshot, resetSyncDisplay } from "@/logic/auto-sync"
import { listCategories } from "@/logic/categories"
import { listLocationTree } from "@/logic/locations"
import { getRecord, recordCompletions } from "@/logic/records"
import { listStatementRules } from "@/logic/statement-rules"

// Each test builds the database an older app version left behind, from that version's schema
// written out here, and lets the app open (and upgrade) it.
const V1 = {
	accounts: "id, name, bank",
	statements:
		"id, account_id, datetime, is_pending, [account_id+datetime], [account_id+is_pending]",
	categories: "id, &name, parent_category_id",
	records: "id, datetime, category_id, bucket_id, analytics_treatment",
	allocations: "[statement_id+record_id], statement_id, record_id",
	budgets: "id, start_date",
	budget_records: "[budget_id+record_id], budget_id, record_id",
	buckets: "id, &name, display_order",
	bucket_defaults: "[bucket_id+effective_month], bucket_id, effective_month",
	bucket_targets: "[bucket_id+month], bucket_id, month",
	analytics_months: "month",
	meta: "key",
}
const V2 = { ...V1, settings: "key" }
const { buckets: _, bucket_defaults: __, bucket_targets: ___, ...withoutBuckets } = V2
const V4 = {
	...withoutBuckets,
	records: "id, datetime, category_id, monthly_budget_id, analytics_treatment",
	monthly_budgets: "id, &name, display_order",
	monthly_budget_defaults:
		"[monthly_budget_id+effective_month], monthly_budget_id, effective_month",
	monthly_budget_amounts: "[monthly_budget_id+month], monthly_budget_id, month",
}
const V5 = {
	...V4,
	duplicate_dismissals: "[statement_id+other_statement_id], statement_id, other_statement_id",
}
const V6 = { ...V5, statement_rules: "id" }
const V7 = V6
const V8 = { ...V7, records: "id, datetime, category_id" }
const V10 = V8
const V12 = { ...V10, locations: "id, parent_id" }

type Row = Record<string, unknown>
type Rows = Record<string, Row[]>

/**
 * The Drive baseline an older version stored after a sync: SHA-256 of every data table, each
 * row's keys sorted and rows sorted, as JSON. `tables` names the tables that version synced.
 */
async function syncedHash(tables: string[], rows: Rows) {
	const normalized: Rows = {}
	for (const name of [...tables].sort((a, b) => a.localeCompare(b)))
		normalized[name] = (rows[name] ?? [])
			.map(row =>
				Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))),
			)
			.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(JSON.stringify(normalized)),
	)
	return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("")
}
const SYNCED_V4 = Object.keys(V4).filter(name => !["meta", "settings"].includes(name))
const SYNCED_V5 = [...SYNCED_V4, "duplicate_dismissals"]
const SYNCED_V6 = [...SYNCED_V5, "statement_rules"]

/** Leaves the database `version` would have, with `rows` and a Drive baseline, then opens the app's. */
async function upgradeFrom(
	version: number,
	schema: Record<string, string>,
	rows: Rows,
	baseline?: string,
) {
	db.close()
	await Dexie.delete("finpoint")
	const old = new Dexie("finpoint")
	old.version(version).stores(schema)
	await old.open()
	for (const [name, list] of Object.entries(rows))
		if (list.length) await old.table(name).bulkAdd(list)
	if (baseline) await old.table("meta").put({ key: "drive_last_hash", value: baseline })
	old.close()
	await db.open()
}

async function localChanges() {
	await resetSyncDisplay()
	return getSyncSnapshot().localDirty
}
const realClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
beforeEach(() => {
	process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = "test-client-id"
})
afterEach(() => {
	if (realClientId === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
	else process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = realClientId
})

// Rows as versions 4 to 7 stored them: People and Location as text, treatment and Monthly
// Budget as separate fields, and an Account's balance where it now keeps an opening balance.
const account = { id: "acc", name: "DBS", balance: 0, bank: "DBS" }
const openAccount = {
	id: "acc",
	name: "DBS",
	opening_balance: 0,
	closed_at: null,
	origin: "imported",
	bank: "DBS",
}
const statement = (id: string) => ({
	id,
	account_id: "acc",
	description: `COFFEE ${id}`,
	datetime: "2026-10-03 12:00",
	amount: -5,
	index: 0,
	is_pending: 0,
})
const category = (id: string, name: string, treatment: string | null = "spending") => ({
	id,
	name,
	icon: "circle",
	color: "#123456",
	parent_category_id: null,
	analytics_treatment: treatment,
	default_monthly_budget_id: null,
})
const oldRecord = (id: string, fields: Row = {}) => ({
	id,
	title: `Record ${id}`,
	amount: -5,
	datetime: "2026-10-03 12:00",
	category_id: "food",
	people: null,
	location: null,
	description: null,
	monthly_budget_id: null,
	monthly_budget_source: "category",
	analytics_treatment: "spending",
	analytics_treatment_source: "category",
	...fields,
})
const budget = {
	id: "travel",
	name: "Travel",
	color: "#123456",
	display_order: 10,
	archived: false,
}
const financial = (): Rows => ({
	accounts: [account],
	statements: [statement("s1"), statement("s2")],
	categories: [category("food", "Food")],
	records: [oldRecord("r1")],
	allocations: [{ statement_id: "s1", record_id: "r1", amount: -5 }],
	budgets: [
		{
			id: "trip",
			name: "Trip",
			amount: 100,
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			automatic: false,
		},
	],
	budget_records: [{ budget_id: "trip", record_id: "r1" }],
	monthly_budgets: [budget],
	monthly_budget_defaults: [
		{ monthly_budget_id: "travel", effective_month: "2026-01-01", amount: 300 },
	],
	monthly_budget_amounts: [{ monthly_budget_id: "travel", month: "2026-10-01", amount: 350 }],
	analytics_months: [
		{
			month: "2026-09-01",
			coverage: "complete",
			covered_through: "2026-09-30",
			excluded_from_comparisons: false,
		},
	],
})
const unchanged = [
	"statements",
	"allocations",
	"budgets",
	"budget_records",
	"monthly_budget_defaults",
	"monthly_budget_amounts",
	"analytics_months",
]

test("Upgrade: a version 2 database's buckets become Monthly Budgets with their defaults, amounts and links", async () => {
	await upgradeFrom(2, V2, {
		accounts: [account],
		categories: [
			{
				...category("food", "Food"),
				default_monthly_budget_id: undefined,
				default_bucket_id: "travel",
			},
		],
		buckets: [
			{ id: "travel", name: "Travel", color: "#123456", display_order: 10, archived: false },
		],
		bucket_defaults: [{ bucket_id: "travel", effective_month: "2026-01-01", amount: 300 }],
		bucket_targets: [{ bucket_id: "travel", month: "2026-10-01", amount: 350 }],
		records: [
			(({ monthly_budget_id: _, monthly_budget_source: __, ...row }) => ({
				...row,
				bucket_id: "travel",
				bucket_source: "manual",
			}))(oldRecord("r1")),
		],
	})

	const { tables } = await exportData()
	expect(tables.monthly_budgets).toEqual([budget])
	expect(tables.monthly_budget_defaults).toEqual([
		{ monthly_budget_id: "travel", effective_month: "2026-01-01", amount: 300 },
	])
	expect(tables.monthly_budget_amounts).toEqual([
		{ monthly_budget_id: "travel", month: "2026-10-01", amount: 350 },
	])
	expect((tables.categories as Row[])[0].default_monthly_budget_id).toBe("travel")
	expect((tables.records as Row[])[0].monthly_budget_choice).toEqual({
		kind: "explicit",
		id: "travel",
	})
})

test("Upgrade: a version 4 database keeps its financial rows, and its Drive baseline stays clean or dirty", async () => {
	for (const clean of [true, false]) {
		const rows = financial()
		await upgradeFrom(4, V4, rows, clean ? await syncedHash(SYNCED_V4, rows) : "dirty")

		const { tables } = await exportData()
		for (const name of unchanged)
			expect(tables[name as keyof typeof tables]).toEqual(rows[name])
		expect(tables.accounts).toEqual([openAccount])
		expect(tables.duplicate_dismissals).toEqual([])
		expect(tables.statement_rules).toEqual([])
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: a version 5 database keeps its rows and dismissed pairs, and its Drive baseline stays clean or dirty", async () => {
	for (const clean of [true, false]) {
		const rows: Record<string, Row[]> = {
			...financial(),
			duplicate_dismissals: [{ statement_id: "s1", other_statement_id: "s2" }],
		}
		await upgradeFrom(5, V5, rows, clean ? await syncedHash(SYNCED_V5, rows) : "dirty")

		const { tables } = await exportData()
		for (const name of [...unchanged, "duplicate_dismissals"])
			expect(tables[name as keyof typeof tables]).toEqual(rows[name])
		expect(tables.accounts).toEqual([openAccount])
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: a version 6 database's suggest-mode rule actions become autofill, and its Drive baseline stays clean or dirty", async () => {
	for (const clean of [true, false]) {
		const rule = {
			id: "coffee",
			name: "Coffee",
			enabled: true,
			conditions: { mode: "all", items: [{ operator: "contains", value: "coffee" }] },
			actions: {
				title: { mode: "suggest", value: "Coffee" },
				category_id: { mode: "autofill", value: "food" },
			},
			created_at: "2026-10-01T00:00:00.000Z",
			updated_at: "2026-10-01T00:00:00.000Z",
		}
		const rows = { ...financial(), duplicate_dismissals: [], statement_rules: [rule] }
		await upgradeFrom(6, V6, rows, clean ? await syncedHash(SYNCED_V6, rows) : "dirty")

		expect((await listStatementRules()).map(r => r.actions)).toEqual([
			{ title: { value: "Coffee" }, category_id: { value: "food" } },
		])
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: a version 7 database gives Categories a treatment and Records their choices, keeping the Drive baseline", async () => {
	for (const clean of [true, false]) {
		const rows: Rows = {
			...financial(),
			duplicate_dismissals: [],
			statement_rules: [],
			categories: [category("food", "Food", null), category("rent", "Rent", "spending")],
			records: [
				oldRecord("explicit", {
					analytics_treatment: "income",
					analytics_treatment_source: "manual",
					monthly_budget_id: "travel",
					monthly_budget_source: "manual",
				}),
				oldRecord("inherited", {
					analytics_treatment_source: "category",
					monthly_budget_source: "category",
				}),
				oldRecord("ambiguous", {
					analytics_treatment: undefined,
					analytics_treatment_source: undefined,
					monthly_budget_source: undefined,
				}),
				oldRecord("manual-none", { monthly_budget_source: "manual" }),
				oldRecord("orphan", { category_id: "gone", monthly_budget_source: undefined }),
			],
			allocations: [],
			budget_records: [],
		}
		await upgradeFrom(7, V7, rows, clean ? await syncedHash(SYNCED_V6, rows) : "dirty")

		expect(
			Object.fromEntries((await listCategories()).map(c => [c.name, c.analytics_treatment])),
		).toEqual({
			Food: "automatic",
			Rent: "spending",
		})
		const choices = Object.fromEntries(
			((await exportData()).tables.records as Row[]).map(r => [
				r.id,
				[r.treatment_choice, r.monthly_budget_choice],
			]),
		)
		expect(choices).toEqual({
			explicit: [
				{ kind: "explicit", value: "income" },
				{ kind: "explicit", id: "travel" },
			],
			inherited: [{ kind: "category" }, { kind: "category" }],
			ambiguous: [{ kind: "explicit", value: "automatic" }, { kind: "category" }],
			"manual-none": [{ kind: "category" }, { kind: "unbudgeted" }],
			orphan: [{ kind: "category" }, { kind: "unbudgeted" }],
		})
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: a version 8 database drops the retired Monthly Budget group and pace, keeping the Drive baseline", async () => {
	for (const clean of [true, false]) {
		const choices = {
			treatment_choice: { kind: "category" },
			monthly_budget_choice: { kind: "category" },
		}
		const {
			analytics_treatment: _,
			analytics_treatment_source: __,
			monthly_budget_id: ___,
			monthly_budget_source: ____,
			...record
		} = oldRecord("r1")
		const rows: Rows = {
			...financial(),
			duplicate_dismissals: [],
			statement_rules: [],
			categories: [category("food", "Food", "spending")],
			records: [{ ...record, ...choices }],
			monthly_budgets: ["daily", "recurring", "none"].map((pace, i) => ({
				id: pace,
				name: pace,
				color: "#123456",
				group: "core",
				display_order: i * 10,
				archived: i === 2,
				pace_kind: pace,
			})),
			monthly_budget_defaults: [],
			monthly_budget_amounts: [],
		}
		await upgradeFrom(8, V8, rows, clean ? await syncedHash(SYNCED_V6, rows) : "dirty")

		const byId = (rows: Row[]) =>
			[...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))
		expect(byId((await exportData()).tables.monthly_budgets as Row[])).toEqual(
			byId(
				["daily", "recurring", "none"].map((pace, i) => ({
					id: pace,
					name: pace,
					color: "#123456",
					display_order: i * 10,
					archived: i === 2,
				})),
			),
		)
		expect(await localChanges()).toBe(!clean)
	}
})

/** Rows as version 10 stored them: People and Location still text, rule places as text. */
const v10 = (records: Row[], rules: Row[] = []): Rows => {
	const {
		analytics_treatment: _,
		analytics_treatment_source: __,
		monthly_budget_id: ___,
		monthly_budget_source: ____,
		...shape
	} = oldRecord("x")
	return {
		accounts: [account],
		categories: [category("food", "Food", "spending")],
		records: records.map(fields => ({
			...shape,
			treatment_choice: { kind: "category" },
			monthly_budget_choice: { kind: "category" },
			revision: 1,
			...fields,
		})),
		statement_rules: rules,
	}
}
async function tree() {
	const { nodes } = await listLocationTree()
	const name = new Map(nodes.map(n => [n.id, n.name]))
	return nodes
		.map(n => `${n.name} (${n.type})${n.parent_id ? ` < ${name.get(n.parent_id)}` : ""}`)
		.sort()
}

test("Upgrade: a version 10 database turns Location text into Locations under the default Country and City, People and rule text into lists, keeping the Drive baseline", async () => {
	for (const clean of [true, false]) {
		const rows = v10(
			[
				{ id: "trip", people: "Sam", location: "Home", to_location: "Office" },
				{ id: "plain", people: null, location: null },
			],
			[
				{
					id: "commute",
					name: "Commute",
					enabled: true,
					conditions: { mode: "all", items: [{ operator: "contains", value: "grab" }] },
					actions: { people: { value: "Sam" }, location: { value: "Home" } },
					created_at: "2026-10-01T00:00:00.000Z",
					updated_at: "2026-10-01T00:00:00.000Z",
				},
			],
		)
		await upgradeFrom(10, V10, rows, clean ? await syncedHash(SYNCED_V6, rows) : "dirty")

		expect(await getRecord("trip")).toMatchObject({
			people: ["Sam"],
			location: "Home",
			to_location: "Office",
		})
		expect(await getRecord("plain")).toMatchObject({
			people: [],
			location: null,
			to_location: null,
		})
		expect(await tree()).toEqual([
			"Home (place) < Singapore",
			"Office (place) < Singapore",
			"Singapore (city) < Singapore",
			"Singapore (country)",
		])
		expect((await listStatementRules())[0].actions).toEqual({
			people: { value: ["Sam"] },
			location: { value: { from: "Home", to: null } },
		})
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: old Location text loses only a plain Country or City, whatever order or separator it used", async () => {
	await upgradeFrom(
		10,
		V10,
		v10([
			{ id: "inner-first", location: "Bedok, Singapore" },
			{ id: "outer-first", location: "Singapore, Bedok" },
			{ id: "dash", location: "Bedok - Singapore" },
			{ id: "semicolon", location: "Bedok; Singapore" },
			{ id: "abroad", location: "Paradigm Mall, Johor Bahru, Malaysia" },
			{ id: "only-country", location: "Malaysia" },
		]),
	)

	for (const id of ["inner-first", "outer-first", "dash", "semicolon"])
		expect((await getRecord(id)).location).toBe("Bedok")
	expect(await tree()).toEqual([
		"Bedok (place) < Singapore",
		"Johor Bahru (city) < Malaysia",
		"Malaysia (country)",
		"Paradigm Mall (place) < Johor Bahru",
		"Singapore (city) < Singapore",
		"Singapore (country)",
	])
})

test("Upgrade: Location text whose structure cannot be told apart is kept whole as one Place (D-075)", async () => {
	await upgradeFrom(
		10,
		V10,
		v10([
			{ id: "dinner", location: "Din Tai Fung, Paradigm Mall" },
			{ id: "stall", location: "Stall 12 | Level 3 / Food Court" },
		]),
	)

	expect((await getRecord("dinner")).location).toBe("Din Tai Fung, Paradigm Mall")
	expect((await getRecord("stall")).location).toBe("Stall 12 | Level 3 / Food Court")
	expect(await tree()).toEqual([
		"Din Tai Fung, Paradigm Mall (place) < Singapore",
		"Singapore (city) < Singapore",
		"Singapore (country)",
		"Stall 12 | Level 3 / Food Court (place) < Singapore",
	])
})

test("People: an old People text moves whole into a Record's first person, and People are suggested by how often they appear", async () => {
	await upgradeFrom(
		10,
		V10,
		v10([
			{ id: "dinner", people: "Sam & Alex" },
			{ id: "lunch", people: "Sam & Alex" },
			{ id: "gym", people: "Jo" },
			{ id: "run", people: "Jo" },
			{ id: "swim", people: "Jo" },
			{ id: "tea", people: "Bea" },
		]),
	)

	expect((await getRecord("dinner")).people).toEqual(["Sam & Alex"])
	expect((await recordCompletions()).people).toEqual(["Jo", "Sam & Alex", "Bea"])
})

test("Upgrade: a version 12 database's Accounts keep their balance as an opening balance and stay open, keeping the Drive baseline", async () => {
	for (const clean of [true, false]) {
		const rows: Rows = {
			accounts: [
				{ id: "acc", name: "DBS", balance: 250.5, bank: "DBS" },
				{ id: "card", name: "Card", balance: -42, bank: "UOB" },
			],
			statements: [statement("s1")],
		}
		await upgradeFrom(12, V12, rows, clean ? await syncedHash(SYNCED_V6, rows) : "dirty")

		expect((await exportData()).tables.accounts).toEqual([
			{
				id: "acc",
				name: "DBS",
				opening_balance: 250.5,
				closed_at: null,
				origin: "imported",
				bank: "DBS",
			},
			{
				id: "card",
				name: "Card",
				opening_balance: -42,
				closed_at: null,
				origin: "imported",
				bank: "UOB",
			},
		])
		expect(await localChanges()).toBe(!clean)
	}
})

test("Upgrade: a version 15 Account's one currency moves to its opening balance and Statements, and SGD ones lose theirs", async () => {
	const account = { closed_at: null, origin: "manual", bank: "Manual" }
	const rows: Rows = {
		accounts: [
			{ ...account, id: "cash", name: "Cash", currency: "SGD", opening_balance: 5 },
			{
				...account,
				id: "won",
				name: "Won",
				currency: "KRW",
				opening_balance: 100,
				native_opening_balance: 110000,
			},
		],
		statements: [
			{ ...statement("s1"), account_id: "cash" },
			{ ...statement("s2"), account_id: "won", native_amount: -11000 },
		],
	}
	await upgradeFrom(15, V12, rows)

	const { accounts, statements } = (await exportData()).tables
	expect(accounts).toEqual([
		{ ...account, id: "cash", name: "Cash", opening_balance: 5 },
		{
			...account,
			id: "won",
			name: "Won",
			opening_balance: 0,
			opening_currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
		},
	])
	expect(statements).toEqual([
		{ ...statement("s1"), account_id: "cash" },
		{ ...statement("s2"), account_id: "won", currency: "KRW", native_amount: -11000 },
	])
})
