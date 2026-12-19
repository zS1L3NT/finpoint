// Owns: the rules for replacing a Pending Statement with an imported one, and card-number masking.
// Entry points: replacementReason, ensureCanReplace, replacementComparison, maskDescription,
// unmaskDescription.
// Invariants: same Account, an imported Statement with no Allocations, the same direction, and room
// for the pending Allocations; a card number shows as XXXX-XXXX-XXXX-1234 everywhere (D-009).

import { toCents } from "@/logic/shared"

type ReplacementStatement = {
	id: string
	account_id: string
	amount: number
	datetime: string
	is_pending: boolean
}

type ReplacementAllocation = { amount: number }

export function replacementReason(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	statementAllocations: ReplacementAllocation[] = [],
): string | null {
	if (statement.is_pending) return "Choose an imported Statement as the replacement."
	if (!pendingStatement.is_pending) return "Choose a Pending Statement to replace."
	if (statement.account_id !== pendingStatement.account_id) {
		return "The imported and Pending Statements must belong to the same Account."
	}
	if (statementAllocations.length > 0) {
		return "The imported Statement must be fully unallocated."
	}
	if (pendingAllocations.length === 0) return null

	const amount = toCents(statement.amount)
	const allocations = pendingAllocations.map(a => toCents(a.amount))
	const wrongSign = amount > 0 ? allocations.some(a => a <= 0) : allocations.some(a => a >= 0)
	if (wrongSign) {
		return "The pending Allocations and imported Statement must have the same direction."
	}

	const allocated = allocations.reduce((sum, a) => sum + a, 0)
	if ((amount > 0 && allocated > amount) || (amount < 0 && allocated < amount)) {
		return "The imported Statement does not have enough capacity for the pending Allocations."
	}
	return null
}

export function ensureCanReplace(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	statementAllocations: ReplacementAllocation[] = [],
): void {
	const reason = replacementReason(
		statement,
		pendingStatement,
		pendingAllocations,
		statementAllocations,
	)
	if (reason) throw new Error(reason)
}

function dayDifference(a: string, b: string): number {
	const startOfDay = (value: string) => {
		const date = value.split(" ")[0] ?? ""
		const [y = 0, m = 1, d = 1] = date.split("-").map(Number)
		return Date.UTC(y, m - 1, d)
	}
	return Math.round((startOfDay(a) - startOfDay(b)) / 86400000)
}

export function replacementComparison(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	allocations: ReplacementAllocation[],
) {
	const statementAmount = toCents(statement.amount)
	const pendingAmount = toCents(pendingStatement.amount)
	const allocated = allocations.reduce((sum, a) => sum + toCents(a.amount), 0)
	return {
		amount_difference: Math.abs(statementAmount - pendingAmount) / 100,
		day_difference: dayDifference(statement.datetime, pendingStatement.datetime),
		is_exact_amount: statementAmount === pendingAmount,
		allocated_amount: allocated / 100,
		remaining_allocable_amount: (statementAmount - allocated) / 100,
	}
}

const CARD_NUMBER = /\b\d{4}-\d{4}-\d{4}-(\d{4})\b/

export function maskDescription(description: string): string {
	return description.replace(CARD_NUMBER, "XXXX-XXXX-XXXX-$1")
}

/** A description edited from its masked form gets the stored card number back. */
export function unmaskDescription(edited: string, stored: string): string {
	const card = stored.match(CARD_NUMBER)
	return card ? edited.replace(`XXXX-XXXX-XXXX-${card[1]}`, card[0]) : edited
}
