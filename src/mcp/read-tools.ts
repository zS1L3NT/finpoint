// Owns: the tools that only read, and how one row is shown, by them and by the tools that change it.
// Invariants: every figure and filter is core's own; a filter core gains fails the type check until its
// search offers it; a search answers with the count and sum of all it matched, whatever part it lists.

import { z } from "zod"
import { accountDetail, accountList } from "@/core/accounts"
import {
	type BudgetFilters,
	budgetCategorySpending,
	budgetDetail,
	budgetList,
	budgetProgress,
} from "@/core/budgets"
import { categoryList, recordCounts } from "@/core/categories"
import { WAITING_LIMITS } from "@/core/change-files"
import { roundCurrency } from "@/core/currencies"
import {
	BREAKDOWN_MONTHS,
	categoryTrend,
	dashboardView,
	isDashboardYear,
	monthReport,
} from "@/core/dashboard"
import { COMPARISON_MONTHS } from "@/core/dashboard-tables"
import { recordDetail, statementDetail } from "@/core/details"
import { locationDefaults } from "@/core/locations"
import { monthlyBudgetAmountSource, monthlyBudgetList, monthOf } from "@/core/monthly-budgets"
import { type RecordFilters, recordList } from "@/core/record-reads"
import { type StatementFilters, statementList } from "@/core/statement-reads"
import { isReadOnly } from "@/core/statements"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { LocationIndex } from "@/lib/locations"
import { ToolError } from "@/mcp/failures"
import { type Privacy, privacyOf } from "@/mcp/privacy"
import {
	showAccount,
	showAccountActivity,
	showBudget,
	showCategory,
	showCategorySpending,
	showMonth,
	showMonthlyBudget,
	showProgress,
	showRecord,
	showRecordDetail,
	showRefusals,
	showStatement,
	showStatementDetail,
	showTrendMonth,
} from "@/mcp/shown"
import {
	type Call,
	categoryId,
	dayInput,
	defineTool,
	idInput,
	missing,
	moneyInput,
	monthInput,
} from "@/mcp/tool"
import type { View } from "@/mcp/workspace"

const READ_ONLY = { readOnlyHint: true, openWorldHint: false }

const pageInput = {
	limit: z.int().min(1).max(100).default(25).describe("How many rows to list."),
	offset: z.int().min(0).default(0).describe("How many rows to skip, for the next page."),
}

const rangeInput = {
	start_date: dayInput.optional().describe("From this day, yyyy-MM-dd."),
	end_date: dayInput.optional().describe("To this day, yyyy-MM-dd."),
	min_amount: moneyInput
		.optional()
		.describe("At least this, in the base currency. Money out is negative: -50 is above -100."),
	max_amount: moneyInput.optional().describe("At most this, in the base currency."),
}

const recordFilters = {
	query: z
		.string()
		.max(200)
		.optional()
		.describe("Text in the title, People, Location or description."),
	location: idInput
		.optional()
		.describe("A Location's id or its text. Finds Records there or anywhere inside it."),
	exclude_budget_id: idInput.optional().describe("Leaves out Records attached to this Budget."),
	...rangeInput,
	is_allocated: z
		.boolean()
		.optional()
		.describe("true: complete Records. false: Incomplete Records."),
	status: z
		.enum(["mismatch", "pending"])
		.optional()
		.describe(
			"mismatch: its Allocations do not add up to it. pending: it has a Pending Statement.",
		),
	category_ids: z
		.array(idInput)
		.max(100)
		.optional()
		.describe("In any of these Categories or their Subcategories."),
	monthly_budget_id: idInput.optional().describe("In this Monthly Budget."),
	show_unbudgeted: z
		.boolean()
		.optional()
		.describe("true: only spending without a Monthly Budget."),
	effective_income: z.boolean().optional().describe("true: only what counts as income."),
	effective_spending: z
		.boolean()
		.optional()
		.describe("true: only what counts as spending, refunds included."),
	effective_contributions: z
		.boolean()
		.optional()
		.describe("true: only money put into savings or investments."),
	effective_withdrawals: z
		.boolean()
		.optional()
		.describe("true: only money taken out of savings or investments."),
	treatment: z
		.enum(TREATMENT_VALUES)
		.optional()
		.describe("With this Treatment, their own or their Category's."),
} satisfies Record<keyof RecordFilters, z.ZodType>

