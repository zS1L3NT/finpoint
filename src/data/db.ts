// Owns: the IndexedDB schema (Dexie): the `db` instance and every versioned migration. The row types
// are core's, and are exported here for the modules that read tables.

import Dexie, { type Table } from "dexie"
import type {
	AccountRow,
	AllocationRow,
	AnalyticsMonthRow,
	BudgetRecordRow,
	BudgetRow,
	CategoryRow,
	DuplicateDismissalRow,
	LocationRow,
	MonthlyBudgetAmountRow,
	MonthlyBudgetDefaultRow,
	MonthlyBudgetRow,
	RecordRow,
	StatementRow,
} from "@/core/rows"
import { splitAccountCurrencies } from "@/data/account-currencies"
import { migrateRecordChoices } from "@/data/record-choices"
import {
	migrateRecordLocations,
	migrateRecordPlaces,
	migrateRuleActionPlaces,
} from "@/data/record-places"
import { DEFAULT_LOCATION, DEFAULT_SETTINGS } from "@/data/settings"
import { hashLegacySnapshot, hashSnapshot } from "@/data/snapshot-hash"
import type { StatementRule } from "@/types"

export type {
	AccountRow,
	AllocationRow,
	AnalyticsMonthRow,
	CategoryRow,
	MonthlyBudgetAmountRow,
	MonthlyBudgetDefaultRow,
	MonthlyBudgetRow,
	RecordRow,
	StatementRow,
} from "@/core/rows"

type MetaRow = {
	key: string
	value: string
}

type SettingsRow = {
	key: string
	value: string | null
}

const DB_NAME = "finpoint"

class FinpointDB extends Dexie {
	statement_rules!: Table<StatementRule, string>
	accounts!: Table<AccountRow, string>
	statements!: Table<StatementRow, string>
	duplicate_dismissals!: Table<DuplicateDismissalRow, [string, string]>
	categories!: Table<CategoryRow, string>
	locations!: Table<LocationRow, string>
	records!: Table<RecordRow, string>
	allocations!: Table<AllocationRow, [string, string]>
	budgets!: Table<BudgetRow, string>
	budget_records!: Table<BudgetRecordRow, [string, string]>
	monthly_budgets!: Table<MonthlyBudgetRow, string>
	monthly_budget_defaults!: Table<MonthlyBudgetDefaultRow, [string, string]>
	monthly_budget_amounts!: Table<MonthlyBudgetAmountRow, [string, string]>
	analytics_months!: Table<AnalyticsMonthRow, string>
	settings!: Table<SettingsRow, string>
	meta!: Table<MetaRow, string>

