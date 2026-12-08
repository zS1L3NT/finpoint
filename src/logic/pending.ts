// Pending Record rule, shared by every read model so lists, filters and
// dashboard totals agree on what "pending" means.

import { type AllocationRow, db } from "@/data/db"
import { formatCurrency, pluralize } from "@/lib/utils"
import { round2 } from "@/logic/shared"

export type PendingBadgeItem = {
	label: "Mismatch" | "Pending"
	reason: string
}

export type AllocationTally = {
	/** Sum of allocated amounts. */
	sum: number
	/** Number of allocated statements. */
	count: number
	/** How many of those statements are Pending Statements. */
	pending: number
}

/** Ids of Pending Statements (handwritten placeholders not yet in a bank feed). */
export async function pendingStatementIds(): Promise<Set<string>> {
	return new Set((await db.statements.where("is_pending").equals(1).primaryKeys()) as string[])
}

export function tallyAllocations(
	allocations: AllocationRow[],
	pendingStatements: Set<string>,
): Map<string, AllocationTally> {
	const map = new Map<string, AllocationTally>()
	for (const allocation of allocations) {
		const entry = map.get(allocation.record_id) ?? { sum: 0, count: 0, pending: 0 }
		entry.sum = round2(entry.sum + allocation.amount)
		entry.count++
		if (pendingStatements.has(allocation.statement_id)) entry.pending++
		map.set(allocation.record_id, entry)
	}
	return map
}

/**
 * A Record is pending until imported statements fully explain it: no
 * allocations, allocations that do not tally, or any allocated Pending
 * Statement (its real bank row has not arrived yet).
 */
export function isPendingRecord(amount: number, tally: AllocationTally | undefined): boolean {
	if (!tally || tally.count === 0) return true
	return tally.sum !== amount || tally.pending > 0
}

/**
 * Specific reasons a Record is not Complete: `Mismatch` when its allocations do
 * not tally with the Record amount, and `Pending` (stacked alongside it when
 * both apply) if any allocated Statement is still a Pending Statement.
 */
export function pendingBadges(record: {
	amount: number
	allocated_amount: number
	is_pending: boolean
	allocation_count?: number
	pending_statement_count?: number
}): PendingBadgeItem[] {
	if (!record.is_pending) return []

	const badges: PendingBadgeItem[] = []
	const allocated = round2(record.allocated_amount)
	const amount = round2(record.amount)
	const pendingStatements = record.pending_statement_count ?? 0
	const hasNoAllocations =
		record.allocation_count !== undefined
			? record.allocation_count === 0
			: allocated === 0 && pendingStatements === 0

	if (hasNoAllocations) {
		badges.push({ label: "Mismatch", reason: "No statements allocated yet" })
	} else if (allocated !== amount) {
		badges.push({
			label: "Mismatch",
			reason: `${formatCurrency(allocated)} of ${formatCurrency(amount)} allocated`,
		})
	}

	if (pendingStatements > 0) {
		badges.push({
			label: "Pending",
			reason:
				pendingStatements === 1
					? "Awaiting confirmation of a Pending Statement"
					: `Awaiting confirmation of ${pluralize(pendingStatements, "Pending Statement")}`,
		})
	}

	if (badges.length === 0) {
		badges.push({ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" })
	}

	return badges
}
