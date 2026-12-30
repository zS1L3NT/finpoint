// Owns: placing Location text in the tree and finding the Locations nothing uses.
// Invariants: placing works on copies, so the rows given never change; a Location stays while a
// Record is there or another Location sits inside it.

import type { FinpointSettings, LocationRow, RecordRow } from "@/core/rows"
import { ValidationError } from "@/core/validate"
import { LocationIndex } from "@/lib/locations"

export type LocationSettings = Pick<
	FinpointSettings,
	"default_location_country" | "default_location_city"
>

export const locationDefaults = (settings: LocationSettings) => ({
	country: settings.default_location_country,
	city: settings.default_location_country ? settings.default_location_city : null,
})

/**
 * The Locations the `location` and `to_location` text mean, and the rows that are new or changed.
 * Text that does not fit the four levels is refused under its own field.
 */
export function placeLocations(
	rows: LocationRow[],
	settings: LocationSettings,
	{ location, to_location }: { location: string | null; to_location: string | null },
	newId: () => string,
) {
	const index = new LocationIndex(
		rows.map(row => ({ ...row })),
		locationDefaults(settings),
	)
	const put = new Set<LocationRow>()
	const place = (text: string | null, field: string) => {
		if (!text) return null
		const result = index.place(text, newId)
		if (typeof result === "string") throw new ValidationError({ [field]: [result] })
		for (const row of [...result.created, ...result.changed]) put.add(row)
		return result.id
	}
	return {
		location_id: place(location, "location"),
		to_location_id: place(to_location, "to_location"),
		put: [...put],
	}
}

/** The ids of Locations no Record uses and nothing sits inside. */
export function unusedLocations(
	rows: LocationRow[],
	records: Pick<RecordRow, "location_id" | "to_location_id">[],
) {
	const used = new Set(records.flatMap(r => [r.location_id, r.to_location_id]))
	const kept = new Map(rows.map(row => [row.id, row]))
	const gone: string[] = []
	for (let removed = true; removed; ) {
		removed = false
		const parents = new Set([...kept.values()].map(row => row.parent_id))
		for (const row of kept.values())
			if (!used.has(row.id) && !parents.has(row.id)) {
				kept.delete(row.id)
				gone.push(row.id)
				removed = true
			}
	}
	return gone
}
