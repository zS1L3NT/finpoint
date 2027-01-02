// Owns: the Incomplete Record rule, shared by every read model so lists, filters and Dashboard
// totals agree on what incomplete means.
// Invariants: Mismatch when Allocations and Expected Payments do not tally, Pending when an allocated
// Statement is a Pending Statement, Expected while an Expected Payment is left, all stacking;
// Expected alone is not incomplete (D-046); $0.00 allocated to a $0.00 Record is complete, and a
// Record with neither Allocations nor Expected Payments is not (D-047); base values decide a Mismatch,
// but a Record with no base value yet also has to tally in its own currency.

import { type AllocationRow, db, type RecordRow } from "@/data/db"
import { type ForeignCurrency, formatMoney, type Money } from "@/lib/currencies"
import { pluralize, round2 } from "@/lib/utils"
import { comparedMoney, positiveMoney, sumMoney } from "@/logic/record-currency"
import type { ExpectedPayment, IncompleteReason } from "@/types"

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

const tallies = ({ amount, native_amount }: Money, explained: Money) =>
	explained.amount === amount &&
	(!!amount || !native_amount || explained.native_amount === native_amount)

export function isIncompleteRecord(
	{ expected_payments = [], ...record }: Money & Pick<RecordRow, "expected_payments">,
	tally: AllocationTally = { sum: 0, count: 0, pending: 0 },
): boolean {
	if (tally.count === 0 && !expected_payments.length) return true
	return (
		!tallies(
			record,
			sumMoney(
				[{ amount: tally.sum, native_amount: tally.native }, ...expected_payments],
				record.currency,
			),
		) || tally.pending > 0
	)
}

function expectedReason(payments: ExpectedPayment[], currency?: ForeignCurrency) {
	const side = (verb: string, preposition: string, some: ExpectedPayment[]) => {
		const people = [...new Set(some.map(({ person }) => person))].join(", ")
		const total = formatMoney(positiveMoney(sumMoney(some, currency)))
		return some.length ? [`${verb} ${total} ${preposition} ${people}`] : []
	}
	return [
		...side(
			"Expecting",
			"from",
			payments.filter(({ amount }) => amount > 0),
		),
		...side(
			"Owing",
			"to",
			payments.filter(({ amount }) => amount < 0),
		),
	].join(" · ")
}

export function incompleteBadges(
	record: Money & {
		allocated_amount: number
		allocated_native_amount?: number
		expected_payments?: ExpectedPayment[]
		is_incomplete: boolean
		allocation_count?: number
		pending_statement_count?: number
	},
): IncompleteReason[] {
	const expected = record.expected_payments ?? []
	if (!record.is_incomplete && !expected.length) return []

	const badges: IncompleteReason[] = []
	const { currency, native_amount, allocated_amount, allocated_native_amount } = record
	const explained = sumMoney(
		[{ amount: allocated_amount, native_amount: allocated_native_amount }, ...expected],
		currency,
	)
	const amount = round2(record.amount)
	const pendingStatements = record.pending_statement_count ?? 0
	const hasNoAllocations =
		record.allocation_count !== undefined
			? record.allocation_count === 0
			: round2(allocated_amount) === 0 && pendingStatements === 0

	if (hasNoAllocations && !expected.length) {
		badges.push({ label: "Mismatch", reason: "No Statements allocated yet" })
	} else if (!tallies({ amount, native_amount }, explained)) {
		const [done, total] = comparedMoney(explained, { amount, currency, native_amount })
		badges.push({
			label: "Mismatch",
			reason: `${done} of ${total} allocated${expected.length ? " or expected" : ""}`,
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

	if (badges.length === 0 && record.is_incomplete) {
		badges.push({ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" })
	}

	if (expected.length)
		badges.push({ label: "Expected", reason: expectedReason(expected, currency) })

	return badges
}
