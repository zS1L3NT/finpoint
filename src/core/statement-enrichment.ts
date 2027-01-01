// Owns: the enriched Statement shape shared by the Statement list and a Record's attached
// Statements.
// Invariants: a Statement is Unallocated until its Allocations add up to it, so one that is over is too;
// a card number shows as XXXX-XXXX-XXXX-1234 wherever a description is shown or searched (D-009);
// the order is newest first (D-044).

import type { Currency } from "@/core/currencies"
import type { PendingPair } from "@/core/pending-copies"
import type { AccountRow, AllocationRow, StatementRow } from "@/core/rows"
import {
	allocableAmount,
	allocableNativeAmount,
	type StatementTotals,
	tallyStatementAllocations,
} from "@/core/statement-allocations"

const CARD_NUMBER = /\b\d{4}-\d{4}-\d{4}-(\d{4})\b/g

export function maskDescription(description: string): string {
	return description.replace(CARD_NUMBER, "XXXX-XXXX-XXXX-$1")
}

export function unmaskDescription(edited: string, stored: string): string {
	return (stored.match(CARD_NUMBER) ?? []).reduce(
		(text, card) => text.replace(`XXXX-XXXX-XXXX-${card.slice(-4)}`, card),
		edited,
	)
}

/** `allocations` holds at least those of the Statements enriched, `accounts` their Accounts. */
export type StatementContext = {
	accounts: AccountRow[]
	allocations: AllocationRow[]
	/** The ids of Duplicate Statements. */
	duplicates: Set<string>
	pairs: Map<string, PendingPair>
}

function enrichStatement(
	statement: StatementRow,
	totals: StatementTotals,
	duplicates: Set<string>,
	accounts: Map<string, AccountRow>,
	pairs: Map<string, PendingPair>,
	base: Currency,
) {
	const entry = totals.get(statement.id) ?? { sum: 0, count: 0 }
	const allocable = allocableAmount(statement, totals)
	return {
		id: statement.id,
		pending_pair: pairs.get(statement.id)?.pending_id ?? null,
		datetime: statement.datetime,
		index: statement.index,
		description: maskDescription(statement.description),
		amount: statement.amount,
		currency: statement.currency,
		native_amount: statement.native_amount,
		allocable_amount: allocable,
		allocable_native_amount: allocableNativeAmount(statement, totals, base),
		allocation_count: entry.count,
		is_pending: statement.is_pending === 1,
		is_unallocated: allocable !== 0,
		is_duplicate: duplicates.has(statement.id),
		account: accounts.get(statement.account_id) ?? {
			id: statement.account_id,
			name: statement.account_id,
			opening_balance: 0,
			closed_at: null,
			bank: "",
		},
	}
}

export function enrichStatements(
	statements: StatementRow[],
	context: StatementContext,
	base: Currency,
) {
	const accounts = new Map(context.accounts.map(a => [a.id, a]))
	const totals = tallyStatementAllocations(context.allocations, base)
	return statements.map(statement =>
		enrichStatement(statement, totals, context.duplicates, accounts, context.pairs, base),
	)
}

export function compareStatements(
	a: { datetime: string; index: number; amount: number; description: string },
	b: { datetime: string; index: number; amount: number; description: string },
) {
	return (
		b.datetime.localeCompare(a.datetime) ||
		b.index - a.index ||
		a.amount - b.amount ||
		a.description.localeCompare(b.description)
	)
}
