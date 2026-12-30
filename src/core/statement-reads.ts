// Owns: the Statements list: its filters and order.
// Invariants: rows may be whole tables or only those the filters can match, with the same answer;
// search reads the masked text (D-009); `exclude_closed` hides Closed Accounts' Statements unless
// `account_id` names the Account.

import type { Currency } from "@/core/currencies"
import { type DuplicateRows, duplicateIds } from "@/core/duplicates"
import { pairStatements, separateKeys } from "@/core/pending-copies"
import { pickRows, type StatementRow, type Tables } from "@/core/rows"
import {
	compareStatements,
	enrichStatements,
	maskDescription,
	type StatementContext,
} from "@/core/statement-enrichment"
import type { Statement } from "@/types"

export type StatementFilters = {
	query?: string | null
	account_id?: string | null
	ids?: string[]
	exclude_ids?: string[]
	start_date?: string | null
	end_date?: string | null
	min_amount?: number
	max_amount?: number
	is_pending?: boolean
	is_unallocated?: boolean
	exclude_closed?: boolean
}

export type StatementReadRows = DuplicateRows & Pick<Tables, "allocations">

/** What enriching any Statement needs, from whole tables. */
export const statementContext = (rows: StatementReadRows): StatementContext => ({
	accounts: rows.accounts,
	allocations: rows.allocations,
	duplicates: duplicateIds(rows),
	pairs: pairStatements(
		rows.statements,
		separateKeys(rows.duplicate_dismissals),
		rows.statements,
	),
})

/** The Statements that pass every filter their own row answers; `ids` also sets their order. */
export function matchStatements(statements: StatementRow[], filters: StatementFilters) {
	const { ids, exclude_ids = [] } = filters
	let rows = filterStatementValues(ids?.length ? pickRows(statements, ids) : statements, filters)
	if (filters.account_id) rows = rows.filter(s => s.account_id === filters.account_id)
	if (exclude_ids.length) {
		const excluded = new Set(exclude_ids)
		rows = rows.filter(s => !excluded.has(s.id))
	}
	if (filters.is_pending !== undefined)
		rows = rows.filter(s => s.is_pending === Number(filters.is_pending))
	return rows
}

/** Matched Statements, once enriched, through the filters left and in the list's order. */
export function listMatchedStatements<T extends Statement>(
	matched: T[],
	filters: StatementFilters,
): T[] {
	return filterEnriched(matched, filters).sort(compareStatements)
}

/** The Statements list from whole tables. */
export const statementList = (rows: StatementReadRows, filters: StatementFilters, base: Currency) =>
	listMatchedStatements(
		enrichStatements(matchStatements(rows.statements, filters), statementContext(rows), base),
		filters,
	)

/** Filters an ordered, enriched snapshot without reading persistence or changing its order. */
export function filterStatements(
	statements: Statement[],
	filters: Omit<StatementFilters, "ids" | "exclude_ids"> = {},
): Statement[] {
	let rows = filterStatementValues(statements, filters)
	if (filters.account_id) rows = rows.filter(s => s.account.id === filters.account_id)
	if (filters.is_pending !== undefined)
		rows = rows.filter(s => s.is_pending === filters.is_pending)
	return filterEnriched(rows, filters)
}

function filterEnriched<T extends Pick<Statement, "is_unallocated" | "account">>(
	rows: T[],
	{ is_unallocated, exclude_closed, account_id }: StatementFilters,
): T[] {
	return rows.filter(
		s =>
			(is_unallocated === undefined || s.is_unallocated === is_unallocated) &&
			!(exclude_closed && !account_id && s.account.closed_at),
	)
}

function filterStatementValues<T extends Pick<Statement, "description" | "datetime" | "amount">>(
	rows: T[],
	filters: StatementFilters,
): T[] {
	const q = (filters.query ?? "").trim().toLowerCase()
	if (q) rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	const { start_date, end_date } = filters
	if (start_date) rows = rows.filter(s => s.datetime.slice(0, 10) >= start_date)
	if (end_date) rows = rows.filter(s => s.datetime.slice(0, 10) <= end_date)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) rows = rows.filter(s => s.amount >= min_amount)
	if (max_amount !== undefined) rows = rows.filter(s => s.amount <= max_amount)
	return rows
}
