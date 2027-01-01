// Owns: the operations a change made outside the app may name, each with the core write it runs and what
// that write was based on.
// Invariants: an operation is one row here, and its name never changes meaning, since a waiting change
// holds it; `basis` answers with everything the write depends on that has no revision of its own, so a
// change is refused when its basis differs now; deleting what is already gone is no refusal.

import {
	type AccountInput,
	accountUpdate,
	entersBalance,
	type ManualAccountInput,
	manualAccountCreate,
} from "@/core/accounts"
import type { FinpointExport } from "@/core/backup"
import {
	type BudgetInput,
	budgetAttach,
	budgetCreate,
	budgetDelete,
	budgetDetach,
	budgetUpdate,
} from "@/core/budgets"
import {
	type CategoryInput,
	categoryCreate,
	categoryDelete,
	categoryUpdate,
	recordCounts,
} from "@/core/categories"
import type { Write, WriteContext } from "@/core/changes"
import { type Currency, type Money, roundCurrency } from "@/core/currencies"
import {
	type MonthlyBudgetInput,
	monthlyBudgetAmountSource,
	monthlyBudgetSave,
} from "@/core/monthly-budgets"
import {
	checkRevision,
	type MatchingDraft,
	type RecordDraft,
	recordCreate,
	recordCreateMatching,
	recordDelete,
	recordUpdate,
} from "@/core/records"
import type { StatementRow, Tables } from "@/core/rows"
import {
	type ManualRecordDraft,
	manualRecordCreate,
	type StatementInput,
	statementCreate,
	statementDelete,
	statementUpdate,
} from "@/core/statements"

export type Workspace = Tables & Pick<FinpointExport, "settings">

export type OperationInputs = {
	"record.create": { draft: RecordDraft }
	"record.create_matching": { details: MatchingDraft; statement_ids: string[] }
	"record.create_manual": { account_id: string; draft: ManualRecordDraft }
	"record.update": { id: string; draft: RecordDraft; revision: number }
	"record.delete": { id: string; revision: number }
	"statement.create": { statement: StatementInput }
	"statement.update": { id: string; statement: StatementInput }
	"statement.delete": { id: string }
	"account.create": { account: ManualAccountInput }
	"account.update": { id: string; account: AccountInput }
	"budget.create": { budget: BudgetInput }
	"budget.update": { id: string; budget: BudgetInput }
	"budget.delete": { id: string }
	"budget.attach": { id: string; record_ids: string[] }
	"budget.detach": { id: string; record_ids: string[] }
	"monthly_budget.save": { monthly_budget: MonthlyBudgetInput }
	"category.create": { category: CategoryInput }
	"category.update": { id: string; category: CategoryInput }
	"category.delete": { id: string }
}

export type OperationName = keyof OperationInputs

type Operation<Input> = {
	run: (rows: Workspace, input: Input, context: WriteContext) => Write
	basis?: (rows: Workspace, input: Input) => unknown
	/** Whether what it removes is already gone. */
	gone?: (rows: Workspace, input: Input) => boolean
}

const has = (rows: { id: string }[], id: string) => rows.some(row => row.id === id)
const byId = <T extends { id: string }>(rows: T[], id: string) =>
	rows.find(row => row.id === id) ?? null

/** Statements with every Allocation they have, which decide what is left of them to allocate. */
function allocated({ statements, allocations }: Workspace, statementIds: string[]) {
	const ids = new Set(statementIds)
	return {
		statements: statements.filter(s => ids.has(s.id)),
		allocations: allocations.filter(a => ids.has(a.statement_id)),
	}
}

const draftStatements = (rows: Workspace, { draft }: { draft: RecordDraft }) =>
	allocated(
		rows,
		draft.statements.map(s => s.id),
	)

/** What the Statements of an Account add up to in each currency, which an entered balance is worked back over. */
function moved(statements: StatementRow[], base: Currency) {
	const totals = new Map<Currency, Required<Money>>()
	for (const { amount, currency = base, native_amount = 0 } of statements) {
		const total = totals.get(currency)
		totals.set(currency, {
			currency,
			amount: roundCurrency((total?.amount ?? 0) + amount, base, base),
			native_amount: roundCurrency(
				(total?.native_amount ?? 0) + native_amount,
				currency,
				base,
			),
		})
	}
	return [...totals.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1))
}

function budgetLinks({ budget_records }: Workspace, id: string, recordIds: string[]) {
	const ids = new Set(texts(recordIds))
	return budget_records.filter(link => link.budget_id === id && ids.has(link.record_id))
}

