import { CITY_LIST } from "@/lib/city-list"

/**
 * Locations form one tree of typed places: a Place (shop or venue) inside an Area (branch, mall or
 * park), inside a City, inside a Country. Any level can be skipped. Text reads inner to outer
 * ("Camp5, Paradigm Mall, Johor Bahru, Malaysia") and leaves out the default country and city,
 * so everyday places stay short ("McDonald's, East Coast Park").
 */

export type LocationType = "place" | "area" | "city" | "country"

export type LocationNode = {
	id: string
	name: string
	type: LocationType
	parent_id: string | null
}

/** A part of a Location as shown, inner to outer. */
export type LocationPart = { id: string; name: string; type: LocationType }

export type LocationDefaults = { country: string | null; city: string | null }

/** Inner to outer, so a parent always sits later in this list than its children. */
export const LOCATION_TYPES: LocationType[] = ["place", "area", "city", "country"]

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
	place: "Place",
	area: "Area",
	city: "City",
	country: "Country",
}

export const LOCATION_TYPE_ICONS: Record<LocationType, string> = {
	place: "lucide:store",
	area: "lucide:map-pinned",
	city: "lucide:building-2",
	country: "lucide:globe",
}

const rank = (type: LocationType) => LOCATION_TYPES.indexOf(type)

/** Whether a Location of `type` may sit directly inside one of `parent` (or at the top). */
export const fitsInside = (type: LocationType, parent: LocationType | null) =>
	parent === null || rank(type) < rank(parent)

export function locationParts(value: string | null | undefined): string[] {
	if (!value) return []
	return value
		.split(",")
		.map(part => part.trim())
		.filter(Boolean)
}

export function normalizeLocation(value: string | null | undefined): string | null {
	const parts = locationParts(value)
	return parts.length ? parts.join(", ") : null
}

/** A Record's place in full: "Bugis", or "Bugis → Changi" when it went somewhere. */
export const locationLabel = (from: string | null, to: string | null) =>
	from && to ? `${from} → ${to}` : from

const isNear = (part: LocationPart) => part.type === "place" || part.type === "area"

/**
 * What a list row shows: the first two levels (Place and Area), or the last two (City and
 * Country) when it has neither, so a row never reads as the middle pair.
 */
export function shortParts(parts: LocationPart[]): LocationPart[] {
	const near = parts.filter(isNear)
	return near.length ? near : parts
}

/** A preview's first line: the Place and Area, or the innermost part when it has neither. */
export function headlineParts(parts: LocationPart[]): LocationPart[] {
	const near = parts.filter(isNear)
	return near.length ? near : parts.slice(0, 1)
}

export const partsText = (parts: LocationPart[]) => parts.map(part => part.name).join(", ") || null

// ISO 3166-1 alpha-2 regions, named by the browser so nothing needs downloading.
const REGION_CODES =
	"AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"

let countryNames: Map<string, string> | undefined

/** Every country name the browser knows, keyed by its lower-case form. */
function countries() {
	if (countryNames) return countryNames
	const names = new Intl.DisplayNames(["en"], { type: "region" })
	countryNames = new Map()
	for (const code of REGION_CODES.split(" ")) {
		const name = names.of(code)
		if (name && name !== code) countryNames.set(name.toLowerCase(), name)
	}
	return countryNames
}

export const COUNTRY_NAMES = () => [...countries().values()].sort((a, b) => a.localeCompare(b))

/** The country's usual spelling when `name` is one, ignoring case. */
export const countryName = (name: string) => countries().get(name.trim().toLowerCase()) ?? null

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

let cityCountries: Map<string, string[]> | undefined

/** The countries a city of this name is in, by the bundled GeoNames list (see city-list.ts). */
export function cityCountriesOf(name: string): string[] {
	if (!cityCountries) {
		cityCountries = new Map()
		const regions = new Intl.DisplayNames(["en"], { type: "region" })
		for (const line of CITY_LIST.split("\n")) {
			const colon = line.indexOf(":")
			const code = line.slice(0, colon)
			const country = regions.of(code)
			if (!country || country === code) continue
			for (const city of line.slice(colon + 1).split("|")) {
				const key = city.toLowerCase()
				cityCountries.set(key, [...(cityCountries.get(key) ?? []), country])
			}
		}
	}
	return cityCountries.get(name.trim().toLowerCase()) ?? []
}

/** Whether the city list puts a city of this name in `country`. */
export const isCityOf = (name: string, country: string) =>
	cityCountriesOf(name).some(other => same(other, country))

/** Where a level of some text would land: its name, and whether it is new or a hidden default. */
export type LevelPreview = { name: string; isNew: boolean; hidden: boolean }

