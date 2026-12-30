// Owns: reading what core needs to enrich Statements, and core's Allocation totals in the current base
// currency.

import * as core from "@/core/statement-allocations"
import * as enrichment from "@/core/statement-enrichment"
import { type AccountRow, type AllocationRow, db, type StatementRow } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"
import { type PendingPair, pendingPairs } from "@/logic/pending-copies"

export { hasAllocable, isOverAllocated, type StatementTotals } from "@/core/statement-allocations"
export { compareStatements, maskDescription, unmaskDescription } from "@/core/statement-enrichment"

export const tallyStatementAllocations = (allocations: AllocationRow[]) =>
	core.tallyStatementAllocations(allocations, baseCurrency())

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
	const accounts = await db.accounts.toArray()
	const allocations = await db.allocations.toArray()
	const duplicates = await duplicateIds(accounts)
	const pairs = await pairsOf(statements)
	return enrichment.enrichStatements(
		statements,
		{ accounts, allocations, duplicates, pairs },
		baseCurrency(),
	)
}
