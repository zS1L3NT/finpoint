// Owns: finding Duplicate Statements, marking a Separate pair, and Fix Duplicates.
// Invariants: only confirmed imported Statements of one Account, day and amount pair up, and their text must
// match under the shared similarity model (D-082); text shown is masked (D-009); the kept
// Statement's own Allocations win. Graphs and ordered comparison reuse are invocation-local;
// group discovery, pair order and newest-first ordering also determine duplicate id iteration.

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

function sameDayKey(row: StatementRow) {
	return JSON.stringify([row.account_id, row.datetime.slice(0, 10), toCents(row.amount)])
}

function eligible(a: StatementRow, b: StatementRow) {
	return (
		a.id !== b.id && a.is_pending === 0 && b.is_pending === 0 && sameDayKey(a) === sameDayKey(b)
	)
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

type StructuralGroup = Omit<DuplicateGroup, "allocationCounts">

async function duplicateStructure(
	accounts: AccountRow[],
	ignoreDescriptions = false,
): Promise<StructuralGroup[]> {
	const manual = new Set(accounts.filter(a => a.origin === "manual").map(a => a.id))
	const statements = (await db.statements.toArray()).filter(s => !manual.has(s.account_id))
	const prepared = statements.map(statement => {
		const description = spaced(statement.description)
		return {
			statement,
			key: sameDayKey(statement),
			description,
			anchors: descriptionAnchors(statement.description),
			strong: !!description
				.toLowerCase()
				.match(/[a-z]+/g)
				?.some(word => !GENERIC.has(word)),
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
	const rows = prepared
		.filter(s => s.statement.is_pending === 0)
		.sort((a, b) => a.statement.id.localeCompare(b.statement.id))
	const dismissed = new Set(
		(await db.duplicate_dismissals.toArray()).map(p =>
			pairKey(p.statement_id, p.other_statement_id),
		),
	)
	const buckets = new Map<string, typeof prepared>()
	for (const row of rows) {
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

export async function duplicateGroups(ignoreDescriptions = false): Promise<DuplicateGroup[]> {
	const groups = await duplicateStructure(await db.accounts.toArray(), ignoreDescriptions)
	const grouped = new Set(groups.flatMap(g => g.statements.map(s => s.id)))
	const counts: Record<string, number> = {}
	if (grouped.size)
		for (const a of await db.allocations.toArray())
			if (grouped.has(a.statement_id))
				counts[a.statement_id] = (counts[a.statement_id] ?? 0) + 1
	return groups.map(g => ({
		id: g.id,
		statements: g.statements.map(masked),
		pairs: g.pairs,
		allocationCounts: Object.fromEntries(g.statements.map(s => [s.id, counts[s.id] ?? 0])),
	}))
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
	const groups = await duplicateStructure(accounts ?? (await db.accounts.toArray()))
	return new Set(groups.flatMap(group => group.statements.map(s => s.id)))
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
				"Choose two imported Statements with the same Account, day, and signed amount.",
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
				deleted.some(s => !s || !eligible(kept, s))
			) {
				v.reject(
					"statements",
					"Statements changed. Choose imported Statements with the same Account, day, and signed amount.",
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
