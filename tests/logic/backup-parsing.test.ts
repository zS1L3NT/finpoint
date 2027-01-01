// What core accepts as a backup, with no database: the refusals, in the words shown for each, the
// defaults for settings an older file lacks, and the conversions of version 1 rows.
import { expect, test } from "bun:test"
import { parseImportFile } from "@/core/backup"
import { exportData } from "@/data/export-import"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"

workspace("populated")

type Row = Record<string, unknown>
type Backup = { app: unknown; version: unknown; settings?: Row; tables: Record<string, Row[]> }

const backup = async (): Promise<Backup> => JSON.parse(JSON.stringify(await exportData()))
let ids = 0
const parse = (value: unknown) => parseImportFile(JSON.stringify(value), () => `new-${++ids}`)
function answer(value: unknown) {
	try {
		parse(value)
		return "accepted"
	} catch (error) {
		return (error as Error).message
	}
}
const first = (data: Backup, table: string): Row => data.tables[table]?.[0] as Row

async function expectAnswers(cases: [string, string, (data: Backup) => void][]) {
	for (const [name, expected, change] of cases) {
		const data = await backup()
		change(data)
		expect([name, answer(data)]).toEqual([name, expected])
	}
}

test("Backup file: anything but a complete Finpoint backup of a known version is refused", async () => {
	const foreign = "This file is not a Finpoint backup."
	for (const value of [null, 7, "finpoint", [], {}, { app: "finpoint" }])
		expect([value, answer(value)]).toEqual([value, foreign])
	await expectAnswers([
		["another app", foreign, d => (d.app = "other")],
		["newer", "This backup was made by a newer Finpoint version.", d => (d.version = 15)],
		["no version", "Unsupported backup version.", d => (d.version = undefined)],
		["version 0", "Unsupported backup version.", d => (d.version = 0)],
		["no Budgets", "This backup file looks incomplete.", d => delete d.tables.budgets],
		["as exported", "accepted", d => d],
	])
})

test("Backup file: settings are checked, and one an older file lacks gets its default", async () => {
	const set = (settings: Row) => (d: Backup) => Object.assign(d.settings as Row, settings)
	const date = "This backup contains an invalid default filter date."
	const end = "This backup contains an invalid default end-date setting."
	const place = "This backup contains an invalid default location."
	const size = "This backup contains an invalid default rows per page."
	const base = "This backup contains an invalid base currency."
	await expectAnswers([
		["text before the date", date, set({ default_filter_start_date: "x2026-10-01" })],
		["text after the date", date, set({ default_filter_start_date: "2026-10-011" })],
		["text end date", end, set({ default_filter_end_date_today: "yes" })],
		["numeric country", place, set({ default_location_country: 7 })],
		["blank country", place, set({ default_location_country: " " })],
		["numeric city", place, set({ default_location_city: 7 })],
		["blank city", place, set({ default_location_city: " " })],
		["no rows", size, set({ default_page_size: 0 })],
		["251 rows", size, set({ default_page_size: 251 })],
		["half a row", size, set({ default_page_size: 2.5 })],
		["1 row", "accepted", set({ default_page_size: 1 })],
		["250 rows", "accepted", set({ default_page_size: 250 })],
		["unknown currency", base, set({ base_currency: "XYZ" })],
	])
	const defaults = {
		default_filter_start_date: null,
		default_filter_end_date_today: false,
		default_page_size: 25,
		default_location_country: "Singapore",
		default_location_city: "Singapore",
		base_currency: "SGD",
	}
	const { settings: _settings, ...bare } = await backup()
	expect(parse(bare).settings).toEqual(defaults as never)
	const own = {
		default_filter_start_date: "2026-01-31",
		default_filter_end_date_today: true,
		default_page_size: 50,
		default_location_country: "Malaysia",
		default_location_city: null,
		base_currency: "USD",
	}
	expect(parse({ ...bare, settings: own }).settings).toEqual(own as never)
	const cleared = parse({ ...bare, settings: { default_location_country: null } }).settings
	expect(cleared.default_location_country).toBeNull()
})