/**
 * Every Location with its parents, plus the defaults the user hides. Placing text may add rows
 * to it, so one index serves many placements in a row (a migration, a save of From and To).
 */
export class LocationIndex {
	readonly byId = new Map<string, LocationNode>()
	readonly children = new Map<string | null, LocationNode[]>()

	constructor(
		rows: LocationNode[],
		readonly defaults: LocationDefaults,
	) {
		for (const row of rows) this.add(row)
	}

	add(row: LocationNode) {
		this.byId.set(row.id, row)
		const list = this.children.get(row.parent_id)
		if (list) list.push(row)
		else this.children.set(row.parent_id, [row])
	}

	/** Undoes `add` for rows a failed placement created. */
	private forget(rows: LocationNode[]) {
		for (const row of rows) {
			this.byId.delete(row.id)
			const list = this.childrenOf(row.parent_id).filter(other => other.id !== row.id)
			this.children.set(row.parent_id, list)
		}
	}

	childrenOf(id: string | null) {
		return this.children.get(id) ?? []
	}

	child(parent: string | null, name: string) {
		return this.childrenOf(parent).find(row => same(row.name, name))
	}

	/** The default country and city that exist, outer first. */
	get home(): { country?: LocationNode; city?: LocationNode } {
		const { country: countryName, city: cityName } = this.defaults
		const country = countryName
			? this.childrenOf(null).find(
					row => row.type === "country" && same(row.name, countryName),
				)
			: undefined
		const city =
			country && cityName
				? this.childrenOf(country.id).find(
						row => row.type === "city" && same(row.name, cityName),
					)
				: undefined
		return { country, city }
	}

	/** Shown nowhere: the default country and city, and a city named like its country. */
	isHidden(row: LocationNode) {
		const { country, city } = this.home
		if (row.id === country?.id || row.id === city?.id) return true
		const parent = row.parent_id ? this.byId.get(row.parent_id) : undefined
		return row.type === "city" && parent?.type === "country" && same(row.name, parent.name)
	}

	/** The Location and its parents, inner to outer. */
	chain(id: string | null): LocationNode[] {
		const result: LocationNode[] = []
		for (let row = id ? this.byId.get(id) : undefined; row; ) {
			result.push(row)
			row = row.parent_id ? this.byId.get(row.parent_id) : undefined
		}
		return result
	}

	/** The parts a person reads, inner to outer: hidden levels go unless nothing else is left. */
	parts(id: string | null): LocationPart[] {
		const chain = this.chain(id)
		const shown = chain.filter(row => !this.isHidden(row))
		return (shown.length ? shown : chain.slice(0, 1)).map(({ id, name, type }) => ({
			id,
			name,
			type,
		}))
	}

	text(id: string | null) {
		return partsText(this.parts(id))
	}

	/** Whether `id` is `scope` or sits inside it. */
	within(id: string | null, scope: string) {
		return this.chain(id).some(row => row.id === scope)
	}

