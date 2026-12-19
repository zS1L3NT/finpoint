// Owns: Settings storage: the FinpointSettings shape, its defaults and the single settings row.
// Entry points: readSettings, replaceSettings, DEFAULT_SETTINGS, locationDefaults,
// hasCustomSettings.
// Invariants: the default page size is 25 until changed (D-003); settings join the sync hash
// only once one differs from its default (snapshot-hash.ts).

import { db } from "@/data/db"

export type FinpointSettings = {
	default_filter_start_date: string | null
	default_filter_end_date_today: boolean
	default_page_size: number
	/** Hidden wherever a Location is shown, so everyday places stay short. */
	default_location_country: string | null
	/** A city inside the default country, hidden the same way. */
	default_location_city: string | null
}

/** Records made before Locations had defaults left Singapore out. */
export const DEFAULT_LOCATION = { country: "Singapore", city: "Singapore" }

export const DEFAULT_SETTINGS: FinpointSettings = {
	default_filter_start_date: null,
	default_filter_end_date_today: false,
	default_page_size: 25,
	default_location_country: DEFAULT_LOCATION.country,
	default_location_city: DEFAULT_LOCATION.city,
}

export const locationDefaults = (settings: FinpointSettings) => ({
	country: settings.default_location_country,
	city: settings.default_location_country ? settings.default_location_city : null,
})

/** Whether any setting differs from its default, so backups and sync must carry it. */
export function hasCustomSettings(settings: Partial<FinpointSettings>): boolean {
	return (
		!!settings.default_filter_start_date ||
		!!settings.default_filter_end_date_today ||
		(settings.default_page_size ?? DEFAULT_SETTINGS.default_page_size) !==
			DEFAULT_SETTINGS.default_page_size ||
		customLocation(settings)
	)
}

/** Whether the default location differs, so backups and sync must carry it. */
export const customLocation = (settings: Partial<FinpointSettings>) =>
	(["default_location_country", "default_location_city"] as const).some(
		key => settings[key] !== undefined && settings[key] !== DEFAULT_SETTINGS[key],
	)

const DEFAULT_FILTER_START_DATE_KEY = "default_filter_start_date"
const DEFAULT_FILTER_END_DATE_TODAY_KEY = "default_filter_end_date_today"
const DEFAULT_PAGE_SIZE_KEY = "default_page_size"
const DEFAULT_LOCATION_COUNTRY_KEY = "default_location_country"
const DEFAULT_LOCATION_CITY_KEY = "default_location_city"

export async function readSettings(): Promise<FinpointSettings> {
	const [startDate, endDateToday, pageSize, country, city] = await Promise.all([
		db.settings.get(DEFAULT_FILTER_START_DATE_KEY),
		db.settings.get(DEFAULT_FILTER_END_DATE_TODAY_KEY),
		db.settings.get(DEFAULT_PAGE_SIZE_KEY),
		db.settings.get(DEFAULT_LOCATION_COUNTRY_KEY),
		db.settings.get(DEFAULT_LOCATION_CITY_KEY),
	])
	// A stored null means the user cleared the default, unlike a missing row.
	return {
		default_filter_start_date: startDate?.value ?? null,
		default_filter_end_date_today: endDateToday?.value === "true",
		default_page_size: Number(pageSize?.value) || DEFAULT_SETTINGS.default_page_size,
		default_location_country: country
			? country.value
			: DEFAULT_SETTINGS.default_location_country,
		default_location_city: city ? city.value : DEFAULT_SETTINGS.default_location_city,
	}
}

export async function replaceSettings(settings: FinpointSettings): Promise<void> {
	await db.transaction("rw", db.settings, async () => {
		await db.settings.clear()
		if (settings.default_filter_start_date) {
			await db.settings.put({
				key: DEFAULT_FILTER_START_DATE_KEY,
				value: settings.default_filter_start_date,
			})
		}
		if (settings.default_filter_end_date_today) {
			await db.settings.put({
				key: DEFAULT_FILTER_END_DATE_TODAY_KEY,
				value: "true",
			})
		}
		if (settings.default_page_size !== DEFAULT_SETTINGS.default_page_size) {
			await db.settings.put({
				key: DEFAULT_PAGE_SIZE_KEY,
				value: String(settings.default_page_size),
			})
		}
		if (settings.default_location_country !== DEFAULT_SETTINGS.default_location_country)
			await db.settings.put({
				key: DEFAULT_LOCATION_COUNTRY_KEY,
				value: settings.default_location_country,
			})
		if (settings.default_location_city !== DEFAULT_SETTINGS.default_location_city)
			await db.settings.put({
				key: DEFAULT_LOCATION_CITY_KEY,
				value: settings.default_location_city,
			})
	})
}
