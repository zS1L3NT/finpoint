// Owns: what a Statement's Allocations add up to and what it has left to allocate.
// Invariants: a Statement may be over: its Allocations then add up to more than it, or run the other
// way (D-106).

import {
	addForeign,
	type Currency,
	type ForeignMoney,
	nativeShare,
	roundCurrency,
} from "@/core/currencies"
import type { AllocationRow, StatementRow } from "@/core/rows"
import { round2 } from "@/lib/utils"

export type StatementTotals = Map<string, { sum: number; count: number; foreign?: ForeignMoney[] }>

export function tallyStatementAllocations(
	allocations: AllocationRow[],
	base: Currency,
): StatementTotals {
	const totals: StatementTotals = new Map()
	for (const allocation of allocations) {
		const entry: { sum: number; count: number; foreign?: ForeignMoney[] } = totals.get(
			allocation.statement_id,
		) ?? { sum: 0, count: 0 }
		entry.sum = round2(entry.sum + allocation.amount)
		entry.count++
		if (allocation.currency) entry.foreign = addForeign(entry.foreign ?? [], allocation, base)
		totals.set(allocation.statement_id, entry)
	}
	return totals
}

export function allocableAmount(statement: StatementRow, totals: StatementTotals) {
	return round2(statement.amount - (totals.get(statement.id)?.sum ?? 0))
}

/** What is left in the Statement's own currency; base Allocations count at the Statement's rate. */
export function allocableNativeAmount(
	statement: StatementRow,
	totals: StatementTotals,
	base: Currency,
) {
	const { currency, native_amount } = statement
	if (!currency || native_amount === undefined) return undefined
	const { sum = 0, foreign = [] } = totals.get(statement.id) ?? {}
	const same = foreign.find(money => money.currency === currency)
	return roundCurrency(
		native_amount -
			(same?.native_amount ?? 0) -
			nativeShare(statement, round2(sum - (same?.amount ?? 0)), base),
		currency,
		base,
	)
}

/** Whether what is `left` of a Statement has passed zero: its Allocations add up to more than it. */
export function isOverAllocated(amount: number, left: number) {
	return amount === 0 ? left !== 0 : amount * left < 0
}

export function hasAllocable(statement: StatementRow, totals: StatementTotals) {
	return allocableAmount(statement, totals) !== 0
}