const statementFilters = {
	query: z.string().max(200).optional().describe("Text in the description."),
	ids: z.array(idInput).max(100).optional().describe("Only these Statements."),
	exclude_ids: z.array(idInput).max(100).optional().describe("Leaves these Statements out."),
	...rangeInput,
	is_pending: z
		.boolean()
		.optional()
		.describe("true: Pending Statements, which the bank has not confirmed."),
	is_unallocated: z
		.boolean()
		.optional()
		.describe("true: Statements that still have something to allocate, or have too much."),
	exclude_closed: z.boolean().optional().describe("true: leaves out Closed Accounts."),
} satisfies Record<Exclude<keyof StatementFilters, "account_id">, z.ZodType>

type Paging = { limit: number; offset: number }

function page<Row>(matches: Row[], { limit, offset }: Paging, show: (row: Row) => object) {
	const end = offset + limit
	return {
		total: matches.length,
		next_offset: end < matches.length ? end : null,
		rows: matches.slice(offset, end).map(show),
	}
}

const summedPage = <Row extends { amount: number }>(
	matches: Row[],
	paging: Paging,
	{ base }: View,
	show: (row: Row) => object,
) => ({
	...page(matches, paging, show),
	sum_amount: matches.reduce((sum, row) => roundCurrency(sum + row.amount, base, base), 0),
	sum_currency: base,
})

function locationId({ rows }: View, location: string) {
	if (rows.locations.some(row => row.id === location)) return location
	const found = new LocationIndex(rows.locations, locationDefaults(rows.settings)).place(location)
	if (typeof found === "string") throw new ToolError(`location: ${found}`)
	if (!found.id) throw new ToolError("location: No Location has this id or text.")
	return found.id
}

/** One Record as `get_record` shows it, from the workspace or from what a change leaves of it. */
export function recordAnswer({ view, privacy }: Call, id: string, rows = view.rows) {
	if (!rows.records.some(record => record.id === id)) throw missing("Record")
	return showRecordDetail(recordDetail(rows, id, view.base), privacy)
}

/** One Statement as `get_statement` shows it. */
export function statementAnswer({ view, privacy }: Call, id: string, rows = view.rows) {
	const statement = rows.statements.find(statement => statement.id === id)
	if (!statement) throw missing("Statement")
	return {
		...showStatementDetail(statementDetail(rows, id, view.base), privacy),
		is_read_only: isReadOnly(rows, statement),
	}
}

/** One Account as `list_accounts` shows it. */
export const accountAnswer = ({ view }: Call, id: string, rows = view.rows) =>
	showAccountActivity(
		accountDetail(rows, id, view.today, view.base),
		view.base,
		privacyOf(rows.accounts),
	)

/** One Budget as `list_budgets` shows it. */
export function budgetAnswer({ view, privacy }: Call, id: string, rows = view.rows) {
	const budget = budgetList(rows).find(budget => budget.id === id)
	if (!budget) throw missing("Budget")
	return showBudget(budget, privacy)
}

const categoriesOf = (rows: View["rows"]) => categoryList(rows, recordCounts(rows.records))

export const categoriesAnswer = (rows: View["rows"], privacy: Privacy) =>
	categoriesOf(rows).map(category => showCategory(category, privacy))

/** What `save_monthly_budget` calls the rule a month's amount follows. */
export function amountRule(rows: View["rows"], id: string, month: string) {
	const { override, ownDefault } = monthlyBudgetAmountSource(rows, id, month)
	return override ? "override_one_month" : ownDefault ? "override_default" : "default"
}

