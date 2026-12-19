// Seeding for tests/logic. The bunfig preload gives every test a fresh database; `workspace`
// fills it from a scenario fixture through the frozen Dexie schema and pins the calendar, so
// no test reads today's date. Timers stay real: never let a test leave one running.
import { afterEach, beforeEach, setSystemTime } from "bun:test"
import { db } from "@/data/db"
import { type Fixture, fixture, type Row, type Scenario } from "../fixtures"

export const NOW = new Date("2026-10-15T12:00:00+08:00")

/** Before each test in the file: pin the calendar to NOW and seed `scenario`. */
export function workspace(scenario: Scenario, stores: Record<string, Row[]> = {}) {
	beforeEach(async () => {
		setSystemTime(NOW)
		await seed(fixture(scenario, stores))
	})
	afterEach(() => {
		setSystemTime()
	})
}

/** Replaces every store's rows with the fixture's. The fixture must name exactly the schema's stores. */
export async function seed({ stores }: Fixture) {
	const present = db.tables
		.map(table => table.name)
		.sort()
		.join(", ")
	const seeded = Object.keys(stores).sort().join(", ")
	if (present !== seeded)
		throw new Error(
			`The schema has stores ${present} but the fixture has ${seeded}. ` +
				"Add the new store, with its rows, to each of tests/fixtures/*.json.",
		)
	await db.transaction("rw", db.tables, async () => {
		for (const [name, rows] of Object.entries(stores)) {
			await db.table(name).clear()
			await db.table(name).bulkPut(rows)
		}
	})
}
