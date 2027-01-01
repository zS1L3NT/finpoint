// Owns: converting rows from older versions into today's shapes: Record choices, People, Locations,
// Statement Rule actions and Account currencies.
// Invariants: shared by IndexedDB upgrades and legacy backup conversion; an old People string
// becomes the first item of the list (D-079); a Location whose structure cannot be determined is
// stored whole as the Place (D-075); rows without a foreign currency keep their fields, less the
// Account's SGD marker.

import type { AnalyticsTreatment } from "@/lib/analytics"
import {
	cityCountriesOf,
	countryName,
	type LocationDefaults,
	type LocationNode,
	type LocationType,
} from "@/lib/locations"
import type { MonthlyBudgetChoice, TreatmentChoice } from "@/types"

type Row = Record<string, unknown>

export function migrateRecordChoices(row: Record<string, unknown>, categoryExists: boolean) {
	const {
		analytics_treatment,
		analytics_treatment_source,
		monthly_budget_id,
		monthly_budget_source,
		...record
	} = row
	const treatment_choice: TreatmentChoice =
		analytics_treatment_source === "category"
			? { kind: "category" }
			: {
					kind: "explicit",
					value: (analytics_treatment ?? "automatic") as AnalyticsTreatment,
				}
	const monthly_budget_choice: MonthlyBudgetChoice =
		monthly_budget_source === "category"
			? { kind: "category" }
			: monthly_budget_id
				? { kind: "explicit", id: String(monthly_budget_id) }
				: monthly_budget_source === "manual" || !categoryExists
					? { kind: "unbudgeted" }
					: { kind: "category" }
	return {
		...record,
		treatment_choice: record.treatment_choice ?? treatment_choice,
		monthly_budget_choice: record.monthly_budget_choice ?? monthly_budget_choice,
	}
}

/** Strips the retired suggest/autofill mode from stored or backed-up rule actions. */
export function withoutActionModes(actions: Record<string, { value: unknown }>) {
	return Object.fromEntries(
		Object.entries(actions ?? {}).map(([field, action]) => [field, { value: action?.value }]),
	)
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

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

const SEPARATORS = [",", ";", "|", " - ", " / "]

/**
 * Splits old Location text into what is plainly a Country (the country list) or City (the default
 * city, or the city list) and the rest. Only the ends
 * are checked, so text written inner to outer ("Bedok, Singapore") or outer to inner
 * ("Singapore, Bedok") both work; whatever is left stays exactly as typed, separators and all.
 */
function legacyLocation(
	text: string,
	defaults: LocationDefaults,
): { place: string | null; city: string | null; country: string | null } {
	const value = text.trim()
	const separator = SEPARATORS.find(sep => value.includes(sep))
	const parts: { name: string; start: number; end: number }[] = []
	if (separator) {
		let start = 0
		for (const piece of value.split(separator)) {
			const name = piece.trim()
			if (name) {
				const at = value.indexOf(name, start)
				parts.push({ name, start: at, end: at + name.length })
			}
			start += piece.length + separator.length
		}
	} else if (value) parts.push({ name: value, start: 0, end: value.length })

	let country: string | null = null
	let city: string | null = null
	let cityCountry: string | null = null
	const plain = (name: string) => {
		const known = countryName(name)
		if (!country && known && (!cityCountry || same(known, cityCountry))) {
			country = known
			return true
		}
		if (city) return false
		if (defaults.city && same(name, defaults.city)) {
			city = defaults.city
			return true
		}
		const countries = cityCountriesOf(name)
		const home = country
			? countries.find(other => same(other, country ?? ""))
			: countries.length === 1
				? countries[0]
				: undefined
		if (!home) return false
		city = name
		cityCountry = home
		return true
	}
	while (parts.length) {
		const last = parts.at(-1)
		const first = parts[0]
		if (last && plain(last.name)) parts.pop()
		else if (parts.length > 1 && first && plain(first.name)) parts.shift()
		else break
	}
	const head = parts[0]
	const tail = parts.at(-1)
	return {
		place: head && tail ? value.slice(head.start, tail.end) : null,
		city,
		country: country ?? cityCountry,
	}
}

/**
 * Shared by the IndexedDB upgrade and older backups: each Record's old place text becomes the
 * Location tree. There is no telling how someone wrote it, so only a plain Country or City is
 * taken out (see `legacyLocation`) and the rest becomes one Place, inside the default country
 * and city when the text names neither.
 */
export function placeLegacyLocations(
	rows: Record<string, unknown>[],
	defaults: LocationDefaults,
	newId: () => string,
): { locations: LocationNode[]; records: Record<string, unknown>[] } {
	const locations: LocationNode[] = []
	const known = new Map<string, LocationNode>()
	const node = (name: string, type: LocationType, parent: LocationNode | null) => {
		const key = [parent?.id ?? "", type, name.toLowerCase()].join("\u0000")
		let row = known.get(key)
		if (!row) {
			row = { id: newId(), name, type, parent_id: parent?.id ?? null }
			known.set(key, row)
			locations.push(row)
		}
		return row
	}
	const place = (value: unknown) => {
		if (typeof value !== "string" || !value.trim()) return null
		const legacy = legacyLocation(value, defaults)
		const home = !legacy.country || same(legacy.country, defaults.country ?? "")
		const countryText = legacy.country ?? (home ? defaults.country : null)
		const country = countryText ? node(countryText, "country", null) : null
		const cityText = legacy.city ?? (home ? defaults.city : null)
		const city = cityText ? node(cityText, "city", country) : null
		const parent = city ?? country
		return (legacy.place ? node(legacy.place, "place", parent) : parent)?.id ?? null
	}
	const records = rows.map(({ location, to_location, ...row }) => {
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

/** Moves an Account's one fixed currency, from the first foreign currency format, onto its opening balance and Statements. */
export function splitAccountCurrencies(accounts: Row[], statements: Row[]) {
	const foreign = new Map(
		accounts
			.filter(({ currency }) => currency !== undefined && currency !== "SGD")
			.map(({ id, currency }) => [id, currency]),
	)
	return {
		accounts: accounts.map(({ currency, native_opening_balance, ...row }) =>
			foreign.has(row.id)
				? {
						...row,
						opening_balance: 0,
						opening_currencies: [
							{
								currency,
								amount: row.opening_balance,
								native_amount: native_opening_balance ?? 0,
							},
						],
					}
				: row,
		),
		statements: statements.map(row =>
			foreign.has(row.account_id) && row.currency === undefined
				? { ...row, currency: foreign.get(row.account_id) }
				: row,
		),
	}
}