/** Every Monthly Budget with its amount for the month `day` is in. */
export const monthlyBudgetsAnswer = (
	{ view, privacy }: Call,
	day = view.today,
	rows = view.rows,
) => ({
	month: day.slice(0, 7),
	currency: view.base,
	monthly_budgets: monthlyBudgetList(rows, day).map(row => ({
		...showMonthlyBudget(row, privacy),
		amount_rule: amountRule(rows, row.id, monthOf(day)),
	})),
})

const workspaceInfo = defineTool({
	name: "workspace_info",
	title: "Workspace overview",
	description:
		"Start here. The base currency every total is in, the user's date and time zone, their Accounts with the reference other tools take, how much there is, and every change waiting for Finpoint or refused by it.",
	input: z.strictObject({}),
	annotations: READ_ONLY,
	run(_input, { view, privacy }) {
		const { rows, waiting, held } = view
		const days = rows.records.map(record => record.datetime.slice(0, 10)).sort()
		const { default_location_country: country, default_location_city: city } = rows.settings
		return {
			base_currency: view.base,
			today: view.today,
			time_zone: view.timeZone,
			records: rows.records.length,
			first_record_date: days[0] ?? null,
			last_record_date: days.at(-1) ?? null,
			statements: rows.statements.length,
			accounts: rows.accounts.map(account => showAccount(account, privacy)),
			home: {
				city: city && privacy.text(city),
				country: country && privacy.text(country),
			},
			waiting_change_ids: waiting,
			held_change_ids: held,
			all_refused_changes: showRefusals(view, privacy),
			most_waiting_changes: WAITING_LIMITS.files,
		}
	},
})

const searchRecords = defineTool({
	name: "search_records",
	title: "Search Records",
	description:
		"Lists Records, newest first, with the count and sum of all that match. A Record is the user's own entry for an expense, income or transfer. Amounts are in the base currency, negative for money out; native_amount is the amount in the Record's own currency.",
	input: z.strictObject({ ...recordFilters, ...pageInput }),
	annotations: READ_ONLY,
	run({ limit, offset, location, category_ids, ...filters }, call) {
		const { view, privacy } = call
		const matches = recordList(
			view.rows,
			{
				...filters,
				location: location && locationId(view, location),
				category_ids: category_ids?.map(id => categoryId(call, id)),
			},
			view.base,
		)
		return summedPage(matches, { limit, offset }, view, record => showRecord(record, privacy))
	},
})

const getRecord = defineTool({
	name: "get_record",
	title: "Read a Record",
	description:
		"One Record with the Statements allocated to it. Read it before editing or deleting: both take its revision.",
	input: z.strictObject({ id: idInput.describe("From search_records.") }),
	annotations: READ_ONLY,
	run: ({ id }, call) => ({ record: recordAnswer(call, id) }),
})

const searchStatements = defineTool({
	name: "search_statements",
	title: "Search Statements",
	description:
		"Lists Statements, newest first, with the count and sum of all that match. A Statement is a line of bank or cash activity, which is allocated to Records. allocable_amount is what is left to allocate; use is_unallocated to find those with something left.",
	input: z.strictObject({
		...statementFilters,
		account: idInput
			.optional()
			.describe("An Account's reference, from workspace_info or another Statement."),
		...pageInput,
	}),
	annotations: READ_ONLY,
	run({ limit, offset, account, ...filters }, { view, privacy }) {
		const matches = statementList(
			view.rows,
			{ ...filters, account_id: account && privacy.accountId(account) },
			view.base,
		)
		return summedPage(matches, { limit, offset }, view, row => showStatement(row, privacy))
	},
})

const getStatement = defineTool({
	name: "get_statement",
	title: "Read a Statement",
	description:
		"One Statement with the Records it is allocated to. is_read_only is true for a confirmed Statement from the bank, which can only be allocated.",
	input: z.strictObject({ id: idInput.describe("From search_statements.") }),
	annotations: READ_ONLY,
	run: ({ id }, call) => ({ statement: statementAnswer(call, id) }),
})

