// Owns: the Spending forecast, the Cashflow history and the daily pace of the Dashboard: the
// cumulative series, the projection for the rest of the month, and each Monthly Budget's daily
// spending. Internal to dashboard.ts, whose getDashboardView is the only public entry point.
// Entry points: buildPaceView, getMonthlyBudgetDaily, buildCashflowHistory, buildSeries,
// buildProjection.
// Invariants: scheduled (future-dated) payments raise the forecast (D-033); the combined Monthly
// Budget line is named Total (D-034); sums go through analytics.ts, not local maths.

import { DateTime } from "luxon"
import { round2 } from "@/lib/utils"
import { type AnalyticsRecord, contribution, summarize } from "@/logic/analytics"
import {
	buildMonthlyBudgets,
	comparisonSummaries,
	inScope,
	type LoadedTables,
	type ScopedMonth,
} from "@/logic/dashboard-tables"

export type CashflowHistoryMonth = {
	month: string
	offset: number
	spending: number[]
	surplus: number[]
}

/** The Cashflow chart's forecast for the scoped month. */
export type PaceForecast = Awaited<ReturnType<typeof buildPaceView>>["forecast"]

export function buildPaceView(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	month: ScopedMonth,
	daily: ReturnType<typeof getMonthlyBudgetDaily>,
) {
	const { scope, scopeIds, isCurrent, isFuture, actualEnd, summary, futureSummary, included } =
		month

	const scopedMonthlyBudgetRows = scopeIds
		? tables.monthlyBudgetRows.filter(b => scopeIds.includes(b.id))
		: tables.monthlyBudgetRows
	const monthlyBudgetsBuilt = buildMonthlyBudgets(
		date,
		summary,
		included,
		scopedMonthlyBudgetRows,
		tables.amounts,
		tables.defaults,
		scope,
	)
	const amounts = monthlyBudgetsBuilt.filter(b => b.amount !== null)
	const pace =
		scope === "all"
			? {
					id: scope,
					name: "Total",
					amount: amounts.length
						? amounts.reduce((sum, b) => sum + (b.amount ?? 0), 0)
						: null,
					spending: summary.spending,
				}
			: monthlyBudgetsBuilt.find(b => b.amount !== null && b.amount >= 0)
	const projection = buildProjection(
		date,
		summary,
		futureSummary,
		pace ? [{ ...pace, scheduled_spending: futureSummary.spending }] : [],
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
	const budgets = forecastBudgets(
		tables,
		month,
		daily,
		scopedMonthlyBudgetRows,
		monthlyBudgetsBuilt,
	)
	const forecast = budgetForecasts(date, today, tables, month, budgets)

	if (scope === "all") {
		forecast.unshift({
			id: "total",
			name: "Total",
			color: "var(--foreground)",
			previous: buildCashflowHistory(date, today, tables, scopeIds).find(
				item => item.offset === 1,
			),
			points: series.map((point, index) => ({
				...point,
				spending:
					point.spending === null
						? null
						: forecast.reduce((sum, b) => sum + (b.points[index]?.spending ?? 0), 0),
				projected_spending:
					point.projected_spending === null
						? null
						: forecast.reduce(
								(sum, b) => sum + (b.points[index]?.projected_spending ?? 0),
								0,
							),
			})),
		})
	}

	const highestSpendingDay = summary.daily.reduce<(typeof summary.daily)[number] | null>(
		(highest, day) =>
			day.spending > 0 && (!highest || day.spending > highest.spending) ? day : highest,
		null,
	)

	return {
		forecast,
		singleBudget: scope !== "all",
		series,
		projection,
		paceMonthlyBudget: pace ? { id: pace.id, name: pace.name, amount: pace.amount } : null,
		spending: Math.round(summary.spending * 100) / 100,
		remaining:
			pace?.amount == null ? null : Math.round((pace.amount - summary.spending) * 100) / 100,
		completedMonth:
			!isCurrent && !isFuture
				? {
						spending: Math.round(summary.spending * 100) / 100,
						spending_per_day:
							Math.round((summary.spending / (date.daysInMonth ?? 30)) * 100) / 100,
						amount: pace?.amount ?? null,
						amount_difference:
							pace?.amount === null || pace?.amount === undefined
								? null
								: Math.round((pace.amount - pace.spending) * 100) / 100,
					}
				: null,
		highestSpendingDay: highestSpendingDay
			? { date: highestSpendingDay.date, spending: highestSpendingDay.spending }
			: null,
	}
}

/** The Monthly Budgets the forecast draws a line for, in display order. */
function forecastBudgets(
	tables: LoadedTables,
	month: ScopedMonth,
	daily: ReturnType<typeof getMonthlyBudgetDaily>,
	scopedMonthlyBudgetRows: LoadedTables["monthlyBudgetRows"],
	monthlyBudgetsBuilt: ReturnType<typeof buildMonthlyBudgets>,
) {
	const { scopeIds, futureRecords } = month
	const budgets = daily.monthlyBudgets.filter(b =>
		inScope(b.id === "unbudgeted" ? null : b.id, scopeIds),
	)
	for (const budget of scopedMonthlyBudgetRows) {
		if (
			!budgets.some(b => b.id === budget.id) &&
			(monthlyBudgetsBuilt.some(b => b.id === budget.id && b.amount !== null) ||
				futureRecords.some(
					r =>
						r.monthly_budget_id === budget.id &&
						contribution(r.analytics_treatment, r.amount).spending !== 0,
				))
		) {
			budgets.push({ id: budget.id, name: budget.name, color: budget.color })
		}
	}
	if (
		scopeIds === null &&
		!budgets.some(b => b.id === "unbudgeted") &&
		futureRecords.some(
			r =>
				!r.monthly_budget_id &&
				contribution(r.analytics_treatment, r.amount).spending !== 0,
		)
	) {
		budgets.push({ id: "unbudgeted", name: "Unbudgeted", color: "#94a3b8" })
	}
	budgets.sort(
		(a, b) =>
			(tables.monthlyBudgets.get(a.id)?.display_order ?? Infinity) -
			(tables.monthlyBudgets.get(b.id)?.display_order ?? Infinity),
	)
	return budgets
}

/** Each budget's own series and previous month: its actual and scheduled spending, projected. */
function budgetForecasts(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	month: ScopedMonth,
	budgets: ReturnType<typeof forecastBudgets>,
) {
	const { scope, isCurrent, isFuture, actualEnd, actualRecords, futureRecords } = month
	return budgets.map(budget => {
		const matches = (r: AnalyticsRecord) => (r.monthly_budget_id ?? "unbudgeted") === budget.id
		const actual = summarize(actualRecords.filter(matches))
		const future = summarize(futureRecords.filter(matches))
		const projected = buildProjection(
			date,
			actual,
			future,
			[],
			isCurrent,
			isFuture,
			actualEnd.day,
		)
		return {
			...budget,
			previous:
				scope !== "all"
					? buildCashflowHistory(date, today, tables, [budget.id]).find(
							item => item.offset === 1,
						)
					: undefined,
			points: buildSeries(
				actual,
				future,
				[],
				date.daysInMonth ?? 30,
				isFuture ? 0 : actualEnd.day,
				projected.daily_spending,
			),
		}
	})
}

export function getMonthlyBudgetDaily(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
): {
	rows: Record<string, number | null>[]
	monthlyBudgets: { id: string; name: string; color: string }[]
} {
	const isCurrent = date.hasSame(today, "month")
	const isFuture = date.startOf("month") > today.startOf("month")
	const daysInMonth = date.daysInMonth ?? 30
	const elapsed = isFuture ? 0 : isCurrent ? (today.day ?? daysInMonth) : daysInMonth

	const monthKey = date.toFormat("yyyy-MM")
	const active = tables.monthlyBudgetRows
	const spent = new Map<string, number>()
	const unbudgeted = new Map<number, number>()
	for (const record of tables.records) {
		const day = Number(record.datetime.slice(8, 10))
		if (record.datetime.slice(0, 7) !== monthKey || day > elapsed) continue
		const outflow = contribution(record.analytics_treatment, record.amount).spending / 100
		if (outflow === 0) continue
		if (record.monthly_budget_id) {
			spent.set(
				record.monthly_budget_id,
				(spent.get(record.monthly_budget_id) ?? 0) + outflow,
			)
			const key = `${record.monthly_budget_id}|${day}`
			spent.set(key, (spent.get(key) ?? 0) + outflow)
		} else {
			unbudgeted.set(day, (unbudgeted.get(day) ?? 0) + outflow)
		}
	}

	const monthlyBudgets = active
		.filter(b => spent.has(b.id))
		.map(b => ({ id: b.id, name: b.name, color: b.color }))
	if (unbudgeted.size > 0) {
		monthlyBudgets.push({ id: "unbudgeted", name: "Unbudgeted", color: "#94a3b8" })
	}

	const rows = Array.from({ length: Math.max(daysInMonth, 1) }, (_, i) => {
		const day = i + 1
		const point: Record<string, number | null> = { day }
		for (const monthly_budget of monthlyBudgets) {
			point[monthly_budget.id] =
				day > elapsed
					? null
					: Math.round(
							(monthly_budget.id === "unbudgeted"
								? (unbudgeted.get(day) ?? 0)
								: (spent.get(`${monthly_budget.id}|${day}`) ?? 0)) * 100,
						) / 100
		}
		return point
	})

	return { rows, monthlyBudgets }
}

export function buildCashflowHistory(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	scopeIds: string[] | null,
): CashflowHistoryMonth[] {
	// Full calendar months, ordered oldest first, independent of the comparison-average window.
	return comparisonSummaries(date, today, false, tables, scopeIds)
		.flatMap((month, index) => {
			if (!month.included) return []
			let spending = 0
			let income = 0
			const cumulative = Array.from(
				{ length: DateTime.fromISO(month.start).daysInMonth ?? 30 },
				(_, day) => {
					const entry = month.summary.daily.find(
						item => Number(item.date.slice(-2)) === day + 1,
					)
					spending += entry?.spending ?? 0
					income += entry?.income ?? 0
					return {
						spending: Math.round(spending * 100) / 100,
						surplus: Math.round((income - spending) * 100) / 100,
					}
				},
			)
			return [
				{
					month: month.month,
					offset: index + 1,
					spending: cumulative.map(point => point.spending),
					surplus: cumulative.map(point => point.surplus),
				},
			]
		})
		.reverse()
}

export function buildSeries(
	summary: ReturnType<typeof summarize>,
	futureSummary: ReturnType<typeof summarize>,
	included: { summary: ReturnType<typeof summarize> }[],
	days: number,
	actualDays: number,
	projectedDailySpending: number | null,
) {
	let income = 0
	let spending = 0
	const comparisonCumulative: Record<number, number> = {}
	for (let d = 1; d <= days; d++) comparisonCumulative[d] = 0
	for (const month of included) {
		let monthTotal = 0
		for (let day = 1; day <= days; day++) {
			const entry = month.summary.daily.find(item => Number(item.date.slice(-2)) === day)
			monthTotal += entry?.spending ?? 0
			comparisonCumulative[day] = (comparisonCumulative[day] ?? 0) + monthTotal
		}
	}
	let projectedSpending = summary.spending
	return Array.from({ length: days }, (_, i) => {
		const day = i + 1
		const isActual = day <= actualDays
		if (isActual) {
			const entry = summary.daily.find(item => Number(item.date.slice(-2)) === day)
			income += entry?.income ?? 0
			spending += entry?.spending ?? 0
		}
		const scheduled = isActual
			? 0
			: (futureSummary.daily.find(item => Number(item.date.slice(-2)) === day)?.spending ?? 0)
		if (!isActual && projectedDailySpending !== null) {
			projectedSpending += projectedDailySpending + scheduled
		}
		return {
			day,
			scheduled_spending: Math.round(scheduled * 100) / 100,
			income: isActual ? Math.round(income * 100) / 100 : null,
			spending: isActual ? Math.round(spending * 100) / 100 : null,
			projected_spending:
				projectedDailySpending !== null && day >= actualDays
					? Math.round(projectedSpending * 100) / 100
					: null,
			surplus: isActual ? Math.round((income - spending) * 100) / 100 : null,
			average_spending:
				!included.length || !isActual
					? null
					: Math.round(((comparisonCumulative[day] ?? 0) / included.length) * 100) / 100,
		}
	})
}

export function buildProjection(
	date: DateTime,
	summary: ReturnType<typeof summarize>,
	futureSummary: ReturnType<typeof summarize>,
	monthlyBudgets: {
		amount: number | null
		spending: number
		id: string
		name: string
		scheduled_spending?: number
	}[],
	isCurrent: boolean,
	isFuture: boolean,
	elapsedDays: number,
) {
	if (!isCurrent || isFuture || elapsedDays < 1) {
		return {
			available: false,
			daily_spending: null,
			projected_spending: null,
			scheduled_spending: 0,
			remaining_days: 0,
			monthly_budget: null,
		}
	}
	const remainingDays = Math.max((date.daysInMonth ?? 30) - elapsedDays, 0)
	const dailySpending = summary.spending / elapsedDays
	const paceMonthlyBudget = monthlyBudgets.find(b => b.amount !== null && b.amount >= 0)
	const paceAmount = paceMonthlyBudget?.amount ?? null
	const futureMonthlyBudgets = new Map(futureSummary.monthlyBudgets.map(b => [b.id, b]))
	const scheduledMonthlyBudgetSpending = paceMonthlyBudget
		? (paceMonthlyBudget.scheduled_spending ??
			Number(futureMonthlyBudgets.get(paceMonthlyBudget.id)?.spending ?? 0))
		: 0
	return {
		available: true,
		daily_spending: Math.round(dailySpending * 100) / 100,
		projected_spending:
			Math.round(
				(summary.spending + futureSummary.spending + dailySpending * remainingDays) * 100,
			) / 100,
		scheduled_spending: Math.round(futureSummary.spending * 100) / 100,
		remaining_days: remainingDays,
		monthly_budget:
			paceMonthlyBudget && paceAmount !== null
				? {
						id: paceMonthlyBudget.id,
						name: paceMonthlyBudget.name,
						remaining: round2(
							paceAmount -
								paceMonthlyBudget.spending -
								scheduledMonthlyBudgetSpending,
						),
						spent: paceMonthlyBudget.spending,
						amount: paceAmount,
						projected:
							Math.round(
								(paceMonthlyBudget.spending +
									scheduledMonthlyBudgetSpending +
									(paceMonthlyBudget.spending / elapsedDays) * remainingDays) *
									100,
							) / 100,
						usage_pace:
							Math.round((paceMonthlyBudget.spending / elapsedDays) * 100) / 100,
						amount_pace:
							Math.round((paceAmount / (date.daysInMonth ?? 30)) * 100) / 100,
						recommended_pace: remainingDays
							? Math.round(
									Math.max(
										(paceAmount -
											paceMonthlyBudget.spending -
											scheduledMonthlyBudgetSpending) /
											remainingDays,
										0,
									) * 100,
								) / 100
							: null,
					}
				: null,
	}
}
