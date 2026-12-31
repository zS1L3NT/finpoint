// Owns: what an assistant is sent of each kind of row, of a Dashboard month, and of how the workspace stands
// with Drive.
// Invariants: an Account shows its name, bank and reference, never its id; a Category's id is made from its
// name, so it is masked like one.

import { DateTime } from "luxon"
import type { AccountActivity } from "@/core/accounts"
import { type AnalyticsSummary, netWithdrawals } from "@/core/analytics"
import type { budgetCategorySpending, budgetList, budgetProgress } from "@/core/budgets"
import type { categoryList } from "@/core/categories"
import type { Refusal } from "@/core/change-files"
import { type Currency, heldMoney, type Money } from "@/core/currencies"
import {
	type categoryTrend,
	monthlyBudgetTotals,
	type monthReport,
	unbudgetedSpending,
} from "@/core/dashboard"
import type { ComparisonMonth } from "@/core/dashboard-tables"
import type { RecordDetail, StatementDetail } from "@/core/details"
import type { monthlyBudgetList } from "@/core/monthly-budgets"
import type { AccountRow } from "@/core/rows"
import type { LocationPart } from "@/lib/locations"
import { named, sending } from "@/mcp/fields"
import type { Privacy } from "@/mcp/privacy"
import type { View } from "@/mcp/workspace"
import type {
	Account,
	Record as AppRecord,
	Category,
	IncompleteReason,
	MonthlyBudget,
	MonthlyBudgetChoice,
	Statement,
	TreatmentChoice,
} from "@/types"

const money = sending<Money>({ amount: "sent", currency: "sent", native_amount: "sent" })

const accountFields = {
	id: "hidden",
	name: "text",
	opening_balance: "hidden",
	opening_currencies: "hidden",
	closed_at: "hidden",
	origin: "hidden",
	bank: "text",
} as const
const accountRow = sending<AccountRow>(accountFields)
const statementAccount = sending<Account>({ ...accountFields, statements_count: "hidden" })

export const showAccount = (account: AccountRow, privacy: Privacy) => ({
	reference: privacy.reference(account.id),
	...accountRow(account, privacy),
	is_closed: account.closed_at !== null,
})

type HeldCurrency = NonNullable<AccountActivity["currencies"]>[number]
type Flows = AccountActivity["flows_30d"]

const heldCurrency = sending<HeldCurrency>({
	currency: "sent",
	amount: "sent",
	native_amount: "sent",
	statements_count: "sent",
})
const flow = sending<NonNullable<Flows[Currency]>>({ inflow: "sent", outflow: "sent" })
const activity = sending<AccountActivity>({
	balance: "hidden",
	currencies: "hidden",
	last_currency: "hidden",
	statements_count: "sent",
	unallocated_count: "sent",
	pending_count: "sent",
	last_activity: "plain",
	inflow_30d: "sent",
	outflow_30d: "sent",
	flows_30d: (flows: Flows, privacy) =>
		Object.fromEntries(
			Object.entries(flows).map(([currency, moved]) => [currency, flow(moved, privacy)]),
		),
})

/** `base_currency_balance` and `other_currencies` are named as `update_account` takes them. */
export const showAccountActivity = (
	account: AccountRow & AccountActivity,
	base: Currency,
	privacy: Privacy,
) => ({
	...showAccount(account, privacy),
	kind: account.origin === "manual" ? "manual" : "imported",
	total_balance: account.balance,
	base_currency_balance: heldMoney(account, undefined, base).amount,
	other_currencies: (account.currencies ?? []).map(held => heldCurrency(held, privacy)),
	...activity(account, privacy),
})

const categoryName = sending<Category>({
	id: "text",
	name: "text",
	icon: "hidden",
	color: "hidden",
	parent_category_id: "hidden",
	can_delete: "hidden",
	records_count: "hidden",
	analytics_treatment: "hidden",
	default_monthly_budget_id: "hidden",
	default_monthly_budget: "hidden",
})

const monthlyBudgetName = sending<MonthlyBudget>({
	id: "plain",
	name: "text",
	color: "hidden",
	display_order: "hidden",
	archived: "hidden",
	amount: "hidden",
})

const incompleteReason = sending<IncompleteReason>({ label: "sent", reason: "plain" })
const locationPart = sending<LocationPart>({ id: "plain", name: "text", type: "sent" })

