// Owns: the tools that only read: the workspace, Records, Statements, Categories and Monthly Budgets.
// Invariants: every figure and filter is core's own; a filter core gains fails the type check until its
// search offers it; a search answers with the count and sum of all it matched, whatever part it lists.

import { z } from "zod"
import { categoryList, recordCounts } from "@/core/categories"
import { WAITING_LIMITS } from "@/core/change-files"
import { roundCurrency } from "@/core/currencies"
import { recordDetail } from "@/core/details"
import { locationDefaults } from "@/core/locations"
import { monthlyBudgetList } from "@/core/monthly-budgets"
import { type RecordFilters, recordList } from "@/core/record-reads"
import { type StatementFilters, statementList } from "@/core/statement-reads"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { LocationIndex } from "@/lib/locations"
import { ToolError } from "@/mcp/failures"
import {
	showAccount,
	showCategory,
	showMonthlyBudget,
	showRecord,
	showRecordDetail,
	showRefusals,
	showStatement,
} from "@/mcp/shown"
import { type Call, dayInput, defineTool, idInput, moneyInput } from "@/mcp/tool"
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

function page<Row extends { amount: number }>(
	matches: Row[],
	{ limit, offset }: { limit: number; offset: number },
	{ base }: View,
	show: (row: Row) => object,
) {
	const end = offset + limit
	return {
		total: matches.length,
		sum_amount: matches.reduce((sum, row) => roundCurrency(sum + row.amount, base, base), 0),
		sum_currency: base,
		next_offset: end < matches.length ? end : null,
		rows: matches.slice(offset, end).map(show),
	}
}

function locationId({ rows }: View, location: string) {
	if (rows.locations.some(row => row.id === location)) return location
	const found = new LocationIndex(rows.locations, locationDefaults(rows.settings)).place(location)
	if (typeof found === "string") throw new ToolError(`location: ${found}`)
	if (!found.id) throw new ToolError("location: No Location has this id or text.")
	return found.id
}

/** One Record as `get_record` shows it, from the workspace or from what a change leaves of it. */
export function recordAnswer({ view, privacy }: Call, id: string, rows = view.rows) {
	if (!rows.records.some(record => record.id === id))
		throw new ToolError("No Record has this id. It may have been deleted.")
	return showRecordDetail(recordDetail(rows, id, view.base), privacy)
}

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
	run({ limit, offset, location, ...filters }, { view, privacy }) {
		const matches = recordList(
			view.rows,
			{ ...filters, location: location && locationId(view, location) },
			view.base,
		)
		return page(matches, { limit, offset }, view, record => showRecord(record, privacy))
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
		return page(matches, { limit, offset }, view, row => showStatement(row, privacy))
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
		categories: categoryList(view.rows, recordCounts(view.rows.records)).map(category =>
			showCategory(category, privacy),
		),
	}),
})

const listMonthlyBudgets = defineTool({
	name: "list_monthly_budgets",
	title: "List Monthly Budgets",
	description:
		"Every Monthly Budget with its Monthly Budget amount for one month, this month unless another is named. A null amount means the month has none; zero is a real amount.",
	input: z.strictObject({
		month: z
			.string()
			.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use yyyy-MM.")
			.optional()
			.describe("yyyy-MM. This month when left out."),
	}),
	annotations: READ_ONLY,
	run({ month = "" }, { view, privacy }) {
		const day = month ? `${month}-01` : view.today
		return {
			month: day.slice(0, 7),
			currency: view.base,
			monthly_budgets: monthlyBudgetList(view.rows, day).map(row =>
				showMonthlyBudget(row, privacy),
			),
		}
	},
})

export const READ_TOOLS = [
	workspaceInfo,
	searchRecords,
	getRecord,
	searchStatements,
	listCategories,
	listMonthlyBudgets,
]
