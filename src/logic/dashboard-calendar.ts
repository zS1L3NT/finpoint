// Owns: the read model of the Dashboard's Journal, Week and Lanes: a month's days with their
// Records, where the month stands against its plan, and the year it belongs to.
// Invariants: spending, scope, scheduled and comparison months follow the same rules as Summary
// (dashboard-tables.ts), so the two agree; the days run over whole weeks, so some belong to the months
// around; a Record stored at 00:00 has no time, so it has no band.

import { DateTime } from "luxon"
import { groupBy, round2 } from "@/lib/utils"
import { type AnalyticsRecord, contribution, summarize } from "@/logic/analytics"
import { monthStart } from "@/logic/dashboard"
import {
	buildMonthlyBudgets,
	COMPARISON_MONTHS,
	comparisonSummaries,
	ISO_DAY,
	inScope,
	type LoadedTables,
	loadDashboardTables,
	reviewCounts,
	type ScopedMonth,
	scopeMonth,
	UNBUDGETED,
} from "@/logic/dashboard-tables"
import { listRecords } from "@/logic/records"
import { fromCents } from "@/logic/shared"

export type CalendarView = Awaited<ReturnType<typeof getCalendarView>>
export type CalendarDay = CalendarView["days"][number]
export type CalendarRecord = CalendarDay["records"][number]
export type CalendarBudget = {
	id: string
	name: string
	color: string
	amount: number | null
	spent: number
	scheduled: number
}
export type TimeBand = "morning" | "midday" | "evening" | "night"

export async function getCalendarView(input: { month: string; year: number; scope?: string }) {
	const date = monthStart(input.month, input.year)
	const today = DateTime.now().startOf("day")
	const tables = await loadDashboardTables(
		date,
		Math.max(COMPARISON_MONTHS, date.month - 1),
		12 - date.month,
	)
	const selected = input.scope ? tables.monthlyBudgets.get(input.scope) : undefined
	const scope = selected?.id ?? "all"
	const all = scopeMonth(date, today, tables, "all")
	const scoped = selected ? scopeMonth(date, today, tables, selected.id) : all
	const budgets = plannedBudgets(date, tables, all, selected?.id)

	return {
		month: input.month,
		year: input.year,
		period: {
			is_current: all.isCurrent,
			is_future: all.isFuture,
			today: today.toFormat(ISO_DAY),
		},
		scope,
		scopeFilters: { monthly_budget_id: selected?.id },
		review: reviewCounts(tables, all),
		summary: {
			unbudgeted_count: all.summary.unbudgeted_count + all.futureSummary.unbudgeted_count,
		},
		budgets,
		unbudgeted: unbudgetedLine(all),
		standing: standing(date, today, scoped, budgets, scope),
		usual_day: usualDay(date, today, tables, scoped.scopeIds),
		days: await calendarDays(date, today, tables, selected?.id),
		months: yearMonths(date, today, tables, scoped.scopeIds),
	}
}

function plannedBudgets(
	date: DateTime,
	tables: LoadedTables,
	{ actualRecords, futureRecords, summary, futureSummary }: ScopedMonth,
	selectedId?: string,
): CalendarBudget[] {
	const spent = new Map(summary.monthlyBudgets.map(b => [b.id, b.spending]))
	const scheduled = new Map(futureSummary.monthlyBudgets.map(b => [b.id, b.spending]))
	return buildMonthlyBudgets(
		date,
		summarize([...actualRecords, ...futureRecords]),
		[],
		tables.monthlyBudgetRows,
		tables.amounts,
		tables.defaults,
		selectedId,
	).map(({ id, name, color, amount }) => ({
		id,
		name,
		color,
		amount,
		spent: spent.get(id) ?? 0,
		scheduled: scheduled.get(id) ?? 0,
	}))
}

function unbudgetedLine({
	actualRecords,
	futureRecords,
	summary,
	futureSummary,
}: ScopedMonth): CalendarBudget | null {
	if (!summary.unbudgeted_count && !futureSummary.unbudgeted_count) return null
	const total = (records: AnalyticsRecord[]) =>
		fromCents(
			records
				.filter(record => record.monthly_budget_id === null)
				.reduce(
					(sum, r) => sum + contribution(r.analytics_treatment, r.amount).spending,
					0,
				),
		)
	return {
		...UNBUDGETED,
		amount: null,
		spent: total(actualRecords),
		scheduled: total(futureRecords),
	}
}

