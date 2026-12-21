// Owns: fitting each field's Weights to a workspace by replaying its sampled Records against
// earlier Records only.
// Invariants: a replayed Record is scored exactly as the engine's `weigh`, tally and chip threshold
// score it (the same products and sums in the same order, ties met in the same order), only from
// columns of numbers instead of objects. A trial equal to the current weights, and a title weight
// no replayed Record has a titled Record to use, change no answer and are not scored.

import type { StatementRow } from "@/data/db"
import { noSlices, type Turn } from "@/lib/time-slices"
import {
	CHOICES,
	type Evidence,
	FIELD_VALUES,
	gather,
	type LearnedRecord,
	type LearnedWeights,
	MIN_CASES,
	MIN_CHIP_SHARE,
	type Model,
	namedPeople,
	startingWeights,
	type Weights,
} from "@/logic/suggestion-engine"
import type { RuleField } from "@/types"

type Columns = {
	size: number
	record: Int32Array
	similarity: Float64Array
	shape: Float64Array
	similarity2: Float64Array
	shape2: Float64Array
	days: Float64Array
	price: Uint8Array
	hours: Uint8Array
	records: Float64Array
	titledSize: number
	titledRecord: Int32Array
	titledDays: Float64Array
	decay: Decay
	titledDecay: Decay
}

/** `0.5 ** (days / halfLife)` for every clue at one half-life, kept until another is asked for. */
type Decay = { halfLife: number; values: Float64Array }

const PRICES = { same: 0, near: 1, other: 2 }

const hourClass = (hours: number | null) =>
	hours === null ? 0 : hours <= 1 ? 1 : hours <= 3 ? 2 : 3

function columnsOf({ statements, titled }: Evidence): Columns {
	const size = statements.length
	const columns: Columns = {
		size,
		record: new Int32Array(size),
		similarity: new Float64Array(size),
		shape: new Float64Array(size),
		similarity2: new Float64Array(size),
		shape2: new Float64Array(size),
		days: new Float64Array(size),
		price: new Uint8Array(size),
		hours: new Uint8Array(size),
		records: new Float64Array(size),
		titledSize: titled.length,
		titledRecord: new Int32Array(titled.length),
		titledDays: new Float64Array(titled.length),
		decay: { halfLife: Number.NaN, values: new Float64Array(size) },
		titledDecay: { halfLife: Number.NaN, values: new Float64Array(titled.length) },
	}
	for (const [i, clue] of statements.entries()) {
		columns.record[i] = clue.recordIndex
		columns.similarity[i] = clue.similarity
		columns.shape[i] = clue.shape
		columns.similarity2[i] = clue.similarity ** 2
		columns.shape2[i] = clue.shape ** 2
		columns.days[i] = clue.days
		columns.price[i] = PRICES[clue.price]
		columns.hours[i] = hourClass(clue.hours)
		columns.records[i] = clue.recordsPerStatement
	}
	for (const [i, { recordIndex, days }] of titled.entries()) {
		columns.titledRecord[i] = recordIndex
		columns.titledDays[i] = days
	}
	return columns
}

function decayed(cache: Decay, days: Float64Array, halfLife: number) {
	if (cache.halfLife !== halfLife) {
		for (let i = 0; i < days.length; i++) cache.values[i] = 0.5 ** ((days[i] ?? 0) / halfLife)
		cache.halfLife = halfLife
	}
	return cache.values
}

/** One field's values as numbers: each Record's values in `flat`, cut at `start`. */
type Values = {
	ids: Map<string, number>
	start: Int32Array
	flat: Int32Array
}

function valuesOf(field: RuleField, records: LearnedRecord[]): Values {
	const ids = new Map<string, number>()
	const start = new Int32Array(records.length + 1)
	const flat: number[] = []
	for (const [i, record] of records.entries()) {
		start[i] = flat.length
		for (const value of FIELD_VALUES[field](record)) {
			let id = ids.get(value)
			if (id === undefined) {
				id = ids.size
				ids.set(value, id)
			}
			flat.push(id)
		}
	}
	start[records.length] = flat.length
	return { ids, start, flat: Int32Array.from(flat) }
}

/** What one prediction works in: a running score per value, and the order values were met. */
type Scratch = {
	score: Float64Array
	met: Int32Array
	order: Int32Array
	weight: Float64Array
	round: number
}

