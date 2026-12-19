// Owns: list filters in URL search params. A list names its params once in a FilterSpec; its
// parse, Clear set and active count all derive from that spec.
// Entry points: defineFilters, parseFilters, rawParams, presentParams, clearParams, countFilters.
// Invariants: never hand-write a list's parse, Clear or count; tests/logic/filter-params.test.ts
// holds each answer to its recording (filter-params.base.json).

/** URLSearchParams, or any map of the same params. */
export type ParamSource = { get(name: string): string | null | undefined }

/** `"true"` is true, `"false"` is false, anything else is no filter. */
function flagParam(value: string | null | undefined): boolean | undefined {
	return value === "true" ? true : value === "false" ? false : undefined
}

/** As `flagParam`, also reading `"1"` as true and `"0"` as false. */
function looseFlagParam(value: string | null | undefined): boolean | undefined {
	return value === "true" || value === "1"
		? true
		: value === "false" || value === "0"
			? false
			: undefined
}

/** A comma-joined id list; absent when nothing is named. */
function listParam(value: string | null | undefined): string[] | undefined {
	const ids = (value ?? "").split(",").filter(Boolean)
	return ids.length ? ids : undefined
}

/** A finite number; absent when empty or not numeric. */
function numberParam(value: string | null | undefined): number | undefined {
	if (!value) return undefined
	const number = Number(value)
	return Number.isFinite(number) ? number : undefined
}

/** Text; absent when empty. */
function textParam(value: string | null | undefined): string | undefined {
	return value || undefined
}

/** Text where `all` names nothing: the Statements list's Account. */
function accountParam(value: string | null | undefined): string | undefined {
	return value === "all" ? undefined : textParam(value)
}

const RULES = {
	text: textParam,
	number: numberParam,
	list: listParam,
	flag: flagParam,
	looseFlag: looseFlagParam,
	account: accountParam,
}

type Rule = keyof typeof RULES
type Params = Record<string, Rule>

/**
 * Where one active-filter slot reads from: a string is a param's raw value (an `account` of `all`
 * reads as none), `{ parsed }` is true when the param parses to something set.
 */
type Source = string | { parsed: string }

/**
 * - `params`: each param and how it parses. Clear removes them, and `parseFilters` reads them.
 * - `also`: params Clear removes that the list reads elsewhere; `query` and `page` unless named.
 * - `count`: the active-filter slots. A slot counts once, through its first source that is
 *   present, even when that source is empty. So `["start_date", "end_date"]` counts 0 for
 *   `start_date=` with an `end_date`, and `["monthly_budget_id", { parsed: "show_unbudgeted" }]`
 *   hides `show_unbudgeted` behind an empty `monthly_budget_id`.
 */
export type FilterSpec<P extends Params = Params> = {
	params: P
	also: readonly string[]
	count: readonly (readonly Source[])[]
}

export function defineFilters<const P extends Params>(
	spec: Pick<FilterSpec<P>, "params"> & Partial<FilterSpec<P>>,
): FilterSpec<P> {
	return { also: ["query", "page"], count: [], ...spec }
}

type Names<P extends Params> = keyof P & string

export function parseFilters<P extends Params>(
	spec: FilterSpec<P>,
	source: ParamSource,
): { [K in Names<P>]: ReturnType<(typeof RULES)[P[K]]> } {
	return Object.fromEntries(
		Object.entries(spec.params).map(([name, rule]) => [name, RULES[rule](source.get(name))]),
	) as { [K in Names<P>]: ReturnType<(typeof RULES)[P[K]]> }
}

/** Each param as the URL holds it, `null` when absent. */
export function rawParams<P extends Params>(
	spec: FilterSpec<P>,
	source: ParamSource,
): { [K in Names<P>]: string | null } {
	return Object.fromEntries(
		Object.keys(spec.params).map(name => [name, source.get(name) ?? null]),
	) as { [K in Names<P>]: string | null }
}

/** The params the URL holds with a value. */
export function presentParams<P extends Params>(
	spec: FilterSpec<P>,
	source: ParamSource,
): Partial<Record<Names<P>, string>> {
	return Object.fromEntries(
		Object.keys(spec.params).flatMap(name => {
			const value = source.get(name)
			return value ? [[name, value]] : []
		}),
	) as Partial<Record<Names<P>, string>>
}

/**
 * What `setParams` takes to drop every param of the list. `also` leads, so the Records sheet's
 * `records` stays ahead of its filters when a drill spreads this and then sets `records`.
 */
export function clearParams(spec: FilterSpec): Record<string, null> {
	return Object.fromEntries([...spec.also, ...Object.keys(spec.params)].map(name => [name, null]))
}

export function countFilters(spec: FilterSpec, source: ParamSource): number {
	const parsed: Record<string, unknown> = parseFilters(spec, source)
	const read = (from: Source) => {
		if (typeof from !== "string") return parsed[from.parsed] ? true : null
		const value = source.get(from) ?? null
		return spec.params[from] === "account" && value === "all" ? null : value
	}
	return spec.count.filter(slot => slot.map(read).find(value => value != null)).length
}