function standing(
	date: DateTime,
	today: DateTime,
	{ summary, futureSummary, included, isCurrent }: ScopedMonth,
	budgets: CalendarBudget[],
	scope: string,
) {
	const amounts = budgets
		.filter(budget => scope === "all" || budget.id === scope)
		.flatMap(({ amount }) => (amount === null ? [] : [amount]))
	const plan = amounts.length ? round2(amounts.reduce((sum, amount) => sum + amount, 0)) : null
	return {
		plan,
		spent: summary.spending,
		scheduled: futureSummary.spending,
		left: plan === null ? null : round2(plan - summary.spending - futureSummary.spending),
		days_left: isCurrent ? (date.daysInMonth ?? 30) - today.day : 0,
		/** What the comparison months had spent by the same day. */
		average: included.length
			? {
					months: included.length,
					spending: round2(
						included.reduce((sum, month) => sum + month.summary.spending, 0) /
							included.length,
					),
				}
			: null,
	}
}

/** The median day of the comparison months so far, days without spending included. */
function usualDay(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	scopeIds: string[] | null,
) {
	const days = comparisonSummaries(date, today, false, tables, scopeIds)
		.filter(month => month.included)
		.flatMap(
			month => monthDays(DateTime.fromISO(month.start), today, month.summary.daily).spent,
		)
		.sort((a, b) => a - b)
	return days[Math.floor(days.length / 2)] ?? null
}

/** A month's daily spending, split after today into spent and scheduled. */
function monthDays(month: DateTime, today: DateTime, daily: { date: string; spending: number }[]) {
	const byDate = new Map(daily.map(day => [day.date, day.spending]))
	const spent: number[] = []
	const scheduled: number[] = []
	for (let day = month.startOf("month"); day.hasSame(month, "month"); day = day.plus({ days: 1 }))
		(day > today ? scheduled : spent).push(byDate.get(day.toFormat(ISO_DAY)) ?? 0)
	return { spent, scheduled }
}

function yearMonths(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	scopeIds: string[] | null,
) {
	return Array.from({ length: 12 }, (_, index) => {
		const month = date.set({ month: index + 1 })
		const { daily } = summarize(
			(tables.analyticsByMonth.get(month.toFormat("yyyy-MM")) ?? []).filter(record =>
				inScope(record.monthly_budget_id, scopeIds),
			),
		)
		return { date: month.toFormat(ISO_DAY), ...monthDays(month, today, daily) }
	})
}

async function calendarDays(
	date: DateTime,
	today: DateTime,
	tables: LoadedTables,
	monthlyBudgetId?: string,
) {
	const start = date.startOf("week")
	const end = date.endOf("month").endOf("week")
	const records = await listRecords({
		start_date: start.toFormat(ISO_DAY),
		end_date: end.toFormat(ISO_DAY),
		monthly_budget_id: monthlyBudgetId,
	})
	const byDate = groupBy(
		records.sort((a, b) => a.datetime.localeCompare(b.datetime)).map(toCalendarRecord),
		record => record.datetime.slice(0, 10),
	)
	return Array.from({ length: Math.round(end.diff(start, "days").days) }, (_, index) => {
		const day = start.plus({ days: index })
		const key = day.toFormat(ISO_DAY)
		const own = byDate.get(key) ?? []
		return {
			date: key,
			in_month: day.hasSame(date, "month"),
			is_future: day > today,
			spending: totalSpending(own),
			records: own,
		}
	})

	function toCalendarRecord(record: (typeof records)[number]) {
		const parent = record.category.parent_category_id
		const { id, name } = (parent && tables.categories.get(parent)) || record.category
		return {
			...record,
			spending: fromCents(contribution(record.analytics_treatment, record.amount).spending),
			/** The top-level Category it counts under. */
			group: { id, name },
			band: timeBand(record.datetime),
		}
	}
}

export const totalSpending = (records: { spending: number }[]) =>
	round2(records.reduce((sum, record) => sum + record.spending, 0))

function timeBand(datetime: string): TimeBand | null {
	const time = datetime.slice(11, 16)
	if (!time || time === "00:00") return null
	if (time < "06:00" || time >= "21:00") return "night"
	return time < "12:00" ? "morning" : time < "17:00" ? "midday" : "evening"
}