const listAccounts = defineTool({
	name: "list_accounts",
	title: "List Accounts",
	description:
		"Every Account, or one, with its balances and last 30 days. total_balance is the base value of everything it holds. base_currency_balance is only the part held in the base currency, and other_currencies the rest: these two are what update_account sets.",
	input: z.strictObject({
		account: idInput.optional().describe("One Account's reference. Every Account without it."),
	}),
	annotations: READ_ONLY,
	run({ account }, call) {
		const { rows, today, base } = call.view
		return {
			base_currency: base,
			accounts: account
				? [accountAnswer(call, call.privacy.accountId(account))]
				: accountList(rows, null, today, base).map(row =>
						showAccountActivity(row, base, call.privacy),
					),
		}
	},
})

const listBudgets = defineTool({
	name: "list_budgets",
	title: "List Budgets",
	description:
		"Budgets, latest start first. A Budget plans spending for its own dates, such as a trip; Monthly Budgets are separate. used_amount is what its Records spent.",
	input: z.strictObject({
		...({
			query: z.string().max(200).optional().describe("Text in the name, or an amount."),
		} satisfies Record<keyof BudgetFilters, z.ZodType>),
		...pageInput,
	}),
	annotations: READ_ONLY,
	run: ({ limit, offset, ...filters }, { view, privacy }) => ({
		currency: view.base,
		...page(budgetList(view.rows, filters), { limit, offset }, row => showBudget(row, privacy)),
	}),
})

const getBudget = defineTool({
	name: "get_budget",
	title: "Read a Budget",
	description:
		"One Budget with its progress, spending by Category and Records. pace is spending a day so far, scheduled is what its later Records will spend, and projected is the total at that pace.",
	input: z.strictObject({ id: idInput.describe("From list_budgets."), ...pageInput }),
	annotations: READ_ONLY,
	run({ id, ...paging }, call) {
		const { view, privacy } = call
		const budget = budgetAnswer(call, id)
		const { records, start_date, end_date } = budgetDetail(view.rows, id, view.base)
		return {
			currency: view.base,
			budget,
			progress: showProgress(
				budgetProgress(records, start_date, end_date, view.today),
				privacy,
			),
			spending_by_category: budgetCategorySpending(records, categoriesOf(view.rows)).map(
				category => showCategorySpending(category, privacy),
			),
			records: summedPage(records, paging, view, record => showRecord(record, privacy)),
		}
	},
})

const listCategories = defineTool({
	name: "list_categories",
	title: "List Categories",
	description:
		"Every Category with its Subcategories. A Category supplies a Record's usual Treatment and Monthly Budget.",
	input: z.strictObject({}),
	annotations: READ_ONLY,
	run: (_input, { view, privacy }) => ({
		categories: categoriesAnswer(view.rows, privacy),
	}),
})

const listMonthlyBudgets = defineTool({
	name: "list_monthly_budgets",
	title: "List Monthly Budgets",
	description:
		"Every Monthly Budget with its Monthly Budget amount for one month, this month unless another is named. A null amount means the month has none; zero is a real amount. amount_rule is where the amount comes from, as save_monthly_budget sets it.",
	input: z.strictObject({
		month: monthInput.optional().describe("yyyy-MM. This month when left out."),
	}),
	annotations: READ_ONLY,
	run: ({ month }, call) => monthlyBudgetsAnswer(call, month && `${month}-01`),
})

const dashboardInput = {
	month: monthInput.optional().describe("yyyy-MM. This month when left out."),
	monthly_budget_id: idInput
		.optional()
		.describe("From list_monthly_budgets. All spending when left out."),
}

/** What a Dashboard month is asked for by, checked. */
function dashboardMonth(
	{ view }: Call,
	{ month, monthly_budget_id: scope }: { month?: string; monthly_budget_id?: string },
) {
	const day = month ? `${month}-01` : view.today
	if (!isDashboardYear(Number(day.slice(0, 4))))
		throw new ToolError("month: Choose a month from 2000 to 2100.")
	if (scope !== undefined && !view.rows.monthly_budgets.some(row => row.id === scope))
		throw missing("Monthly Budget")
	return { month: monthOf(day), scope }
}

