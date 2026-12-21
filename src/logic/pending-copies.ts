// Owns: finding the Confirmed Statement that is a Pending Statement's bank copy.
// Invariants: same Account and amount paid, dated the same day or up to five days later; the text
// matches under the shared similarity model (D-082), or the bank's text holds every word of the
// Pending one's note; a Statement is in at most one pair, the nearest in time; such a pair belongs
// to Replace Pending and is never a Duplicate Statement.

import { db, type StatementRow } from "@/data/db"
import { pairKey, toCents } from "@/logic/shared"
import { descriptionSimilarity, namesActivity, SAME_ACTIVITY, spaced } from "@/logic/similarity"

const DAYS_TO_CONFIRM = 5

const numbersIn = (row: StatementRow) => row.description.match(/\d+/g) ?? []

function moneyKey(row: StatementRow) {
	const money = row.currency ? [row.currency, row.native_amount] : [toCents(row.amount)]
	return JSON.stringify([row.account_id, ...money])
}

function datedToConfirm(copy: StatementRow, pending: StatementRow) {
	const [arrived = 0, entered = 0] = [copy, pending].map(row =>
		Date.parse(row.datetime.slice(0, 10)),
	)
	const days = (arrived - entered) / 86400000
	return days >= 0 && days <= DAYS_TO_CONFIRM
}

function closeInTime(statements: StatementRow[]) {
	const pending = statements.filter(s => s.is_pending === 1 && namesActivity(s.description))
	const byMoney = new Map(pending.map(row => [moneyKey(row), [] as StatementRow[]]))
	if (byMoney.size)
		for (const row of statements)
			if (row.is_pending === 0) byMoney.get(moneyKey(row))?.push(row)
	const time = (row: StatementRow) => Date.parse(row.datetime.replace(" ", "T"))
	return pending
		.flatMap(row =>
			(byMoney.get(moneyKey(row)) ?? [])
				.filter(copy => datedToConfirm(copy, row))
				.map(copy => ({ pending: row, copy, gap: Math.abs(time(copy) - time(row)) })),
		)
		.sort(
			(a, b) =>
				a.gap - b.gap ||
				a.pending.id.localeCompare(b.pending.id) ||
				a.copy.id.localeCompare(b.copy.id),
		)
}

export async function separatePairs() {
	return new Set(
		(await db.duplicate_dismissals.toArray()).map(p =>
			pairKey(p.statement_id, p.other_statement_id),
		),
	)
}

export type PendingPair = { pending_id: string; copy_id: string }

/** Every pair, under the ids of both its Statements. */
export async function pendingPairs() {
	return pairStatements(await db.statements.toArray(), await separatePairs())
}

/** `pendingPairs` over all the Statements and separate pairs a caller has read. */
export function pairStatements(statements: StatementRow[], separate: Set<string>) {
	const pairs = new Map<string, PendingPair>()
	const close = closeInTime(statements)
	if (!close.length) return pairs

	const { compare, tokensOf } = descriptionSimilarity(
		statements.map(s => ({ id: s.id, description: spaced(s.description) })),
	)
	for (const { pending, copy } of close) {
		if (pairs.has(pending.id) || pairs.has(copy.id)) continue
		if (separate.has(pairKey(pending.id, copy.id))) continue
		const numbers = new Set(numbersIn(copy))
		if (!numbersIn(pending).every(number => numbers.has(number))) continue
		const words = new Set(tokensOf.get(copy.id))
		if (
			compare(copy.id, pending.id) < SAME_ACTIVITY &&
			!tokensOf.get(pending.id)?.every(word => words.has(word))
		)
			continue
		const pair = { pending_id: pending.id, copy_id: copy.id }
		pairs.set(pending.id, pair).set(copy.id, pair)
	}
	return pairs
}
