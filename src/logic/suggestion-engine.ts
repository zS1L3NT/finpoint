// Owns: the pure suggestion model: how a bank description, time and amount point to the Record
// fields past Records chose, and the weights that tune it.
// Invariants: plain data in (SuggestionTables), chips and weights out, with no Dexie; a Location
// suggestion is one Location or a from-to pair (D-071); a model built for the same tables answers
// the same, whichever Statement it is asked about first, and the speed-ups (token groups, parsed
// clocks) never change a score, a sum's order or the order ties are met in.

import { DateTime, Settings } from "luxon"
import type { AllocationRow, CategoryRow, MonthlyBudgetRow, StatementRow } from "@/data/db"
import { expandKnownLocations, locationLabel } from "@/lib/locations"
import { noSlices, type Turn } from "@/lib/time-slices"
import { parseDatetime, pluralize } from "@/lib/utils"
import type { resolveRecordChoices } from "@/logic/record-choices"
import { descriptionSimilarity, descriptionTokens } from "@/logic/similarity"
import type { LocationValue, RuleField } from "@/types"

export const MIN_CHIP_SHARE = 0.25

/** A Record as the learner reads it: its Locations as the text a person types. */
export type LearnedRecord = ReturnType<typeof resolveRecordChoices> & {
	location: string | null
	to_location: string | null
}

export type SuggestionTables = {
	statements: StatementRow[]
	records: LearnedRecord[]
	allocations: AllocationRow[]
	categories: CategoryRow[]
	monthlyBudgets: MonthlyBudgetRow[]
}

type Group = {
	id: number
	has: Set<string>
	norm: number
	known: string[]
	knownNorm: number
	keys: string[]
}

type Example = {
	statement: StatementRow
	record: LearnedRecord
	recordIndex: number
	tokens: string[]
	group: Group
	order: number
	records: number
}

/** People chips each offer one person to add; a Location chip offers a whole place. */
export type RecordSuggestion =
	| { field: Exclude<RuleField, "location">; value: string; reason: string }
	| { field: "location"; value: LocationValue; reason: string }

/**
 * The values a Record holds for a field, as keys to count: each person on its own, and a place
 * from and to as one key, so a place is only ever suggested whole.
 */
export const FIELD_VALUES: Record<RuleField, (record: LearnedRecord) => string[]> = {
	title: r => [r.title],
	people: r => r.people,
	location: r => (r.location ? [placeKey({ from: r.location, to: r.to_location })] : []),
	category_id: r => [r.category_id],
	analytics_treatment: r =>
		r.treatment_choice.kind === "explicit" ? [r.treatment_choice.value] : [],
	monthly_budget_id: r =>
		r.monthly_budget_choice.kind === "explicit"
			? [r.monthly_budget_choice.id]
			: r.monthly_budget_choice.kind === "unbudgeted"
				? ["unbudgeted"]
				: [],
}

export const placeKey = ({ from, to }: LocationValue) => JSON.stringify([from, to])

export const fromPlaceKey = (key: string): LocationValue => {
	const [from, to] = JSON.parse(key) as [string, string | null]
	return { from, to }
}

export const keyLabel = (field: RuleField, key: string) => {
	if (field !== "location") return key
	const { from, to } = fromPlaceKey(key)
	return locationLabel(from, to) ?? key
}

const CHIP_LIMIT: Record<RuleField, number> = {
	title: 3,
	people: 3,
	location: 2,
	category_id: 2,
	analytics_treatment: 1,
	monthly_budget_id: 1,
}

const hourUnlessMidnight = (at: DateTime) => (at.hour === 0 && at.minute === 0 ? null : at.hour)

const CLOCK = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
const AROUND = 3 * 3_600_000

/**
 * A Record's datetime as milliseconds and the hour of day (null at midnight), read as Luxon reads
 * it. A plain date and time away from any clock change is read directly; anything else (a
 * skipped or repeated hour, an impossible date) goes through Luxon.
 */
