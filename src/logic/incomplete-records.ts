// Owns: the Incomplete Record rule, shared by every read model so lists, filters and Dashboard
// totals agree on what incomplete means.
// Invariants: Mismatch when allocations do not tally, Pending when an allocated Statement is a
// Pending Statement, both stacking (D-046); $0.00 allocated to a $0.00 Record is complete, and a
// Record with no Allocations is not (D-047).

import { type AllocationRow, db } from "@/data/db"
import type { Money } from "@/lib/currencies"
import { pluralize, round2 } from "@/lib/utils"
import { comparedMoney } from "@/logic/record-currency"
import type { IncompleteReason } from "@/types"

export type AllocationTally = {
	sum: number
	/** In the Record's own currency; absent when that is the base one. */
	native?: number
	count: number
	pending: number
}

export async function pendingStatementIds(): Promise<Set<string>> {
	return new Set((await db.statements.where("is_pending").equals(1).primaryKeys()) as string[])
}

export function tallyAllocations(
	allocations: AllocationRow[],
	pendingStatements: Set<string>,
): Map<string, AllocationTally> {
	const map = new Map<string, AllocationTally>()
	for (const allocation of allocations) {
		const entry: AllocationTally = map.get(allocation.record_id) ?? {
			sum: 0,
			count: 0,
			pending: 0,
		}
		entry.sum = round2(entry.sum + allocation.amount)
		if (allocation.native_amount !== undefined)
			entry.native = round2((entry.native ?? 0) + allocation.native_amount)
		entry.count++
		if (pendingStatements.has(allocation.statement_id)) entry.pending++
		map.set(allocation.record_id, entry)
	}
	return map
}

export function isIncompleteRecord(amount: number, tally: AllocationTally | undefined): boolean {
	if (!tally || tally.count === 0) return true
	return tally.sum !== amount || tally.pending > 0
}

export function incompleteBadges(
	record: Money & {
		allocated_amount: number
		allocated_native_amount?: number
		is_incomplete: boolean
		allocation_count?: number
		pending_statement_count?: number
	},
): IncompleteReason[] {
	if (!record.is_incomplete) return []

	const badges: IncompleteReason[] = []
	const allocated = round2(record.allocated_amount)
	const amount = round2(record.amount)
	const pendingStatements = record.pending_statement_count ?? 0
	const hasNoAllocations =
		record.allocation_count !== undefined
			? record.allocation_count === 0
			: allocated === 0 && pendingStatements === 0

	if (hasNoAllocations) {
		badges.push({ label: "Mismatch", reason: "No Statements allocated yet" })
	} else if (allocated !== amount) {
		const { currency, native_amount, allocated_native_amount = 0 } = record
		const [done, total] = comparedMoney(
			currency
				? { amount: allocated, currency, native_amount: allocated_native_amount }
				: { amount: allocated },
			{ amount, currency, native_amount },
		)
		badges.push({ label: "Mismatch", reason: `${done} of ${total} allocated` })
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
