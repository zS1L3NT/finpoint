/**
 * Inner-to-outer comma-separated locations ("Camp5, Paradigm Mall, Johor Bahru, Malaysia").
 * Display views keep the first two parts and reveal the rest on demand; filters and suggestions
 * connect inner places with their outer parents (such as a taxi to "Paradigm Mall, Johor Bahru,
 * Malaysia").
 */

const SHORT_PARTS = 2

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

export function splitLocationDisplay(value: string | null | undefined) {
	const parts = locationParts(value)
	const short = parts.slice(0, SHORT_PARTS).join(", ")
	const detail = parts.length > SHORT_PARTS ? parts.slice(SHORT_PARTS).join(", ") : null
	return { parts, short, detail, full: parts.join(", ") }
}

export const shortLocation = (value: string | null | undefined) =>
	splitLocationDisplay(value).short || null

export const hasLocationDetail = (value: string | null | undefined) =>
	locationParts(value).length > SHORT_PARTS

/** A Record's place in full: "Bugis", or "Bugis → Changi" when it went somewhere. */
export const locationLabel = (from: string | null, to: string | null) =>
	from && to ? `${from} → ${to}` : from

/** A Record's place shortened to its first two parts at each end. */
export const shortLocationLabel = (from: string | null, to: string | null) =>
	locationLabel(shortLocation(from), shortLocation(to))

/** Each level of a place from inner to outer, paired with the full place starting at that level. */
export function locationLevels(value: string | null | undefined) {
	const parts = locationParts(value)
	return parts.map((label, index) => ({
		label,
		place: parts.slice(index).join(", "),
	}))
}

/** True when `candidate` is `scope` itself or sits inside it (inner-to-outer suffix match). */
export function locationMatches(candidate: string | null | undefined, scope: string): boolean {
	const target = locationParts(scope).map(part => part.toLowerCase())
	if (!target.length) return false
	const parts = locationParts(candidate).map(part => part.toLowerCase())
	if (parts.length < target.length) return false
	const offset = parts.length - target.length
	return target.every((part, index) => parts[offset + index] === part)
}

export const recordMatchesLocation = (
	record: { location: string | null; to_location: string | null },
	scope: string,
) => locationMatches(record.location, scope) || locationMatches(record.to_location, scope)

/**
 * Expands recorded places with their outer parent places, keeping direct places ahead of derived
 * parents and deduplicating case-insensitively.
 */
export function expandKnownLocations(values: (string | null | undefined)[]): string[] {
	const seen = new Set<string>()
	const result: string[] = []
	const add = (place: string) => {
		const key = place.toLowerCase()
		if (seen.has(key)) return
		seen.add(key)
		result.push(place)
	}
	const normalized = values.map(normalizeLocation).filter((v): v is string => !!v)
	for (const place of normalized) add(place)
	for (const place of normalized)
		for (const level of locationLevels(place).slice(1)) add(level.place)
	return result
}

