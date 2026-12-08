// Location tree reads and the Locations editor. Records point at their innermost Location;
// Statement Rules keep Location text, so changes here rewrite the rules that named a moved one.

import { db, type LocationRow } from "@/data/db"
import { locationDefaults, readSettings } from "@/data/settings"
import {
	fitsInside,
	LOCATION_TYPES,
	type LocationDefaults,
	LocationIndex,
	type LocationPart,
	type LocationType,
} from "@/lib/locations"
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
 * Runs a Locations editor change, then rewrites each Statement Rule's Location text to name the
 * same Location afterwards (`merged` maps a removed Location to the one it joined).
 */
async function editLocations(
	change: (index: LocationIndex) => Promise<Map<string, string> | void>,
	defaults?: { before: LocationDefaults; after: LocationDefaults },
) {
	await db.transaction(
		"rw",
		[db.locations, db.records, db.statement_rules, db.settings],
		async () => {
			const before = await loadLocations(defaults?.before)
			const rules = await db.statement_rules.toArray()
			const named = (text: string | null | undefined) => {
				const result = text ? before.place(text) : null
				return result && typeof result !== "string" ? result.id : null
			}
			const places = rules.map(rule => {
				const value = rule.actions.location?.value
				return value ? { from: named(value.from), to: named(value.to) } : null
			})
			const merged = (await change(before)) ?? new Map<string, string>()
			const after = await loadLocations(defaults?.after)
			const text = (id: string | null, fallback: string | null) => {
				const target = id ? (merged.get(id) ?? id) : null
				return target ? (after.text(target) ?? fallback) : fallback
			}
			for (const [i, rule] of rules.entries()) {
				const value = rule.actions.location?.value
				const place = places[i]
				if (!value || !place) continue
				const next = {
					from: text(place.from, value.from) ?? value.from,
					to: text(place.to, value.to),
				}
				if (next.from !== value.from || next.to !== value.to)
					await db.statement_rules.update(rule.id, {
						actions: { ...rule.actions, location: { value: next } },
					})
			}
			await pruneLocations()
		},
	)
}

/** Keeps Statement Rule text naming the same Locations when the default location changes. */
export const rewriteRulesForDefaults = (before: LocationDefaults, after: LocationDefaults) =>
	editLocations(async () => new Map(), { before, after })

/** Only a Place may keep commas: upgraded text the app could not split stays whole in one. */
function locationName(value: string, type: LocationType) {
	const name = value.trim()
	if (!name) throw new ValidationError({ name: ["Enter a name."] })
	if (type !== "place" && name.includes(","))
		throw new ValidationError({ name: ["Leave commas out of a name."] })
	return name
}

function found(index: LocationIndex, id: string) {
	const row = index.byId.get(id)
	if (!row) throw new ValidationError({ name: ["This Location no longer exists."] })
	return row
}

/** A sibling already using the name blocks a rename or move; merging is the way to join them. */
function checkFree(index: LocationIndex, row: LocationRow, parent: string | null, name: string) {
	const clash = index.child(parent, name)
	if (clash && clash.id !== row.id)
		throw new ValidationError({
			name: [`${clash.name} is already there. Merge them instead.`],
		})
}

export const renameLocation = (id: string, value: string) =>
	editLocations(async index => {
		const row = found(index, id)
		const name = locationName(value, row.type)
		checkFree(index, row, row.parent_id, name)
		await db.locations.update(id, { name })
	})

export const changeLocationType = (id: string, type: LocationType) =>
	editLocations(async index => {
		const row = found(index, id)
		if (!LOCATION_TYPES.includes(type)) throw new ValidationError({ type: ["Choose a type."] })
		const parent = row.parent_id ? index.byId.get(row.parent_id) : undefined
		if (!fitsInside(type, parent?.type ?? null))
			throw new ValidationError({
				type: [`A ${type} cannot sit inside a ${parent?.type ?? "place"}.`],
			})
		if (index.childrenOf(id).some(child => !fitsInside(child.type, type)))
			throw new ValidationError({
				type: [`What sits inside ${row.name} must be smaller than a ${type}.`],
			})
		await db.locations.update(id, { type })
	})

export const moveLocation = (id: string, parentId: string | null) =>
	editLocations(async index => {
		const row = found(index, id)
		const parent = parentId ? found(index, parentId) : null
		if (parent && index.chain(parent.id).some(r => r.id === id))
			throw new ValidationError({ parent_id: ["Choose a Location outside this one."] })
		if (!fitsInside(row.type, parent?.type ?? null))
			throw new ValidationError({
				parent_id: [`A ${row.type} cannot sit inside a ${parent?.type}.`],
			})
		checkFree(index, row, parentId, row.name)
		await db.locations.update(id, { parent_id: parentId })
	})

/**
 * Moves the Records and Locations inside `sourceId` to `targetId`, merging same-named children,
 * then removes it. The target keeps its own name, type and place.
 */
export const mergeLocation = (sourceId: string, targetId: string) =>
	editLocations(async index => {
		const source = found(index, sourceId)
		const target = found(index, targetId)
		if (source.id === target.id || index.chain(target.id).some(r => r.id === source.id))
			throw new ValidationError({ target_id: ["Choose a Location outside this one."] })
		const merged = new Map<string, string>()
		const merge = async (from: LocationRow, into: LocationRow) => {
			merged.set(from.id, into.id)
			for (const child of index.childrenOf(from.id)) {
				const twin = index.child(into.id, child.name)
				if (twin) await merge(child, twin)
				else if (!fitsInside(child.type, into.type))
					throw new ValidationError({
						target_id: [`${child.name} cannot sit inside a ${into.type}.`],
					})
				else await db.locations.update(child.id, { parent_id: into.id })
			}
			await db.records
				.where("id")
				.anyOf(
					(await db.records.toArray())
						.filter(r => r.location_id === from.id || r.to_location_id === from.id)
						.map(r => r.id),
				)
				.modify(r => {
					if (r.location_id === from.id) r.location_id = into.id
					if (r.to_location_id === from.id) r.to_location_id = into.id
				})
			await db.locations.delete(from.id)
		}
		await merge(source, target)
		return merged
	})
