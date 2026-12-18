// The scenario fixtures every test tier seeds from: one Dexie store snapshot per scenario
// (the JSON files are the source and change by hand). The Dexie schema and these ids are frozen
// contracts, so a seeded test survives any refactor that keeps them.
import dense from "./dense.json" with { type: "json" }
import empty from "./empty.json" with { type: "json" }
import populated from "./populated.json" with { type: "json" }

export const DATABASE = "finpoint"

export type Scenario = "empty" | "populated" | "dense"
export type Row = Record<string, unknown>
export type Fixture = { database: string; stores: Record<string, Row[]> }

const FIXTURES: Record<Scenario, Fixture> = { empty, populated, dense }

/** A fresh copy of a scenario, with whole stores replaced by `stores` (for example extra rules). */
export function fixture(scenario: Scenario, stores: Record<string, Row[]> = {}): Fixture {
	const copy = structuredClone(FIXTURES[scenario])
	for (const [name, rows] of Object.entries(stores)) {
		if (!(name in copy.stores)) throw new Error(`The ${scenario} fixture has no ${name} store.`)
		copy.stores[name] = rows
	}
	return copy
}

// Ids in the populated scenario that tests name. Each is a row in populated.json.
export const IDS = {
	accounts: { dbs: "t1-acc-dbs", uob: "t1-acc-uob", revolut: "t1-acc-revolut" },
	monthlyBudgets: {
		daily: "t1-mb-daily",
		recurring: "t1-mb-recurring",
		travelArchived: "t1-mb-travel",
	},
	categories: {
		groceries: "t1-cat-groceries",
		dining: "t1-cat-dining",
		subcategory: "t1-cat-dessert",
		rent: "t1-cat-rent",
		income: "t1-cat-income",
		transferExcluded: "t1-cat-transfer",
		automatic: "t1-cat-auto",
		nullTreatment: "t1-cat-null",
	},
	records: {
		groceries: "t1-r-groceries",
		salaryIncome: "t1-r-salary",
		transferExcluded: "t1-r-transfer",
		partiallyAllocated: "t1-r-partial",
		pendingStatement: "t1-r-pending",
		zero: "t1-r-zero",
		nulls: "t1-r-nulls",
		unicode: "t1-r-unicode",
		split: "t1-r-split",
		priorMonth: "t1-r-rent-prior",
		excludedMonth: "t1-r-excluded",
	},
	statements: {
		pending: "t1-s-pending",
		duplicatePair: ["t1-s-dup-a", "t1-s-dup-b"],
		separatePair: ["t1-s-sep-a", "t1-s-sep-b"],
		splitPair: ["t1-s-split-a", "t1-s-split-b"],
		unallocated: ["t1-s-dup-a", "t1-s-dup-b", "t1-s-free-1", "t1-s-free-2"],
	},
	budgets: { manual: "t1-b-manual", automatic: "t1-b-auto" },
} as const
