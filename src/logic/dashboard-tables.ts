// Owns: the one load of tables a Dashboard view reads, and the month, scope and comparison slices
// every Dashboard section is built from.
// Invariants: a Record's incompleteness comes from incomplete-records.ts; coverage is a fact about
// a month, so it looks at every Record, not the scoped ones; records keep primary-key order within
// each month bucket.

import type { DateTime } from "luxon"
import {
	type AnalyticsMonthRow,
	type CategoryRow,
	db,
	type MonthlyBudgetAmountRow,
	type MonthlyBudgetDefaultRow,
	type MonthlyBudgetRow,
	type StatementRow,
} from "@/data/db"
import { round2 } from "@/lib/utils"
import { type AnalyticsRecord, type AnalyticsSummary, summarize } from "@/logic/analytics"
import {
	type AllocationTally,
	isIncompleteRecord,
	tallyAllocations,
} from "@/logic/incomplete-records"
import { defaultAmountFor } from "@/logic/monthly-budgets"
import { resolveRecordChoices } from "@/logic/record-choices"
import {
	hasAllocable,
	type StatementTotals,
	tallyStatementAllocations,
} from "@/logic/statement-enrichment"

export const COMPARISON_MONTHS = 2
export const ISO_DAY = "yyyy-MM-dd"
export const UNBUDGETED = { id: "unbudgeted", name: "Unbudgeted", color: "#94a3b8" }

export type ResolvedRecord = ReturnType<typeof resolveRecordChoices>

export type ComparisonMonth = {
	month: string
	start: string
	included: boolean
	reason: string
	summary: AnalyticsSummary
	items: AnalyticsRecord[]
}

export function inRange(datetime: string, start: string, end: string): boolean {
	const day = datetime.slice(0, 10)
	return day >= start && day <= end
}

export type LoadedTables = {
	byMonth: Map<string, ResolvedRecord[]>
	analyticsByMonth: Map<string, AnalyticsRecord[]>
	statements: StatementRow[]
	closedAccountIds: Set<string>
	statementTotals: StatementTotals
	allocated: Map<string, AllocationTally>
	categories: Map<string, CategoryRow>
	monthlyBudgets: Map<string, MonthlyBudgetRow>
	monthlyBudgetRows: MonthlyBudgetRow[]
	amounts: MonthlyBudgetAmountRow[]
	defaults: MonthlyBudgetDefaultRow[]
	coverages: Map<string, AnalyticsMonthRow>
	comparisonCache: Map<string, ComparisonMonth>
}

