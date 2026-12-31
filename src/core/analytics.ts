// Owns: the Treatment maths behind the Dashboard, Budgets and the Records sheet, on plain
// enriched Records, in integer cents.
// Invariants: a refund subtracts from spending.

import { fromCents, toCents } from "@/core/currencies"
import type { AnalyticsTreatment } from "@/lib/analytics"

export type AnalyticsRecord = {
	id: string
	amount: number
	datetime: string
	analytics_treatment: AnalyticsTreatment
	monthly_budget_id: string | null
	is_incomplete: boolean
	category: { id: string; name: string; icon: string; color: string } | null
	category_parent: { id: string; name: string; icon: string; color: string } | null
	monthly_budget: {
		id: string
		name: string
		color: string
		display_order: number
		archived: boolean
	} | null
}

export function compareRecords(
	a: {
		datetime: string
		amount: number
		title: string
		people: string[]
		location: string | null
		to_location: string | null
		description: string | null
	},
	b: {
		datetime: string
		amount: number
		title: string
		people: string[]
		location: string | null
		to_location: string | null
		description: string | null
	},
) {
	return (
		b.datetime.localeCompare(a.datetime) ||
		a.amount - b.amount ||
		a.title.localeCompare(b.title) ||
		a.people.join(", ").localeCompare(b.people.join(", ")) ||
		(a.location ?? "").localeCompare(b.location ?? "") ||
		(a.to_location ?? "").localeCompare(b.to_location ?? "") ||
		(a.description ?? "").localeCompare(b.description ?? "")
	)
}

export function contribution(treatment: AnalyticsTreatment, amount: number) {
	const cents = toCents(amount)
	switch (treatment) {
		case "income":
			return { income: cents, spending: 0, contributions: 0, withdrawals: 0 }
		case "spending":
			return { income: 0, spending: -cents, contributions: 0, withdrawals: 0 }
		case "saving_investment":
			return {
				income: 0,
				spending: 0,
				contributions: Math.max(-cents, 0),
				withdrawals: Math.max(cents, 0),
			}
		case "neutral":
			return { income: 0, spending: 0, contributions: 0, withdrawals: 0 }
		case "automatic":
		default:
			return {
				income: Math.max(cents, 0),
				spending: Math.max(-cents, 0),
				contributions: 0,
				withdrawals: 0,
			}
	}
}

/** Spending before refunds. */
export const grossSpending = (categories: { outflow: number }[]) =>
	categories.reduce((sum, category) => sum + category.outflow, 0)

/** A percentage of gross spending, or null when there is none. */
export const spendingShare = (outflow: number, gross: number) =>
	gross > 0 ? (outflow / gross) * 100 : null

/** What came out of savings and investments less what went in, and that as a percentage of income. */
export function netWithdrawals(
	summary: Pick<AnalyticsSummary, "income" | "contributions" | "withdrawals">,
) {
	const net = Math.round((summary.withdrawals - summary.contributions) * 100) / 100
	return { net, rate: summary.income > 0 ? (net / summary.income) * 100 : null }
}

export type AnalyticsSummary = {
	income: number
	spending: number
	gross_spending: number
	refunds: number
	contributions: number
	withdrawals: number
	incomplete_income: number
	incomplete_spending: number
	incomplete_gross_spending: number
	incomplete_refunds: number
	surplus: number
	surplus_rate: number | null
	incomplete_count: number
	unbudgeted_count: number
	daily: {
		date: string
		income: number
		spending: number
		contributions: number
		withdrawals: number
		net: number
		records: number
	}[]
	categories: {
		id: string
		name: string
		icon: string
		color: string
		spending: number
		outflow: number
		refunds: number
		records: number
		monthly_budget_spending: Record<string, number>
		monthly_budget_outflow: Record<string, number>
		monthly_budget_refunds: Record<string, number>
		monthly_budget_records: Record<string, number>
	}[]
	monthlyBudgets: {
		id: string
		name: string
		color: string
		display_order: number
		archived: boolean
		spending: number
		records: number
	}[]
}