/**
 * Combobox suggestions for a Location input. Before a comma, matches known places (prefix matches
 * first); after a comma, also suggests inner-to-outer continuations using known outer places.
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
		const starts: string[] = []
		const contains: string[] = []
		for (const place of known) {
			const lower = place.toLowerCase()
			if (lower.startsWith(query)) starts.push(place)
			else if (lower.includes(query)) contains.push(place)
		}
		for (const place of [...starts, ...contains]) add(place)
		return result
	}

	const prefixParts = locationParts(input.slice(0, lastComma))
	const tail = input
		.slice(lastComma + 1)
		.trim()
		.toLowerCase()
	if (!prefixParts.length) {
		for (const place of known) if (!tail || place.toLowerCase().includes(tail)) add(place)
		return result
	}

	const prefix = prefixParts.join(", ")
	const prefixLower = prefixParts.map(part => part.toLowerCase())
	const prefixSet = new Set(prefixLower)
	const lastPrefixPart = prefixLower.at(-1)

	// 1. Existing known places that already match what is typed.
	for (const place of known) {
		const parts = locationParts(place).map(part => part.toLowerCase())
		if (parts.length < prefixLower.length) continue
		const samePrefix = prefixLower.every((part, i) => parts[i] === part)
		if (!samePrefix) continue
		const rest = parts.slice(prefixLower.length).join(", ")
		if (!tail || rest.includes(tail)) add(place)
	}

	// 2. Direct outer continuations for the last typed segment (e.g. "Din Tai Fung, Paradigm Mall, "
	//    -> "Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia").
	const directStarts: string[] = []
	const directContains: string[] = []
	for (const place of known) {
		const parts = locationParts(place)
		if (parts.length < 2 || parts[0]?.toLowerCase() !== lastPrefixPart) continue
		const suffixParts = parts.slice(1)
		if (suffixParts.some(part => prefixSet.has(part.toLowerCase()))) continue
		const suffix = suffixParts.join(", ")
		const lower = suffix.toLowerCase()
		if (!tail || lower.startsWith(tail)) directStarts.push(`${prefix}, ${suffix}`)
		else if (lower.includes(tail)) directContains.push(`${prefix}, ${suffix}`)
	}
	for (const place of [...directStarts, ...directContains]) add(place)

	// 3. Known outer places appended after the typed inner prefix (e.g. "Din Tai Fung, Para"
	//    -> "Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia").
	const outerStarts: string[] = []
	const outerContains: string[] = []
	for (const place of known) {
		const parts = locationParts(place)
		if (!parts.length || parts.some(part => prefixSet.has(part.toLowerCase()))) continue
		const lower = place.toLowerCase()
		if (!tail || lower.startsWith(tail)) outerStarts.push(`${prefix}, ${place}`)
		else if (lower.includes(tail)) outerContains.push(`${prefix}, ${place}`)
	}
	for (const place of [...outerStarts, ...outerContains]) add(place)

	return result
}

export type LocationTreeItem = {
	place: string
	label: string
	depth: number
	count: number
}

/**
 * Builds an outer-to-inner flat tree of all recorded places and their parents, with each node's
 * count rolling up every Record at or inside that place (including both ends of a From → To move).
 */
export function buildLocationTree(
	records: { location: string | null; to_location: string | null }[],
): LocationTreeItem[] {
	const canonical = new Map<string, string>()
	const counts = new Map<string, number>()

	// Prefer directly recorded casing before derived parent casing.
	for (const record of records)
		for (const raw of [record.location, record.to_location]) {
			const normalized = normalizeLocation(raw)
			if (!normalized) continue
			const key = normalized.toLowerCase()
			if (!canonical.has(key)) canonical.set(key, normalized)
		}

	for (const record of records) {
		const matched = new Set<string>()
		for (const raw of [record.location, record.to_location])
			for (const level of locationLevels(raw)) {
				const key = level.place.toLowerCase()
				if (!canonical.has(key)) canonical.set(key, level.place)
				matched.add(key)
			}
		for (const key of matched) counts.set(key, (counts.get(key) ?? 0) + 1)
	}

	const children = new Map<string, string[]>()
	for (const [key, place] of canonical) {
		const parts = locationParts(place)
		const parentKey = parts.length > 1 ? parts.slice(1).join(", ").toLowerCase() : ""
		const list = children.get(parentKey)
		if (list) list.push(key)
		else children.set(parentKey, [key])
	}

	const sortKeys = (keys: string[]) =>
		keys.sort((a, b) => {
			const diff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0)
			if (diff !== 0) return diff
			const labelA = locationParts(canonical.get(a))[0] ?? a
			const labelB = locationParts(canonical.get(b))[0] ?? b
			return labelA.localeCompare(labelB)
		})

	const items: LocationTreeItem[] = []
	const visit = (parentKey: string, depth: number) => {
		for (const key of sortKeys(children.get(parentKey) ?? [])) {
			const place = canonical.get(key)
			if (!place) continue
			items.push({
				place,
				label: locationParts(place)[0] ?? place,
				depth,
				count: counts.get(key) ?? 0,
			})
			visit(key, depth + 1)
		}
	}
	visit("", 0)
	return items
}
