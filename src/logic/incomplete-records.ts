// Owns: which Statements are Pending, and core's Incomplete Record rule in the current base currency.

import * as core from "@/core/incomplete-records"
import { db } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"

export {
	type AllocationTally,
	isIncompleteRecord,
	tallyAllocations,
} from "@/core/incomplete-records"

export async function pendingStatementIds(): Promise<Set<string>> {
	return new Set((await db.statements.where("is_pending").equals(1).primaryKeys()) as string[])
}

export const incompleteBadges = (record: Parameters<typeof core.incompleteBadges>[0]) =>
	core.incompleteBadges(record, baseCurrency())