const texts = (values: string[]) => {
	if (!Array.isArray(values) || values.some(value => typeof value !== "string"))
		throw new TypeError("Expected a list of ids.")
	return values
}

const OPERATIONS: { [Name in OperationName]: Operation<OperationInputs[Name]> } = {
	"record.create": {
		run: (rows, { draft }, context) => recordCreate(rows, draft, context),
		basis: draftStatements,
	},
	"record.create_matching": {
		run: (rows, { details, statement_ids }, context) =>
			recordCreateMatching(rows, details, texts(statement_ids), context),
		basis: (rows, { statement_ids }) => allocated(rows, statement_ids),
	},
	"record.create_manual": {
		run: (rows, { account_id, draft }, context) =>
			manualRecordCreate(rows, account_id, draft, context),
	},
	"record.update": {
		run: (rows, { id, draft, revision }, context) =>
			recordUpdate(rows, id, draft, revision, context),
		basis: (rows, { id, draft }) => ({
			...draftStatements(rows, { draft }),
			own: rows.allocations.filter(a => a.record_id === id),
		}),
	},
	"record.delete": {
		run: (rows, { id, revision }) => {
			checkRevision(byId(rows.records, id) ?? undefined, revision)
			return recordDelete(rows, id)
		},
		gone: (rows, { id }) => !has(rows.records, id),
	},
	"statement.create": {
		run: (rows, { statement }, context) => statementCreate(rows, statement, context),
	},
	"statement.update": {
		run: (rows, { id, statement }, context) => statementUpdate(rows, id, statement, context),
		basis: (rows, { id }) => byId(rows.statements, id),
	},
	"statement.delete": {
		run: (rows, { id }) => statementDelete(rows, id),
		basis: (rows, { id }) => allocated(rows, [id]),
		gone: (rows, { id }) => !has(rows.statements, id),
	},
	"account.create": {
		run: (_rows, { account }, context) => manualAccountCreate(account, context),
	},
	"account.update": {
		run: (rows, { id, account }, context) => accountUpdate(rows, id, account, context),
		basis: (rows, { id, account }) => ({
			account: byId(rows.accounts, id),
			...(entersBalance(account) && {
				moved: moved(
					rows.statements.filter(s => s.account_id === id),
					rows.settings.base_currency,
				),
			}),
		}),
	},
	"budget.create": {
		run: (rows, { budget }, context) => budgetCreate(rows, budget, context),
	},
	"budget.update": {
		run: (rows, { id, budget }, context) => budgetUpdate(rows, id, budget, context),
		basis: (rows, { id }) => byId(rows.budgets, id),
	},
	"budget.delete": {
		run: (rows, { id }) => budgetDelete(rows, id),
		basis: (rows, { id }) => byId(rows.budgets, id),
		gone: (rows, { id }) => !has(rows.budgets, id),
	},
	"budget.attach": {
		run: (rows, { id, record_ids }) => budgetAttach(rows, id, texts(record_ids)),
		basis: (rows, { id, record_ids }) => budgetLinks(rows, id, record_ids),
	},
	"budget.detach": {
		run: (_rows, { id, record_ids }) => budgetDetach(id, texts(record_ids)),
		basis: (rows, { id, record_ids }) => budgetLinks(rows, id, record_ids),
		gone: (rows, { id, record_ids }) => !budgetLinks(rows, id, record_ids).length,
	},
	"monthly_budget.save": {
		run: (rows, { monthly_budget }, context) =>
			monthlyBudgetSave(rows, monthly_budget, context),
		basis: (rows, { monthly_budget: { id, month } }) => {
			if (!id) return null
			const { override, ownDefault } = monthlyBudgetAmountSource(rows, id, month)
			return { monthly_budget: byId(rows.monthly_budgets, id), override, ownDefault }
		},
	},
	"category.create": {
		run: (rows, { category }, context) => categoryCreate(rows, category, context),
	},
	"category.update": {
		run: (rows, { id, category }, context) => categoryUpdate(rows, id, category, context),
		basis: (rows, { id }) => byId(rows.categories, id),
	},
	"category.delete": {
		run: (rows, { id }) => categoryDelete(rows, recordCounts(rows.records), id),
		basis: (rows, { id }) => byId(rows.categories, id),
		gone: (rows, { id }) => !has(rows.categories, id),
	},
}

export const OPERATION_NAMES = Object.keys(OPERATIONS) as OperationName[]

/** The operation of this name for an input nothing has checked, or null when this version has none. */
export const operationOf = (name: string) =>
	Object.hasOwn(OPERATIONS, name)
		? (OPERATIONS[name as OperationName] as Operation<unknown>)
		: null
