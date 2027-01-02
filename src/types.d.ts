import type { AnalyticsTreatment } from "@/lib/analytics"
import type { ForeignMoney, Money } from "@/lib/currencies"
import type { LocationPart } from "@/lib/locations"

export type Paginated<T> = {
	data: T[]
	total: number
	per_page: number
	current_page: number
	last_page: number
}

export type Account = {
	id: string
	name: string
	/** What it opened with in the base currency. */
	opening_balance: number
	/** What it opened with in each other currency; absent when it has none. */
	opening_currencies?: ForeignMoney[]
	closed_at: string | null
	readonly origin?: "imported" | "manual"
	bank: string
	statements_count?: number
}

export type Statement = Money & {
	id: string
	datetime: string
	index: number
	description: string
	allocable_amount: number
	/** The same in its own currency, when that is not the base one. */
	allocable_native_amount?: number
	allocation_count: number
	is_pending: boolean
	is_unallocated: boolean
	is_duplicate: boolean
	/** The Pending Statement of the pair this one is in, itself or the one it is the bank copy of. */
	pending_pair: string | null
	account: Account
}

export type PendingReplacementStatement = Statement & {
	suggestion_count: number
}

export type StatementReplacementCandidate = Statement & {
	amount_difference: number
	day_difference: number
	is_exact_amount: boolean
	allocated_amount: number
	remaining_allocable_amount: number
	/** Description similarity to the Pending Statement, from 0 to 1. */
	similarity: number
	is_bank_copy: boolean
	/** Marked as not the bank copy of this Pending Statement. */
	is_separate: boolean
	/** The Pending Statement's Allocations go, because the bank copy has its own. */
	removes_allocations: boolean
	can_replace: boolean
	disabled_reason: string | null
}

export type TreatmentChoice = { kind: "category" } | { kind: "explicit"; value: AnalyticsTreatment }

export type MonthlyBudgetChoice =
	| { kind: "category" }
	| { kind: "explicit"; id: string }
	| { kind: "unbudgeted" }

/** Money a person owes the user (positive) or the user owes them (negative), not yet paid. */
export type ExpectedPayment = {
	id: string
	person: string
	amount: number
	/** In the Record's currency, when that is not the base one. */
	native_amount?: number
	/** "yyyy-MM-dd" */
	due_date?: string
	notes?: string
}

/** In another currency, its Allocations and `allocated_native_amount` are in that currency too. */
export type Record = Money & {
	id: string
	datetime: string
	title: string
	subtitle: string | null
	people: string[]
	location_id: string | null
	/** Set only when the Record went from `location_id` to somewhere else. */
	to_location_id: string | null
	/** The Location as typed, inner to outer without the hidden defaults. */
	location: string | null
	to_location: string | null
	/** The same parts with their types, for showing each one. */
	location_parts: LocationPart[]
	to_location_parts: LocationPart[]
	description: string | null
	allocated_amount: number
	allocated_native_amount?: number
	/** Number of allocated statements, so zero-sum allocations stay distinct from empty ones. */
	allocation_count?: number
	expected_payments?: ExpectedPayment[]
	is_incomplete: boolean
	/** Every status badge, so Expected is here even when the Record is not incomplete. */
	incomplete_reasons: IncompleteReason[]
	/** Allocated statements that are still Pending Statements. */
	pending_statement_count?: number
	category: Category
	analytics_treatment: AnalyticsTreatment
	treatment_choice: TreatmentChoice
	monthly_budget_choice: MonthlyBudgetChoice
	revision: number
	monthly_budget_id: string | null
	monthly_budget?: MonthlyBudget | null
}

export type IncompleteReason = {
	label: "Mismatch" | "Pending" | "Expected"
	reason: string
}

export type Category = {
	id: string
	name: string
	icon: string
	color: string
	parent_category_id: string | null
	can_delete: boolean
	records_count: number
	analytics_treatment: AnalyticsTreatment
	default_monthly_budget_id: string | null
	default_monthly_budget?: MonthlyBudget | null
}

export type CategoryWithChildren = Category & {
	children: Category[]
}

/** What a Record takes of a Statement, in the Record's currency. */
export type Allocation = Money

export type Budget = {
	id: string
	name: string
	amount: number
	used_amount: number
	start_date: string
	end_date: string
	automatic: boolean
}

export type MonthlyBudget = {
	id: string
	name: string
	color: string
	display_order: number
	archived: boolean
	amount?: number | null
}

/** Rules only read the Statement description; text comparisons ignore case. */
export type RuleCondition = {
	operator: "contains" | "equals" | "regex"
	value: string
}
/** A Record's place as one unit: a single location, or where it went from and to. */
export type LocationValue = { from: string; to: string | null }
/** Every action autofills; learned Record suggestions offer the one-click chips. */
export type RuleActions = {
	title?: { value: string }
	people?: { value: string[] }
	location?: { value: LocationValue }
	category_id?: { value: string }
	analytics_treatment?: { value: AnalyticsTreatment }
	monthly_budget_id?: { value: string | null }
}
export type RuleField = keyof RuleActions
export type RuleValue<F extends RuleField = RuleField> = NonNullable<RuleActions[F]>["value"]
export type StatementRule = {
	id: string
	name: string
	enabled: boolean
	conditions: { mode: "all" | "any"; items: RuleCondition[] }
	actions: RuleActions
	created_at: string
	updated_at: string
}
