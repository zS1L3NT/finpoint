// Owns: reading and validating Settings: default filter dates, page size, default Location and base currency.
// Invariants: the page size is a whole number up to MAX_PAGE_SIZE; changing the default Location
// rewrites the Statement Rules that named one (rewriteRulesForDefaults); the base currency is only a
// name, so changing it touches no amount, and it is never one an Account holds, or a Record is in, as foreign money.

import { locationDefaults } from "@/core/locations"
import { db } from "@/data/db"
import { foreignCurrencies } from "@/data/export-import"
import { type FinpointSettings, readSettings, replaceSettings } from "@/data/settings"
import { isCurrency } from "@/lib/currencies"
import { countryName } from "@/lib/locations"
import { rewriteRulesForDefaults } from "@/logic/locations"
import { MAX_PAGE_SIZE } from "@/logic/pagination"
import { Validator } from "@/logic/validate"

export async function getSettings(): Promise<FinpointSettings> {
	return readSettings()
}

/** The currencies already held as foreign money, which the base currency cannot be named after. */
export async function currenciesInUse() {
	return foreignCurrencies(await db.accounts.toArray(), [
		...(await db.statements.toArray()),
		...(await db.records.toArray()),
	])
}

export async function updateSettings(
	settings: Omit<FinpointSettings, "base_currency"> &
		Partial<Pick<FinpointSettings, "base_currency">>,
): Promise<void> {
	const v = new Validator()
	const date = settings.default_filter_start_date
		? v.date(settings.default_filter_start_date, "default_filter_start_date")
		: null
	if (date) {
		const [year = 0, month = 0, day = 0] = date.split("-").map(Number)
		const parsed = new Date(Date.UTC(year, month - 1, day))
		if (
			parsed.getUTCFullYear() !== year ||
			parsed.getUTCMonth() !== month - 1 ||
			parsed.getUTCDate() !== day
		) {
			v.reject("default_filter_start_date", "Enter a valid date.")
		}
	}
	const pageSize = settings.default_page_size
	if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
		v.reject("default_page_size", `Enter a whole number, 1-${MAX_PAGE_SIZE}.`)
	}
	const saved = await readSettings()
	const country =
		(settings.default_location_country === undefined
			? saved.default_location_country
			: settings.default_location_country
		)?.trim() || null
	const city =
		(country &&
			(settings.default_location_city === undefined
				? saved.default_location_city
				: settings.default_location_city
			)?.trim()) ||
		null
	if (country && !countryName(country))
		v.reject("default_location_country", "Choose a country from the list.")
	if (city?.includes(",")) v.reject("default_location_city", "Leave commas out of a city.")
	const base_currency = settings.base_currency ?? saved.base_currency
	if (!isCurrency(base_currency)) v.reject("base_currency", "Select a currency.")
	else if (base_currency !== saved.base_currency && (await currenciesInUse()).has(base_currency))
		v.reject("base_currency", `An Account already holds ${base_currency}.`)
	v.throwIfInvalid()

	const before = locationDefaults(saved)
	const next = {
		default_filter_start_date: date,
		default_filter_end_date_today: settings.default_filter_end_date_today,
		default_page_size: pageSize,
		default_location_country: country ? countryName(country) : null,
		default_location_city: city,
		base_currency,
	}
	await replaceSettings(next)
	await rewriteRulesForDefaults(before, locationDefaults(next))
}