export function summarize(records: AnalyticsRecord[]): AnalyticsSummary {
	const summary = {
		income: 0,
		spending: 0,
		gross_spending: 0,
		refunds: 0,
		contributions: 0,
		withdrawals: 0,
		incomplete_income: 0,
		incomplete_spending: 0,
		incomplete_gross_spending: 0,
		incomplete_refunds: 0,
		incomplete_count: 0,
		unbudgeted_count: 0,
		daily: {} as Record<
			string,
			{
				date: string
				income: number
				spending: number
				contributions: number
				withdrawals: number
				records: number
			}
		>,
		categories: {} as Record<
			string,
			{
				id: string
				name: string
				icon: string
				color: string
				spending: number
				outflow: number
				refunds: number
				records: number
				monthly_budget_spending: Record<string, number>
				monthly_budget_outflow: Record<string, number>
				monthly_budget_refunds: Record<string, number>
				monthly_budget_records: Record<string, number>
			}
		>,
		monthlyBudgets: {} as Record<
			string,
			{
				id: string
				name: string
				color: string
				display_order: number
				archived: boolean
				spending: number
				records: number
			}
		>,
	}

	for (const record of records) {
		const value = contribution(record.analytics_treatment, record.amount)
		const date = record.datetime.slice(0, 10)
		const category = record.category_parent ?? record.category
		if (!category) continue

		summary.income += value.income
		summary.spending += value.spending
		summary.contributions += value.contributions
		summary.withdrawals += value.withdrawals
		summary.gross_spending += Math.max(value.spending, 0)
		summary.refunds += Math.max(-value.spending, 0)

		if (record.is_incomplete) {
			summary.incomplete_count++
			summary.incomplete_income += value.income
			summary.incomplete_spending += value.spending
			summary.incomplete_gross_spending += Math.max(value.spending, 0)
			summary.incomplete_refunds += Math.max(-value.spending, 0)
		}

		if (value.spending !== 0 && record.monthly_budget_id === null) summary.unbudgeted_count++

		let day = summary.daily[date]
		if (!day) {
			day = { date, income: 0, spending: 0, contributions: 0, withdrawals: 0, records: 0 }
			summary.daily[date] = day
		}
		day.income += value.income
		day.spending += value.spending
		day.contributions += value.contributions
		day.withdrawals += value.withdrawals
		day.records++

		if (value.spending !== 0) {
			let cat = summary.categories[category.id]
			if (!cat) {
				cat = {
					id: category.id,
					name: category.name,
					icon: category.icon,
					color: category.color,
					spending: 0,
					outflow: 0,
					refunds: 0,
					records: 0,
					monthly_budget_spending: {},
					monthly_budget_outflow: {},
					monthly_budget_refunds: {},
					monthly_budget_records: {},
				}
				summary.categories[category.id] = cat
			}
			cat.spending += value.spending
			cat.outflow += Math.max(value.spending, 0)
			cat.refunds += Math.max(-value.spending, 0)
			cat.records++
			const monthlyBudgetKey = record.monthly_budget_id ?? "unbudgeted"
			cat.monthly_budget_spending[monthlyBudgetKey] =
				(cat.monthly_budget_spending[monthlyBudgetKey] ?? 0) + value.spending
			cat.monthly_budget_outflow[monthlyBudgetKey] =
				(cat.monthly_budget_outflow[monthlyBudgetKey] ?? 0) + Math.max(value.spending, 0)
			cat.monthly_budget_refunds[monthlyBudgetKey] =
				(cat.monthly_budget_refunds[monthlyBudgetKey] ?? 0) + Math.max(-value.spending, 0)
			cat.monthly_budget_records[monthlyBudgetKey] =
				(cat.monthly_budget_records[monthlyBudgetKey] ?? 0) + 1

			if (record.monthly_budget) {
				let monthly_budget = summary.monthlyBudgets[record.monthly_budget.id]
				if (!monthly_budget) {
					monthly_budget = { ...record.monthly_budget, spending: 0, records: 0 }
					summary.monthlyBudgets[record.monthly_budget.id] = monthly_budget
				}
				monthly_budget.spending += value.spending
				monthly_budget.records++
			}
		}
	}

	const income = fromCents(summary.income)
	const spending = fromCents(summary.spending)

	const daily = Object.values(summary.daily)
		.sort((a, b) => (a.date < b.date ? -1 : 1))
		.map(day => ({
			date: day.date,
			income: fromCents(day.income),
			spending: fromCents(day.spending),
			contributions: fromCents(day.contributions),
			withdrawals: fromCents(day.withdrawals),
			net: fromCents(day.income - day.spending),
			records: day.records,
		}))

	const categories = Object.values(summary.categories)
		.map(cat => ({
			...cat,
			spending: fromCents(cat.spending),
			monthly_budget_outflow: Object.fromEntries(
				Object.entries(cat.monthly_budget_outflow).map(([k, v]) => [k, fromCents(v)]),
			),
			monthly_budget_refunds: Object.fromEntries(
				Object.entries(cat.monthly_budget_refunds).map(([k, v]) => [k, fromCents(v)]),
			),
			outflow: fromCents(cat.outflow),
			refunds: fromCents(cat.refunds),
			monthly_budget_spending: Object.fromEntries(
				Object.entries(cat.monthly_budget_spending).map(([k, v]) => [k, fromCents(v)]),
			),
		}))
		.sort((a, b) => b.spending - a.spending)

	const monthlyBudgets = Object.values(summary.monthlyBudgets).map(monthly_budget => ({
		...monthly_budget,
		spending: fromCents(monthly_budget.spending),
	}))

	const surplus = income - spending

	return {
		income,
		spending,
		gross_spending: fromCents(summary.gross_spending),
		refunds: fromCents(summary.refunds),
		contributions: fromCents(summary.contributions),
		withdrawals: fromCents(summary.withdrawals),
		incomplete_income: fromCents(summary.incomplete_income),
		incomplete_spending: fromCents(summary.incomplete_spending),
		incomplete_gross_spending: fromCents(summary.incomplete_gross_spending),
		incomplete_refunds: fromCents(summary.incomplete_refunds),
		surplus,
		surplus_rate: income > 0 ? (surplus / income) * 100 : null,
		incomplete_count: summary.incomplete_count,
		unbudgeted_count: summary.unbudgeted_count,
		daily,
		categories,
		monthlyBudgets,
	}
}
