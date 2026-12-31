// Owns: the Dashboard read model from rows: summaries, comparison, trend and Category movers, and the
// figures its screens and tools add up from them.
// Invariants: a month is named by any of its days and `today` is the user's local date, both
// "yyyy-MM-dd"; the rows may be whole tables; the summary, comparison and trend cover everything, and
// only what is named scoped, and the pace, follow the scope.

import { DateTime } from "luxon"
import {
	type AnalyticsRecord,
	type AnalyticsSummary,
	contribution,
	spendingShare,
	summarize,
} from "@/core/analytics"
import type { Currency } from "@/core/currencies"
import {
	buildCashflowHistory,
	buildPaceView,
	buildProjection,
	buildSeries,
	getMonthlyBudgetDaily,
	scopePace,
} from "@/core/dashboard-pace"
import {
	buildMonthlyBudgets,
	COMPARISON_MONTHS,
	comparisonSummaries,
	type DashboardRows,
	type DashboardTables,
	dashboardTables,
	ISO_DAY,
	inRange,
	type ScopedMonth,
	scopeMonth,
} from "@/core/dashboard-tables"
import { isIncompleteRecord } from "@/core/incomplete-records"
import { hasAllocable } from "@/core/statement-allocations"

export const BREAKDOWN_MONTHS = 4

export type DashboardInput = { month: string; scope?: string }

/** The years whose months the Dashboard opens. */
export const isDashboardYear = (year: number) => year >= 2000 && year <= 2100

const utcDay = (day: string) => DateTime.fromISO(day, { zone: "utc" })

function openMonth(
	rows: DashboardRows,
	{ month, scope: chosen }: DashboardInput,
	day: string,
	base: Currency,
) {
	const date = utcDay(month).startOf("month")
	const today = utcDay(day)
	const tables = dashboardTables(rows, date, Math.max(BREAKDOWN_MONTHS, COMPARISON_MONTHS), base)
	const scope = chosen && tables.monthlyBudgets.has(chosen) ? chosen : "all"
	const all = scopeMonth(date, today, tables, "all")
	const scoped = scope === "all" ? all : scopeMonth(date, today, tables, scope)
	return { date, today, tables, all, scoped }
}

type OpenMonth = ReturnType<typeof openMonth>

function viewOf({ date, today, tables, all, scoped }: OpenMonth, selectedId?: string) {
	const { scope } = scoped
	const selectedBudget = tables.monthlyBudgets.get(scope)
	const scopeLabel = scope === "all" ? "All budgets" : (selectedBudget?.name ?? "Monthly Budget")
	const scopeFilters = {
		monthly_budget_id: selectedBudget?.id,
	}
	const monthlyBudgetDaily = getMonthlyBudgetDaily(date, today, tables)

	return {
		dashboard: buildDashboard(date, today, tables, all, selectedId),
		pace: buildPaceView(date, today, tables, scoped, monthlyBudgetDaily),
		monthlyBudgetDaily,
		trend: buildTrend(date, today, tables, all),
		scope,
		scopedBudgetIds: scoped.scopeIds,
		scopedCategories: buildCategories(scoped.summary, scoped.included),
		scopedComparisonCount: scoped.included.length,
		scopedDaily: scoped.summary.daily,
		scopeLabel,
		scopeColor: selectedBudget?.color,
		scopeFilters,
		paceFilters: scopeFilters,
	}
}

export const dashboardView = (
	rows: DashboardRows,
	input: DashboardInput,
	today: string,
	base: Currency,
) => viewOf(openMonth(rows, input, today, base), input.scope)

/**
 * The view with what the Dashboard shows only one choice at a time: the months its comparison looked at,
 * averaged or not, and each Monthly Budget's projection, as when it is the one selected.
 */
export function monthReport(
	rows: DashboardRows,
	input: DashboardInput,
	today: string,
	base: Currency,
) {
	const month = openMonth(rows, input, today, base)
	const view = viewOf(month, input.scope)
	return {
		...view,
		compared: month.all.compared,
		monthlyBudgets: view.dashboard.monthlyBudgets.map(budget => ({
			...budget,
			projection: scopePace(
				month.date,
				month.tables,
				scopeMonth(month.date, month.today, month.tables, budget.id),
			).projection,
		})),
	}
}