function clockOf(datetime: string, direct: boolean): { ms: number; hour: number | null } {
	const found = direct ? CLOCK.exec(datetime) : null
	if (found) {
		const [year, month, day, hour, minute] = found.slice(1).map(Number) as [
			number,
			number,
			number,
			number,
			number,
		]
		const at = new Date(year, month - 1, day, hour, minute)
		const ms = at.getTime()
		if (
			year >= 100 &&
			at.getFullYear() === year &&
			at.getMonth() === month - 1 &&
			at.getDate() === day &&
			at.getHours() === hour &&
			at.getMinutes() === minute &&
			new Date(ms - AROUND).getTimezoneOffset() === at.getTimezoneOffset() &&
			new Date(ms + AROUND).getTimezoneOffset() === at.getTimezoneOffset()
		)
			return { ms, hour: hour === 0 && minute === 0 ? null : hour }
	}
	const at = parseDatetime(datetime)
	return { ms: at.toMillis(), hour: hourUnlessMidnight(at) }
}

/** `turn` is awaited between steps, so a large workspace builds in short slices. */
export async function createModel(
	{ statements, records, allocations }: SuggestionTables,
	turn: Turn = noSlices,
) {
	const { tokensOf, weight, shared, similarity, compare } = descriptionSimilarity(statements)
	await turn()

	const keyTokens = (tokens: string[]) =>
		tokens
			.filter(shared)
			.sort((a, b) => weight(b) - weight(a))
			.slice(0, 3)
	const total = (words: string[]) => words.reduce((sum, token) => sum + weight(token), 0)

	const recordsPerStatement = new Map<string, number>()
	for (const allocation of allocations)
		recordsPerStatement.set(
			allocation.statement_id,
			(recordsPerStatement.get(allocation.statement_id) ?? 0) + 1,
		)
	const statementsById = new Map(statements.map(s => [s.id, s]))
	const recordIndexes = new Map(records.map((r, i) => [r.id, i]))
	const groups = new Map<string, Group>()
	const groupOf = (tokens: string[]) => {
		const key = tokens.join(" ")
		const known = groups.get(key)
		if (known) return known
		const knownTokens = tokens.filter(shared)
		const group = {
			id: groups.size,
			has: new Set(tokens),
			norm: total(tokens),
			known: knownTokens,
			knownNorm: total(knownTokens),
			keys: keyTokens(tokens),
		}
		groups.set(key, group)
		return group
	}
	const examples: Example[] = []
	const postings = new Map<string, Example[]>()
	for (const [i, allocation] of allocations.entries()) {
		if (i % 512 === 0) await turn()
		const statement = statementsById.get(allocation.statement_id)
		const recordIndex = recordIndexes.get(allocation.record_id)
		const record = recordIndex === undefined ? undefined : records[recordIndex]
		if (!statement || !record || recordIndex === undefined) continue
		const tokens = tokensOf.get(statement.id) ?? []
		const group = groupOf(tokens)
		const example = {
			statement,
			record,
			recordIndex,
			tokens,
			group,
			order: examples.length,
			records: recordsPerStatement.get(statement.id) ?? 1,
		}
		examples.push(example)
		for (const token of group.keys) {
			const list = postings.get(token)
			if (list) list.push(example)
			else postings.set(token, [example])
		}
	}
	await turn()

	const seen = new Uint32Array(examples.length)
	const scored = new Uint32Array(groups.size)
	const scores = new Float64Array(groups.size)
	const shapes = new Float64Array(groups.size)
	let queries = 0
	const neighbours = (tokens: string[], threshold: number) => {
		queries++
		const known = tokens.filter(shared)
		const queryNorm = total(tokens)
		const knownNorm = total(known)
		const result: { example: Example; similarity: number; shape: number }[] = []
		for (const token of keyTokens(tokens))
			for (const example of postings.get(token) ?? []) {
				if (seen[example.order] === queries) continue
				seen[example.order] = queries
				const { group } = example
				if (scored[group.id] !== queries) {
					scored[group.id] = queries
					let overlap = 0
					for (const word of tokens) overlap += group.has.has(word) ? weight(word) : 0
					const scale = Math.sqrt(queryNorm * group.norm)
					scores[group.id] = scale ? overlap / scale : 0
					let kept = 0
					for (const word of known) kept += group.has.has(word) ? weight(word) : 0
					const shapeScale = Math.sqrt(knownNorm * group.knownNorm)
					shapes[group.id] = shapeScale ? kept / shapeScale : 0
				}
				const score = scores[group.id] ?? 0
				const shape = shapes[group.id] ?? 0
				if (Math.max(score, shape) >= threshold)
					result.push({ example, similarity: score, shape })
			}
		return result
	}

	const titled = new Map<string, number[]>()
	for (const [i, record] of records.entries()) {
		const key = record.title.toLowerCase()
		const list = titled.get(key)
		if (list) list.push(i)
		else titled.set(key, [i])
	}
	const firstUse = new Map<string, string>()
	for (const record of records)
		for (const person of record.people)
			if (!(record.datetime >= (firstUse.get(person) ?? "~")))
				firstUse.set(person, record.datetime)
	const people = [...firstUse].map(([person, first]) => ({
		person,
		words: descriptionTokens(person),
		first,
	}))
	await turn()

	const direct = Settings.defaultZone.type === "system"
	const ms: number[] = []
	const hours: (number | null)[] = []
	for (const [i, record] of records.entries()) {
		if (i % 1024 === 0) await turn()
		const clock = clockOf(record.datetime, direct)
		ms.push(clock.ms)
		hours.push(clock.hour)
	}

	let byDay: Map<string, LearnedRecord[]> | undefined
	const recordsOn = (day: string) => {
		if (!byDay) {
			byDay = new Map()
			for (const record of records) {
				const key = record.datetime.slice(0, 10)
				const list = byDay.get(key)
				if (list) list.push(record)
				else byDay.set(key, [record])
			}
		}
		return byDay.get(day) ?? []
	}
	let monthly: ReturnType<typeof recurringGroups> | undefined
	const recurring = () => (monthly ??= recurringGroups(keyTokens, tokensOf, statements))

	return {
		tokensOf,
		weight,
		shared,
		similarity,
		compare,
		keyTokens,
		neighbours,
		examples,
		recordsPerStatement,
		titled,
		people,
		records,
		ms,
		hours,
		recordsOn,
		recurring,
	}
}