test("Backup file: a Record's People, Locations and choices, and every Location, must have their shape", async () => {
	const record = (row: Row) => (d: Backup) => Object.assign(first(d, "records"), row)
	const places = "This backup contains an invalid Record People or Location."
	const choice = "This backup contains an invalid Record choice."
	const location = "This backup contains an invalid Location."
	const add = (row: Row) => (d: Backup) =>
		d.tables.locations?.push({ id: "l", name: "Shop", type: "place", parent_id: null, ...row })
	await expectAnswers([
		["text People", places, record({ people: "Sam" })],
		["a numeric person", places, record({ people: ["Sam", 7] })],
		["numeric Location", places, record({ location_id: 7 })],
		["an end with no start", places, record({ to_location_id: "t1-l-bedok" })],
		["a numeric end", places, record({ location_id: "t1-l-bedok", to_location_id: 7 })],
		["old Location text", places, record({ location: "Bedok" })],
		["old end text", places, record({ to_location: "Bedok" })],
		["no treatment", choice, record({ treatment_choice: undefined })],
		["unknown kind", choice, record({ treatment_choice: { kind: "other" } })],
		["extra key", choice, record({ treatment_choice: { kind: "category", value: "income" } })],
		["no value", choice, record({ treatment_choice: { kind: "explicit" } })],
		["unknown value", choice, record({ treatment_choice: { kind: "explicit", value: "x" } })],
		[
			"extra explicit key",
			choice,
			record({ treatment_choice: { kind: "explicit", value: "income", id: 1 } }),
		],
		["no Budget choice", choice, record({ monthly_budget_choice: undefined })],
		[
			"extra Budget key",
			choice,
			record({ monthly_budget_choice: { kind: "category", id: "a" } }),
		],
		[
			"empty Budget id",
			choice,
			record({ monthly_budget_choice: { kind: "explicit", id: "" } }),
		],
		[
			"numeric Budget id",
			choice,
			record({ monthly_budget_choice: { kind: "explicit", id: 7 } }),
		],
		[
			"extra Budget id key",
			choice,
			record({
				monthly_budget_choice: { kind: "explicit", id: IDS.monthlyBudgets.daily, x: 1 },
			}),
		],
		...[
			"analytics_treatment",
			"analytics_treatment_source",
			"monthly_budget_id",
			"monthly_budget_source",
		].map((key): [string, string, (d: Backup) => void] => [
			key,
			choice,
			record({ [key]: null }),
		]),
		["a Place with commas", "accepted", add({ name: "A, B" })],
		["an Area with commas", location, add({ name: "A, B", type: "area" })],
		["numeric id", location, add({ id: 7 })],
		["numeric name", location, add({ name: 7 })],
		["blank name", location, add({ name: " " })],
		["unknown type", location, add({ type: "planet" })],
		["no parent field", location, add({ parent_id: undefined })],
		["numeric parent", location, add({ parent_id: 7 })],
		["a City in a Place", location, add({ type: "city", parent_id: "t1-l-bedok" })],
	])
})

test("Backup file: every optional reference must be in the file, and only the first three kinds are named", async () => {
	const gone = (kinds: string) =>
		`This backup refers to rows that are not in it: ${kinds}. Nothing was changed.`
	const set = (table: string, row: Row) => (d: Backup) => Object.assign(first(d, table), row)
	const rule = (actions: Row) => set("statement_rules", { actions })
	const explicit = { monthly_budget_choice: { kind: "explicit", id: "gone" } }
	const all =
		(...changes: ((d: Backup) => void)[]) =>
		(d: Backup) => {
			for (const change of changes) change(d)
		}
	const budget = "1 Records with a missing Monthly Budget"
	const from = "1 Records with a missing Location"
	const parent = "1 Categories with a missing parent Category"
	const fallback = "1 Categories with a missing default Monthly Budget"
	const setParent = set("categories", { parent_category_id: "gone" })
	const setFallback = set("categories", { default_monthly_budget_id: "gone" })
	const setFrom = set("records", { location_id: "gone" })
	await expectAnswers([
		["Record Monthly Budget", gone(budget), set("records", explicit)],
		["Record Location", gone(from), setFrom],
		[
			"Record end",
			gone(from),
			set("records", { location_id: "t1-l-bedok", to_location_id: "gone" }),
		],
		[
			"parent Location",
			gone("1 Locations with a missing parent Location"),
			set("locations", { parent_id: "gone" }),
		],
		["parent Category", gone(parent), setParent],
		["default Monthly Budget", gone(fallback), setFallback],
		[
			"Statement Rule Category",
			gone("1 Statement Rules with a missing Category"),
			rule({ category_id: { value: "gone" } }),
		],
		[
			"Statement Rule Monthly Budget",
			gone("1 Statement Rules with a missing Monthly Budget"),
			rule({ monthly_budget_id: { value: "gone" } }),
		],
		[
			"three kinds",
			gone([from, parent, fallback].join("; ")),
			all(setFrom, setParent, setFallback),
		],
		[
			"four kinds",
			gone(`${[budget, from, parent].join("; ")}; and 1 more`),
			all(set("records", explicit), setFrom, setParent, setFallback),
		],
	])
})

