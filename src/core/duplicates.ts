// Owns: finding Duplicate Statements, and what Fix Duplicates shows of them.
// Invariants: only confirmed imported Statements of one Account, day and amount pair up, and their text must
// match under the shared similarity model (D-082); text shown is masked (D-009); the kept
// Statement's own Allocations win. A pair with a Pending Statement belongs to Replace Pending. Graphs
// and ordered comparison reuse are invocation-local; group discovery, pair order and newest-first
// ordering also determine duplicate id iteration.

import { toCents } from "@/core/currencies"
import { separateKeys } from "@/core/pending-copies"
import {
	type AllocationRow,
	pairIds,
	pairKey,
	pickRows,
	type StatementRow,
	type Tables,
} from "@/core/rows"
import { descriptionSimilarity, namesActivity, SAME_ACTIVITY, spaced } from "@/core/similarity"
import { maskDescription } from "@/core/statement-enrichment"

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

function sameDayKey(row: StatementRow) {
	const money = row.currency ? [row.currency, row.native_amount] : [toCents(row.amount)]
	return JSON.stringify([row.account_id, row.datetime.slice(0, 10), ...money])
}

export function eligible(a: StatementRow, b: StatementRow) {
	return (
		a.id !== b.id && a.is_pending === 0 && b.is_pending === 0 && sameDayKey(a) === sameDayKey(b)
	)
}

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

type StructuralGroup = Omit<DuplicateGroup, "allocationCounts">

export type DuplicateRows = Pick<Tables, "accounts" | "statements" | "duplicate_dismissals">

/**
 * The confirmed imported Statements and how alike two of them are: about half the work of finding
 * Duplicates, so the app can let the browser draw between this and `groupDuplicates`.
 */
export function prepareDuplicates(rows: Pick<DuplicateRows, "accounts" | "statements">) {
	const manual = new Set(rows.accounts.filter(a => a.origin === "manual").map(a => a.id))
	const statements = rows.statements.filter(s => !manual.has(s.account_id))
	const prepared = statements.map(statement => {
		const description = spaced(statement.description)
		return {
			statement,
			key: sameDayKey(statement),
			description,
			anchors: descriptionAnchors(statement.description),
			strong: namesActivity(statement.description),
		}
	})
	const similarity = descriptionSimilarity(
		prepared.map(s => ({ id: s.statement.id, description: s.description })),
	)
	const comparisons = new Map<string, Map<string, boolean>>()
	const strongMatch = (left: (typeof prepared)[number], right: (typeof prepared)[number]) => {
		if (left.anchors !== right.anchors || !left.strong || !right.strong) return false
		const matches = comparisons.get(left.description) ?? new Map<string, boolean>()
		let match = matches.get(right.description)
		if (match === undefined) {
			match = similarity.compare(left.statement.id, right.statement.id) >= SAME_ACTIVITY
			matches.set(right.description, match)
			comparisons.set(left.description, matches)
		}
		return match
	}
	const confirmed = prepared
		.filter(s => s.statement.is_pending === 0)
		.sort((a, b) => a.statement.id.localeCompare(b.statement.id))
	return { confirmed, strongMatch }
}

/** `ignoreDescriptions` groups every Statement of one Account, day and amount, Separate pairs too. */
export function groupDuplicates(
	{ confirmed, strongMatch }: ReturnType<typeof prepareDuplicates>,
	dismissals: DuplicateRows["duplicate_dismissals"],
	ignoreDescriptions = false,
): StructuralGroup[] {
	const dismissed = separateKeys(dismissals)
	const buckets = new Map<string, typeof confirmed>()
	for (const row of confirmed) {
		const key = row.key
		const bucket = buckets.get(key) ?? []
		bucket.push(row)
		buckets.set(key, bucket)
	}
	const groups: StructuralGroup[] = []
	for (const bucket of buckets.values()) {
		const pairs: [string, string][] = []
		for (let i = 0; i < bucket.length; i++)
			for (let j = i + 1; j < bucket.length; j++) {
				const a = bucket[i]
				const b = bucket[j]
				if (
					a &&
					b &&
					(ignoreDescriptions ||
						(!dismissed.has(pairKey(a.statement.id, b.statement.id)) &&
							strongMatch(a, b)))
				)
					pairs.push(pairIds(a.statement.id, b.statement.id))
			}
		const adjacency = new Map<string, string[]>()
		for (const [a, b] of pairs) {
			const left = adjacency.get(a) ?? []
			left.push(b)
			adjacency.set(a, left)
			const right = adjacency.get(b) ?? []
			right.push(a)
			adjacency.set(b, right)
		}
		const unseen = new Set(adjacency.keys())
		while (unseen.size) {
			const first = unseen.values().next().value as string
			const connected = new Set([first])
			unseen.delete(first)
			const queue = [first]
			for (const id of queue)
				for (const next of adjacency.get(id) ?? []) {
					if (next && !connected.has(next)) {
						connected.add(next)
						unseen.delete(next)
						queue.push(next)
					}
				}
			groups.push({
				id: first,
				statements: bucket.filter(s => connected.has(s.statement.id)).map(s => s.statement),
				pairs: pairs.filter(([a, b]) => connected.has(a) && connected.has(b)),
			})
		}
	}
	return groups.sort((a, b) =>
		(b.statements[0]?.datetime ?? "").localeCompare(a.statements[0]?.datetime ?? ""),
	)
}

const duplicateStructure = (rows: DuplicateRows, ignoreDescriptions?: boolean) =>
	groupDuplicates(prepareDuplicates(rows), rows.duplicate_dismissals, ignoreDescriptions)

export const idsIn = (groups: StructuralGroup[]) =>
	new Set(groups.flatMap(group => group.statements.map(s => s.id)))

/** Groups as shown; `allocations` holds at least those of their Statements. */
export function countAllocations(
	groups: StructuralGroup[],
	allocations: AllocationRow[],
): DuplicateGroup[] {
	const counts = new Map<string, number>()
	for (const a of allocations) counts.set(a.statement_id, (counts.get(a.statement_id) ?? 0) + 1)
	return groups.map(g => ({
		id: g.id,
		statements: g.statements.map(masked),
		pairs: g.pairs,
		allocationCounts: Object.fromEntries(g.statements.map(s => [s.id, counts.get(s.id) ?? 0])),
	}))
}

export const duplicateGroups = (
	rows: DuplicateRows & Pick<Tables, "allocations">,
	ignoreDescriptions = false,
) => countAllocations(duplicateStructure(rows, ignoreDescriptions), rows.allocations)

export const duplicateIds = (rows: DuplicateRows) => idsIn(duplicateStructure(rows))

/** The Separate pairs of Confirmed Statements. */
export function separateDuplicates(rows: Omit<DuplicateRows, "accounts">) {
	const byId = new Map(rows.statements.map(s => [s.id, s]))
	return rows.duplicate_dismissals.flatMap(p => {
		const a = byId.get(p.statement_id)
		const b = byId.get(p.other_statement_id)
		return a?.is_pending === 0 && b?.is_pending === 0
			? [{ statements: [masked(a), masked(b)] as [StatementRow, StatementRow] }]
			: []
	})
}

/** The Statements chosen, in the order chosen, with their Allocations and those Allocations' Records. */
export function duplicateReview(
	rows: Pick<Tables, "statements" | "allocations" | "records">,
	ids: string[],
) {
	const allocations = rows.allocations.filter(a => ids.includes(a.statement_id))
	return {
		statements: pickRows(rows.statements, ids).map(masked),
		allocations,
		records: pickRows(rows.records, [...new Set(allocations.map(a => a.record_id))]),
	}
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