/** As `create_record` and `update_record` take them. */
const treatmentInput = (choice: TreatmentChoice) =>
	choice.kind === "explicit" ? choice.value : "category"
const monthlyBudgetInput = (choice: MonthlyBudgetChoice) =>
	choice.kind === "explicit" ? choice.id : choice.kind

const recordFields = {
	id: "plain",
	revision: "sent",
	title: "text",
	datetime: "plain",
	amount: "sent",
	currency: "sent",
	native_amount: "sent",
	category: categoryName,
	monthly_budget: monthlyBudgetName,
	monthly_budget_id: "hidden",
	monthly_budget_choice: monthlyBudgetInput,
	analytics_treatment: "sent",
	treatment_choice: treatmentInput,
	people: "text",
	location: "text",
	location_id: "plain",
	to_location: "text",
	to_location_id: "plain",
	location_parts: "hidden",
	to_location_parts: "hidden",
	subtitle: "hidden",
	description: "text",
	is_incomplete: "sent",
	incomplete_reasons: (reasons: IncompleteReason[], privacy: Privacy) =>
		reasons.map(reason => incompleteReason(reason, privacy)),
	allocated_amount: "sent",
	allocated_native_amount: "sent",
	allocation_count: "sent",
	pending_statement_count: "sent",
} as const

export const showRecord = sending<AppRecord>(recordFields)

const statementFields = {
	id: "plain",
	datetime: "plain",
	index: "hidden",
	description: "text",
	amount: "sent",
	currency: "sent",
	native_amount: "sent",
	allocable_amount: "sent",
	allocable_native_amount: "sent",
	allocation_count: "sent",
	is_pending: "sent",
	is_unallocated: "sent",
	is_duplicate: "sent",
	pending_pair: "plain",
	account: (account: Account, privacy: Privacy) => ({
		reference: privacy.reference(account.id),
		...statementAccount(account, privacy),
	}),
} as const

export const showStatement = sending<Statement>(statementFields)

const recordStatement = sending<RecordDetail["statements"][number]>({
	...statementFields,
	pivot: "hidden",
})

const statementRecord = sending<StatementDetail["records"][number]>({
	...recordFields,
	pivot: "hidden",
})

export const showStatementDetail = sending<StatementDetail>({
	...statementFields,
	records: (records, privacy) =>
		records.map(record => ({
			...statementRecord(record, privacy),
			allocation: money(record.pivot, privacy),
		})),
})

const parts = (list: LocationPart[], privacy: Privacy) =>
	list.map(part => locationPart(part, privacy))

export const showRecordDetail = sending<RecordDetail>({
	...recordFields,
	location_parts: parts,
	to_location_parts: parts,
	statements: (statements, privacy) =>
		statements.map(statement => ({
			...recordStatement(statement, privacy),
			allocation: money(statement.pivot, privacy),
		})),
})

type ListedCategory = ReturnType<typeof categoryList>[number]

const categoryFields = {
	id: "text",
	name: "text",
	icon: "hidden",
	color: "hidden",
	parent_category_id: "hidden",
	analytics_treatment: "sent",
	default_monthly_budget_id: "hidden",
	default_monthly_budget: monthlyBudgetName,
	records_count: "sent",
	children_count: "hidden",
	can_delete: "hidden",
} as const
const subcategory = sending<ListedCategory["children"][number]>(categoryFields)

export const showCategory = sending<ListedCategory>({
	...categoryFields,
	children: (children, privacy) => children.map(child => subcategory(child, privacy)),
})

export const showMonthlyBudget = sending<ReturnType<typeof monthlyBudgetList>[number]>({
	id: "plain",
	name: "text",
	color: "hidden",
	display_order: "hidden",
	archived: "sent",
	amount: "sent",
})

export const showBudget = sending<ReturnType<typeof budgetList>[number]>({
	id: "plain",
	name: "text",
	amount: "sent",
	used_amount: "sent",
	start_date: "plain",
	end_date: "plain",
	automatic: "sent",
})

type Progress = ReturnType<typeof budgetProgress>

const progressAmounts = sending<Omit<Progress, "dayCount" | "elapsedDays" | "remainingDays">>({
	points: "hidden",
	spent: "sent",
	scheduled: "sent",
	pace: "sent",
	projected: "sent",
})

