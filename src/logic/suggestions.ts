// Owns: learned Record suggestions for callers: Record chips, similar Statements and the cached
// learned weights.
// Invariants: nothing is stored; the model is rebuilt from IndexedDB on each read, and only the
// weights are kept, for as long as the tables they were learned from read back the same; a Statement
// that is over has no similar ones and is never one.

import { hashText } from "@/data/snapshot-hash"
import { SAME_ACTIVITY } from "@/logic/similarity"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { listStatements } from "@/logic/statements"
import {
	allocatedStatements,
	byDate,
	createModel,
	LEARN_SAMPLE,
	type LearnedWeights,
	type Model,
	type SuggestionTables,
	suggest,
} from "@/logic/suggestion-engine"
import { learnWeights } from "@/logic/suggestion-learner"
import { loadSuggestionTables } from "@/logic/suggestion-tables"
import type { Statement } from "@/types"

export async function prepareSuggestions() {
	const tables = await loadSuggestionTables()
	await workspaceWeights(await createModel(tables), tables)
}

export async function recordSuggestions(input: {
	statementIds: string[]
	title?: string
	datetime?: string
	people?: string[]
}) {
	const tables = await loadSuggestionTables()
	const model = await createModel(tables)
	const ids = new Set(input.statementIds)
	return suggest(model, tables, await workspaceWeights(model, tables), {
		statements: tables.statements.filter(s => ids.has(s.id)),
		title: input.title,
		datetime: input.datetime,
		people: input.people,
	})
}

export async function similarStatements(statementIds: string[]) {
	if (!statementIds.length) return []
	const tables = await loadSuggestionTables()
	const model = await createModel(tables)
	const selected = tables.statements.filter(s => statementIds.includes(s.id))
	const ids = new Set(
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
	if (!ids.size) return []
	const unallocated = await listStatements({ is_unallocated: true })
	const isOver = (s: Statement) => isOverAllocated(s.amount, s.allocable_amount)
	if (unallocated.some(s => statementIds.includes(s.id) && isOver(s))) return []
	return unallocated.filter(s => ids.has(s.id) && !isOver(s) && !s.is_duplicate).slice(0, 20)
}

const workspaceWeights = (() => {
	let cachedWeights: { key: string; weights: LearnedWeights } | undefined

	return async (model: Model, tables: SuggestionTables) => {
		const key = await hashText(JSON.stringify(tables))
		if (cachedWeights?.key !== key)
			cachedWeights = {
				key,
				weights: await learnWeights(
					model,
					byDate(tables.records).slice(-LEARN_SAMPLE),
					allocatedStatements(tables),
				),
			}
		return cachedWeights.weights
	}
})()
