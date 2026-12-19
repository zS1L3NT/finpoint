// Owns: the Dashboard read model: summaries, comparison, trend and Category movers, computed from
// one load of the tables. The Spending forecast and Cashflow history are in dashboard-pace.ts, and
// the table load and month slices both read are in dashboard-tables.ts.
// Entry points: getDashboardView, monthStart, BREAKDOWN_MONTHS.
// Invariants: getDashboardView is the only public read; sums go through analytics.ts, not local
// maths; a forecast that includes scheduled (future-dated) payments is D-033 and its combined
// Monthly Budget line named Total is D-034, both in dashboard-pace.ts.

import { DateTime } from "luxon"
import { type AnalyticsRecord, contribution, summarize } from "@/logic/analytics"
import {
	buildCashflowHistory,
	buildPaceView,
	buildProjection,
	buildSeries,
	getMonthlyBudgetDaily,
} from "@/logic/dashboard-pace"
import {
	buildMonthlyBudgets,
	COMPARISON_MONTHS,
	comparisonSummaries,
	ISO_DAY,
	inRange,
	type LoadedTables,
	loadDashboardTables,
	type ScopedMonth,
	scopeMonth,
	toAnalyticsRecords,
} from "@/logic/dashboard-tables"
import { isIncompleteRecord } from "@/logic/incomplete-records"
import type { resolveRecordChoices } from "@/logic/record-choices"
import { hasAllocable } from "@/logic/statement-enrichment"

export type { CashflowHistoryMonth, PaceForecast } from "@/logic/dashboard-pace"

export const BREAKDOWN_MONTHS = 4

type DashboardInput = { month: string; year: number }

/**
 * Everything the Overview tab renders, read from one table load. The page used
 * to run three live queries that each scanned every table on every change.
 */
export async function getDashboardView(input: DashboardInput & { scope?: string }) {
	const tables = await loadDashboardTables()
	const date = monthStart(input.month, input.year)
	const today = DateTime.now().startOf("day")
	const scope = input.scope && tables.monthlyBudgets.has(input.scope) ? input.scope : "all"
	const selectedBudget = tables.monthlyBudgets.get(scope)
	const scopeLabel = scope === "all" ? "All budgets" : (selectedBudget?.name ?? "Monthly Budget")
	const scopeFilters = {
		monthly_budget_id: selectedBudget?.id,
	}
	const all = scopeMonth(date, today, tables, "all")
	const scoped = scope === "all" ? all : scopeMonth(date, today, tables, scope)
	const monthlyBudgetDaily = getMonthlyBudgetDaily(date, today, tables)

	return {
		dashboard: buildDashboard(input, date, today, tables, all),
		pace: buildPaceView(date, today, tables, scoped, monthlyBudgetDaily),
		monthlyBudgetDaily,
		trend: buildTrend(date, today, tables),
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
		/** Records behind the spending, in all and per Monthly Budget like the spending. */
		records: number
		monthly_budget_records: Record<string, number>
	}[]
}

export function monthStart(month: string, year: number): DateTime {
	const date = DateTime.fromFormat(`${month} ${year}`, "MMMM yyyy")
	if (!date.isValid || date.monthLong !== month || year < 2000 || year > 2100) {
		throw new Error("Invalid month.")
	}
	return date.startOf("month")
}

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
	input: DashboardInput & { scope?: string },
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	month: ScopedMonth,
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
		input.scope,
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

	const review = {
		incomplete_records: monthRecords.filter(r =>
			isIncompleteRecord(r.amount, tables.allocated.get(r.id)),
		).length,
		pending_statements: tables.statements.filter(
			s => s.is_pending === 1 && inRange(s.datetime, monthStartKey, monthEndKey),
		).length,
		unallocated_statements: tables.statements.filter(
			s =>
				inRange(s.datetime, monthStartKey, monthEndKey) &&
				hasAllocable(s, tables.statementTotals),
		).length,
	}

	return {
		review,
		month: date.monthLong,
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
		// The badge opens the Records sheet, which lists actual and later Records together.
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

function buildComparison(
	summary: ReturnType<typeof summarize>,
	included: { summary: ReturnType<typeof summarize> }[],
) {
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
	summary: ReturnType<typeof summarize>,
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
			share:
				summary.gross_spending > 0
					? (category.outflow / summary.gross_spending) * 100
					: null,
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

/**
 * Income vs spending for the selected month and the two months before it (the same
 * window the comparison text averages over). While the
 * selected month is still running, every month is cut at the same day of the month, so the
 * sparkline compares like with like (as the comparison text does) instead of ending in a cliff.
 */
function buildTrend(date: DateTime, today: DateTime, tables: LoadedTables) {
	const byMonth = new Map<string, ReturnType<typeof resolveRecordChoices>[]>()
	for (const record of tables.records) {
		const key = record.datetime.slice(0, 7)
		const list = byMonth.get(key)
		if (list) list.push(record)
		else byMonth.set(key, [record])
	}
	const todayKey = today.toFormat(ISO_DAY)
	const toDate = date.hasSame(today, "month")
	const months: TrendMonth[] = []
	for (let offset = COMPARISON_MONTHS; offset >= 0; offset--) {
		const month = date.minus({ months: offset }).startOf("month")
		if (month > today) continue
		const key = month.toFormat("yyyy-MM")
		const partial = month.hasSame(today, "month")
		const cutoff = toDate
			? month.set({ day: Math.min(today.day, month.daysInMonth ?? 28) }).toFormat(ISO_DAY)
			: partial
				? todayKey
				: null
		const rows = (byMonth.get(key) ?? []).filter(
			r => cutoff === null || r.datetime.slice(0, 10) <= cutoff,
		)
		const summary = summarize(
			toAnalyticsRecords(rows, tables.allocated, tables.categories, tables.monthlyBudgets),
		)
		months.push({
			key,
			label: month.toFormat("MMM yy"),
			income: summary.income,
			spending: summary.spending,
			surplus: summary.surplus,
			current: month.hasSame(date, "month"),
			partial,
		})
	}
	// Months before the first Record are not "zero" months, just untracked.
	const first = months.findIndex(month => byMonth.has(month.key))
	return first === -1 ? [] : months.slice(first)
}
