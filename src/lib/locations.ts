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

/** The innermost place name ("Camp5" or "Paradigm Mall"), for compact triggers. */
export const locationName = (value: string | null | undefined) => locationParts(value)[0] ?? null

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

function matchesSegmentStart(segment: string, query: string): boolean {
	const lower = segment.toLowerCase()
	return lower.startsWith(query) || lower.split(/\s+/).some(word => word.startsWith(query))
}

/**
 * Combobox suggestions for a Location input. Before a comma, matches known places (prefix matches
 * first); after a comma, suggests inner-to-outer continuations whose next segment starts with the
 * typed tail (never inventing containment from a deeper substring).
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
	const directWordStarts: string[] = []
	for (const place of known) {
		const parts = locationParts(place)
		if (parts.length < 2 || parts[0]?.toLowerCase() !== lastPrefixPart) continue
		const suffixParts = parts.slice(1)
		if (suffixParts.some(part => prefixSet.has(part.toLowerCase()))) continue
		const nextHead = suffixParts[0] ?? ""
		const suffix = suffixParts.join(", ")
		if (!tail || nextHead.toLowerCase().startsWith(tail))
			directStarts.push(`${prefix}, ${suffix}`)
		else if (matchesSegmentStart(nextHead, tail)) directWordStarts.push(`${prefix}, ${suffix}`)
	}
	for (const place of [...directStarts, ...directWordStarts]) add(place)

	// 3. Known outer places appended after the typed inner prefix, matching only on the next
	//    segment's start and ranking parent places ahead of leaf places.
	const parents = new Set<string>()
	for (const place of known)
		for (const level of locationLevels(place).slice(1)) parents.add(level.place.toLowerCase())

	const parentHits: string[] = []
	const otherHits: string[] = []
	for (const place of known) {
		const parts = locationParts(place)
		if (!parts.length || parts.some(part => prefixSet.has(part.toLowerCase()))) continue
		const head = parts[0] ?? ""
		if (tail && !matchesSegmentStart(head, tail)) continue
		const candidate = `${prefix}, ${place}`
		if (parents.has(place.toLowerCase())) parentHits.push(candidate)
		else otherHits.push(candidate)
	}
	for (const place of [...parentHits, ...otherHits]) add(place)

	return result
}

export type LocationTreeItem = {
	place: string
	label: string
	/** Outer ancestor chain collapsed into this row (e.g. "Johor Bahru, Malaysia"). */
	context: string | null
	parentPlace: string | null
	depth: number
	count: number
	/** Records recorded directly at this exact place (not at a child venue inside it). */
	directCount: number
	hasChildren: boolean
	isLast: boolean
	/** For each ancestor level above this row, true when that ancestor was the last sibling. */
	ancestorLast: boolean[]
}

export type LocationListItem = {
	place: string
	label: string
	context: string | null
	count: number
}

function indexLocations(records: { location: string | null; to_location: string | null }[]) {
	const canonical = new Map<string, string>()
	const counts = new Map<string, number>()
	const directCounts = new Map<string, number>()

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
		const direct = new Set<string>()
		for (const raw of [record.location, record.to_location]) {
			const normalized = normalizeLocation(raw)
			if (normalized) direct.add(normalized.toLowerCase())
			for (const level of locationLevels(raw)) {
				const key = level.place.toLowerCase()
				if (!canonical.has(key)) canonical.set(key, level.place)
				matched.add(key)
			}
		}
		for (const key of matched) counts.set(key, (counts.get(key) ?? 0) + 1)
		for (const key of direct) directCounts.set(key, (directCounts.get(key) ?? 0) + 1)
	}

	return { canonical, counts, directCounts }
}

/**
 * Builds an outer-to-inner browse tree of recorded places and their parents. Single-child chains
 * with no direct Records collapse into their child with the skipped outer path as `context`, while
 * each node carries both rolled-up `count` and exact `directCount`.
 */
export function buildLocationTree(
	records: { location: string | null; to_location: string | null }[],
): LocationTreeItem[] {
	const { canonical, counts, directCounts } = indexLocations(records)

	const children = new Map<string, string[]>()
	for (const [key, place] of canonical) {
		const parts = locationParts(place)
		const parentKey = parts.length > 1 ? parts.slice(1).join(", ").toLowerCase() : ""
		const list = children.get(parentKey)
		if (list) list.push(key)
		else children.set(parentKey, [key])
	}

	const collapse = (key: string): { key: string; context: string | null } => {
		let current = key
		const skipped: string[] = []
		while ((directCounts.get(current) ?? 0) === 0) {
			const kids = children.get(current) ?? []
			if (kids.length !== 1 || !kids[0]) break
			const place = canonical.get(current) ?? current
			skipped.unshift(locationParts(place)[0] ?? place)
			current = kids[0]
		}
		return { key: current, context: skipped.length ? skipped.join(", ") : null }
	}

	const sortCollapsed = (keys: string[]) =>
		keys.map(collapse).sort((a, b) => {
			const diff = (counts.get(b.key) ?? 0) - (counts.get(a.key) ?? 0)
			if (diff !== 0) return diff
			const labelA = locationParts(canonical.get(a.key))[0] ?? a.key
			const labelB = locationParts(canonical.get(b.key))[0] ?? b.key
			return labelA.localeCompare(labelB)
		})

	const items: LocationTreeItem[] = []
	const visit = (
		parentKey: string,
		parentPlace: string | null,
		depth: number,
		ancestorLast: boolean[],
	) => {
		const entries = sortCollapsed(children.get(parentKey) ?? [])
		entries.forEach((entry, index) => {
			const place = canonical.get(entry.key)
			if (!place) return
			const childKeys = children.get(entry.key) ?? []
			const isLast = index === entries.length - 1
			items.push({
				place,
				label: locationParts(place)[0] ?? place,
				context: entry.context,
				parentPlace,
				depth,
				count: counts.get(entry.key) ?? 0,
				directCount: directCounts.get(entry.key) ?? 0,
				hasChildren: childKeys.length > 0,
				isLast,
				ancestorLast,
			})
			visit(entry.key, place, depth + 1, [...ancestorLast, isLast])
		})
	}
	visit("", null, 0, [])
	return items
}

/**
 * Flat frequency-sorted list of every recorded place and ancestor (including chains collapsed in
 * the browse tree), for contextual search in the Location filter.
 */
export function buildLocationList(
	records: { location: string | null; to_location: string | null }[],
): LocationListItem[] {
	const { canonical, counts } = indexLocations(records)
	return [...canonical.entries()]
		.map(([key, place]) => {
			const parts = locationParts(place)
			return {
				place,
				label: parts[0] ?? place,
				context: parts.length > 1 ? parts.slice(1).join(", ") : null,
				count: counts.get(key) ?? 0,
			}
		})
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}
