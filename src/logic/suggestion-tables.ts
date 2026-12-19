// Owns: the one Dexie read behind every suggestion: the tables the engine learns from.
// Entry points: loadSuggestionTables.
// Invariants: Records come back as the learner reads them, with their Locations as typed text and
// their effective Treatment and Monthly Budget resolved; nothing is cached here.

import { db } from "@/data/db"
import { loadLocations } from "@/logic/locations"
import { resolveRecordChoices } from "@/logic/record-choices"
import type { SuggestionTables } from "@/logic/suggestion-engine"

export async function loadSuggestionTables(): Promise<SuggestionTables> {
	const [statements, records, allocations, categories, monthlyBudgets, locations] =
		await Promise.all([
			db.statements.toArray(),
			db.records.toArray(),
			db.allocations.toArray(),
			db.categories.toArray(),
			db.monthly_budgets.toArray(),
			loadLocations(),
		])
	return {
		statements,
		records: records.map(r => ({
			...resolveRecordChoices(
				r,
				categories.find(c => c.id === r.category_id),
			),
			location: locations.text(r.location_id),
			to_location: locations.text(r.to_location_id),
		})),
		allocations,
		categories,
		monthlyBudgets,
	}
}
