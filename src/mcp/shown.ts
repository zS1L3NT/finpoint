// Owns: what an assistant is sent of each kind of row, and of how the workspace stands with Drive.
// Invariants: an Account shows its name, bank and reference, never its id; a Category's id is made from its
// name, so it is masked like one.

import type { AccountActivity } from "@/core/accounts"
import type { budgetCategorySpending, budgetList, budgetProgress } from "@/core/budgets"
import type { categoryList } from "@/core/categories"
import type { Refusal } from "@/core/change-files"
import { type Currency, heldMoney, type Money } from "@/core/currencies"
import type { RecordDetail, StatementDetail } from "@/core/details"
import type { monthlyBudgetList } from "@/core/monthly-budgets"
import type { AccountRow } from "@/core/rows"
import type { LocationPart } from "@/lib/locations"
import { sending } from "@/mcp/fields"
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
