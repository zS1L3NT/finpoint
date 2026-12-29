// Owns: the hash of a workspace snapshot, which tells Drive sync whether there are local changes.
// Invariants: a later table or setting joins the hash only once it differs from empty or default,
// so hashes taken before it existed stay valid.

import {
	customBaseCurrency,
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

// Hashes taken before the Locations table existed must still match, so an empty one is left out.
const withoutEmptyLocations = (tables: Snapshot["tables"]) => {
	const { locations, ...rest } = tables
	return locations?.length ? tables : rest
}

// Later settings (page size, default Location, base currency) join only once they differ from their default,
// so hashes taken before they existed stay valid.
function customSettingsRow(settings: Snapshot["settings"]) {
	const {
		default_page_size,
		default_location_country,
		default_location_city,
		base_currency,
		...rest
	} = settings
	return {
		...rest,
		...((default_page_size ?? DEFAULT_SETTINGS.default_page_size) ===
		DEFAULT_SETTINGS.default_page_size
			? {}
			: { default_page_size }),
		...(customLocation(settings) ? { default_location_country, default_location_city } : {}),
		...(customBaseCurrency(settings) ? { base_currency } : {}),
	}
}

function hashableTables({ settings, tables }: Snapshot): Record<string, unknown[]> {
	const projected = withoutEmptyLocations(tables)
	return hasCustomSettings(settings)
		? { ...projected, __settings__: [customSettingsRow(settings)] }
		: projected
}

export async function hashSnapshot(snapshot: Snapshot): Promise<string> {
	// Sort rows so the hash survives an export -> import -> export round trip
	// (IndexedDB returns rows in key order, not insertion order).
	const normalized: Record<string, unknown[]> = {}
	const projection = hashableTables(snapshot)
	for (const [key, rows] of Object.entries(projection).sort(([a], [b]) => a.localeCompare(b))) {
		normalized[key] = rows
			.map(row =>
				Object.fromEntries(
					Object.entries(row as Record<string, unknown>)
						.filter(
							([field, value]) =>
								key !== "accounts" || field !== "origin" || value !== "imported",
						)
						.sort(([a], [b]) => a.localeCompare(b)),
				),
			)
			.map(row => ({ row, key: JSON.stringify(row) }))
			.sort((a, b) => a.key.localeCompare(b.key))
			.map(({ row }) => row)
	}
	return digestSnapshot(normalized)
}

// Keeps the table and property ordering of the pre-upgrade baseline.
export async function hashLegacySnapshot(snapshot: Snapshot): Promise<string> {
	const normalized: Record<string, unknown[]> = {}
	const projection = hashableTables(snapshot)
	for (const [key, rows] of Object.entries(projection)) {
		normalized[key] = [...rows].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
	}
	return digestSnapshot(normalized)
}

export async function hashText(text: string): Promise<string> {
	const bytes = new TextEncoder().encode(text)
	const digest = await crypto.subtle.digest("SHA-256", bytes)
	return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("")
}

const digestSnapshot = (normalized: Record<string, unknown[]>) =>
	hashText(JSON.stringify(normalized))