	constructor() {
		super(DB_NAME)

		this.version(1).stores({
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
		})

		this.version(2).stores({
			settings: "key",
		})
		this.version(3)
			.stores({
				records: "id, datetime, category_id, monthly_budget_id, analytics_treatment",
				monthly_budgets: "id, &name, display_order",
				monthly_budget_defaults:
					"[monthly_budget_id+effective_month], monthly_budget_id, effective_month",
				monthly_budget_amounts: "[monthly_budget_id+month], monthly_budget_id, month",
			})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const table of [
					"accounts",
					"statements",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"buckets",
					"bucket_defaults",
					"bucket_targets",
					"analytics_months",
				]) {
					tables[table] = await transaction.table(table).toArray()
				}
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				// Convert only a clean baseline: unsynced edits must still trigger conflicts.
				const clean =
					lastHash &&
					lastHash.value ===
						(await Dexie.waitFor(hashLegacySnapshot({ settings, tables })))
				await transaction
					.table("monthly_budgets")
					.bulkPut(await transaction.table("buckets").toArray())
				for (const [legacy, canonical] of [
					["bucket_defaults", "monthly_budget_defaults"],
					["bucket_targets", "monthly_budget_amounts"],
				] as const) {
					const rows = await transaction.table(legacy).toArray()
					await transaction.table(canonical).bulkPut(
						rows.map(({ bucket_id, ...row }) => ({
							...row,
							monthly_budget_id: bucket_id,
						})),
					)
				}
				await transaction
					.table("records")
					.toCollection()
					.modify(row => {
						row.monthly_budget_id = row.bucket_id ?? null
						row.monthly_budget_source = row.bucket_source ?? null
						delete row.bucket_id
						delete row.bucket_source
					})
				await transaction
					.table("categories")
					.toCollection()
					.modify(row => {
						row.default_monthly_budget_id = row.default_bucket_id ?? null
						delete row.default_bucket_id
					})
				if (clean) {
					for (const [legacy, canonical] of [
						["buckets", "monthly_budgets"],
						["bucket_defaults", "monthly_budget_defaults"],
						["bucket_targets", "monthly_budget_amounts"],
						["records", "records"],
						["categories", "categories"],
					] as const) {
						delete tables[legacy]
						tables[canonical] = await transaction.table(canonical).toArray()
					}
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(4)
			.stores({ buckets: null, bucket_defaults: null, bucket_targets: null })
			.upgrade(() => {
				// The preceding migration copied every legacy row before these stores are removed.
			})
		this.version(5)
			.stores({
				duplicate_dismissals:
					"[statement_id+other_statement_id], statement_id, other_statement_id",
			})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				// Frozen v4 snapshot shape: later TABLES additions must not change this hash.
				for (const name of [
					"accounts",
					"statements",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				// Adding an empty table must not turn a clean Drive baseline into unsynced edits.
				if (lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))) {
					tables.duplicate_dismissals = []
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(6)
			.stores({ statement_rules: "id" })
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				if (lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))) {
					tables.statement_rules = []
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(7)
			.stores({})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("statement_rules")
					.toCollection()
					.modify(rule => {
						rule.actions = withoutActionModes(rule.actions)
					})
				if (clean) {
					tables.statement_rules = await transaction.table("statement_rules").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(8)
			.stores({ records: "id, datetime, category_id" })
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("categories")
					.toCollection()
					.modify(category => {
						category.analytics_treatment ??= "automatic"
					})
				const categories = new Set((tables.categories as CategoryRow[]).map(c => c.id))
				await transaction
					.table("records")
					.toCollection()
					.modify(row => {
						const converted = migrateRecordChoices(row, categories.has(row.category_id))
						for (const key of Object.keys(row)) delete row[key]
						Object.assign(row, converted)
					})
				if (clean) {
					tables.categories = await transaction.table("categories").toArray()
					tables.records = await transaction.table("records").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(9)
			.stores({})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("monthly_budgets")
					.toCollection()
					.modify(row => {
						delete row.pace_kind
					})
				if (clean) {
					tables.monthly_budgets = await transaction.table("monthly_budgets").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(10)
			.stores({})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("monthly_budgets")
					.toCollection()
					.modify(row => {
						delete row.group
					})
				if (clean) {
					tables.monthly_budgets = await transaction.table("monthly_budgets").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(11)
			.stores({})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("records")
					.toCollection()
					.modify(row => {
						Object.assign(row, migrateRecordPlaces(row))
					})
				await transaction
					.table("statement_rules")
					.toCollection()
					.modify(row => {
						row.actions = migrateRuleActionPlaces(row.actions)
					})
				if (clean) {
					tables.records = await transaction.table("records").toArray()
					tables.statement_rules = await transaction.table("statement_rules").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(12)
			.stores({ locations: "id, parent_id" })
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"locations",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const settings = {
					default_filter_start_date:
						(await transaction.table("settings").get("default_filter_start_date"))
							?.value ?? null,
					default_filter_end_date_today:
						(await transaction.table("settings").get("default_filter_end_date_today"))
							?.value === "true",
					default_page_size: Number(
						(await transaction.table("settings").get("default_page_size"))?.value ??
							DEFAULT_SETTINGS.default_page_size,
					),
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				const { locations, records } = migrateRecordLocations(
					tables.records as Record<string, unknown>[],
					DEFAULT_LOCATION,
				)
				await transaction.table("locations").bulkAdd(locations)
				await transaction.table("records").bulkPut(records)
				if (clean) {
					tables.records = records
					tables.locations = await transaction.table("locations").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(13)
			.stores({})
			.upgrade(async transaction => {
				const tables: Record<string, unknown[]> = {}
				for (const name of [
					"statement_rules",
					"accounts",
					"statements",
					"duplicate_dismissals",
					"categories",
					"locations",
					"records",
					"allocations",
					"budgets",
					"budget_records",
					"monthly_budgets",
					"monthly_budget_defaults",
					"monthly_budget_amounts",
					"analytics_months",
				])
					tables[name] = await transaction.table(name).toArray()
				const setting = (key: string) => transaction.table("settings").get(key)
				const country = await setting("default_location_country")
				const city = await setting("default_location_city")
				const settings = {
					default_filter_start_date:
						(await setting("default_filter_start_date"))?.value ?? null,
					default_filter_end_date_today:
						(await setting("default_filter_end_date_today"))?.value === "true",
					default_page_size: Number(
						(await setting("default_page_size"))?.value ??
							DEFAULT_SETTINGS.default_page_size,
					),
					default_location_country: country
						? country.value
						: DEFAULT_SETTINGS.default_location_country,
					default_location_city: city
						? city.value
						: DEFAULT_SETTINGS.default_location_city,
				}
				const lastHash = await transaction.table("meta").get("drive_last_hash")
				const clean =
					lastHash?.value === (await Dexie.waitFor(hashSnapshot({ settings, tables })))
				await transaction
					.table("accounts")
					.toCollection()
					.modify(row => {
						row.opening_balance = row.balance ?? 0
						row.closed_at = null
						delete row.balance
					})
				if (clean) {
					tables.accounts = await transaction.table("accounts").toArray()
					await transaction.table("meta").put({
						key: "drive_last_hash",
						value: await Dexie.waitFor(hashSnapshot({ settings, tables })),
					})
				}
			})
		this.version(14).upgrade(async transaction => {
			await transaction.table("accounts").toCollection().modify({ origin: "imported" })
		})
		// 15 was never released; a database that has it holds one currency per Account.
		this.version(16).upgrade(async transaction => {
			const [accounts, statements] = [
				transaction.table("accounts"),
				transaction.table("statements"),
			]
			const stored = await accounts.toArray()
			if (!stored.some(row => row.currency !== undefined)) return
			const split = splitAccountCurrencies(stored, await statements.toArray())
			await accounts.bulkPut(split.accounts)
			await statements.bulkPut(split.statements)
		})
	}
}

export const db = new FinpointDB()

/** Strips the retired suggest/autofill mode from stored or backed-up rule actions. */
export function withoutActionModes(actions: Record<string, { value: unknown }>) {
	return Object.fromEntries(
		Object.entries(actions ?? {}).map(([field, action]) => [field, { value: action?.value }]),
	)
}