export async function loadDashboardTables(
	date: DateTime,
	historyMonths: number,
	futureMonths = 0,
): Promise<LoadedTables> {
	const [
		allRecords,
		allocations,
		coverages,
		categories,
		monthlyBudgets,
		amounts,
		defaults,
		statements,
		accounts,
	] = await db.transaction(
		"r",
		[
			db.records,
			db.allocations,
			db.analytics_months,
			db.categories,
			db.monthly_budgets,
			db.monthly_budget_amounts,
			db.monthly_budget_defaults,
			db.statements,
			db.accounts,
		],
		async () =>
			Promise.all([
				db.records.toArray(),
				db.allocations.toArray(),
				db.analytics_months.toArray(),
				db.categories.toArray(),
				db.monthly_budgets.toArray(),
				db.monthly_budget_amounts.toArray(),
				db.monthly_budget_defaults.toArray(),
				db.statements.toArray(),
				db.accounts.toArray(),
			]),
	)
	const pending = new Set<string>()
	for (const statement of statements) {
		if (statement.is_pending === 1) pending.add(statement.id)
	}

	const categoryMap = new Map(categories.map(c => [c.id, c]))
	const monthlyBudgetMap = new Map(monthlyBudgets.map(b => [b.id, b]))
	const categoryInfo = new Map(
		categories.map(c => [c.id, { id: c.id, name: c.name, icon: c.icon, color: c.color }]),
	)
	const budgetInfo = new Map(
		monthlyBudgets.map(b => [
			b.id,
			{
				id: b.id,
				name: b.name,
				color: b.color,
				display_order: b.display_order,
				archived: b.archived,
			},
		]),
	)
	const allocated = tallyAllocations(allocations, pending)
	const windowStartKey = date.minus({ months: historyMonths }).startOf("month").toFormat(ISO_DAY)
	const windowEndKey = date.plus({ months: futureMonths }).endOf("month").toFormat(ISO_DAY)

	const byMonth = new Map<string, ResolvedRecord[]>()
	const analyticsByMonth = new Map<string, AnalyticsRecord[]>()
	for (const stored of allRecords) {
		const day = stored.datetime.slice(0, 10)
		if (day < windowStartKey || day > windowEndKey) continue
		const category = categoryMap.get(stored.category_id)
		const resolved = resolveRecordChoices(stored, category)
		const monthKey = day.slice(0, 7)
		let monthRows = byMonth.get(monthKey)
		if (!monthRows) {
			monthRows = []
			byMonth.set(monthKey, monthRows)
		}
		monthRows.push(resolved)

		if (!category) continue
		let analyticsRows = analyticsByMonth.get(monthKey)
		if (!analyticsRows) {
			analyticsRows = []
			analyticsByMonth.set(monthKey, analyticsRows)
		}
		analyticsRows.push({
			id: resolved.id,
			amount: resolved.amount,
			datetime: resolved.datetime,
			analytics_treatment: resolved.analytics_treatment,
			monthly_budget_id: resolved.monthly_budget_id,
			is_incomplete: isIncompleteRecord(resolved, allocated.get(resolved.id)),
			category: categoryInfo.get(category.id) ?? null,
			category_parent: category.parent_category_id
				? (categoryInfo.get(category.parent_category_id) ?? null)
				: null,
			monthly_budget: resolved.monthly_budget_id
				? (budgetInfo.get(resolved.monthly_budget_id) ?? null)
				: null,
		})
	}

	return {
		byMonth,
		analyticsByMonth,
		statements,
		closedAccountIds: new Set(accounts.filter(a => a.closed_at).map(a => a.id)),
		statementTotals: tallyStatementAllocations(allocations),
		allocated,
		categories: categoryMap,
		monthlyBudgets: monthlyBudgetMap,
		monthlyBudgetRows: monthlyBudgets,
		amounts,
		defaults,
		coverages: new Map(coverages.map(c => [c.month, c])),
		comparisonCache: new Map(),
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
): ComparisonMonth[] {
	const scopeKey = scopeIds ? scopeIds.join(",") : "*"
	const out: ComparisonMonth[] = []
	for (let offset = 1; offset <= months; offset++) {
		const month = date.minus({ months: offset }).startOf("month")
		const monthKey = month.toFormat("yyyy-MM")
		const startKey = month.toFormat(ISO_DAY)
		const daysInMonth = month.daysInMonth ?? 28
		const endDay = isCurrent ? Math.min(today.day ?? 1, daysInMonth) : daysInMonth
		// Always a real day: a restored backup can hold a Record dated 30 February.
		const endKey = month.set({ day: endDay }).toFormat(ISO_DAY)
		const cacheKey = `${monthKey}|${endDay < daysInMonth ? endKey : "full"}|${scopeKey}`
		const cached = tables.comparisonCache.get(cacheKey)
		if (cached) {
			out.push(cached)
			continue
		}

		const coverage = tables.coverages.get(startKey)
		const monthItems = tables.analyticsByMonth.get(monthKey) ?? []
		const inWindow = monthItems.filter(r => r.datetime.slice(0, 10) <= endKey)
		const hasActivity = inWindow.length > 0
		const items = scopeIds
			? inWindow.filter(r => inScope(r.monthly_budget_id, scopeIds))
			: inWindow
		const excluded =
			(coverage?.excluded_from_comparisons ?? false) ||
			(coverage?.coverage ?? null) === "incomplete" ||
			(!hasActivity && (coverage?.coverage ?? "unknown") !== "complete")
		const entry: ComparisonMonth = {
			month: month.toFormat("MMM yyyy"),
			start: startKey,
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
		}
		tables.comparisonCache.set(cacheKey, entry)
		out.push(entry)
	}
	return out
}

export function scopeMonth(date: DateTime, today: DateTime, tables: LoadedTables, scope: string) {
	const scopeIds = scope === "all" ? null : [scope]
	const isCurrent = date.hasSame(today, "month")
	const isFuture = date.startOf("month") > today.startOf("month")
	const actualEnd = isCurrent ? today.endOf("day") : date.endOf("month")
	const actualEndKey = actualEnd.toFormat(ISO_DAY)

	const monthKey = date.toFormat("yyyy-MM")
	const monthStartKey = date.startOf("month").toFormat(ISO_DAY)
	const monthEndKey = date.endOf("month").toFormat(ISO_DAY)
	const allMonthRecords = tables.byMonth.get(monthKey) ?? []
	const monthRecords = scopeIds
		? allMonthRecords.filter(r => inScope(r.monthly_budget_id, scopeIds))
		: allMonthRecords
	const allMonthAnalytics = tables.analyticsByMonth.get(monthKey) ?? []
	const analyticsAll = scopeIds
		? allMonthAnalytics.filter(r => inScope(r.monthly_budget_id, scopeIds))
		: allMonthAnalytics

	const actualRecords: AnalyticsRecord[] = []
	const futureRecords: AnalyticsRecord[] = []
	if (isFuture) {
		futureRecords.push(...analyticsAll)
	} else {
		for (const record of analyticsAll) {
			if (record.datetime.slice(0, 10) <= actualEndKey) actualRecords.push(record)
			else futureRecords.push(record)
		}
	}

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

export function reviewCounts(tables: LoadedTables, month: ScopedMonth) {
	let incompleteRecords = 0
	for (const record of month.monthRecords) {
		if (isIncompleteRecord(record, tables.allocated.get(record.id))) incompleteRecords++
	}
	let pendingStatements = 0
	let unallocatedStatements = 0
	for (const statement of tables.statements) {
		if (!inRange(statement.datetime, month.monthStartKey, month.monthEndKey)) continue
		if (statement.is_pending === 1 && !tables.closedAccountIds.has(statement.account_id))
			pendingStatements++
		if (hasAllocable(statement, tables.statementTotals)) unallocatedStatements++
	}
	return {
		incomplete_records: incompleteRecords,
		pending_statements: pendingStatements,
		unallocated_statements: unallocatedStatements,
	}
}

export function buildMonthlyBudgets(
	date: DateTime,
	summary: AnalyticsSummary,
	included: { summary: AnalyticsSummary }[],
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
