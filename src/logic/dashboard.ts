// Owns: the Dashboard read in the app: one load of the tables core's view is built from
// (`src/core/dashboard.ts`).
// Invariants: getDashboardView is the only read, and its tables are read in one transaction.

import { DateTime } from "luxon"
import { dashboardView, isDashboardYear } from "@/core/dashboard"
import { db } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"

export {
	BREAKDOWN_MONTHS,
	categoryTrend,
	monthlyBudgetTotals,
	type SpendingHistoryMonth,
	type TrendMonth,
	unbudgetedSpending,
} from "@/core/dashboard"
export type { CashflowHistoryMonth, PaceForecast } from "@/core/dashboard-pace"

const readTables = () =>
	db.transaction(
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

export async function getDashboardView(input: { month: string; year: number; scope?: string }) {
	const month = monthStart(input.month, input.year).toFormat("yyyy-MM-dd")

	const [
		records,
		allocations,
		analytics_months,
		categories,
		monthly_budgets,
		monthly_budget_amounts,
		monthly_budget_defaults,
		statements,
		accounts,
	] = await readTables()

	return dashboardView(
		{
			records,
			allocations,
			analytics_months,
			categories,
			monthly_budgets,
			monthly_budget_amounts,
			monthly_budget_defaults,
			statements,
			accounts,
		},
		{ month, scope: input.scope },
		DateTime.now().toFormat("yyyy-MM-dd"),
		baseCurrency(),
	)
}

export function monthStart(month: string, year: number): DateTime {
	const date = DateTime.fromFormat(`${month} ${year}`, "MMMM yyyy")
	if (!date.isValid || date.monthLong !== month || !isDashboardYear(year)) {
		throw new Error("Invalid month.")
	}
	return date.startOf("month")
}
