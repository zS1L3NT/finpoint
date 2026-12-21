// Owns: learned Record suggestions for callers: Record chips and similar Statements.
// Invariants: nothing is stored here; the snapshot every call reads is built once per workspace
// state and shared (suggestion-snapshot.ts), so the Dexie reads come first and the slow work after;
// a Statement that is over has no similar ones and is never one.

import { SAME_ACTIVITY } from "@/logic/similarity"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { listStatements } from "@/logic/statements"
import { suggest } from "@/logic/suggestion-engine"
import { readSnapshot, watchWorkspace } from "@/logic/suggestion-snapshot"
import type { Statement } from "@/types"

export async function prepareSuggestions() {
	await watchWorkspace()
	await readSnapshot(snapshot => snapshot.weights(), { ahead: true })
}

export async function recordSuggestions(input: {
	statementIds: string[]
	title?: string
	datetime?: string
	people?: string[]
}) {
	await watchWorkspace()
	return readSnapshot(async snapshot => {
		const tables = await snapshot.tables()
		const model = await snapshot.model()
		const weights = await snapshot.weights()
		const ids = new Set(input.statementIds)
		return suggest(model, tables, weights, {
			statements: tables.statements.filter(s => ids.has(s.id)),
			title: input.title,
			datetime: input.datetime,
			people: input.people,
		})
	})
}

export async function similarStatements(statementIds: string[]) {
	if (!statementIds.length) return []
	await watchWorkspace(["accounts", "duplicate_dismissals"])
	const ids = await readSnapshot(async snapshot => {
		const tables = await snapshot.tables()
		const model = await snapshot.model()
		const selected = tables.statements.filter(s => statementIds.includes(s.id))
		return new Set(
			tables.statements
				.filter(
					candidate =>
						!statementIds.includes(candidate.id) &&
						selected.some(
							s =>
								Math.sign(s.amount) === Math.sign(candidate.amount) &&
								model.compare(s.id, candidate.id) >= SAME_ACTIVITY,
						),
				)
				.map(s => s.id),
		)
	})
	if (!ids.size) return []
	const unallocated = await listStatements({ is_unallocated: true })
	const isOver = (s: Statement) => isOverAllocated(s.amount, s.allocable_amount)
	if (unallocated.some(s => statementIds.includes(s.id) && isOver(s))) return []
	return unallocated.filter(s => ids.has(s.id) && !isOver(s) && !s.is_duplicate).slice(0, 20)
}
