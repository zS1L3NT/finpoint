// Owns: running core's writes on IndexedDB: the context they take and saving what they answer with.
// Invariants: saveWrite runs inside a transaction over every table the write names; `read` holds the
// rows the write was given, so a row it replaces is among them; a replaced row is saved as an update,
// which tells live queries only what changed about it, and not at all when nothing did.

import type { Write, WriteContext } from "@/core/changes"
import { keyOf, type RowKey, TABLES, type Tables } from "@/core/rows"
import { db } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"
import { newId } from "@/logic/shared"

export const writeContext = (): WriteContext => ({
	base: baseCurrency(),
	now: new Date().toISOString(),
	newId,
})

// Dexie tells live queries which keys a request wrote only below 50 rows; from there it reports the
// whole table as changed.
const NAMED_ROWS = 49

const batches = <T>(rows: T[]) =>
	Array.from({ length: Math.ceil(rows.length / NAMED_ROWS) }, (_, i) =>
		rows.slice(i * NAMED_ROWS, (i + 1) * NAMED_ROWS),
	)

/** Each field that differs, `undefined` when the row no longer has it, which makes Dexie remove it. */
function changedFields(before: object, row: object) {
	const old = new Map(Object.entries(before))
	const next = new Map(Object.entries(row))
	return Object.fromEntries(
		[...new Set([...old.keys(), ...next.keys()])]
			.filter(field => old.get(field) !== next.get(field))
			.map(field => [field, next.get(field)]),
	)
}

export async function saveWrite({ put, remove }: Write, read: Partial<Tables>) {
	for (const name of TABLES) {
		const table = db.table(name)
		const gone = remove[name] ?? []
		if (gone.length) await table.bulkDelete(gone)

		const rows = put[name] ?? []
		if (!rows.length) continue
		const stored = new Map(
			(read[name] ?? []).map(row => [JSON.stringify(keyOf(name, row)), row]),
		)
		const added: unknown[] = []
		const updates: { key: RowKey; changes: Record<string, unknown> }[] = []
		for (const row of rows) {
			const key = keyOf(name, row)
			const before = stored.get(JSON.stringify(key))
			if (!before) {
				added.push(row)
				continue
			}
			const changes = changedFields(before, row)
			if (Object.keys(changes).length) updates.push({ key, changes })
		}
		await Promise.all(batches(added).map(batch => table.bulkAdd(batch)))
		await Promise.all(batches(updates).map(batch => table.bulkUpdate(batch)))
	}
}