const MONTH_NOTES = {
	treatments:
		"spending is after refunds and gross_spending before them. Records with the Treatment neutral are in no total; savings and investments are only in contributions and withdrawals, not in income, spending or surplus.",
	notStarted:
		"This month has not started, so nothing is spent or compared yet: the amounts are its plan.",
	over: "This month is over. It and the months in its averages count in full.",
	allSpending:
		"spending_plan sets all spending, with or without a Monthly Budget, against every Monthly Budget amount added up.",
	oneBudget:
		"spending_plan and spending_by_category are for the chosen Monthly Budget only; everything else is for all spending.",
	leftOut: "A month with left_out_because is in no average.",
}

const underWay = (through: string) =>
	`This month is under way: it counts Records up to ${through}, and its averages count the same days of earlier months. Later-dated Records count only in to_review and, as scheduled_spending, in forecast. A forecast adds them and spending_per_day_so_far for each day left to what is spent.`

const getMonth = defineTool({
	name: "get_month",
	title: "Read a month",
	description: `How one month is going, as the Dashboard shows it: income, spending and surplus against the average of the ${COMPARISON_MONTHS} months before, contributions and withdrawals, spending by Category, each Monthly Budget's use and month-end forecast, and what needs review. how_to_read says what this month's figures include. For a Budget with its own dates, use get_budget.`,
	input: z.strictObject({
		...dashboardInput,
		monthly_budget_id: dashboardInput.monthly_budget_id.describe(
			"From list_monthly_budgets. Narrows spending_plan and spending_by_category to it; the rest stays for all spending.",
		),
	}),
	annotations: READ_ONLY,
	run(input, call) {
		const { view, privacy } = call
		const { month, scope } = dashboardMonth(call, input)
		const report = monthReport(view.rows, { month, scope }, view.today, view.base)
		const { period } = report.dashboard
		return {
			month: month.slice(0, 7),
			currency: view.base,
			...showMonth(report, privacy),
			how_to_read: period.is_future
				? [MONTH_NOTES.notStarted]
				: [
						period.through ? underWay(period.through) : MONTH_NOTES.over,
						MONTH_NOTES.treatments,
						scope ? MONTH_NOTES.oneBudget : MONTH_NOTES.allSpending,
						...(report.compared.every(month => month.included)
							? []
							: [MONTH_NOTES.leftOut]),
					],
		}
	},
})

const getCategoryTrend = defineTool({
	name: "get_category_trend",
	title: "Read the Category trend",
	description: `Spending by Category in a month and the ${BREAKDOWN_MONTHS} before it, oldest first, with no refund taken off. Earlier months count in full; a month under way counts up to today, so it is not comparable day for day: get_month compares like with like. A month with left_out_because has no figures.`,
	input: z.strictObject(dashboardInput),
	annotations: READ_ONLY,
	run(input, call) {
		const { view, privacy } = call
		const { month, scope } = dashboardMonth(call, input)
		if (month > view.today)
			throw new ToolError("month: This month has not started, so it has no trend yet.")
		const { dashboard, scopedBudgetIds } = dashboardView(
			view.rows,
			{ month, scope },
			view.today,
			view.base,
		)
		return {
			currency: view.base,
			through: dashboard.period.through,
			months: categoryTrend(dashboard.comparison_history, scopedBudgetIds).map(month =>
				showTrendMonth(month, privacy),
			),
		}
	},
})

export const READ_TOOLS = [
	workspaceInfo,
	searchRecords,
	getRecord,
	searchStatements,
	getStatement,
	listAccounts,
	listBudgets,
	getBudget,
	listCategories,
	listMonthlyBudgets,
	getMonth,
	getCategoryTrend,
]
