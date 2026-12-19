// Owns: the hash of a workspace snapshot, which tells Drive sync whether there are local changes.
// Entry points: hashSnapshot, hashLegacySnapshot.
// Invariants: a later table or setting joins the hash only once it differs from empty or default,
// so hashes taken before it existed stay valid.

import {
	customLocation,
	DEFAULT_SETTINGS,
	type FinpointSettings,
	hasCustomSettings,
} from "@/data/settings"

type Snapshot = {
	settings: Pick<
		FinpointSettings,
		"default_filter_start_date" | "default_filter_end_date_today"
	> &
		Partial<FinpointSettings>
	tables: Record<string, unknown[]>
}

/** The tables to hash: settings join only once one differs from its default, and the later
 * settings (page size, default location) only once they do, so older hashes stay valid. */
function syncedTables({ settings, tables: all }: Snapshot): Record<string, unknown[]> {
	// Locations join only once there are some, so hashes taken before the table existed match.
	const { locations, ...withoutLocations } = all
	const tables = locations?.length ? all : withoutLocations
	if (!hasCustomSettings(settings)) return tables
	const { default_page_size, default_location_country, default_location_city, ...rest } = settings
	return {
		...tables,
		__settings__: [
			{
				...rest,
				...((default_page_size ?? DEFAULT_SETTINGS.default_page_size) ===
				DEFAULT_SETTINGS.default_page_size
					? {}
					: { default_page_size }),
				...(customLocation(settings)
					? { default_location_country, default_location_city }
					: {}),
			},
		],
	}
}

export async function hashSnapshot(snapshot: Snapshot): Promise<string> {
	// Sort rows so the hash survives an export -> import -> export round trip
	// (IndexedDB returns rows in key order, not insertion order).
	const normalized: Record<string, unknown[]> = {}
	const synced = syncedTables(snapshot)
	for (const [key, rows] of Object.entries(synced).sort(([a], [b]) => a.localeCompare(b))) {
		normalized[key] = rows
			.map(row =>
				Object.fromEntries(
					Object.entries(row as Record<string, unknown>).sort(([a], [b]) =>
						a.localeCompare(b),
					),
				),
			)
			.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
	}
	return digestSnapshot(normalized)
}

/** Preserve main's table/property ordering when checking the pre-upgrade baseline. */
export async function hashLegacySnapshot(snapshot: Snapshot): Promise<string> {
	const normalized: Record<string, unknown[]> = {}
	const synced = syncedTables(snapshot)
	for (const [key, rows] of Object.entries(synced)) {
		normalized[key] = [...rows].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
	}
	return digestSnapshot(normalized)
}

async function digestSnapshot(normalized: Record<string, unknown[]>): Promise<string> {
	const bytes = new TextEncoder().encode(JSON.stringify(normalized))
	const digest = await crypto.subtle.digest("SHA-256", bytes)
	return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("")
}
