// Owns: the Spending forecast, the Cashflow history and the daily pace of the Dashboard: the
// cumulative series, the projection for the rest of the month, and each Monthly Budget's daily
// spending.
// Invariants: scheduled (future-dated) payments raise the forecast (D-033); the combined Monthly
// Budget line is named Total (D-034); sums go through analytics.ts, not local maths.

import { DateTime } from "luxon"
import {
	type AnalyticsRecord,
	type AnalyticsSummary,
	contribution,
	summarize,
} from "@/core/analytics"
import {
	buildMonthlyBudgets,
	comparisonSummaries,
	type DashboardTables,
	inScope,
	monthPeriod,
	type ScopedMonth,
} from "@/core/dashboard-tables"
import { round2 } from "@/lib/utils"

export type CashflowHistoryMonth = {
	month: string
	offset: number
	spending: number[]
	surplus: number[]
}

export type PaceForecast = ReturnType<typeof buildPaceView>["forecast"]

/** What a scope is planned to spend, and where its spending so far leads by the end of the month. */
export function scopePace(date: DateTime, tables: DashboardTables, month: ScopedMonth) {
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

	return { scopedMonthlyBudgetRows, monthlyBudgetsBuilt, pace, projection }
}

export function buildPaceView(
	date: DateTime,
	today: DateTime,
	tables: DashboardTables,
	month: ScopedMonth,
	daily: ReturnType<typeof getMonthlyBudgetDaily>,
) {
	const { scope, scopeIds, isCurrent, isFuture, actualEnd, summary, futureSummary, included } =
		month
	const { scopedMonthlyBudgetRows, monthlyBudgetsBuilt, pace, projection } = scopePace(
		date,
		tables,
		month,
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
		spending: round2(summary.spending),
		remaining: pace?.amount == null ? null : round2(pace.amount - summary.spending),
		completedMonth:
			!isCurrent && !isFuture
				? {
						spending: round2(summary.spending),
						spending_per_day: round2(summary.spending / (date.daysInMonth ?? 30)),
						amount: pace?.amount ?? null,
						amount_difference:
							pace?.amount === null || pace?.amount === undefined
								? null
								: round2(pace.amount - pace.spending),
					}
				: null,
		highestSpendingDay: highestSpendingDay
			? { date: highestSpendingDay.date, spending: highestSpendingDay.spending }
			: null,
	}
}

