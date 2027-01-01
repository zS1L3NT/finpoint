// Owns: what an assistant is sent of each kind of row, and of how the workspace stands with Drive.
// Invariants: an Account shows its name, bank and reference, never its id.

import type { categoryList } from "@/core/categories"
import type { Refusal } from "@/core/change-files"
import type { Money } from "@/core/currencies"
import type { RecordDetail } from "@/core/details"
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

const categoryName = sending<Category>({
	id: "plain",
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
	id: "plain",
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