	/**
	 * The Location some text means, matched part by part from the outside in. Without `create`
	 * it only finds one that exists; with it, the parts left over become new Locations, typed by
	 * where they sit. Returns an error message for text that cannot fit the four levels.
	 */
	place(
		text: string,
		create?: () => string,
	): { id: string | null; created: LocationNode[]; changed: LocationNode[] } | string {
		const outer = locationParts(text).reverse()
		const created: LocationNode[] = []
		const changed: LocationNode[] = []
		if (!outer.length) return { id: null, created, changed }
		const add = (name: string, type: LocationType, parent: LocationNode | null) => {
			if (!create) return null
			const row = { id: create(), name, type, parent_id: parent?.id ?? null }
			this.add(row)
			created.push(row)
			return row
		}

		// A name may hold commas itself (an upgraded Place keeps its old text whole), so each step
		// tries the longest run of the parts left before a single one.
		const match = (parentId: string | null, from: number) => {
			for (let end = outer.length; end > from; end--) {
				const row = this.child(parentId, outer.slice(from, end).reverse().join(", "))
				if (row) return { row, next: end }
			}
			return null
		}
		const anywhere = () => {
			for (let end = outer.length; end > 0; end--) {
				const name = outer.slice(0, end).reverse().join(", ")
				const rows = [...this.byId.values()].filter(row => same(row.name, name))
				if (rows.length === 1 && rows[0]) return { row: rows[0], next: end }
				if (rows.length) return null
			}
			return null
		}

		// Where the text starts: a top-level Location, a country, a place inside the defaults,
		// or a single Location elsewhere with that name.
		const [first = ""] = outer
		let parent: LocationNode | null = null
		let index = 0
		const home = () => {
			const { country: countryName, city: cityName } = this.defaults
			let { country, city } = this.home
			if (!country && countryName) country = add(countryName, "country", null) ?? undefined
			if (country && !city && cityName) city = add(cityName, "city", country) ?? undefined
			return city ?? country ?? null
		}
		const top = match(null, 0)
		const country = countryName(first)
		if (top) {
			parent = top.row
			index = top.next
		} else if (country) {
			const row = add(country, "country", null)
			if (!row) return { id: null, created, changed }
			parent = row
			index = 1
		} else {
			const { country: homeCountry, city: homeCity } = this.home
			const nearby =
				(homeCity && match(homeCity.id, 0)) ?? (homeCountry && match(homeCountry.id, 0))
			const elsewhere = nearby ? null : anywhere()
			const found = nearby || elsewhere
			// A city the list places in one country starts there; the city itself follows below.
			const cities = cityCountriesOf(first)
			const cityCountry = cities.length === 1 ? cities[0] : undefined
			if (found) {
				parent = found.row
				index = found.next
			} else if (cityCountry) {
				const row =
					this.childrenOf(null).find(
						row => row.type === "country" && same(row.name, cityCountry),
					) ?? add(cityCountry, "country", null)
				if (!row) return { id: null, created, changed }
				parent = row
			} else parent = home()
		}

		while (index < outer.length) {
			let found = match(parent?.id ?? null, index)
			// A country's places sit in its city when the text skips the city: the default city,
			// or a city named like its country (Singapore, Singapore).
			if (
				!found &&
				parent?.type === "country" &&
				!isCityOf(outer[index] ?? "", parent.name)
			) {
				const country: LocationNode = parent
				const city =
					country.id === this.home.country?.id
						? (this.home.city ??
							(this.defaults.city ? add(this.defaults.city, "city", country) : null))
						: this.childrenOf(country.id).find(
								row => row.type === "city" && same(row.name, country.name),
							)
				if (city) {
					found = match(city.id, index)
					if (!found) {
						parent = city
						break
					}
				}
			}
			if (!found) break
			parent = found.row
			index = found.next
		}

		const rest = outer.slice(index)
		if (!rest.length) return { id: parent?.id ?? null, created, changed }
		if (!create) return { id: null, created, changed }
		// A place something sits inside becomes an Area.
		const grand = parent?.parent_id ? this.byId.get(parent.parent_id) : undefined
		const parentType =
			parent?.type === "place" && fitsInside("area", grand?.type ?? null)
				? "area"
				: (parent?.type ?? null)
		const types = typesFor(parentType, rest, parent?.type === "country" ? parent.name : null)
		if (!types) {
			this.forget(created)
			return TOO_DEEP
		}
		if (parent && parent.type !== parentType) {
			parent.type = "area"
			changed.push(parent)
		}
		rest.forEach((name, i) => {
			parent = add(name, types[i] ?? "place", parent)
		})
		return { id: parent?.id ?? null, created, changed }
	}

	/** Where some text would land, outer level first, without storing anything. */
	preview(text: string): { levels: Partial<Record<LocationType, LevelPreview>> } | string {
		const copy = new LocationIndex(
			[...this.byId.values()].map(row => ({ ...row })),
			this.defaults,
		)
		let next = 0
		const result = copy.place(text, () => `preview-${next++}`)
		if (typeof result === "string") return result
		const created = new Set(result.created.map(row => row.id))
		const levels: Partial<Record<LocationType, LevelPreview>> = {}
		for (const row of copy.chain(result.id))
			levels[row.type] = {
				name: row.name,
				isNew: created.has(row.id),
				hidden: copy.isHidden(row),
			}
		return { levels }
	}
}

const TOO_DEEP = "Use at most four parts: Place, Area, City and Country."

/**
 * The types for new parts, outer to inner, inside a parent of `parent` type. Above a city, a part
 * the city list knows is the City and the parts inside it its Area and Place. Otherwise the
 * innermost part is a Place and the one outside it an Area; a third part under a country is
 * its City.
 */
function typesFor(
	parent: LocationType | null,
	parts: string[],
	country: string | null,
): LocationType[] | null {
	const allowed = LOCATION_TYPES.filter(type => fitsInside(type, parent))
	if (parts.length > allowed.length) return null
	const inner = (count: number) => LOCATION_TYPES.slice(0, count).reverse()
	const [outer = "", ...inside] = parts
	if (parent === "country" || parent === null) {
		const city = country ? isCityOf(outer, country) : cityCountriesOf(outer).length > 0
		if (city && inside.length <= 2) return ["city", ...inner(inside.length)]
	}
	if (parent === "country" && parts.length === 3) return ["city", "area", "place"]
	const types = inner(parts.length)
	return types.every(type => allowed.includes(type)) ? types : null
}