export type SpendingHistoryMonth = {
	month: string
	included: boolean
	reason: string
	current: boolean
	categories: {
		id: string
		name: string
		icon: string
		color: string
		spending: number
		monthly_budget_spending: Record<string, number>
		records: number
		monthly_budget_records: Record<string, number>
	}[]
}

/** Each month's gross spending by Category in the scope, and their total; none for a month left out. */
export function categoryTrend(months: SpendingHistoryMonth[], monthlyBudgetIds: string[] | null) {
	const inScope = (total: number, byBudget: Record<string, number>) =>
		monthlyBudgetIds === null
			? total
			: monthlyBudgetIds.reduce((sum, id) => sum + (byBudget[id] ?? 0), 0)
	return months.map(month => {
		const categories = month.categories
			.map(category => ({
				...category,
				spending: inScope(category.spending, category.monthly_budget_spending),
				records: inScope(category.records, category.monthly_budget_records),
			}))
			.filter(category => category.spending > 0)
		return {
			...month,
			categories,
			total: month.included ? categories.reduce((sum, c) => sum + c.spending, 0) : 0,
		}
	})
}

/** What the Monthly Budgets add up to. One without an amount is in `withoutAmount`, not `overspend`. */
export const monthlyBudgetTotals = (budgets: { spending: number; amount: number | null }[]) => ({
	planned: budgets.reduce((sum, budget) => sum + Math.max(budget.amount ?? 0, 0), 0),
	spending: budgets.reduce((sum, budget) => sum + budget.spending, 0),
	withoutAmount: budgets.reduce(
		(sum, budget) => sum + (budget.amount === null ? budget.spending : 0),
		0,
	),
	overspend: budgets.reduce(
		(sum, budget) =>
			sum + (budget.amount === null ? 0 : Math.max(budget.spending - budget.amount, 0)),
		0,
	),
})

export const unbudgetedSpending = (
	categories: { monthly_budget_spending: Record<string, number> }[],
) =>
	categories.reduce(
		(sum, category) => sum + (category.monthly_budget_spending.unbudgeted ?? 0),
		0,
	)

function buildSpendingHistory(
	date: DateTime,
	currentItems: AnalyticsRecord[],
	comparisons: ReturnType<typeof comparisonSummaries>,
): SpendingHistoryMonth[] {
	const buildBreakdown = (items: AnalyticsRecord[]) => {
		const totals = new Map<
			string,
			{
				name: string
				icon: string
				color: string
				cents: number
				monthlyBudgets: Record<string, number>
				records: number
				monthlyBudgetRecords: Record<string, number>
			}
		>()
		for (const item of items) {
			const category = item.category_parent ?? item.category
			const cents = contribution(item.analytics_treatment, item.amount).spending
			if (!category || cents <= 0) continue
			const value = totals.get(category.id) ?? {
				name: category.name,
				icon: category.icon,
				color: category.color,
				cents: 0,
				monthlyBudgets: {},
				records: 0,
				monthlyBudgetRecords: {},
			}
			value.cents += cents
			value.records += 1
			const monthly_budget = item.monthly_budget_id ?? "unbudgeted"
			value.monthlyBudgets[monthly_budget] =
				(value.monthlyBudgets[monthly_budget] ?? 0) + cents
			value.monthlyBudgetRecords[monthly_budget] =
				(value.monthlyBudgetRecords[monthly_budget] ?? 0) + 1
			totals.set(category.id, value)
		}
		return {
			categories: [...totals].map(([id, value]) => ({
				id,
				name: value.name,
				icon: value.icon,
				color: value.color,
				spending: value.cents / 100,
				monthly_budget_spending: Object.fromEntries(
					Object.entries(value.monthlyBudgets).map(([id, cents]) => [id, cents / 100]),
				),
				records: value.records,
				monthly_budget_records: value.monthlyBudgetRecords,
			})),
		}
	}
	const selected = {
		month: date.toFormat("MMM yyyy"),
		included: true,
		reason: "Selected month",
		current: true,
		...buildBreakdown(currentItems),
	}
	return [
		...comparisons
			.slice()
			.reverse()
			.map(({ items, month, included, reason }) => ({
				month,
				included,
				reason,
				current: false,
				...buildBreakdown(items),
			})),
		selected,
	]
}