/** The value the engine would offer first for this evidence, or -1 for none. */
function predict(
	columns: Columns,
	field: RuleField,
	values: Values,
	empty: number,
	scratch: Scratch,
	w: Weights,
): number {
	const { start, flat } = values
	const { score, met, order, weight } = scratch
	const round = ++scratch.round
	let count = 0
	const decay = decayed(columns.decay, columns.days, w.halfLife)
	const sqrtPrice = Math.sqrt(w.price)
	const sqrtHour = Math.sqrt(w.hour)
	const farHour = 1 / Math.sqrt(w.hour)

	let total = 0
	for (let i = 0; i < columns.size; i++) {
		let likeness: number
		let trust: number
		if ((columns.similarity[i] ?? 0) >= w.threshold) {
			likeness = columns.similarity2[i] ?? 0
			trust = 1
		} else if ((columns.shape[i] ?? 0) >= w.threshold) {
			likeness = columns.shape2[i] ?? 0
			trust = w.shape
		} else {
			weight[i] = 0
			continue
		}
		if (!trust) {
			weight[i] = 0
			continue
		}
		const priced = columns.price[i]
		const hours = columns.hours[i]
		const price = priced === 0 ? w.price : priced === 1 ? sqrtPrice : 1
		const hour = hours === 0 ? 1 : hours === 1 ? w.hour : hours === 2 ? sqrtHour : farHour
		const result =
			(likeness * trust * (decay[i] ?? 0) * price * hour) / (columns.records[i] ?? 1)
		weight[i] = result
		total += result
	}
	let fromStatements = 0
	if (total) {
		for (let i = 0; i < columns.size; i++) {
			const result = weight[i] ?? 0
			if (!result) continue
			const record = columns.record[i] ?? 0
			const share = (result / total) * 1
			for (let k = start[record] ?? 0; k < (start[record + 1] ?? 0); k++) {
				const value = flat[k] ?? 0
				if (met[value] !== round) {
					met[value] = round
					score[value] = 0
					order[count++] = value
				}
				score[value] = (score[value] ?? 0) + share
			}
		}
		fromStatements = 1
	}

	let fromTitle = 0
	if (field !== "title" && columns.titledSize) {
		const titled = decayed(columns.titledDecay, columns.titledDays, w.halfLife)
		let sum = 0
		for (let i = 0; i < columns.titledSize; i++) sum += titled[i] ?? 0
		if (sum) {
			const counted = fromStatements ? w.title : 1
			for (let i = 0; i < columns.titledSize; i++) {
				const result = titled[i] ?? 0
				if (!result) continue
				const record = columns.titledRecord[i] ?? 0
				const share = (result / sum) * counted
				for (let k = start[record] ?? 0; k < (start[record + 1] ?? 0); k++) {
					const value = flat[k] ?? 0
					if (met[value] !== round) {
						met[value] = round
						score[value] = 0
						order[count++] = value
					}
					score[value] = (score[value] ?? 0) + share
				}
			}
			fromTitle = counted
		}
	}

	let best = -1
	let top = 0
	for (let k = 0; k < count; k++) {
		const value = order[k] ?? 0
		const scored = score[value] ?? 0
		if (scored > top) {
			top = scored
			best = value
		}
	}
	const scale = fromStatements + fromTitle
	return best >= 0 && best !== empty && scale && top / scale >= MIN_CHIP_SHARE ? best : -1
}

type Relevant = { actual: number[]; columns: Columns }

/**
 * Fits each field's weights by replaying sampled Records against earlier Records only. A fit stays
 * only if it also does at least as well as the defaults on the newest quarter. `turn` is awaited
 * between steps, so the fit can run in short slices.
 */
export async function learnWeights(
	model: Model,
	sample: LearnedRecord[],
	allocated: Map<string, StatementRow[]>,
	turn: Turn = noSlices,
): Promise<LearnedWeights> {
	const cases: { record: LearnedRecord; statements: StatementRow[]; columns: Columns }[] = []
	for (const record of sample) {
		await turn()
		const statements = allocated.get(record.id) ?? []
		const evidence = gather(model, {
			statements,
			title: record.title,
			datetime: record.datetime,
			before: record.datetime,
			exclude: record.id,
		})
		cases.push({ record, statements, columns: columnsOf(evidence) })
	}
	const widest = cases.reduce((most, { columns }) => Math.max(most, columns.size), 0)

	const fields = {} as Record<RuleField, Weights>
	for (const field of Object.keys(FIELD_VALUES) as RuleField[]) {
		await turn()
		const values = valuesOf(field, model.records)
		const relevant: Relevant[] = []
		for (const { record, statements, columns } of cases) {
			const own = FIELD_VALUES[field](record)
			if (!own.length || (field === "title" && !statements.length)) continue
			const actual = own.map(value => {
				let id = values.ids.get(value)
				if (id === undefined) {
					id = values.ids.size
					values.ids.set(value, id)
				}
				return id
			})
			relevant.push({ actual, columns })
		}
		const empty = values.ids.get("") ?? -1
		const scratch: Scratch = {
			score: new Float64Array(values.ids.size),
			met: new Int32Array(values.ids.size),
			order: new Int32Array(values.ids.size),
			weight: new Float64Array(widest),
			round: 0,
		}

		const hits = async (list: Relevant[], w: Weights) => {
			let found = 0
			for (const { actual, columns } of list) {
				await turn()
				const offered = predict(columns, field, values, empty, scratch, w)
				const answer = offered >= 0 ? offered : empty
				if (answer >= 0 && actual.includes(answer)) found++
			}
			return found
		}
		const train = relevant.slice(0, Math.floor(relevant.length * 0.75))
		const check = relevant.slice(train.length)
		const titled = field !== "title" && train.some(({ columns }) => columns.titledSize > 0)
		const starting = startingWeights(field)
		let weights = starting
		if (train.length >= MIN_CASES) {
			const scored = new Map<string, number>()
			let best = await hits(train, weights)
			const margin = Math.max(2, train.length * 0.02)
			for (let pass = 0; pass < 2; pass++)
				for (const key of Object.keys(CHOICES) as (keyof Weights)[])
					for (const choice of CHOICES[key]) {
						if (best + margin >= train.length) break
						if (choice === weights[key] || (key === "title" && !titled)) continue
						const trial = { ...weights, [key]: choice }
						const tried = Object.values(trial).join()
						const score = scored.get(tried) ?? (await hits(train, trial))
						scored.set(tried, score)
						if (score > best + margin) {
							best = score
							weights = trial
						}
					}
			if (
				weights !== starting &&
				(await hits(check, weights)) < (await hits(check, starting))
			)
				weights = starting
		}
		fields[field] = weights
	}

	let right = 0
	let wrong = 0
	for (const { record, statements } of cases) {
		await turn()
		for (const person of namedPeople(model, statements, record.datetime))
			if (record.people.includes(person)) right++
			else wrong++
	}
	return { fields, namedPeople: right >= wrong }
}
