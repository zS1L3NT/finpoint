// Owns: the one load of tables a Dashboard view reads, and the month, scope and comparison slices
// every Dashboard section is built from (dashboard.ts for the Overview, dashboard-pace.ts for the
// Spending forecast and Cashflow history).
// Entry points: loadDashboardTables, scopeMonth, comparisonSummaries, buildMonthlyBudgets; all are
// internal to the Dashboard modules.
// Invariants: imports neither dashboard.ts nor dashboard-pace.ts, so both can use it; a Record's
// incompleteness comes from incomplete-records.ts; coverage is a fact about a month, so it looks at
// every Record, not the scoped ones.

import type { DateTime } from "luxon"
import {
	type AnalyticsMonthRow,
	type CategoryRow,
	db,
	type MonthlyBudgetAmountRow,
	type MonthlyBudgetDefaultRow,
	type MonthlyBudgetRow,
	type RecordRow,
	type StatementRow,
} from "@/data/db"
import { round2 } from "@/lib/utils"
import { type AnalyticsRecord, summarize } from "@/logic/analytics"
import {
	type AllocationTally,
	isIncompleteRecord,
	pendingStatementIds,
	tallyAllocations,
} from "@/logic/incomplete-records"
import { defaultAmountFor } from "@/logic/monthly-budgets"
import { resolveRecordChoices } from "@/logic/record-choices"
import { type StatementTotals, tallyStatementAllocations } from "@/logic/statement-enrichment"

export const COMPARISON_MONTHS = 2

export function toAnalyticsRecords(
	rows: RecordRow[],
	allocatedByRecord: Map<string, AllocationTally>,
	categories: Map<string, CategoryRow>,
	monthlyBudgets: Map<string, MonthlyBudgetRow>,
): AnalyticsRecord[] {
	const items: (AnalyticsRecord | null)[] = rows.map(stored => {
		const row = resolveRecordChoices(stored, categories.get(stored.category_id))
		const entry = allocatedByRecord.get(row.id)
		const category = categories.get(row.category_id)
		if (!category) return null
		const parent = category.parent_category_id
			? (categories.get(category.parent_category_id) ?? null)
			: null
		const monthly_budget = row.monthly_budget_id
			? (monthlyBudgets.get(row.monthly_budget_id) ?? null)
			: null
		return {
			id: row.id,
			amount: row.amount,
			datetime: row.datetime,
			analytics_treatment: row.analytics_treatment,
			monthly_budget_id: row.monthly_budget_id,
			is_incomplete: isIncompleteRecord(row.amount, entry),
			category: {
				id: category.id,
				name: category.name,
				icon: category.icon,
				color: category.color,
			},
			category_parent: parent
				? { id: parent.id, name: parent.name, icon: parent.icon, color: parent.color }
				: null,
			monthly_budget: monthly_budget
				? {
						id: monthly_budget.id,
						name: monthly_budget.name,
						color: monthly_budget.color,
						display_order: monthly_budget.display_order,
						archived: monthly_budget.archived,
					}
				: null,
		} satisfies AnalyticsRecord
	})
	return items.filter((r): r is AnalyticsRecord => r !== null)
}

/** Range check on the "yyyy-MM-dd" prefix; callers format the bounds once, not per record. */
export function inRange(datetime: string, start: string, end: string): boolean {
	const day = datetime.slice(0, 10)
	return day >= start && day <= end
}

export const ISO_DAY = "yyyy-MM-dd"

export type LoadedTables = {
	records: ReturnType<typeof resolveRecordChoices>[]
	statements: StatementRow[]
	statementTotals: StatementTotals
	allocated: Map<string, AllocationTally>
	categories: Map<string, CategoryRow>
	monthlyBudgets: Map<string, MonthlyBudgetRow>
	monthlyBudgetRows: MonthlyBudgetRow[]
	amounts: MonthlyBudgetAmountRow[]
	defaults: MonthlyBudgetDefaultRow[]
	coverages: Map<string, AnalyticsMonthRow>
}

export async function loadDashboardTables(): Promise<LoadedTables> {
	const [
		allRecords,
		allocations,
		coverages,
		categories,
		monthlyBudgets,
		amounts,
		defaults,
		pending,
		statements,
	] = await Promise.all([
		db.records.toArray(),
		db.allocations.toArray(),
		db.analytics_months.toArray(),
		db.categories.toArray(),
		db.monthly_budgets.toArray(),
		db.monthly_budget_amounts.toArray(),
		db.monthly_budget_defaults.toArray(),
		pendingStatementIds(),
		db.statements.toArray(),
	])

	return {
		records: allRecords.map(r =>
			resolveRecordChoices(
				r,
				categories.find(c => c.id === r.category_id),
			),
		),
		statements,
		statementTotals: tallyStatementAllocations(allocations),
		allocated: tallyAllocations(allocations, pending),
		categories: new Map(categories.map(c => [c.id, c])),
		monthlyBudgets: new Map(monthlyBudgets.map(b => [b.id, b])),
		monthlyBudgetRows: monthlyBudgets,
		amounts,
		defaults,
		coverages: new Map(coverages.map(c => [c.month, c])),
	}
}

export function inScope(monthlyBudgetId: string | null, scopeIds: string[] | null): boolean {
	return scopeIds === null || (monthlyBudgetId !== null && scopeIds.includes(monthlyBudgetId))
}

