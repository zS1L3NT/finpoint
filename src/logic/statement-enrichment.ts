// Owns: the enriched Statement shape shared by the Statement list and a Record's attached
// Statements.
// Invariants: a Statement is Unallocated until its Allocations add up to it, so one that is over is too;
// a card number shows as XXXX-XXXX-XXXX-1234 wherever a description is shown or searched (D-009);
// the order is newest first (D-044).

import * as core from "@/core/statement-allocations"
import { allocableAmount, type StatementTotals } from "@/core/statement-allocations"
import { type AccountRow, type AllocationRow, db, type StatementRow } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"
import { type PendingPair, pendingPairs } from "@/logic/pending-copies"

export { hasAllocable, isOverAllocated, type StatementTotals } from "@/core/statement-allocations"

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

export const tallyStatementAllocations = (allocations: AllocationRow[]) =>
	core.tallyStatementAllocations(allocations, baseCurrency())

const allocableNativeAmount = (statement: StatementRow, totals: StatementTotals) =>
	core.allocableNativeAmount(statement, totals, baseCurrency())

export function enrichStatement(
	statement: StatementRow,
	totals: StatementTotals,
	duplicates: Set<string>,
	accounts: Map<string, AccountRow>,
	pairs: Map<string, PendingPair>,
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
		allocable_native_amount: allocableNativeAmount(statement, totals),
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

/**
 * Enriches Statements from the database. `duplicateIds` is `duplicateStatementIds`, passed in
 * because duplicates.ts imports this module. Keep the read order (Accounts, Allocations, then
 * duplicates): with duplicates read first, a live list stopped refreshing when an Allocation
 * was created.
 */
export async function enrichStatements(
	statements: StatementRow[],
	duplicateIds: (accounts: AccountRow[]) => Promise<Set<string>>,
	pairsOf: (statements: StatementRow[]) => Promise<Map<string, PendingPair>> = pendingPairs,
) {
	const rows = await db.accounts.toArray()
	const accounts = new Map(rows.map(a => [a.id, a]))
	const totals = tallyStatementAllocations(await db.allocations.toArray())
	const duplicates = await duplicateIds(rows)
	const pairs = await pairsOf(statements)
	return statements.map(statement =>
		enrichStatement(statement, totals, duplicates, accounts, pairs),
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