test("Backup file: money in the base currency is never also foreign money", async () => {
	const yen = { currency: "JPY", amount: -1, native_amount: -100 }
	const inYen = (table: string, row: Row) => (d: Backup) => {
		Object.assign(d.settings as Row, { base_currency: "JPY" })
		Object.assign(first(d, table), row)
	}
	await expectAnswers([
		[
			"Account",
			"This backup contains an invalid Account.",
			inYen("accounts", { opening_currencies: [yen] }),
		],
		["Statement", "This backup contains an invalid Statement.", inYen("statements", yen)],
		["Record", "This backup contains an invalid Record.", inYen("records", yen)],
		["Allocation", "This backup contains an invalid Record.", inYen("allocations", yen)],
	])
})

test("Backup file: a version 1 backup's buckets become Monthly Budgets, and its places Locations with new ids", async () => {
	const old = await backup()
	const { monthly_budgets, monthly_budget_defaults, monthly_budget_amounts, ...tables } =
		old.tables
	const bucketed = (rows: Row[] = []) =>
		rows.map(({ monthly_budget_id, ...row }) => ({ ...row, bucket_id: monthly_budget_id }))
	const { statement_rules: _rules, locations: _locations, ...kept } = tables
	const { duplicate_dismissals: _dismissals, ...rest } = kept
	const legacy = {
		...old,
		version: 1,
		tables: {
			...rest,
			buckets: monthly_budgets,
			bucket_defaults: bucketed(monthly_budget_defaults),
			bucket_targets: bucketed(monthly_budget_amounts),
			categories: (tables.categories ?? []).map(({ default_monthly_budget_id, ...row }) => ({
				...row,
				default_bucket_id: default_monthly_budget_id,
			})),
			records: (tables.records ?? []).map(
				({
					treatment_choice,
					monthly_budget_choice,
					location_id,
					to_location_id,
					...row
				}) => ({
					...row,
					people: "",
					location: row.id === IDS.records.groceries ? "Bedok" : null,
					analytics_treatment: "spending",
					analytics_treatment_source: "manual",
					bucket_id: row.id === IDS.records.groceries ? "t1-mb-recurring" : null,
					bucket_source: "manual",
				}),
			),
		},
	}
	ids = 0
	const parsed = parse(legacy)
	expect(parsed.version).toBe(14)
	expect(parsed.tables.monthly_budgets).toEqual(monthly_budgets as never)
	expect(parsed.tables.monthly_budget_amounts).toEqual(monthly_budget_amounts as never)
	expect(parsed.tables.monthly_budget_defaults).toEqual(monthly_budget_defaults as never)
	expect(parsed.tables.categories).toEqual(tables.categories as never)
	expect([parsed.tables.statement_rules, parsed.tables.duplicate_dismissals]).toEqual([[], []])
	expect(parsed.tables.locations).toEqual([
		{ id: "new-1", name: "Singapore", type: "country", parent_id: null },
		{ id: "new-2", name: "Singapore", type: "city", parent_id: "new-1" },
		{ id: "new-3", name: "Bedok", type: "place", parent_id: "new-2" },
	])
	const record = (id: string) => parsed.tables.records.find(r => r.id === id)
	expect(record(IDS.records.groceries)).toMatchObject({
		location_id: "new-3",
		people: [],
		treatment_choice: { kind: "explicit", value: "spending" },
		monthly_budget_choice: { kind: "explicit", id: "t1-mb-recurring" },
	})
	expect(record(IDS.records.split)?.monthly_budget_choice).toEqual({ kind: "unbudgeted" })
	const { buckets: _buckets, ...partial } = legacy.tables
	expect(answer({ ...legacy, tables: partial })).toBe("This backup file looks incomplete.")
	const typed = (row: Row) => ({
		...legacy,
		tables: { ...legacy.tables, records: [{ ...legacy.tables.records[0], ...row }] },
	})
	const places = "This backup contains an invalid Record People or Location."
	expect(answer(typed({ location: 7 }))).toBe(places)
	expect(answer(typed({ location: null, to_location: "Bedok" }))).toBe(places)
})
