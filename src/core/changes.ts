// Owns: what a write in core answers with, what it takes besides rows, and applying it to plain tables.
// Invariants: a write saves nothing itself: it names whole rows to put and keys to remove, and only
// rows that change; applyWrite leaves the tables it is given alone and keeps each in key order, as
// IndexedDB lists it.

import type { Currency } from "@/core/currencies"
import { keyOf, type RowKey, TABLES, type TableName, type Tables } from "@/core/rows"

export type Write = {
	put: Partial<Tables>
	remove: Partial<Record<TableName, RowKey[]>>
}

export type WriteContext = {
	/** The base currency. */
	base: Currency
	/** An ISO timestamp. */
	now: string
	newId: () => string
}

function compareKeys(a: RowKey, b: RowKey): number {
	if (Array.isArray(a) && Array.isArray(b))
		return compareKeys(a[0], b[0]) || compareKeys(a[1], b[1])
	return a < b ? -1 : a > b ? 1 : 0
}

/** The tables given, with a write's rows for them removed and put. */
export function applyWrite<T extends Partial<Tables>>(tables: T, { put, remove }: Write): T {
	const next: Partial<Record<TableName, unknown[]>> = { ...tables }
	for (const table of TABLES) {
		const rows = tables[table]
		if (!rows || !(put[table] || remove[table])) continue
		const byKey = new Map(
			rows.map(row => {
				const key = keyOf(table, row)
				return [JSON.stringify(key), { key, row }]
			}),
		)
		for (const key of remove[table] ?? []) byKey.delete(JSON.stringify(key))
		for (const row of put[table] ?? []) {
			const key = keyOf(table, row)
			byKey.set(JSON.stringify(key), { key, row })
		}
		next[table] = [...byKey.values()]
			.sort((a, b) => compareKeys(a.key, b.key))
			.map(({ row }) => row)
	}
	return next as T
}
