// Owns: the workspace snapshot every suggestion reads: the tables, the model built from them and
// the weights learned from it, shared by every caller until a table they came from changes.
// Invariants: any write to a watched table, or the database closing, retires the snapshot, and the
// next read builds a new one; a build that outlives its snapshot stops at its next slice, and its
// readers start over on the new one. `readSnapshot` touches every watched table before anything
// else, and callers read Dexie before their first yield, so a live query that calls them tracks
// every table the answer depends on and runs again after a write.

import Dexie from "dexie"
import { db } from "@/data/db"
import { timeSlices } from "@/lib/time-slices"
import {
	allocatedStatements,
	byDate,
	createModel,
	LEARN_SAMPLE,
	type LearnedWeights,
	type Model,
	type SuggestionTables,
} from "@/logic/suggestion-engine"
import { learnWeights } from "@/logic/suggestion-learner"
import { loadSuggestionTables } from "@/logic/suggestion-tables"

const WATCHED = [
	"statements",
	"records",
	"allocations",
	"categories",
	"monthly_budgets",
	"locations",
	"settings",
]

class StaleSnapshot extends Error {}

export type Snapshot = {
	revision: number
	tables: () => Promise<SuggestionTables>
	model: () => Promise<Model>
	weights: () => Promise<LearnedWeights>
}

let revision = 0
const prefixes = WATCHED.map(table => `idb://${db.name}/${table}/`)
Dexie.on("storagemutated", parts => {
	if (parts.all || Object.keys(parts).some(part => prefixes.some(p => part.startsWith(p))))
		revision++
})
db.on("close", () => {
	revision++
})

// A stale build stays failed, for its readers to start over; any other failure is tried again.
const once = <T>(make: () => Promise<T>) => {
	let made: Promise<T> | undefined
	return () =>
		(made ??= make().catch(error => {
			if (!(error instanceof StaleSnapshot)) made = undefined
			throw error
		}))
}

const demand = () => {
	let arrive: (() => void) | undefined
	const arrived = new Promise<void>(resolve => {
		arrive = resolve
	})
	return { arrived, arrive: () => arrive?.() }
}

let waiting = 0
let reader = demand()

function build(): Snapshot {
	const born = revision
	const turn = timeSlices(
		() => {
			if (born !== revision) throw new StaleSnapshot()
		},
		() => (waiting ? undefined : reader.arrived),
	)
	const tables = once(() => loadSuggestionTables(turn))
	const model = once(async () => createModel(await tables(), turn))
	const weights = once(async () => {
		const loaded = await tables()
		return learnWeights(
			await model(),
			byDate(loaded.records).slice(-LEARN_SAMPLE),
			allocatedStatements(loaded),
			turn,
		)
	})
	return { revision: born, tables, model, weights }
}

let current: Snapshot | undefined

/** Reads the watched tables, so a live query depends on them, whether or not the snapshot is built. */
export const watchWorkspace = (extra: string[] = []) =>
	Promise.all([...WATCHED, ...extra].map(table => db.table(table).count()))

/**
 * Runs `read` on the snapshot of the workspace as it is now, building it first when it changed.
 * A build waits for an idle browser until some read needs its answer; `ahead` marks a read
 * that only warms it.
 */
export async function readSnapshot<T>(
	read: (snapshot: Snapshot) => Promise<T>,
	{ ahead = false } = {},
): Promise<T> {
	if (!ahead && waiting++ === 0) reader.arrive()
	try {
		for (;;) {
			if (current?.revision !== revision) current = build()
			try {
				return await read(current)
			} catch (error) {
				if (!(error instanceof StaleSnapshot)) throw error
			}
		}
	} finally {
		if (!ahead && --waiting === 0) reader = demand()
	}
}
