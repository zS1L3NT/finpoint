// Owns: learned Record suggestions for callers: Record chips, similar Statements and the cached
// learned weights. Nothing is stored: the model is rebuilt from IndexedDB on each read, and only
// the weights are kept until the workspace changes. The model is suggestion-engine.ts.
// Entry points: prepareSuggestions, recordSuggestions, similarStatements; it also re-exports
// suggestedStatementRules, suggestionAccuracy, DEFAULT_WEIGHTS and their types.
// Invariants: every name callers and tests import from @/logic/suggestions is still exported here.

import { SAME_ACTIVITY } from "@/logic/similarity"
import { listStatements } from "@/logic/statements"
import {
	allocatedStatements,
	byDate,
	createModel,
	LEARN_SAMPLE,
	type LearnedWeights,
	learnWeights,
	type Model,
	type SuggestionTables,
	suggest,
} from "@/logic/suggestion-engine"
import { loadSuggestionTables } from "@/logic/suggestion-tables"

export { suggestedStatementRules } from "@/logic/rule-suggestions"
export { type SuggestionAccuracy, suggestionAccuracy } from "@/logic/suggestion-accuracy"
export { DEFAULT_WEIGHTS, type RecordSuggestion, type Weights } from "@/logic/suggestion-engine"

/** Learns this workspace's weights ahead of time, so the Record creator opens without the wait. */
export async function prepareSuggestions() {
	const tables = await loadSuggestionTables()
	workspaceWeights(createModel(tables), tables)
}

export async function recordSuggestions(input: {
	statementIds: string[]
	title?: string
	datetime?: string
	people?: string[]
}) {
	const tables = await loadSuggestionTables()
	const model = createModel(tables)
	const ids = new Set(input.statementIds)
	return suggest(model, tables, workspaceWeights(model, tables), {
		statements: tables.statements.filter(s => ids.has(s.id)),
		title: input.title,
		datetime: input.datetime,
		people: input.people,
	})
}

/** Other allocable Statements that look like the same activity as the selection. */
export async function similarStatements(statementIds: string[]) {
	if (!statementIds.length) return []
	const tables = await loadSuggestionTables()
	const model = createModel(tables)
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
	// A Duplicate Statement repeats activity that already has its own Record.
	return (await listStatements({ is_allocable: true }))
		.filter(s => ids.has(s.id) && !s.is_duplicate)
		.slice(0, 20)
}

// Learning replays a few hundred Records, so the result is kept until the workspace changes.
let cachedWeights: { key: string; weights: LearnedWeights } | undefined

function workspaceWeights(model: Model, tables: SuggestionTables) {
	const key = [
		tables.records.length,
		tables.allocations.length,
		tables.statements.length,
		tables.records.reduce((sum, r) => sum + r.revision, 0),
	].join(":")
	if (cachedWeights?.key !== key)
		cachedWeights = {
			key,
			weights: learnWeights(
				model,
				byDate(tables.records).slice(-LEARN_SAMPLE),
				allocatedStatements(tables),
			),
		}
	return cachedWeights.weights
}
