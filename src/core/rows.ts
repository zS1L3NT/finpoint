// Owns: the workspace as plain data: every table's row type, its primary key and the Settings; rows by
// id, and the key of a pair of Statements whichever is named first.
// Invariants: TABLES is the order a backup lists its tables in; a key is the one IndexedDB stores the
// row under (`src/data/db.ts`).

import type { Currency, ForeignMoney, Money } from "@/core/currencies"
import type { AnalyticsTreatment } from "@/lib/analytics"
import type { LocationNode } from "@/lib/locations"
import type { MonthlyBudgetChoice, StatementRule, TreatmentChoice } from "@/types"

export type AccountRow = {
	id: string
	name: string
	/** What it opened with in the base currency. */
	opening_balance: number
	/** What it opened with in each other currency; absent when it has none. */
	opening_currencies?: ForeignMoney[]
	/** ISO timestamp; null while the Account is open. */
	closed_at: string | null
	readonly origin?: "imported" | "manual"
	bank: string
}

export type StatementRow = Money & {
	id: string
	account_id: string
	/** "yyyy-MM-dd HH:mm" */
	datetime: string
	description: string
	index: number
	/** 0 | 1 (boolean stored as number so it can be indexed) */
	is_pending: number
}

export type DuplicateDismissalRow = { statement_id: string; other_statement_id: string }

export type CategoryRow = {
	id: string
	name: string
	icon: string
	color: string
	parent_category_id: string | null
	analytics_treatment: AnalyticsTreatment
	default_monthly_budget_id: string | null
}

/** One level of the Location tree; a parent is always a more outer type. */
export type LocationRow = LocationNode

export type RecordRow = Money & {
	id: string
	title: string
	people: string[]
	/** The innermost Location. */
	location_id: string | null
	/** Set only when the Record went from `location_id` to somewhere else. */
	to_location_id: string | null
	description: string | null
	/** "yyyy-MM-dd HH:mm" */
	datetime: string
	category_id: string
	treatment_choice: TreatmentChoice
	monthly_budget_choice: MonthlyBudgetChoice
	revision: number
}

/** Its currency is its Record's, whatever the Statement's is. */
export type AllocationRow = Money & {
	statement_id: string
	record_id: string
}

export type BudgetRow = {
	id: string
	name: string
	amount: number
	/** "yyyy-MM-dd" */
	start_date: string
	/** "yyyy-MM-dd" */
	end_date: string
	automatic: boolean
}

export type BudgetRecordRow = {
	budget_id: string
	record_id: string
}

export type MonthlyBudgetRow = {
	id: string
	name: string
	color: string
	display_order: number
	archived: boolean
}

export type MonthlyBudgetDefaultRow = {
	monthly_budget_id: string
	/** "yyyy-MM-dd" (first of month) */
	effective_month: string
	amount: number | null
}

export type MonthlyBudgetAmountRow = {
	monthly_budget_id: string
	/** "yyyy-MM-dd" (first of month) */
	month: string
	amount: number | null
}

export type AnalyticsMonthRow = {
	/** "yyyy-MM-dd" (first of month) */
	month: string
	coverage: string
	covered_through: string | null
	excluded_from_comparisons: boolean
}

export type FinpointSettings = {
	default_filter_start_date: string | null
	default_filter_end_date_today: boolean
	default_page_size: number
	/** Hidden wherever a Location is shown, so everyday places stay short. */
	default_location_country: string | null
	/** A city inside the default country, hidden the same way. */
	default_location_city: string | null
	/** The name of the currency every total is in. Changing it converts nothing. */
	base_currency: Currency
}

export type Tables = {
	statement_rules: StatementRule[]
	accounts: AccountRow[]
	statements: StatementRow[]
	duplicate_dismissals: DuplicateDismissalRow[]
	categories: CategoryRow[]
	locations: LocationRow[]
	records: RecordRow[]
	allocations: AllocationRow[]
	budgets: BudgetRow[]
	budget_records: BudgetRecordRow[]
	monthly_budgets: MonthlyBudgetRow[]
	monthly_budget_defaults: MonthlyBudgetDefaultRow[]
	monthly_budget_amounts: MonthlyBudgetAmountRow[]
	analytics_months: AnalyticsMonthRow[]
}

export type TableName = keyof Tables

const KEY_PATHS: Record<TableName, string | [string, string]> = {
	statement_rules: "id",
	accounts: "id",
	statements: "id",
	duplicate_dismissals: ["statement_id", "other_statement_id"],
	categories: "id",
	locations: "id",
	records: "id",
	allocations: ["statement_id", "record_id"],
	budgets: "id",
	budget_records: ["budget_id", "record_id"],
	monthly_budgets: "id",
	monthly_budget_defaults: ["monthly_budget_id", "effective_month"],
	monthly_budget_amounts: ["monthly_budget_id", "month"],
	analytics_months: "month",
}

export const TABLES = Object.keys(KEY_PATHS) as TableName[]

export type RowKey = string | [string, string]

export function keyOf<T extends TableName>(table: T, row: Tables[T][number]): RowKey {
	const fields = row as Record<string, unknown>
	const path = KEY_PATHS[table]
	return typeof path === "string"
		? String(fields[path])
		: [String(fields[path[0]]), String(fields[path[1]])]
}

/** The rows with these ids, in the ids' order; an id with no row is left out. */
export function pickRows<T extends { id: string }>(rows: T[], ids: string[]): T[] {
	const byId = new Map(rows.map(row => [row.id, row]))
	return ids.flatMap(id => byId.get(id) ?? [])
}

export function pairIds(a: string, b: string): [string, string] {
	return a < b ? [a, b] : [b, a]
}

export function pairKey(a: string, b: string) {
	return JSON.stringify(pairIds(a, b))
}
