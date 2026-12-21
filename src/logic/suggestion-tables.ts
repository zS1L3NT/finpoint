// Owns: the one Dexie read behind every suggestion: the tables the engine learns from.
// Invariants: Records come back as the learner reads them, with their Locations as typed text and
// their effective Treatment and Monthly Budget resolved; nothing is cached here; every Dexie read
// happens before the first `turn`, so a live query that calls this still tracks them all.

import { db } from "@/data/db"
import { noSlices, type Turn } from "@/lib/time-slices"
import { loadLocations } from "@/logic/locations"
import { resolveRecordChoices } from "@/logic/record-choices"
import type { LearnedRecord, SuggestionTables } from "@/logic/suggestion-engine"

export async function loadSuggestionTables(turn: Turn = noSlices): Promise<SuggestionTables> {
	const [statements, records, allocations, categories, monthlyBudgets, locations] =
		await Promise.all([
			db.statements.toArray(),
			db.records.toArray(),
			db.allocations.toArray(),
			db.categories.toArray(),
			db.monthly_budgets.toArray(),
			loadLocations(),
		])
	const categoryOf = new Map(categories.map(c => [c.id, c]))
	const learned: LearnedRecord[] = []
	for (const [i, r] of records.entries()) {
		if (i % 512 === 0) await turn()
		learned.push({
			...resolveRecordChoices(r, categoryOf.get(r.category_id)),
			location: locations.text(r.location_id),
			to_location: locations.text(r.to_location_id),
		})
	}
	return { statements, records: learned, allocations, categories, monthlyBudgets }
}
