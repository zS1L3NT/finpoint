// Owns: the Records sheet's read and URL filters, shown over the Dashboard and a Budget page.
// Entry points: getMonthlyRecords, parseMonthlyFilters, MONTHLY_FILTERS.
// Invariants: a Dashboard drill opens the sheet from the URL, records=1 plus these filters (D-016);
// the sheet's own `records` param goes with them when it closes; an archived Monthly Budget still
// filters, since an old drill can name it.

import { DateTime } from "luxon"
import { db } from "@/data/db"
import { monthStart } from "@/logic/dashboard"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { listRecords, type RecordFilters } from "@/logic/records"

type MonthlyFilters = Omit<RecordFilters, "exclude_budget_id">

/**
 * The Records sheet's URL filters. `is_allocated` reads as the Records list does, so a link
 * using `1`/`0` keeps its meaning; the other flags take `"true"` only. The sheet's own `records`
 * param goes with them when it closes.
 */
export const MONTHLY_FILTERS = defineFilters({
	params: {
		category_ids: "list",
		is_allocated: "looseFlag",
		monthly_budget_id: "text",
		show_unbudgeted: "flag",
		effective_income: "flag",
		effective_spending: "flag",
		effective_contributions: "flag",
		effective_withdrawals: "flag",
		treatment: "text",
		start_date: "text",
		end_date: "text",
	},
	also: ["records"],
})

export function parseMonthlyFilters(params: ParamSource): MonthlyFilters {
	return parseFilters(MONTHLY_FILTERS, params)
}

export async function getMonthlyRecords(month: string, year: number, filters: MonthlyFilters = {}) {
	const date = monthStart(month, year)
	const today = DateTime.now().startOf("day")
	const isCurrent = date.hasSame(today, "month")
	const isFuture = date > today.startOf("month")
	const actualEnd = isCurrent
		? today.toFormat("yyyy-MM-dd")
		: date.endOf("month").toFormat("yyyy-MM-dd")

	const startDate = filters.start_date ?? date.toFormat("yyyy-MM-dd")
	const endDate = filters.end_date ?? date.endOf("month").toFormat("yyyy-MM-dd")
	const rangeStart = DateTime.fromFormat(startDate, "yyyy-MM-dd")
	const rangeEnd = DateTime.fromFormat(endDate, "yyyy-MM-dd")
	if (
		!rangeStart.isValid ||
		!rangeEnd.isValid ||
		!rangeStart.hasSame(date, "month") ||
		!rangeEnd.hasSame(date, "month") ||
		rangeEnd < rangeStart
	) {
		throw new Error("Invalid date range.")
	}

	const records = await listRecords({ ...filters, start_date: startDate, end_date: endDate })

	const actualRecords = isFuture ? [] : records.filter(r => r.datetime.slice(0, 10) <= actualEnd)
	const futureRecords = records.filter(r => !actualRecords.includes(r))
	// Archived too: an old drill can still name its Monthly Budget.
	const monthlyBudget = filters.monthly_budget_id
		? ((await db.monthly_budgets.get(filters.monthly_budget_id)) ?? null)
		: null

	return {
		month,
		year,
		period: {
			is_current: isCurrent,
			is_future: isFuture,
			through: isCurrent ? today.toFormat("yyyy-MM-dd") : null,
		},
		records: actualRecords,
		future_records: futureRecords,
		monthlyBudget,
	}
}
