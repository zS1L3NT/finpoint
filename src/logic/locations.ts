// Owns: the Location tree. Records point at their innermost Location; Statement Rules keep
// Location text, so changing the default location rewrites the rules that named one.
// Entry points: loadLocations, placeLocation, pruneLocations, listLocationTree,
// rewriteRulesForDefaults.
// Invariants: a typed tree of Place, Area, City and Country, each with one parent (D-069);
// placeLocation runs inside a write transaction that includes db.locations.

import { db } from "@/data/db"
import { locationDefaults, readSettings } from "@/data/settings"
import { type LocationDefaults, LocationIndex, type LocationPart } from "@/lib/locations"
import { newId } from "@/logic/shared"
import { ValidationError } from "@/logic/validate"

export type LocationTreeNode = LocationPart & {
	parent_id: string | null
	/** Records here or inside, each counted once. */
	count: number
	/** The default country or city, or a city named like its country: shown nowhere else. */
	hidden: boolean
	/** The Location as typed: inner to outer without hidden levels. */
	text: string
}

export async function loadLocations(defaults?: LocationDefaults) {
	const [rows, settings] = await Promise.all([db.locations.toArray(), readSettings()])
	return new LocationIndex(rows, defaults ?? locationDefaults(settings))
}

/**
 * The Location some text means, adding the parts that are new. Runs inside a write transaction
 * that includes `db.locations`; `field` names the input an error belongs to.
 */
export async function placeLocation(index: LocationIndex, text: string | null, field: string) {
	if (!text) return null
	const result = index.place(text, newId)
	if (typeof result === "string") throw new ValidationError({ [field]: [result] })
	if (result.created.length) await db.locations.bulkAdd(result.created)
	for (const row of result.changed) await db.locations.update(row.id, { type: row.type })
	return result.id
}

/** Removes Locations no Record uses and nothing sits inside. */
export async function pruneLocations() {
	const [rows, records] = await Promise.all([db.locations.toArray(), db.records.toArray()])
	const used = new Set(records.flatMap(r => [r.location_id, r.to_location_id]))
	const kept = new Map(rows.map(row => [row.id, row]))
	for (let removed = true; removed; ) {
		removed = false
		const parents = new Set([...kept.values()].map(row => row.parent_id))
		for (const row of kept.values())
			if (!used.has(row.id) && !parents.has(row.id)) {
				kept.delete(row.id)
				removed = true
			}
	}
	const gone = rows.filter(row => !kept.has(row.id)).map(row => row.id)
	if (gone.length) await db.locations.bulkDelete(gone)
}

/** Every Location with its rolled-up Record count, parents before children, busiest first. */
export async function listLocationTree() {
	const [index, records] = await Promise.all([loadLocations(), db.records.toArray()])
	const counts = new Map<string, number>()
	for (const record of records)
		for (const id of new Set(
			[record.location_id, record.to_location_id].flatMap(id =>
				index.chain(id).map(row => row.id),
			),
		))
			counts.set(id, (counts.get(id) ?? 0) + 1)

	const nodes: LocationTreeNode[] = []
	const visit = (parent: string | null) => {
		const rows = [...index.childrenOf(parent)].sort(
			(a, b) =>
				(counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name),
		)
		for (const row of rows) {
			nodes.push({
				id: row.id,
				name: row.name,
				type: row.type,
				parent_id: row.parent_id,
				count: counts.get(row.id) ?? 0,
				hidden: index.isHidden(row),
				text: index.text(row.id) ?? row.name,
			})
			visit(row.id)
		}
	}
	visit(null)
	const { country, city } = index.home
	return { nodes, home: { country: country?.id ?? null, city: city?.id ?? null } }
}

/**
 * Keeps Statement Rule text naming the same Locations when the default location changes: each
 * rule's text is read with the old defaults, then written out again with the new ones.
 */
export async function rewriteRulesForDefaults(before: LocationDefaults, after: LocationDefaults) {
	await db.transaction(
		"rw",
		[db.locations, db.records, db.statement_rules, db.settings],
		async () => {
			const old = await loadLocations(before)
			const rules = await db.statement_rules.toArray()
			const named = (text: string | null | undefined) => {
				const result = text ? old.place(text) : null
				return result && typeof result !== "string" ? result.id : null
			}
			const places = rules.map(rule => {
				const value = rule.actions.location?.value
				return value ? { from: named(value.from), to: named(value.to) } : null
			})
			const next = await loadLocations(after)
			const text = (id: string | null, fallback: string | null) =>
				id ? (next.text(id) ?? fallback) : fallback
			for (const [i, rule] of rules.entries()) {
				const value = rule.actions.location?.value
				const place = places[i]
				if (!value || !place) continue
				const location = {
					from: text(place.from, value.from) ?? value.from,
					to: text(place.to, value.to),
				}
				if (location.from !== value.from || location.to !== value.to)
					await db.statement_rules.update(rule.id, {
						actions: { ...rule.actions, location: { value: location } },
					})
			}
			await pruneLocations()
		},
	)
}
