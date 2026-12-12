// Writes the three scenario fixtures (empty, populated, dense) as Dexie store snapshots: every
// row of every store, as the app's IndexedDB holds them. Both test tiers and the equivalence
// harness seed from these files, so they go through the frozen Dexie schema and nothing the
// refactor may reshape.
//
//   bun tests/fixtures/generate.ts
//
// The rows come from the old suite's tests/support/data.ts until T21 deletes it; from then on
// the JSON files are the source and change by hand, with the scenario ids in ./index.ts kept.
import { writeFileSync } from "node:fs"
import { getScenario, SCENARIO_NAMES, statementRules } from "../support/data"
import { DATABASE } from "./index"

// The stores of the current Dexie schema (src/data/db.ts), in its order. Both seeders refuse a
// database whose stores differ, so a new store fails every seeded test until it is added here.
const STORES = [
	"accounts",
	"statements",
	"duplicate_dismissals",
	"categories",
	"locations",
	"records",
	"allocations",
	"budgets",
	"budget_records",
	"monthly_budgets",
	"monthly_budget_defaults",
	"monthly_budget_amounts",
	"analytics_months",
	"statement_rules",
	"settings",
	"meta",
]

for (const name of SCENARIO_NAMES) {
	const { tables, settings } = getScenario(name)
	const rows: Record<string, unknown[]> = {
		...tables,
		// The old suite seeded these per test; here the populated workspace always has them.
		...(name === "populated" ? { statement_rules: statementRules() } : {}),
		settings: [
			...(settings.default_filter_start_date
				? [{ key: "default_filter_start_date", value: settings.default_filter_start_date }]
				: []),
			...(settings.default_filter_end_date_today
				? [{ key: "default_filter_end_date_today", value: "true" }]
				: []),
		],
		meta: [
			{ key: "seeded_v1", value: "1" },
			{ key: "seeded_v2", value: "1" },
		],
	}
	const stores = Object.fromEntries(STORES.map(store => [store, rows[store] ?? []]))
	const file = new URL(`./${name}.json`, import.meta.url)
	writeFileSync(file, `${JSON.stringify({ database: DATABASE, stores }, null, "\t")}\n`)
	console.log(`${name}: ${Object.values(stores).reduce((n, r) => n + r.length, 0)} rows`)
}