export type Model = Awaited<ReturnType<typeof createModel>>

/** How much each signal counts when suggesting one field; learnWeights fits them per workspace. */
export type Weights = {
	/** Days after which a past Record counts half as much. */
	halfLife: number
	/** Boost for a past Statement of exactly the same amount (its square root within 15%). */
	price: number
	/** Boost for a past Record within an hour of the entered time (its square root within three
	 * hours, its inverse root further away). */
	hour: number
	/** How much Records with the typed title count against Records from similar Statements. */
	title: number
	/** How alike two bank descriptions must be to count as the same merchant. */
	threshold: number
	/** How much the same kind of payment counts when the merchant itself is new. */
	shape: number
}

export type LearnedWeights = {
	fields: Record<RuleField, Weights>
	/** Whether names in bank text have pointed to the right People in this workspace. */
	namedPeople: boolean
}

/** Neutral starting point: no signal is favoured until a workspace's own history shows it helps.
 * Also used for a field without enough history to learn from. */
export const DEFAULT_WEIGHTS: Weights = {
	halfLife: 180,
	price: 1,
	hour: 1,
	title: 1,
	threshold: 0.5,
	shape: 0,
}

const FIELD_DEFAULTS: Partial<Record<RuleField, Partial<Weights>>> = { location: { title: 0.5 } }

export const startingWeights = (field: RuleField): Weights => ({
	...DEFAULT_WEIGHTS,
	...FIELD_DEFAULTS[field],
})

export const CHOICES: { [K in keyof Weights]: number[] } = {
	halfLife: [14, 30, 60, 120, 240, 480, 100_000],
	price: [1, 2, 4, 8],
	hour: [1, 2, 4],
	title: [0, 0.5, 1, 2, 4],
	threshold: [0.35, 0.5, 0.7],
	shape: [0, 0.1, 0.3, 1],
}

/** Replays needed before a field's weights move away from the defaults. */
export const MIN_CASES = 20

/** Most recent Records replayed when learning; older ones still serve as history. */
export const LEARN_SAMPLE = 300