function buildDashboard(
	date: DateTime,
	today: DateTime,
	tables: DashboardTables,
	month: ScopedMonth,
	selectedId?: string,
) {
	const {
		isCurrent,
		isFuture,
		actualEnd,
		monthStartKey,
		monthEndKey,
		monthRecords,
		actualRecords,
		futureRecords,
		summary,
		futureSummary,
		included,
	} = month
	const comparison = buildComparison(summary, included)
	const monthlyBudgetsWithSpending = buildMonthlyBudgets(
		date,
		summary,
		included,
		tables.monthlyBudgetRows,
		tables.amounts,
		tables.defaults,
		selectedId,
	)
	const projection = buildProjection(
		date,
		summary,
		futureSummary,
		monthlyBudgetsWithSpending,
		isCurrent,
		isFuture,
		actualEnd.day ?? 1,
	)
	const series = buildSeries(
		summary,
		futureSummary,
		included,
		date.daysInMonth ?? 30,
		isFuture ? 0 : actualEnd.day,
		projection.daily_spending,
	)
	const categories = buildCategories(summary, included)
	const comparisonHistory = buildSpendingHistory(
		date,
		actualRecords,
		comparisonSummaries(date, today, false, tables, null, BREAKDOWN_MONTHS),
	)

	let incompleteRecords = 0
	for (const record of monthRecords) {
		if (isIncompleteRecord(record.amount, tables.allocated.get(record.id))) incompleteRecords++
	}
	let pendingStatements = 0
	let unallocatedStatements = 0
	for (const statement of tables.statements) {
		if (!inRange(statement.datetime, monthStartKey, monthEndKey)) continue
		if (statement.is_pending === 1 && !tables.closedAccountIds.has(statement.account_id))
			pendingStatements++
		if (hasAllocable(statement, tables.statementTotals)) unallocatedStatements++
	}
	const review = {
		incomplete_records: incompleteRecords,
		pending_statements: pendingStatements,
		unallocated_statements: unallocatedStatements,
	}

	return {
		review,
		month: date.toFormat("MMMM"),
		year: date.year,
		period: {
			is_current: isCurrent,
			is_future: isFuture,
			through: isCurrent ? today.toFormat("yyyy-MM-dd") : null,
			label: isCurrent
				? `Through ${today.toFormat("d MMM")}`
				: isFuture
					? "Future month"
					: "Full month",
		},
		summary: {
			...summary,
			unbudgeted_count: summary.unbudgeted_count + futureSummary.unbudgeted_count,
		},
		comparison,
		comparison_history: comparisonHistory,
		history: buildCashflowHistory(date, today, tables, null),
		series,
		projection,
		monthlyBudgets: monthlyBudgetsWithSpending,
		categories,
		future_records_count: futureRecords.length,
	}
}

function avg(values: (number | null)[]): number | null {
	const defined = values.filter((v): v is number => v !== null && v !== undefined)
	if (!defined.length) return null
	return defined.reduce((a, b) => a + b, 0) / defined.length
}

function buildComparison(summary: AnalyticsSummary, included: { summary: AnalyticsSummary }[]) {
	const result = { count: included.length } as { count: number } & Record<
		"income" | "spending" | "surplus" | "surplus_rate",
		{ average: number | null; difference: number | null }
	>
	for (const field of ["income", "spending", "surplus", "surplus_rate"] as const) {
		const average = avg(included.map(m => m.summary[field] as number | null))
		result[field] = {
			average,
			difference: average === null ? null : (summary[field] as number) - average,
		}
	}
	if (included.length) {
		const meanIncome = avg(included.map(m => m.summary.income))
		const meanSpending = avg(included.map(m => m.summary.spending))
		const rate =
			meanIncome && meanIncome > 0
				? ((meanIncome - (meanSpending ?? 0)) / meanIncome) * 100
				: null
		const current = summary.surplus_rate
		;(result.surplus_rate as { average: number | null; difference: number | null }).average =
			rate
		;(result.surplus_rate as { average: number | null; difference: number | null }).difference =
			current !== null && rate !== null ? current - rate : null
	}
	return result
}

