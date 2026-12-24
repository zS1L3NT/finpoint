// Owns: the enriched Statement shape shared by the Statement list and a Record's attached
// Statements.
// Invariants: a Statement with an amount left is Unallocated, whether none or part is allocated, and
// the part a transfer covers is never left; a
// card number shows as XXXX-XXXX-XXXX-1234 wherever a description is shown or searched (D-009);
// the order is newest first (D-044).

import { type AccountRow, type AllocationRow, db, type StatementRow } from "@/data/db"
import { round2 } from "@/lib/utils"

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

/** The part of a Statement that Records explain: all of it, or what its transfer does not cover. */
export function ownAmount({
	amount,
	transfer_amount = 0,
}: Pick<StatementRow, "amount" | "transfer_amount">) {
	return round2(amount - transfer_amount)
}

export function allocableAmount(statement: StatementRow, totals: StatementTotals) {
	return round2(ownAmount(statement) - (totals.get(statement.id)?.sum ?? 0))
}

export function hasAllocable(statement: StatementRow, totals: StatementTotals) {
	return allocableAmount(statement, totals) !== 0
}

export function enrichStatement(
	statement: StatementRow,
	totals: StatementTotals,
	duplicates: Set<string>,
	accounts: Map<string, AccountRow>,
) {
	const entry = totals.get(statement.id) ?? { sum: 0, count: 0 }
	const allocable = allocableAmount(statement, totals)
	return {
		id: statement.id,
		datetime: statement.datetime,
		index: statement.index,
		description: maskDescription(statement.description),
		amount: statement.amount,
		currency: statement.currency,
		native_amount: statement.native_amount,
		allocable_amount: allocable,
		allocation_count: entry.count,
		is_pending: statement.is_pending === 1,
		is_unallocated: allocable !== 0,
		is_duplicate: duplicates.has(statement.id),
		transfer_id: statement.transfer_id,
		transfer_amount: statement.transfer_amount,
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
) {
	const rows = await db.accounts.toArray()
	const accounts = new Map(rows.map(a => [a.id, a]))
	const totals = tallyStatementAllocations(await db.allocations.toArray())
	const duplicates = await duplicateIds(rows)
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