export const showProgress = (
	{ dayCount, elapsedDays, remainingDays, ...amounts }: Progress,
	privacy: Privacy,
) => ({
	days: dayCount,
	elapsed_days: elapsedDays,
	remaining_days: remainingDays,
	...progressAmounts(amounts, privacy),
})

export const showCategorySpending = sending<ReturnType<typeof budgetCategorySpending>[number]>({
	id: "text",
	name: "text",
	icon: "hidden",
	color: "hidden",
	spending: "sent",
	outflow: "hidden",
	refunds: "hidden",
	records: "sent",
})

const centsFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 2, useGrouping: false })

/** To cents, as the Dashboard's money text rounds: an average may end in half a cent. */
const cents = (value: number) => Number(centsFormat.format(value)) + 0
const percent = (value: number) => Number(value.toFixed(1)) + 0

type Report = ReturnType<typeof monthReport>
type Comparison = Report["dashboard"]["comparison"]
type Projection = Report["pace"]["projection"]

const monthTotals = sending<AnalyticsSummary>({
	income: cents,
	spending: cents,
	gross_spending: cents,
	refunds: cents,
	surplus: cents,
	surplus_rate: named("surplus_percent_of_income", percent),
	contributions: cents,
	withdrawals: cents,
	incomplete_income: "hidden",
	incomplete_spending: "hidden",
	incomplete_gross_spending: "hidden",
	incomplete_refunds: "hidden",
	incomplete_count: "hidden",
	unbudgeted_count: "hidden",
	daily: "hidden",
	categories: "hidden",
	monthlyBudgets: "hidden",
})

const amounts = sending<Comparison["income"]>({ average: cents, difference: cents })
const points = sending<Comparison["surplus_rate"]>({ average: percent, difference: percent })
const comparison = sending<Comparison>({
	count: named("months_averaged", "sent"),
	income: amounts,
	spending: amounts,
	surplus: amounts,
	surplus_rate: named("surplus_percent_of_income", points),
})

const comparedMonth = sending<ComparisonMonth>({
	start: named("month", (day: string) => day.slice(0, 7)),
	month: "hidden",
	included: "hidden",
	reason: "hidden",
	items: "hidden",
	summary: "hidden",
})
const leftOut = ({ included, reason }: { included: boolean; reason: string }) => ({
	left_out_because: included ? null : reason,
})
const showComparedMonth = (month: ComparisonMonth, privacy: Privacy) => ({
	...comparedMonth(month, privacy),
	...leftOut(month),
	income: cents(month.summary.income),
	spending: cents(month.summary.spending),
	surplus: cents(month.summary.surplus),
})

const amountForecast = sending<NonNullable<Projection["monthly_budget"]>>({
	id: "hidden",
	name: "hidden",
	amount: "hidden",
	spent: "hidden",
	projected: "hidden",
	usage_pace: "hidden",
	amount_pace: "hidden",
	remaining: named("amount_left_after_scheduled", cents),
	recommended_pace: named("spending_per_day_to_stay_within_amount", cents),
})
const forecast = sending<Projection>({
	available: "hidden",
	daily_spending: named("spending_per_day_so_far", cents),
	remaining_days: named("days_left", "sent"),
	scheduled_spending: cents,
	projected_spending: named("forecast_month_end_spending", cents),
	monthly_budget: "hidden",
})
const showForecast = (projection: Projection, privacy: Privacy) =>
	projection.available
		? {
				...forecast(projection, privacy),
				...(projection.monthly_budget &&
					amountForecast(projection.monthly_budget, privacy)),
			}
		: null

const monthBudget = sending<Report["monthlyBudgets"][number]>({
	id: "plain",
	name: "text",
	color: "hidden",
	display_order: "hidden",
	archived: "sent",
	amount: "sent",
	spending: cents,
	remaining: named("amount_left", cents),
	comparison: named("spending_difference_from_average", cents),
	projection: named("forecast", showForecast),
})
const budgetTotals = sending<ReturnType<typeof monthlyBudgetTotals>>({
	planned: named("amount", cents),
	spending: cents,
	withoutAmount: named("spending_without_an_amount", cents),
	overspend: named("spending_over_amounts", cents),
})

