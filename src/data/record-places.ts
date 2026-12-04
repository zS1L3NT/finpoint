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
