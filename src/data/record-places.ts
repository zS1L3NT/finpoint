import {
	type LocationDefaults,
	LocationIndex,
	type LocationNode,
	locationParts,
} from "@/lib/locations"

/**
 * Shared by IndexedDB upgrades and legacy backup conversion: People became a list, kept whole
 * because users separate names in their own ways, and a Location may now go somewhere. Rows
 * already in the new shape pass through unchanged.
 */
export function migrateRecordPlaces(row: Record<string, unknown>) {
	return {
		...row,
		people: Array.isArray(row.people) ? row.people : row.people ? [String(row.people)] : [],
		to_location: row.to_location ?? null,
	}
}

/** The same change for Statement Rule actions, keeping their order. */
export function migrateRuleActionPlaces(actions: Record<string, { value: unknown }>) {
	return Object.fromEntries(
		Object.entries(actions ?? {}).map(([field, action]) => [
			field,
			field === "people" && typeof action?.value === "string"
				? { value: [action.value] }
				: field === "location" && typeof action?.value === "string"
					? { value: { from: action.value, to: null } }
					: action,
		]),
	)
}

/**
 * Shared by the IndexedDB upgrade and older backups: each Record's typed place text becomes the
 * Location tree, read from the outside in with the default country and city filled in where the
 * text leaves them out. Text deeper than four parts keeps its extra inner parts in the Place name.
 */
export function migrateRecordLocations(
	rows: Record<string, unknown>[],
	defaults: LocationDefaults,
	newId: () => string = () => crypto.randomUUID(),
): { locations: LocationNode[]; records: Record<string, unknown>[] } {
	const index = new LocationIndex([], defaults)
	const locations: LocationNode[] = []
	const place = (value: unknown) => {
		const parts = locationParts(typeof value === "string" ? value : null)
		if (!parts.length) return null
		// Text deeper than four levels keeps its outer parts and folds the rest into one Place.
		for (let inner = 1; inner <= parts.length; inner++) {
			const text = [parts.slice(0, inner).join(" / "), ...parts.slice(inner)].join(", ")
			const result = index.place(text, newId)
			if (typeof result === "string") continue
			locations.push(...result.created)
			return result.id
		}
		return null
	}
	const records = rows.map(({ location, to_location, ...row }) => {
		// Rows already holding Location ids pass through unchanged.
		if (location === undefined && "location_id" in row) return row
		const location_id = place(location)
		return {
			...row,
			location_id,
			to_location_id: location_id ? place(to_location) : null,
		}
	})
	return { locations, records }
}
