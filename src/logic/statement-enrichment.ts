// Owns: the enriched Statement shape shared by the Statement list and a Record's attached
// Statements.
// Entry points: enrichStatement, enrichStatements, tallyStatementAllocations, hasAllocable,
// compareStatements, maskDescription, unmaskDescription.
// Invariants: imports neither records.ts, statements.ts nor duplicates.ts, so all can use it; a
// Statement with an amount left is Unallocated, whether none or part is allocated; a card number
// shows as XXXX-XXXX-XXXX-1234 wherever a description is shown or searched (D-009); the order is
// newest first (D-044).

import { type AccountRow, type AllocationRow, db, type StatementRow } from "@/data/db"
import { round2 } from "@/lib/utils"

const CARD_NUMBER = /\b\d{4}-\d{4}-\d{4}-(\d{4})\b/

export function maskDescription(description: string): string {
	return description.replace(CARD_NUMBER, "XXXX-XXXX-XXXX-$1")
}

/** A description edited from its masked form gets the stored card number back. */
export function unmaskDescription(edited: string, stored: string): string {
	const card = stored.match(CARD_NUMBER)
	return card ? edited.replace(`XXXX-XXXX-XXXX-${card[1]}`, card[0]) : edited
}

export type StatementTotals = Map<string, { sum: number; count: number }>

export function tallyStatementAllocations(allocations: AllocationRow[]): StatementTotals {
	const totals: StatementTotals = new Map()
	for (const allocation of allocations) {
		const entry = totals.get(allocation.statement_id) ?? { sum: 0, count: 0 }
		entry.sum = round2(entry.sum + allocation.amount)
		entry.count++
		totals.set(allocation.statement_id, entry)
	}
	return totals
}

/** Whether a Statement still has an amount left to allocate: the Allocator's rule. */
export function hasAllocable(statement: StatementRow, totals: StatementTotals) {
	return round2(statement.amount - (totals.get(statement.id)?.sum ?? 0)) !== 0
}

export function enrichStatement(
	statement: StatementRow,
	totals: StatementTotals,
	duplicates: Set<string>,
	accounts: Map<string, AccountRow>,
) {
	const entry = totals.get(statement.id) ?? { sum: 0, count: 0 }
	const allocable = round2(statement.amount - entry.sum)
	return {
		id: statement.id,
		datetime: statement.datetime,
		index: statement.index,
		description: maskDescription(statement.description),
		amount: statement.amount,
		allocable_amount: allocable,
		allocation_count: entry.count,
		is_pending: statement.is_pending === 1,
		// CONTEXT.md: Unallocated means an amount is left to allocate, whether none or only part is.
		is_unallocated: allocable !== 0,
		is_duplicate: duplicates.has(statement.id),
		account: accounts.get(statement.account_id) ?? {
			id: statement.account_id,
			name: statement.account_id,
			balance: 0,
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
	duplicateIds: () => Promise<Set<string>>,
) {
	const accounts = new Map((await db.accounts.toArray()).map(a => [a.id, a]))
	const totals = tallyStatementAllocations(await db.allocations.toArray())
	const duplicates = await duplicateIds()
	return statements.map(statement => enrichStatement(statement, totals, duplicates, accounts))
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