const highestDay = sending<NonNullable<Report["pace"]["highestSpendingDay"]>>({
	date: "plain",
	spending: cents,
})
const spendingPlan = sending<Report["pace"]>({
	forecast: "hidden",
	singleBudget: "hidden",
	series: "hidden",
	paceMonthlyBudget: named("amount", (budget: { amount: number | null }) => budget.amount),
	spending: "sent",
	remaining: named("amount_left", "sent"),
	highestSpendingDay: named("highest_spending_day", highestDay),
	completedMonth: named(
		"spending_per_day",
		(month: { spending_per_day: number }) => month.spending_per_day,
	),
	projection: named("forecast", showForecast),
})

const monthCategory = sending<Report["scopedCategories"][number]>({
	id: "text",
	name: "text",
	icon: "hidden",
	color: "hidden",
	spending: cents,
	outflow: named("gross_spending", cents),
	refunds: cents,
	records: "sent",
	share: named("percent_of_gross_spending", percent),
	comparison: named("spending_difference_from_average", cents),
	monthly_budget_spending: "hidden",
	monthly_budget_outflow: "hidden",
	monthly_budget_refunds: "hidden",
	monthly_budget_records: "hidden",
	baseline_monthly_budget_spending: "hidden",
})

const review = sending<Report["dashboard"]["review"]>({
	incomplete_records: "sent",
	pending_statements: "sent",
	unallocated_statements: "sent",
})

/** A month as the Dashboard shows it: one that has not started has only its plan. */
export function showMonth(report: Report, privacy: Privacy) {
	const { dashboard, compared, monthlyBudgets, scopedCategories } = report
	const { period, summary } = dashboard
	const plan = {
		through: period.through,
		later_dated_records: dashboard.future_records_count,
		monthly_budgets: monthlyBudgets.map(budget =>
			monthBudget(period.is_future ? { ...budget, comparison: null } : budget, privacy),
		),
		monthly_budget_totals: {
			...budgetTotals(monthlyBudgetTotals(monthlyBudgets), privacy),
			unbudgeted_spending: cents(unbudgetedSpending(dashboard.categories)),
		},
	}
	if (period.is_future) return { status: "not_started", ...plan }
	return {
		status: period.is_current ? "under_way" : "over",
		...plan,
		totals: {
			...monthTotals(summary, privacy),
			net_withdrawals: netWithdrawals(summary).net,
		},
		compared_with_average: comparison(dashboard.comparison, privacy),
		earlier_months: compared.map(month => showComparedMonth(month, privacy)).reverse(),
		spending_plan: spendingPlan(report.pace, privacy),
		spending_by_category: scopedCategories.map(category => monthCategory(category, privacy)),
		to_review: {
			...review(dashboard.review, privacy),
			unbudgeted_spending_records: summary.unbudgeted_count,
		},
	}
}

type TrendMonth = ReturnType<typeof categoryTrend>[number]

const trendCategory = sending<TrendMonth["categories"][number]>({
	id: "text",
	name: "text",
	icon: "hidden",
	color: "hidden",
	spending: named("gross_spending", cents),
	records: "sent",
	monthly_budget_spending: "hidden",
	monthly_budget_records: "hidden",
})
const trendMonth = sending<TrendMonth>({
	month: (label: string) =>
		DateTime.fromFormat(label, "MMM yyyy", { zone: "utc" }).toFormat("yyyy-MM"),
	included: "hidden",
	reason: "hidden",
	current: "hidden",
	total: "hidden",
	categories: "hidden",
})

export const showTrendMonth = (month: TrendMonth, privacy: Privacy) => ({
	...trendMonth(month, privacy),
	...leftOut(month),
	gross_spending: month.included ? cents(month.total) : null,
	categories: month.included
		? [...month.categories]
				.sort((a, b) => b.spending - a.spending)
				.map(category => trendCategory(category, privacy))
		: [],
})

const showRefusal = sending<Refusal>({
	id: "plain",
	time: "plain",
	operation: "plain",
	message: "text",
	refused_at: "hidden",
})

const LATEST_REFUSALS = 5

/** How the workspace stands with Drive, which every answer carries. */
export function showSync({ log, syncedAt, waiting, held }: View, privacy: Privacy) {
	return {
		last_synced_at: syncedAt,
		waiting_changes: waiting.length + held.length,
		refused_changes: log.refused
			.slice(-LATEST_REFUSALS)
			.map(refusal => showRefusal(refusal, privacy)),
	}
}

export const showRefusals = ({ log }: View, privacy: Privacy) =>
	log.refused.map(refusal => showRefusal(refusal, privacy))