function forecastBudgets(
	tables: DashboardTables,
	month: ScopedMonth,
	daily: ReturnType<typeof getMonthlyBudgetDaily>,
	scopedMonthlyBudgetRows: DashboardTables["monthlyBudgetRows"],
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

function bucketByBudget(records: AnalyticsRecord[]) {
	const map = new Map<string, AnalyticsRecord[]>()
	for (const record of records) {
		const id = record.monthly_budget_id ?? "unbudgeted"
		let list = map.get(id)
		if (!list) {
			list = []
			map.set(id, list)
		}
		list.push(record)
	}
	return map
}

function dailyByDay(daily: AnalyticsSummary["daily"]) {
	const byDay: (AnalyticsSummary["daily"][number] | undefined)[] = Array(32)
	for (const item of daily) byDay[Number(item.date.slice(-2))] = item
	return byDay
}

function budgetForecasts(
	date: DateTime,
	today: DateTime,
	tables: DashboardTables,
	month: ScopedMonth,
	budgets: ReturnType<typeof forecastBudgets>,
) {
	const { scope, isCurrent, isFuture, actualEnd, actualRecords, futureRecords } = month
	const actualByBudget = bucketByBudget(actualRecords)
	const futureByBudget = bucketByBudget(futureRecords)
	return budgets.map(budget => {
		const actual = summarize(actualByBudget.get(budget.id) ?? [])
		const future = summarize(futureByBudget.get(budget.id) ?? [])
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
	tables: DashboardTables,
): {
	rows: Record<string, number | null>[]
	monthlyBudgets: { id: string; name: string; color: string }[]
} {
	const { isCurrent, isFuture } = monthPeriod(date, today)
	const daysInMonth = date.daysInMonth ?? 30
	const elapsed = isFuture ? 0 : isCurrent ? (today.day ?? daysInMonth) : daysInMonth

	const monthKey = date.toFormat("yyyy-MM")
	const active = tables.monthlyBudgetRows
	const spent = new Map<string, number>()
	const unbudgeted = new Map<number, number>()
	for (const record of tables.byMonth.get(monthKey) ?? []) {
		const day = Number(record.datetime.slice(8, 10))
		if (day > elapsed) continue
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
					: round2(
							monthly_budget.id === "unbudgeted"
								? (unbudgeted.get(day) ?? 0)
								: (spent.get(`${monthly_budget.id}|${day}`) ?? 0),
						)
		}
		return point
	})

	return { rows, monthlyBudgets }
}

export function buildCashflowHistory(
	date: DateTime,
	today: DateTime,
	tables: DashboardTables,
	scopeIds: string[] | null,
): CashflowHistoryMonth[] {
	return comparisonSummaries(date, today, false, tables, scopeIds)
		.flatMap((month, index) => {
			if (!month.included) return []
			let spending = 0
			let income = 0
			const days = dailyByDay(month.summary.daily)
			const cumulative = Array.from(
				{ length: DateTime.fromISO(month.start, { zone: "utc" }).daysInMonth ?? 30 },
				(_, day) => {
					const entry = days[day + 1]
					spending += entry?.spending ?? 0
					income += entry?.income ?? 0
					return {
						spending: round2(spending),
						surplus: round2(income - spending),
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
	summary: AnalyticsSummary,
	futureSummary: AnalyticsSummary,
	included: { summary: AnalyticsSummary }[],
	days: number,
	actualDays: number,
	projectedDailySpending: number | null,
) {
	let income = 0
	let spending = 0
	const comparisonCumulative: Record<number, number> = {}
	for (let d = 1; d <= days; d++) comparisonCumulative[d] = 0
	for (const month of included) {
		const monthDays = dailyByDay(month.summary.daily)
		let monthTotal = 0
		for (let day = 1; day <= days; day++) {
			monthTotal += monthDays[day]?.spending ?? 0
			comparisonCumulative[day] = (comparisonCumulative[day] ?? 0) + monthTotal
		}
	}
	const actualDaysMap = dailyByDay(summary.daily)
	const futureDaysMap = dailyByDay(futureSummary.daily)
	let projectedSpending = summary.spending
	return Array.from({ length: days }, (_, i) => {
		const day = i + 1
		const isActual = day <= actualDays
		if (isActual) {
			const entry = actualDaysMap[day]
			income += entry?.income ?? 0
			spending += entry?.spending ?? 0
		}
		const scheduled = isActual ? 0 : (futureDaysMap[day]?.spending ?? 0)
		if (!isActual && projectedDailySpending !== null) {
			projectedSpending += projectedDailySpending + scheduled
		}
		return {
			day,
			scheduled_spending: round2(scheduled),
			income: isActual ? round2(income) : null,
			spending: isActual ? round2(spending) : null,
			projected_spending:
				projectedDailySpending !== null && day >= actualDays
					? round2(projectedSpending)
					: null,
			surplus: isActual ? round2(income - spending) : null,
			average_spending:
				!included.length || !isActual
					? null
					: round2((comparisonCumulative[day] ?? 0) / included.length),
		}
	})
}

export function buildProjection(
	date: DateTime,
	summary: AnalyticsSummary,
	futureSummary: AnalyticsSummary,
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
		daily_spending: round2(dailySpending),
		projected_spending: round2(
			summary.spending + futureSummary.spending + dailySpending * remainingDays,
		),
		scheduled_spending: round2(futureSummary.spending),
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
						projected: round2(
							paceMonthlyBudget.spending +
								scheduledMonthlyBudgetSpending +
								(paceMonthlyBudget.spending / elapsedDays) * remainingDays,
						),
						usage_pace: round2(paceMonthlyBudget.spending / elapsedDays),
						amount_pace: round2(paceAmount / (date.daysInMonth ?? 30)),
						recommended_pace: remainingDays
							? round2(
									Math.max(
										(paceAmount -
											paceMonthlyBudget.spending -
											scheduledMonthlyBudgetSpending) /
											remainingDays,
										0,
									),
								)
							: null,
					}
				: null,
	}
}