/**
 * Expands known places with their outer parent places, keeping direct places ahead of derived
 * parents and deduplicating case-insensitively.
 */
export function expandKnownLocations(values: (string | null | undefined)[]): string[] {
	const seen = new Set<string>()
	const result: string[] = []
	const normalized = values.map(normalizeLocation).filter((v): v is string => !!v)
	const add = (place: string) => {
		const key = place.toLowerCase()
		if (seen.has(key)) return
		seen.add(key)
		result.push(place)
	}
	for (const place of normalized) add(place)
	for (const place of normalized) {
		const parts = locationParts(place)
		for (let i = 1; i < parts.length; i++) add(parts.slice(i).join(", "))
	}
	return result
}

/** Whether a word of `text` starts with `query`, so "Par" finds "Paradigm" but not "Park". */
/** Whether `query` starts at the start of some word of `text`, so "Paradigm M" finds "Camp5, Paradigm Mall". */
export function matchesWordStart(text: string, query: string): boolean {
	const lower = text.toLowerCase()
	const needle = query.toLowerCase()
	return (
		lower.startsWith(needle) ||
		[...lower.matchAll(/[\s,]+/g)].some(gap =>
			lower.startsWith(needle, gap.index + gap[0].length),
		)
	)
}

/**
 * Combobox suggestions for a Location input. Before a comma, matches known places by the start of
 * a word (whole-text prefix matches first); after a comma, suggests inner-to-outer continuations
 * whose next part starts with the typed tail.
 */
export function locationInputSuggestions(input: string, known: string[]): string[] {
	const seen = new Set<string>()
	const result: string[] = []
	const add = (place: string) => {
		const key = place.toLowerCase()
		if (seen.has(key)) return
		seen.add(key)
		result.push(place)
	}
	const trimmed = input.trim()
	if (!trimmed) {
		for (const place of known) add(place)
		return result
	}

	const lastComma = input.lastIndexOf(",")
	if (lastComma === -1) {
		const query = trimmed.toLowerCase()
		const starts = known.filter(place => place.toLowerCase().startsWith(query))
		const words = known.filter(place => matchesWordStart(place, query))
		for (const place of [...starts, ...words]) add(place)
		return result
	}

	const prefixParts = locationParts(input.slice(0, lastComma))
	const tail = input
		.slice(lastComma + 1)
		.trim()
		.toLowerCase()
	if (!prefixParts.length) {
		for (const place of known) if (!tail || matchesWordStart(place, tail)) add(place)
		return result
	}

	const prefix = prefixParts.join(", ")
	const prefixLower = prefixParts.map(part => part.toLowerCase())
	const prefixSet = new Set(prefixLower)
	const nextStarts = (part: string | undefined) => !tail || matchesWordStart(part ?? "", tail)

	// 1. Known places that already continue what is typed.
	for (const place of known) {
		const parts = locationParts(place).map(part => part.toLowerCase())
		if (parts.length <= prefixLower.length) continue
		if (!prefixLower.every((part, i) => parts[i] === part)) continue
		if (nextStarts(parts[prefixLower.length])) add(place)
	}

	// 2. Outer places of a known place named like the last typed part ("Din Tai Fung, Paradigm
	//    Mall, " → "…, Johor Bahru, Malaysia").
	const last = prefixLower.at(-1)
	for (const place of known) {
		const parts = locationParts(place)
		if (parts.length < 2 || parts[0]?.toLowerCase() !== last) continue
		const outer = parts.slice(1)
		if (outer.some(part => prefixSet.has(part.toLowerCase()))) continue
		if (nextStarts(outer[0])) add(`${prefix}, ${outer.join(", ")}`)
	}

	// 3. Known places appended after the typed inner part, matching on their first part, with
	//    places that contain others ahead of the rest.
	const parents = new Set(
		known.flatMap(place => {
			const parts = locationParts(place)
			return parts.slice(1).map((_, i) =>
				parts
					.slice(i + 1)
					.join(", ")
					.toLowerCase(),
			)
		}),
	)
	const hits = known.filter(place => {
		const parts = locationParts(place)
		return (
			parts.length > 0 &&
			!parts.some(part => prefixSet.has(part.toLowerCase())) &&
			nextStarts(parts[0])
		)
	})
	for (const place of [
		...hits.filter(place => parents.has(place.toLowerCase())),
		...hits.filter(place => !parents.has(place.toLowerCase())),
	])
		add(`${prefix}, ${place}`)

	return result
}