function buildCategories(
	summary: AnalyticsSummary,
	included: {
		summary: {
			categories: {
				id: string
				name: string
				icon: string
				color: string
				spending: number
				records: number
				monthly_budget_spending: Record<string, number>
			}[]
		}
	}[],
) {
	const current = new Map(summary.categories.map(c => [c.id, c]))
	const baselineGroups = new Map<string, typeof summary.categories>()
	for (const month of included) {
		for (const cat of month.summary.categories) {
			const list = baselineGroups.get(cat.id) ?? []
			list.push(cat as (typeof summary.categories)[number])
			baselineGroups.set(cat.id, list)
		}
	}
	const baseline = new Map<string, number>()
	const baselineMonthlyBudgets = new Map<string, Record<string, number>>()
	for (const [id, items] of baselineGroups) {
		baseline.set(id, items.reduce((s, i) => s + i.spending, 0) / Math.max(included.length, 1))
		const monthlyBudgetIds = new Set(items.flatMap(i => Object.keys(i.monthly_budget_spending)))
		const perMonthlyBudget: Record<string, number> = {}
		for (const monthlyBudgetId of monthlyBudgetIds) {
			perMonthlyBudget[monthlyBudgetId] =
				items.reduce((s, i) => s + (i.monthly_budget_spending[monthlyBudgetId] ?? 0), 0) /
				Math.max(included.length, 1)
		}
		baselineMonthlyBudgets.set(id, perMonthlyBudget)
	}
	const ids = new Set([...current.keys(), ...baselineGroups.keys()])
	return [...ids].map(id => {
		const fallback = baselineGroups.get(id)?.[0]
		const category = current.get(id) ?? {
			id,
			name: fallback?.name ?? id,
			icon: fallback?.icon ?? "circle-question-mark",
			color: fallback?.color ?? "#9E9E9E",
			spending: 0,
			outflow: 0,
			refunds: 0,
			records: 0,
			monthly_budget_spending: {},
			monthly_budget_outflow: {},
			monthly_budget_refunds: {},
			monthly_budget_records: {},
		}
		return {
			...category,
			share: spendingShare(category.outflow, summary.gross_spending),
			comparison: baseline.has(id) ? category.spending - (baseline.get(id) ?? 0) : null,
			baseline_monthly_budget_spending: baselineMonthlyBudgets.get(id) ?? {},
		}
	})
}

export type TrendMonth = {
	key: string
	label: string
	income: number
	spending: number
	surplus: number
	current: boolean
	partial: boolean
}

function buildTrend(date: DateTime, today: DateTime, tables: DashboardTables, all: ScopedMonth) {
	const toDate = date.hasSame(today, "month")
	const months: TrendMonth[] = []
	for (let offset = COMPARISON_MONTHS; offset >= 0; offset--) {
		const month = date.minus({ months: offset }).startOf("month")
		if (month > today) continue
		const key = month.toFormat("yyyy-MM")
		const partial = month.hasSame(today, "month")
		const daysInMonth = month.daysInMonth ?? 28
		const endDay = toDate || partial ? Math.min(today.day, daysInMonth) : daysInMonth
		const cutoff = endDay < daysInMonth ? month.set({ day: endDay }).toFormat(ISO_DAY) : null
		const current = month.hasSame(date, "month")
		const cached = current
			? all.summary
			: tables.comparisonCache.get(`${key}|${cutoff ?? "full"}|*`)?.summary
		const summary =
			cached ??
			summarize(
				cutoff
					? (tables.analyticsByMonth.get(key) ?? []).filter(
							r => r.datetime.slice(0, 10) <= cutoff,
						)
					: (tables.analyticsByMonth.get(key) ?? []),
			)
		months.push({
			key,
			label: month.toFormat("MMM yy"),
			income: summary.income,
			spending: summary.spending,
			surplus: summary.surplus,
			current,
			partial,
		})
	}
	const first = months.findIndex(month => tables.byMonth.has(month.key))
	return first === -1 ? [] : months.slice(first)
}
