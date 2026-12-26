// Owns: finding Duplicate Statements, marking a Separate pair, and Fix Duplicates.
// Invariants: only imported Accounts have duplicates; two Confirmed Statements pair up on one Account,
// day and amount; a Pending Statement pairs with at most one Confirmed Statement, the nearest in time
// that could be its bank copy; their text must match under the shared similarity model (D-082), or
// the bank's text must hold every word of a Pending Statement's note; text shown is masked (D-009);
// a Confirmed Statement is always the one kept, and its own Allocations win.

import { type AccountRow, db, type StatementRow } from "@/data/db"
import { toCents } from "@/logic/shared"
import { descriptionSimilarity, SAME_ACTIVITY } from "@/logic/similarity"
import { maskDescription } from "@/logic/statement-enrichment"
import { Validator } from "@/logic/validate"

const GENERIC = new Set(
	"fast payment othr debit purchase via to paynow uen mobile qx qxvia nets qr xx s".split(" "),
)

// Some exports drop the space in "(QX via PayNow"; split it so both spellings share their words.
function spaced(description: string) {
	return description.replace(/\(\s*qxvia(?=\s+paynow[-\s]+(?:mobile|uen)\b)/gi, "(qx via")
}

function descriptionAnchors(description: string) {
	return `${(description.match(/\d+/g) ?? []).join("|")}::${[
		...(description
			.toLowerCase()
			.replace(/\bs(?=\d{1,2}[/.-])/g, "s ")
			.match(/\b(?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d)[a-z0-9]+\b/g) ?? []),
		...(description.match(/\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/g) ?? []),
	]
		.sort()
		.join("|")}`
}

type Similarity = ReturnType<typeof descriptionSimilarity>

function namesActivity({ description }: StatementRow) {
	return (
		spaced(description)
			.toLowerCase()
			.match(/[a-z]+/g) ?? []
	).some(word => !GENERIC.has(word))
}

function strongMatch(a: StatementRow, b: StatementRow, similarity: Similarity) {
	return (
		descriptionAnchors(a.description) === descriptionAnchors(b.description) &&
		[a, b].every(namesActivity) &&
		similarity.compare(a.id, b.id) >= SAME_ACTIVITY
	)
}

function describesPending(confirmed: StatementRow, pending: StatementRow, similarity: Similarity) {
	const numbers = new Set(confirmed.description.match(/\d+/g))
	const words = new Set(similarity.tokensOf.get(confirmed.id))
	return (
		namesActivity(pending) &&
		(pending.description.match(/\d+/g) ?? []).every(number => numbers.has(number)) &&
		(similarity.compare(confirmed.id, pending.id) >= SAME_ACTIVITY ||
			(similarity.tokensOf.get(pending.id) ?? []).every(word => words.has(word)))
	)
}

const DAYS_TO_CONFIRM = 5

const dayOf = (row: StatementRow) => row.datetime.slice(0, 10)

function datedToConfirm(confirmed: StatementRow, pending: StatementRow) {
	const days = (Date.parse(dayOf(confirmed)) - Date.parse(dayOf(pending))) / 86400000
	return days >= 0 && days <= DAYS_TO_CONFIRM
}

function moneyKey(row: StatementRow) {
	const money = row.currency ? [row.currency, row.native_amount] : [toCents(row.amount)]
	return JSON.stringify([row.account_id, ...money])
}

function eligible(a: StatementRow, b: StatementRow) {
	if (a.id === b.id || moneyKey(a) !== moneyKey(b)) return false
	if (a.is_pending === b.is_pending) return a.is_pending === 0 && dayOf(a) === dayOf(b)
	return a.is_pending ? datedToConfirm(b, a) : datedToConfirm(a, b)
}

function groupBy(rows: StatementRow[], key: (row: StatementRow) => string) {
	const groups = new Map<string, StatementRow[]>()
	for (const row of rows) {
		const group = groups.get(key(row)) ?? []
		group.push(row)
		groups.set(key(row), group)
	}
	return groups
}

function pairIds(a: string, b: string): [string, string] {
	return a < b ? [a, b] : [b, a]
}

export function pairKey(a: string, b: string) {
	return JSON.stringify(pairIds(a, b))
}

export type DuplicateStatement = StatementRow

const masked = (statement: StatementRow): StatementRow => ({
	...statement,
	description: maskDescription(statement.description),
})

export type DuplicateGroup = {
	id: string
	statements: StatementRow[]
	pairs: [string, string][]
	allocationCounts: Record<string, number>
}

export async function duplicateGroups(ignoreDescriptions = false): Promise<DuplicateGroup[]> {
	return findGroups(await db.accounts.toArray(), ignoreDescriptions)
}

function sameDayPairs(
	rows: StatementRow[],
	matches: (a: StatementRow, b: StatementRow) => boolean,
) {
	return [...groupBy(rows, row => `${dayOf(row)}${moneyKey(row)}`).values()].flatMap(bucket =>
		bucket.flatMap((a, i) =>
			bucket
				.slice(i + 1)
				.filter(b => matches(a, b))
				.map(b => pairIds(a.id, b.id)),
		),
	)
}

function confirmedCopies(
	pending: StatementRow[],
	confirmed: StatementRow[],
	matches: (copy: StatementRow, pending: StatementRow) => boolean,
) {
	if (!pending.length) return []
	const byMoney = groupBy(confirmed, moneyKey)
	const time = (row: StatementRow) => Date.parse(row.datetime.replace(" ", "T"))
	const paired = new Set<string>()
	return pending
		.flatMap(row =>
			(byMoney.get(moneyKey(row)) ?? [])
				.filter(copy => datedToConfirm(copy, row) && matches(copy, row))
				.map(copy => ({ row, copy, gap: Math.abs(time(copy) - time(row)) })),
		)
		.sort((a, b) => a.gap - b.gap)
		.flatMap(({ row, copy }) => {
			if (paired.has(row.id) || paired.has(copy.id)) return []
			paired.add(row.id).add(copy.id)
			return [pairIds(row.id, copy.id)]
		})
}

async function findGroups(
	accounts: AccountRow[],
	ignoreDescriptions: boolean,
): Promise<DuplicateGroup[]> {
	const manual = new Set(accounts.filter(a => a.origin === "manual").map(a => a.id))
	const statements = (await db.statements.toArray()).filter(s => !manual.has(s.account_id))
	const similarity = descriptionSimilarity(
		statements.map(s => ({ id: s.id, description: spaced(s.description) })),
	)
	const dismissed = new Set(
		(await db.duplicate_dismissals.toArray()).map(p =>
			pairKey(p.statement_id, p.other_statement_id),
		),
	)
	const rows = statements.sort((a, b) => a.is_pending - b.is_pending || a.id.localeCompare(b.id))
	const confirmed = rows.filter(s => s.is_pending === 0)
	const pairs = ignoreDescriptions
		? sameDayPairs(rows, eligible)
		: [
				...sameDayPairs(
					confirmed,
					(a, b) => !dismissed.has(pairKey(a.id, b.id)) && strongMatch(a, b, similarity),
				),
				...confirmedCopies(
					rows.filter(s => s.is_pending === 1),
					confirmed,
					(copy, pending) =>
						!dismissed.has(pairKey(copy.id, pending.id)) &&
						describesPending(copy, pending, similarity),
				),
			]
	const linked = new Map<string, string[]>()
	for (const [a, b] of pairs)
		for (const id of [a, b]) {
			const others = linked.get(id) ?? []
			others.push(id === a ? b : a)
			linked.set(id, others)
		}
	const byId = new Map(rows.map((row, index) => [row.id, { row, index }]))
	const groups: DuplicateGroup[] = []
	const seen = new Set<string>()
	for (const { id } of rows) {
		if (seen.has(id) || !linked.has(id)) continue
		const connected = new Set([id])
		for (const member of connected)
			for (const other of linked.get(member) ?? []) connected.add(other)
		for (const member of connected) seen.add(member)
		groups.push({
			id,
			statements: [...connected]
				.flatMap(member => byId.get(member) ?? [])
				.sort((a, b) => a.index - b.index)
				.map(({ row }) => masked(row)),
			pairs: pairs.filter(([a]) => connected.has(a)),
			allocationCounts: {},
		})
	}
	const grouped = groups.flatMap(g => g.statements.map(s => s.id))
	const counts: Record<string, number> = {}
	if (grouped.length)
		for (const a of await db.allocations.where("statement_id").anyOf(grouped).toArray())
			counts[a.statement_id] = (counts[a.statement_id] ?? 0) + 1
	for (const g of groups)
		g.allocationCounts = Object.fromEntries(g.statements.map(s => [s.id, counts[s.id] ?? 0]))
	return groups.sort((a, b) =>
		(b.statements[0]?.datetime ?? "").localeCompare(a.statements[0]?.datetime ?? ""),
	)
}

export async function dismissedDuplicatePairs() {
	const rows = new Map((await db.statements.toArray()).map(s => [s.id, s]))
	return (await db.duplicate_dismissals.toArray()).flatMap(p => {
		const a = rows.get(p.statement_id)
		const b = rows.get(p.other_statement_id)
		return a && b
			? [{ statements: [masked(a), masked(b)] as [StatementRow, StatementRow] }]
			: []
	})
}

export async function duplicateStatementIds(accounts?: AccountRow[]) {
	return new Set(
		(await findGroups(accounts ?? (await db.accounts.toArray()), false)).flatMap(group =>
			group.statements.map(s => s.id),
		),
	)
}

export async function dismissDuplicatePair(first: string, second: string) {
	const v = new Validator()
	const a = v.text(first, "statement_id")
	const b = v.text(second, "other_statement_id")
	v.throwIfInvalid()
	await db.transaction("rw", [db.statements, db.accounts, db.duplicate_dismissals], async () => {
		const left = await db.statements.get(a)
		const right = await db.statements.get(b)
		if (
			!left ||
			!right ||
			!eligible(left, right) ||
			(await db.accounts.get(left.account_id))?.origin === "manual"
		)
			v.reject(
				"statements",
				"Choose two imported Statements, one of them Confirmed, with the same Account and amount and close dates.",
			)
		v.throwIfInvalid()
		const [statement_id, other_statement_id] = pairIds(a, b)
		await db.duplicate_dismissals.put({ statement_id, other_statement_id })
	})
}

export async function restoreDuplicatePair(first: string, second: string) {
	const v = new Validator()
	const a = v.text(first, "statement_id")
	const b = v.text(second, "other_statement_id")
	v.throwIfInvalid()
	await db.duplicate_dismissals.delete(pairIds(a, b))
}

export async function removeStatementDismissals(ids: string[]) {
	if (!ids.length) return
	await db.duplicate_dismissals.where("statement_id").anyOf(ids).delete()
	await db.duplicate_dismissals.where("other_statement_id").anyOf(ids).delete()
}

export type FixDuplicatesInput = {
	keep_id: string
	delete_ids: string[]
	allocation_source_id?: string
}

export function allocationOutcome(
	keepId: string,
	allocations: { statement_id: string }[],
	chosenSource?: string,
) {
	const keptAllocated = allocations.some(a => a.statement_id === keepId)
	const sources = [
		...new Set(allocations.filter(a => a.statement_id !== keepId).map(a => a.statement_id)),
	]
	const mustChoose = !keptAllocated && sources.length > 1
	const source = keptAllocated
		? keepId
		: sources.length === 1
			? sources[0]
			: mustChoose
				? chosenSource
				: undefined
	return { keptAllocated, sources, mustChoose, source }
}

export async function duplicateReview(ids: string[]) {
	const statements = await db.statements.bulkGet(ids)
	const allocations = await db.allocations.where("statement_id").anyOf(ids).toArray()
	const records = await db.records.bulkGet([...new Set(allocations.map(a => a.record_id))])
	return {
		statements: statements.filter((s): s is StatementRow => !!s).map(masked),
		allocations,
		records: records.filter(r => !!r),
	}
}

export async function fixDuplicates(input: FixDuplicatesInput) {
	const v = new Validator()
	const keepId = v.text(input.keep_id, "keep_id")
	const deletedIds = input.delete_ids.map(id => v.text(id, "delete_ids"))
	if (
		!deletedIds.length ||
		new Set(deletedIds).size !== deletedIds.length ||
		deletedIds.includes(keepId)
	)
		v.reject(
			"delete_ids",
			"Select distinct duplicate Statements to delete, excluding the kept Statement.",
		)
	const sourceId =
		input.allocation_source_id === undefined
			? undefined
			: v.text(input.allocation_source_id, "allocation_source_id")
	v.throwIfInvalid()

	await db.transaction(
		"rw",
		[db.statements, db.accounts, db.allocations, db.duplicate_dismissals],
		async () => {
			const kept = await db.statements.get(keepId)
			const deleted = await db.statements.bulkGet(deletedIds)
			if (
				!kept ||
				(await db.accounts.get(kept.account_id))?.origin === "manual" ||
				kept.is_pending === 1 ||
				deleted.some(s => !s || !eligible(kept, s))
			) {
				v.reject(
					"statements",
					"Statements changed. Keep a Confirmed Statement and delete copies with the same Account and amount and close dates.",
				)
				return v.throwIfInvalid()
			}
			const allocations = await db.allocations
				.where("statement_id")
				.anyOf([keepId, ...deletedIds])
				.toArray()
			const { keptAllocated, sources, mustChoose, source } = allocationOutcome(
				keepId,
				allocations,
				sourceId,
			)
			if (sourceId && (keptAllocated ? sourceId !== keepId : !sources.includes(sourceId)))
				v.reject(
					"allocation_source_id",
					"Choose an allocated Statement from this selection.",
				)
			if (mustChoose && !sourceId)
				v.reject(
					"allocation_source_id",
					"Choose which Statement's Allocations to preserve.",
				)
			const moved =
				source && source !== keepId
					? allocations.filter(a => a.statement_id === source)
					: []
			const cents = moved.map(a => toCents(a.amount))
			if (
				cents.some(
					a =>
						!Number.isFinite(a) ||
						a === 0 ||
						Math.sign(a) !== Math.sign(toCents(kept.amount)),
				) ||
				Math.abs(cents.reduce((sum, a) => sum + a, 0)) > Math.abs(toCents(kept.amount))
			)
				v.reject(
					"allocation_source_id",
					"The selected Allocations have an invalid direction or exceed the kept Statement's capacity.",
				)
			v.throwIfInvalid()
			await db.allocations.where("statement_id").anyOf(deletedIds).delete()
			if (moved.length)
				await db.allocations.bulkAdd(moved.map(a => ({ ...a, statement_id: keepId })))
			await removeStatementDismissals(deletedIds)
			await db.statements.bulkDelete(deletedIds)
		},
	)
}