export type Clue = {
	record: LearnedRecord
	recordIndex: number
	similarity: number
	shape: number
	days: number
	price: "same" | "near" | "other"
	hours: number | null
	recordsPerStatement: number
}

export type Evidence = {
	statements: Clue[]
	titled: { record: LearnedRecord; recordIndex: number; days: number }[]
}

export function gather(
	model: Model,
	input: {
		statements: StatementRow[]
		title?: string
		datetime?: string
		before?: string
		exclude?: string
	},
): Evidence {
	const now = input.before
		? parseDatetime(input.before)
		: DateTime.max(
				DateTime.now(),
				...input.statements.map(s => parseDatetime(s.datetime)).filter(d => d.isValid),
			)
	const usable = (record: LearnedRecord) =>
		record.id !== input.exclude && (!input.before || record.datetime < input.before)
	const nowMs = now.toMillis()
	const days = (recordIndex: number) =>
		Math.max(0, (nowMs - (model.ms[recordIndex] ?? nowMs)) / 86_400_000)
	const at = input.datetime ? parseDatetime(input.datetime.replace("T", " ")) : null
	const hour = at?.isValid ? hourUnlessMidnight(at) : null

	const statements: Clue[] = []
	for (const statement of input.statements) {
		const tokens = model.tokensOf.get(statement.id) ?? descriptionTokens(statement.description)
		for (const { example, similarity, shape } of model.neighbours(
			tokens,
			Math.min(...CHOICES.threshold),
		)) {
			if (!usable(example.record)) continue
			if (Math.sign(statement.amount) !== Math.sign(example.statement.amount)) continue
			const ratio =
				statement.amount && example.statement.amount
					? Math.abs(Math.log(statement.amount / example.statement.amount))
					: 1
			const then = model.hours[example.recordIndex] ?? null
			const gap = hour === null || then === null ? null : Math.abs(hour - then)
			statements.push({
				record: example.record,
				recordIndex: example.recordIndex,
				similarity,
				shape,
				days: days(example.recordIndex),
				price:
					Math.abs(statement.amount - example.statement.amount) < 0.005
						? "same"
						: ratio < 0.15
							? "near"
							: "other",
				hours: gap === null ? null : Math.min(gap, 24 - gap),
				recordsPerStatement: example.records,
			})
		}
	}
	const titled = (model.titled.get(input.title?.trim().toLowerCase() ?? "") ?? []).flatMap(
		recordIndex => {
			const record = model.records[recordIndex]
			return record && usable(record)
				? [{ record, recordIndex, days: days(recordIndex) }]
				: []
		},
	)
	return { statements, titled }
}

export function weigh(clue: Clue, w: Weights) {
	const [likeness, trust] =
		clue.similarity >= w.threshold
			? [clue.similarity, 1]
			: clue.shape >= w.threshold
				? [clue.shape, w.shape]
				: [0, 0]
	if (!trust) return 0
	const price = clue.price === "same" ? w.price : clue.price === "near" ? Math.sqrt(w.price) : 1
	const hour =
		clue.hours === null
			? 1
			: clue.hours <= 1
				? w.hour
				: clue.hours <= 3
					? Math.sqrt(w.hour)
					: 1 / Math.sqrt(w.hour)
	return (
		(likeness ** 2 * trust * 0.5 ** (clue.days / w.halfLife) * price * hour) /
		clue.recordsPerStatement
	)
}

type Tally = {
	total: number
	values: Map<string, { weight: number; records: Set<string>; latest: LearnedRecord }>
}

function tally(field: RuleField, clues: { record: LearnedRecord; weight: number }[]): Tally {
	const result: Tally = { total: 0, values: new Map() }
	for (const { record, weight } of clues) {
		if (!weight) continue
		result.total += weight
		for (const value of FIELD_VALUES[field](record)) {
			const entry = result.values.get(value) ?? {
				weight: 0,
				records: new Set(),
				latest: record,
			}
			entry.weight += weight
			entry.records.add(record.id)
			if (record.datetime > entry.latest.datetime) entry.latest = record
			result.values.set(value, entry)
		}
	}
	return result
}

