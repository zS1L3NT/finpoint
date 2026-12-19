// Owns: the Settings accuracy readout: replaying past Records through the model as it stood then.
// Entry points: suggestionAccuracy.
// Invariants: each replay chunk trains on Records before its first Record, plus Statements up to
// its last Record's day (asOf), so a Record is never scored with itself; it uses the same
// learnWeights and suggest as the live suggestions.

import type { StatementRow } from "@/data/db"
import {
	allocatedStatements,
	byDate,
	createModel,
	FIELD_VALUES,
	keyLabel,
	LEARN_SAMPLE,
	learnWeights,
	MIN_CASES,
	placeKey,
	type SuggestionTables,
	suggest,
	type Weights,
} from "@/logic/suggestion-engine"
import { loadSuggestionTables } from "@/logic/suggestion-tables"
import type { RuleField } from "@/types"

export type SuggestionAccuracy = {
	records: number
	fields: {
		field: RuleField
		hits: number
		total: number
		unwanted: number
		/** The wrong first suggestions given most often, against what the user chose instead. */
		misses: { offered: string; actual: string; count: number }[]
		weights: Weights
	}[]
}

/** Records with allocated Statements, oldest first: the ones a replay can score. */
function replayable(tables: SuggestionTables, allocated: Map<string, StatementRow[]>) {
	return byDate(tables.records.filter(record => allocated.has(record.id)))
}

/** The workspace as it stood before `before`: earlier Records and their Allocations, and the
 * Statements imported by `through`. */
function asOf(tables: SuggestionTables, before: string, through = before): SuggestionTables {
	const records = tables.records.filter(r => r.datetime < before)
	const ids = new Set(records.map(r => r.id))
	return {
		...tables,
		records,
		allocations: tables.allocations.filter(a => ids.has(a.record_id)),
		statements: tables.statements.filter(s => s.datetime.slice(0, 10) <= through.slice(0, 10)),
	}
}

/**
 * Measures the chips the creator would have shown. Weights are learned only from Records before
 * the newest third; that third is then predicted in steps, each from a model of only what
 * existed before it (word rarity included), as if each Record were being created with its
 * title and time filled in. Chips offered for a field the user left empty count against it.
 */
export async function suggestionAccuracy(): Promise<SuggestionAccuracy> {
	const tables = await loadSuggestionTables()
	const allocated = allocatedStatements(tables)
	const replayed = replayable(tables, allocated)
	const split = replayed.length >= MIN_CASES * 3 ? Math.floor((replayed.length * 2) / 3) : 0
	const history = asOf(tables, replayed[split]?.datetime ?? "")
	const weights = learnWeights(
		createModel(history),
		byDate(history.records).slice(-LEARN_SAMPLE),
		allocatedStatements(history),
	)
	const scored = replayed.slice(split)
	const fields = (["title", "people", "location", "category_id"] as const).map(field => ({
		field,
		hits: 0,
		total: 0,
		unwanted: 0,
		misses: [] as { offered: string; actual: string; count: number }[],
		weights: weights.fields[field],
	}))
	const steps = 8
	for (let step = 0; step < steps; step++) {
		const chunk = scored.slice(
			Math.floor((step * scored.length) / steps),
			Math.floor(((step + 1) * scored.length) / steps),
		)
		const [first] = chunk
		if (!first) continue
		const known = asOf(tables, first.datetime, chunk.at(-1)?.datetime)
		const model = createModel(known)
		for (const record of chunk) {
			const { chips } = suggest(model, known, weights, {
				statements: allocated.get(record.id) ?? [],
				title: record.title,
				datetime: record.datetime,
				before: record.datetime,
				exclude: record.id,
			})
			for (const entry of fields) {
				const actual = FIELD_VALUES[entry.field](record)
				const chip = chips.find(c => c.field === entry.field)
				const offered =
					chip && (chip.field === "location" ? placeKey(chip.value) : chip.value)
				if (!actual.length) {
					if (offered) entry.unwanted++
					continue
				}
				entry.total++
				if (offered && actual.includes(offered)) entry.hits++
				else if (offered) {
					// Misses read as the user wrote them; a group of people lists them all.
					const miss = {
						offered: keyLabel(entry.field, offered),
						actual: actual.map(value => keyLabel(entry.field, value)).join(", "),
					}
					const known = entry.misses.find(
						m => m.offered === miss.offered && m.actual === miss.actual,
					)
					if (known) known.count++
					else entry.misses.push({ ...miss, count: 1 })
				}
			}
		}
	}
	for (const entry of fields)
		entry.misses = entry.misses
			.filter(m => m.count > 1)
			.sort((a, b) => b.count - a.count)
			.slice(0, 2)
	return { records: scored.length, fields }
}
