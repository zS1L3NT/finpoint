// Owns: finding the Confirmed Statement that is a Pending Statement's bank copy.
// Invariants: same Account and amount paid, dated the same day or up to five days later; the text
// matches under the shared similarity model (D-082), or the bank's text holds every word of the
// Pending one's note; a Statement is in at most one pair, the nearest in time; such a pair belongs
// to Replace Pending and is never a Duplicate Statement. Word rarity always counts every Statement in
// the workspace, which is asked for only when a close pair shares some of its words but not all.

import { toCents } from "@/core/currencies"
import { type DuplicateDismissalRow, pairKey, type StatementRow } from "@/core/rows"
import { descriptionSimilarity, namesActivity, SAME_ACTIVITY, spaced } from "@/core/similarity"

const DAY = 86400000
const DAYS_TO_CONFIRM = 5

const numbersIn = (row: StatementRow) => row.description.match(/\d+/g) ?? []
const dayOf = (row: StatementRow) => Date.parse(row.datetime.slice(0, 10))
const dateOf = (day: number) => new Date(day).toISOString().slice(0, 10)

function moneyKey(row: StatementRow) {
	const money = row.currency ? [row.currency, row.native_amount] : [toCents(row.amount)]
	return JSON.stringify([row.account_id, ...money])
}

const dayKey = (row: StatementRow, days = 0) => `${moneyKey(row)}${dayOf(row) + days * DAY}`

const awaitsCopy = (row: StatementRow) =>
	row.is_pending === 1 && namesActivity(row.description) && !Number.isNaN(dayOf(row))

function closeInTime(statements: StatementRow[]) {
	const pending = statements.filter(awaitsCopy)
	const copies = new Map<string, StatementRow[]>()
	for (const row of pending)
		for (let days = 0; days <= DAYS_TO_CONFIRM; days++) copies.set(dayKey(row, days), [])
	if (copies.size)
		for (const row of statements) if (row.is_pending === 0) copies.get(dayKey(row))?.push(row)
	const time = (row: StatementRow) => Date.parse(row.datetime.replace(" ", "T"))
	return pending
		.flatMap(row =>
			Array.from(
				{ length: DAYS_TO_CONFIRM + 1 },
				(_, days) => copies.get(dayKey(row, days)) ?? [],
			)
				.flat()
				.map(copy => ({ pending: row, copy, gap: Math.abs(time(copy) - time(row)) })),
		)
		.sort(
			(a, b) =>
				a.gap - b.gap ||
				a.pending.id.localeCompare(b.pending.id) ||
				a.copy.id.localeCompare(b.copy.id),
		)
}

/** The Pending Statements among `waiting` that could be in a pair with one of `rows`. */
export function pairable(rows: StatementRow[], waiting: StatementRow[]) {
	const pending = waiting.filter(awaitsCopy)
	const money = new Set(pending.length ? rows.map(moneyKey) : [])
	return pending.filter(row => money.has(moneyKey(row)))
}

/** The days, from the first up to but not including the last, in which copies of `pending` can arrive in each Account. */
export function copySpans(pending: StatementRow[]) {
	const spans = new Map<string, { from: number; until: number }[]>()
	for (const row of [...pending].sort((a, b) => dayOf(a) - dayOf(b))) {
		const from = dayOf(row)
		const until = from + (DAYS_TO_CONFIRM + 1) * DAY
		const account = spans.get(row.account_id) ?? []
		const last = account.at(-1)
		if (last && from <= last.until) last.until = until
		else account.push({ from, until })
		spans.set(row.account_id, account)
	}
	return [...spans].flatMap(([account, list]) =>
		list.map(({ from, until }) => ({ account, from: dateOf(from), until: dateOf(until) })),
	)
}

export const separateKeys = (dismissals: DuplicateDismissalRow[]) =>
	new Set(dismissals.map(p => pairKey(p.statement_id, p.other_statement_id)))

export type PendingPair = { pending_id: string; copy_id: string }

const wordsOf = (statements: StatementRow[]) =>
	descriptionSimilarity(statements.map(s => ({ id: s.id, description: spaced(s.description) })))

/**
 * The pairs among `statements`, under the ids of both their Statements. They hold at least every
 * Pending one and the Confirmed ones close to it; `workspace` is every Statement there is. Without
 * it, the answer is `undefined` when a pair depends on how rare its words are.
 */
export function pairStatements(
	statements: StatementRow[],
	separate: Set<string>,
	workspace: StatementRow[],
): Map<string, PendingPair>
export function pairStatements(
	statements: StatementRow[],
	separate: Set<string>,
): Map<string, PendingPair> | undefined
export function pairStatements(
	statements: StatementRow[],
	separate: Set<string>,
	workspace?: StatementRow[],
) {
	const pairs = new Map<string, PendingPair>()
	const close = closeInTime(statements)
	const { tokensOf } = wordsOf([...new Set(close.flatMap(c => [c.pending, c.copy]))])
	let similarity: ReturnType<typeof wordsOf> | undefined
	for (const { pending, copy } of close) {
		if (pairs.has(pending.id) || pairs.has(copy.id)) continue
		if (separate.has(pairKey(pending.id, copy.id))) continue
		const numbers = new Set(numbersIn(copy))
		if (!numbersIn(pending).every(number => numbers.has(number))) continue
		const words = new Set(tokensOf.get(copy.id))
		const noted = tokensOf.get(pending.id) ?? []
		if (!noted.every(word => words.has(word))) {
			if (!noted.some(word => words.has(word))) continue
			if (!workspace) return undefined
			similarity ??= wordsOf(workspace)
			if (similarity.compare(copy.id, pending.id) < SAME_ACTIVITY) continue
		}
		const pair = { pending_id: pending.id, copy_id: copy.id }
		pairs.set(pending.id, pair).set(copy.id, pair)
	}
	return pairs
}