function rank(evidence: Evidence, field: RuleField, w: Weights) {
	const byStatements = tally(
		field,
		evidence.statements.map(clue => ({ record: clue.record, weight: weigh(clue, w) })),
	)
	const byTitle =
		field === "title"
			? undefined
			: tally(
					field,
					evidence.titled.map(({ record, days }) => ({
						record,
						weight: 0.5 ** (days / w.halfLife),
					})),
				)
	const sources = [
		{ tally: byStatements, weight: 1, kind: "like" },
		{ tally: byTitle, weight: byStatements.total ? w.title : 1, kind: "titled" },
	].flatMap(source =>
		source.tally?.total && source.weight ? [{ ...source, tally: source.tally }] : [],
	)
	const scale = sources.reduce((sum, source) => sum + source.weight, 0)
	const scores = new Map<string, { score: number; lead: number; reason: string }>()
	for (const source of sources)
		for (const [value, entry] of source.tally.values) {
			const share = (entry.weight / source.tally.total) * (source.weight / scale)
			const current = scores.get(value) ?? { score: 0, lead: 0, reason: "" }
			scores.set(value, {
				score: current.score + share,
				...(share > current.lead
					? {
							lead: share,
							reason: `Learned from ${pluralize(entry.records.size, "past Record")} ${source.kind} “${entry.latest.title}”`,
						}
					: { lead: current.lead, reason: current.reason }),
			})
		}
	return [...scores.entries()].sort(([, a], [, b]) => b.score - a.score)
}

export function allocatedStatements(tables: SuggestionTables) {
	const statements = new Map(tables.statements.map(s => [s.id, s]))
	const allocated = new Map<string, StatementRow[]>()
	for (const allocation of tables.allocations) {
		const statement = statements.get(allocation.statement_id)
		if (!statement) continue
		const list = allocated.get(allocation.record_id)
		if (list) list.push(statement)
		else allocated.set(allocation.record_id, [statement])
	}
	return allocated
}

export const byDate = (records: LearnedRecord[]) =>
	[...records].sort((a, b) => a.datetime.localeCompare(b.datetime))

export function namedPeople(model: Model, statements: StatementRow[], before?: string) {
	const descriptions = statements.map(s => new Set(descriptionTokens(s.description)))
	return model.people
		.filter(
			({ words, first }) =>
				(!before || first < before) &&
				words.length > 0 &&
				descriptions.some(found => words.every(word => found.has(word))),
		)
		.map(({ person }) => person)
}

function companionsOf(model: Model, chosen: string[], before?: string) {
	if (!chosen.length) return []
	const shared = model.records.filter(
		r => (!before || r.datetime < before) && r.people.some(p => chosen.includes(p)),
	)
	const counts = new Map<string, number>()
	for (const record of shared)
		for (const person of record.people)
			if (!chosen.includes(person)) counts.set(person, (counts.get(person) ?? 0) + 1)
	return [...counts]
		.filter(([, count]) => count >= 2 && count / shared.length >= MIN_CHIP_SHARE)
		.sort(([, a], [, b]) => b - a)
		.slice(0, CHIP_LIMIT.people)
		.map(([value]) => ({ value, reason: `Often with ${chosen.join(", ")}` }))
}

/**
 * Ranks every field value the matching past Records used and offers the leaders as chips with
 * their reasons. Replays pass `before` and `exclude` so only earlier Records count, and skip the
 * recurring check.
 */