export function comparisonSummaries(
	date: DateTime,
	today: DateTime,
	isCurrent: boolean,
	tables: LoadedTables,
	scopeIds: string[] | null,
	months = COMPARISON_MONTHS,
) {
	const out = []
	for (let offset = 1; offset <= months; offset++) {
		const month = date.minus({ months: offset }).startOf("month")
		const coverage = tables.coverages.get(month.toFormat("yyyy-MM-dd"))
		const endDay = isCurrent
			? Math.min(today.day ?? 1, month.daysInMonth ?? 28)
			: (month.daysInMonth ?? 28)
		const end = month.set({ day: endDay }).endOf("day")
		const startKey = month.toFormat(ISO_DAY)
		const endKey = end.toFormat(ISO_DAY)
		const rows = tables.records.filter(
			r => inRange(r.datetime, startKey, endKey) && inScope(r.monthly_budget_id, scopeIds),
		)
		const items = toAnalyticsRecords(
			rows,
			tables.allocated,
			tables.categories,
			tables.monthlyBudgets,
		)
		// Coverage is a fact about the month, so it looks at every Record, not the scoped ones.
		const hasActivity =
			toAnalyticsRecords(
				tables.records.filter(r => inRange(r.datetime, startKey, endKey)),
				tables.allocated,
				tables.categories,
				tables.monthlyBudgets,
			).length > 0
		const excluded =
			(coverage?.excluded_from_comparisons ?? false) ||
			(coverage?.coverage ?? null) === "incomplete" ||
			(!hasActivity && (coverage?.coverage ?? "unknown") !== "complete")
		out.push({
			month: month.toFormat("MMM yyyy"),
			start: month.toFormat("yyyy-MM-dd"),
			included: !excluded,
			reason: coverage?.excluded_from_comparisons
				? "Excluded manually"
				: (coverage?.coverage ?? null) === "incomplete"
					? "Marked incomplete"
					: items.length === 0 && (coverage?.coverage ?? "unknown") !== "complete"
						? "No recorded activity; coverage unknown"
						: (coverage?.coverage ?? "unknown") === "complete"
							? "Complete"
							: "Recorded history; coverage unconfirmed",
			summary: summarize(items),
			items,
		})
	}
	return out
}

/**
 * One month of Records narrowed to a scope ("all" or a Monthly Budget id): split at today into
 * actual and later Records, with their summaries and the comparison months that count.
 */
export function scopeMonth(date: DateTime, today: DateTime, tables: LoadedTables, scope: string) {
	const scopeIds = scope === "all" ? null : [scope]
	const isCurrent = date.hasSame(today, "month")
	const isFuture = date.startOf("month") > today.startOf("month")
	const actualEnd = isCurrent ? today.endOf("day") : date.endOf("month")
	const actualEndKey = actualEnd.toFormat(ISO_DAY)

	const monthStartKey = date.startOf("month").toFormat(ISO_DAY)
	const monthEndKey = date.endOf("month").toFormat(ISO_DAY)
	const monthRecords = tables.records.filter(
		r =>
			inRange(r.datetime, monthStartKey, monthEndKey) &&
			inScope(r.monthly_budget_id, scopeIds),
	)
	const analyticsAll = toAnalyticsRecords(
		monthRecords,
		tables.allocated,
		tables.categories,
		tables.monthlyBudgets,
	)

	const actualRecords = isFuture
		? []
		: analyticsAll.filter(r => r.datetime.slice(0, 10) <= actualEndKey)
	const actualIds = new Set(actualRecords.map(r => r.id))
	const futureRecords = analyticsAll.filter(r => !actualIds.has(r.id))

	return {
		scope,
		scopeIds,
		isCurrent,
		isFuture,
		actualEnd,
		monthStartKey,
		monthEndKey,
		monthRecords,
		actualRecords,
		futureRecords,
		summary: summarize(actualRecords),
		futureSummary: summarize(futureRecords),
		included: comparisonSummaries(date, today, isCurrent, tables, scopeIds).filter(
			m => m.included,
		),
	}
}

export type ScopedMonth = ReturnType<typeof scopeMonth>

export function buildMonthlyBudgets(
	date: DateTime,
	summary: ReturnType<typeof summarize>,
	included: { summary: ReturnType<typeof summarize> }[],
	monthlyBudgetRows: MonthlyBudgetRow[],
	amounts: MonthlyBudgetAmountRow[],
	defaults: MonthlyBudgetDefaultRow[],
	selectedId?: string,
) {
	const current = new Map(summary.monthlyBudgets.map(b => [b.id, b]))
	const baseline = new Map<string, number>()
	for (const month of included) {
		for (const monthly_budget of month.summary.monthlyBudgets) {
			baseline.set(
				monthly_budget.id,
				(baseline.get(monthly_budget.id) ?? 0) + monthly_budget.spending,
			)
		}
	}
	for (const [id, total] of baseline) baseline.set(id, total / Math.max(included.length, 1))

	const monthKey = date.toFormat("yyyy-MM-dd")
	const monthlyBudgets = monthlyBudgetRows
		.filter(b => !b.archived || current.has(b.id) || b.id === selectedId)
		.sort((a, b) => a.display_order - b.display_order)
	const out = []
	for (const monthly_budget of monthlyBudgets) {
		const override = amounts.find(
			t => t.monthly_budget_id === monthly_budget.id && t.month === monthKey,
		)
		const amount = override
			? override.amount
			: defaultAmountFor(defaults, monthly_budget.id, monthKey)
		const spending = Number(current.get(monthly_budget.id)?.spending ?? 0)
		out.push({
			...monthly_budget,
			spending,
			amount: amount === null || amount === undefined ? null : Number(amount),
			remaining:
				amount === null || amount === undefined ? null : round2(Number(amount) - spending),
			comparison: baseline.has(monthly_budget.id)
				? spending - (baseline.get(monthly_budget.id) ?? 0)
				: null,
		})
	}
	return out
}