export function suggest(
	model: Model,
	{ categories, monthlyBudgets }: SuggestionTables,
	weights: LearnedWeights,
	input: {
		statements: StatementRow[]
		title?: string
		datetime?: string
		people?: string[]
		before?: string
		exclude?: string
	},
) {
	const evidence = gather(model, input)
	const active = new Set(monthlyBudgets.filter(b => !b.archived).map(b => b.id))
	const known = new Set(categories.map(c => c.id))
	const chips: RecordSuggestion[] = []
	const ranked = { title: [] as string[], location: [] as string[] }
	for (const field of Object.keys(FIELD_VALUES) as RuleField[]) {
		const sorted = rank(evidence, field, weights.fields[field]).filter(([value]) =>
			field === "category_id"
				? known.has(value)
				: field === "monthly_budget_id"
					? value === "unbudgeted" || active.has(value)
					: true,
		)
		if (field === "title") ranked.title = sorted.map(([value]) => value)
		if (field === "location") {
			const day = input.datetime?.slice(0, 10)
			const sameDay =
				day && !input.before
					? model
							.recordsOn(day)
							.filter(record => record.id !== input.exclude)
							.flatMap(record => [record.location, record.to_location])
					: []
			ranked.location = expandKnownLocations([
				...sorted.flatMap(([key]) => {
					const { from, to } = fromPlaceKey(key)
					return to === null ? [from] : [from, to]
				}),
				...sameDay,
			])
		}
		for (const [value, { score, reason }] of sorted.slice(0, CHIP_LIMIT[field]))
			if (score >= MIN_CHIP_SHARE)
				chips.push(
					field === "location"
						? { field, value: fromPlaceKey(value), reason }
						: { field, value, reason },
				)
	}

	const named = weights.namedPeople ? namedPeople(model, input.statements, input.before) : []
	const leading = [
		...named.map(value => ({ value, reason: "Named in the Statement" })),
		...companionsOf(model, input.people ?? [], input.before).filter(
			c => !named.includes(c.value),
		),
	]
	if (leading.length) {
		const lead = new Set(leading.map(l => l.value))
		const at = chips.findIndex(c => c.field === "people")
		const rest = chips.filter(c => !(c.field === "people" && lead.has(c.value)))
		rest.splice(
			at < 0 ? rest.length : at,
			0,
			...leading.map(item => ({ field: "people" as const, ...item })),
		)
		chips.splice(0, chips.length, ...rest)
	}

	const today = DateTime.now()
	const group =
		input.before || chips.some(c => c.field === "monthly_budget_id")
			? undefined
			: model
					.recurring()
					.find(
						g =>
							!(today.diff(g.last, "days").days > 70) &&
							input.statements.some(s => g.ids.has(s.id)),
					)
	if (group) {
		const counts = new Map<string, number>()
		for (const example of model.examples)
			if (group.ids.has(example.statement.id) && example.record.monthly_budget_id)
				counts.set(
					example.record.monthly_budget_id,
					(counts.get(example.record.monthly_budget_id) ?? 0) + 1,
				)
		const usual = [...counts.entries()]
			.filter(([id]) => active.has(id))
			.sort(([, a], [, b]) => b - a)[0]?.[0]
		if (usual)
			chips.push({ field: "monthly_budget_id", value: usual, reason: "Charged every month" })
	}

	return { chips, ranked }
}

/** Monthly charges: negative Statements of one Account and wording, steady and a month apart. */
function recurringGroups(
	keyTokens: (tokens: string[]) => string[],
	tokensOf: Map<string, string[]>,
	statements: StatementRow[],
) {
	const groups = new Map<string, StatementRow[]>()
	for (const statement of statements) {
		if (statement.amount >= 0) continue
		const words = keyTokens(tokensOf.get(statement.id) ?? [])
			.slice(0, 2)
			.join(" ")
		if (!words) continue
		const key = `${statement.account_id} ${words}`
		groups.set(key, [...(groups.get(key) ?? []), statement])
	}
	return [...groups.entries()].flatMap(([key, rows]) => {
		const recent = rows.toSorted((a, b) => a.datetime.localeCompare(b.datetime)).slice(-4)
		if (recent.length < 3) return []
		const dates = recent.map(s => parseDatetime(s.datetime))
		const monthly = dates.slice(1).every((date, i) => {
			const gap = date.diff(dates[i] ?? date, "days").days
			return gap >= 20 && gap <= 40
		})
		const amounts = recent.map(s => Math.abs(s.amount)).sort((a, b) => a - b)
		const median = amounts[Math.floor(amounts.length / 2)] ?? 0
		const steady = amounts.every(amount => Math.abs(amount - median) <= median * 0.25)
		const last = dates.at(-1)
		if (!monthly || !steady || !last) return []
		return [{ key, last, ids: new Set(rows.map(s => s.id)) }]
	})
}
