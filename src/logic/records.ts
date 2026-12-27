// Owns: Record reads and writes, the Record read model and the Records list filters.
// Invariants: updateRecord throws ConflictError when storage holds a newer revision than the editor
// opened; createMatchingRecords is all or none; a Record in another currency holds an amount in it for
// every Allocation, and Mismatch still compares base values; a new Monthly Budget choice must be
// active, but a Record keeps an archived one; an Allocation may run against its Statement and take it
// over, but a Statement with nothing left takes no new one (D-106); People list by frequency (D-079).

import { db, type RecordRow } from "@/data/db"
import { canUseMonthlyBudget, TREATMENT_VALUES } from "@/lib/analytics"
import {
	baseCurrency,
	type ForeignCurrency,
	isForeignCurrency,
	type Money,
	roundCurrency,
} from "@/lib/currencies"
import {
	type LocationIndex,
	locationLabel,
	normalizeLocation,
	partsText,
	shortParts,
} from "@/lib/locations"
import { round2 } from "@/lib/utils"
import { compareRecords, contribution } from "@/logic/analytics"
import { duplicateStatementIds } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import {
	incompleteBadges,
	isIncompleteRecord,
	pendingStatementIds,
	tallyAllocations,
} from "@/logic/incomplete-records"
import { loadLocations, placeLocation, pruneLocations } from "@/logic/locations"
import { pendingPairs } from "@/logic/pending-copies"
import { resolveRecordChoices } from "@/logic/record-choices"
import { inferRecordDatetime } from "@/logic/record-defaults"
import { inPeriod, inputToStored, newId } from "@/logic/shared"
import {
	allocableAmount,
	allocableNativeAmount,
	compareStatements,
	enrichStatement,
	isOverAllocated,
	tallyStatementAllocations,
} from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type {
	Allocation,
	Record as AppRecord,
	MonthlyBudgetChoice,
	Statement,
	TreatmentChoice,
} from "@/types"

export type RecordDetail = AppRecord & {
	statements: Array<Statement & { pivot: Allocation }>
}

export type RecordFilters = {
	query?: string | null
	/** A Location id: Records there or anywhere inside it. */
	location?: string | null
	exclude_budget_id?: string | null
	start_date?: string | null
	end_date?: string | null
	min_amount?: number
	max_amount?: number
	is_allocated?: boolean
	category_ids?: string[] | null
	monthly_budget_id?: string | null
	show_unbudgeted?: boolean
	effective_income?: boolean
	effective_spending?: boolean
	effective_contributions?: boolean
	effective_withdrawals?: boolean
	treatment?: string | null
}

/**
 * The Records list's URL filters; `query` is read separately. Flags also read `"1"` and `"0"`,
 * which links to this list have always accepted.
 */
export const RECORD_FILTERS = defineFilters({
	params: {
		location: "text",
		start_date: "text",
		end_date: "text",
		min_amount: "number",
		max_amount: "number",
		is_allocated: "looseFlag",
		category_ids: "list",
		monthly_budget_id: "text",
		show_unbudgeted: "looseFlag",
		effective_income: "looseFlag",
		effective_spending: "looseFlag",
		effective_contributions: "looseFlag",
		effective_withdrawals: "looseFlag",
		treatment: "text",
	},
	count: [
		["query"],
		["location"],
		["start_date", "end_date"],
		["min_amount", "max_amount"],
		["is_allocated"],
		[{ parsed: "category_ids" }],
		["monthly_budget_id", { parsed: "show_unbudgeted" }],
		["treatment"],
		[{ parsed: "effective_income" }],
		[{ parsed: "effective_spending" }],
		[{ parsed: "effective_contributions" }],
		[{ parsed: "effective_withdrawals" }],
	],
})

export function parseRecordFilters(params: ParamSource): RecordFilters {
	return parseFilters(RECORD_FILTERS, params)
}

export class ConflictError extends Error {
	constructor(message: string) {
		super(message)
		this.name = "ConflictError"
	}
}

function subtitle(
	row: Pick<RecordRow, "people" | "location_id" | "to_location_id">,
	index: LocationIndex,
) {
	const short = (id: string | null) => partsText(shortParts(index.parts(id)))
	const place = locationLabel(short(row.location_id), short(row.to_location_id))
	return (
		[row.people.length ? `w/ ${row.people.join(", ")}` : "", place ? `@ ${place}` : ""]
			.filter(Boolean)
			.join(" ") || null
	)
}

function byFrequency(records: Pick<RecordRow, "people">[]) {
	const counts = new Map<string, number>()
	for (const record of records)
		for (const person of record.people) counts.set(person, (counts.get(person) ?? 0) + 1)
	return (people: Iterable<string>) =>
		[...people].sort(
			(a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
		)
}

async function loadRecordContext() {
	const index = await loadLocations()
	const categories = new Map((await db.categories.toArray()).map(c => [c.id, c]))
	const monthlyBudgets = new Map((await db.monthly_budgets.toArray()).map(b => [b.id, b]))
	const byRecord = tallyAllocations(await db.allocations.toArray(), await pendingStatementIds())
	const records = await db.records.toArray()
	return { index, categories, monthlyBudgets, byRecord, records, ordered: byFrequency(records) }
}

type RecordContext = Awaited<ReturnType<typeof loadRecordContext>>

function missingCategory(id: string) {
	return {
		id,
		name: id,
		icon: "circle-question-mark",
		color: "#9E9E9E",
		parent_category_id: null,
		analytics_treatment: "automatic" as const,
		default_monthly_budget_id: null,
		can_delete: false,
		records_count: 0,
		default_monthly_budget: null,
	}
}

function resolveRecords(rows: RecordRow[], context: RecordContext) {
	return rows.map(stored =>
		resolveRecordChoices(
			{ ...stored, people: context.ordered(stored.people) },
			context.categories.get(stored.category_id),
		),
	)
}

function hydrateRecords(rows: ReturnType<typeof resolveRecords>, context: RecordContext) {
	const { index, categories, monthlyBudgets, byRecord } = context
	return rows.map(row => {
		const entry = byRecord.get(row.id)
		const category = categories.get(row.category_id)
		const allocation = {
			allocated_amount: entry?.sum ?? 0,
			allocated_native_amount: row.currency && (entry?.native ?? 0),
			allocation_count: entry?.count ?? 0,
			pending_statement_count: entry?.pending ?? 0,
			is_incomplete: isIncompleteRecord(row.amount, entry),
		}
		return {
			...row,
			...allocation,
			incomplete_reasons: incompleteBadges({ ...row, ...allocation }),
			location: index.text(row.location_id),
			to_location: index.text(row.to_location_id),
			location_parts: index.parts(row.location_id),
			to_location_parts: index.parts(row.to_location_id),
			subtitle: subtitle(row, index),
			category: category
				? {
						...category,
						can_delete: false,
						records_count: 0,
						default_monthly_budget: category.default_monthly_budget_id
							? (monthlyBudgets.get(category.default_monthly_budget_id) ?? null)
							: null,
					}
				: missingCategory(row.category_id),
			monthly_budget: row.monthly_budget_id
				? (monthlyBudgets.get(row.monthly_budget_id) ?? null)
				: null,
		}
	})
}

export async function enrichRecords(rows: RecordRow[]) {
	const context = await loadRecordContext()
	return hydrateRecords(resolveRecords(rows, context), context)
}

export async function listRecords(filters: RecordFilters = {}) {
	const context = await loadRecordContext()
	const { index } = context
	let rows = resolveRecords(context.records, context)

	const q = (filters.query ?? "").trim().toLowerCase()
	if (q) {
		rows = rows.filter(
			record =>
				record.title.toLowerCase().includes(q) ||
				record.people.some(person => person.toLowerCase().includes(q)) ||
				(index.text(record.location_id) ?? "").toLowerCase().includes(q) ||
				(index.text(record.to_location_id) ?? "").toLowerCase().includes(q) ||
				(record.description ?? "").toLowerCase().includes(q),
		)
	}
	const scope = filters.location
	if (scope)
		rows = rows.filter(
			record =>
				index.within(record.location_id, scope) ||
				index.within(record.to_location_id, scope),
		)
	const { start_date, end_date } = filters
	if (start_date) rows = rows.filter(r => r.datetime.slice(0, 10) >= start_date)
	if (end_date) rows = rows.filter(r => r.datetime.slice(0, 10) <= end_date)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) rows = rows.filter(r => r.amount >= min_amount)
	if (max_amount !== undefined) rows = rows.filter(r => r.amount <= max_amount)
	if (filters.category_ids?.length) {
		const chosen = new Set(filters.category_ids)
		rows = rows.filter(r => {
			const parent = context.categories.get(r.category_id)?.parent_category_id
			return chosen.has(r.category_id) || (!!parent && chosen.has(parent))
		})
	}
	if (filters.monthly_budget_id)
		rows = rows.filter(r => r.monthly_budget_id === filters.monthly_budget_id)
	if (filters.show_unbudgeted)
		rows = rows.filter(
			r =>
				canUseMonthlyBudget(r.analytics_treatment, r.amount) &&
				r.monthly_budget_id === null,
		)
	const totals = (["income", "spending", "contributions", "withdrawals"] as const).filter(
		total => filters[`effective_${total}`],
	)
	if (totals.length)
		rows = rows.filter(r => {
			const counted = contribution(r.analytics_treatment, r.amount)
			return totals.every(total => counted[total] !== 0)
		})
	if (filters.treatment) rows = rows.filter(r => r.analytics_treatment === filters.treatment)
	if (filters.exclude_budget_id) {
		const attached = new Set(
			(
				await db.budget_records
					.where("budget_id")
					.equals(filters.exclude_budget_id)
					.toArray()
			).map(r => r.record_id),
		)
		rows = rows.filter(r => !attached.has(r.id))
	}

	let enriched = hydrateRecords(rows, context)

	if (filters.is_allocated === true) enriched = enriched.filter(r => !r.is_incomplete)
	if (filters.is_allocated === false) enriched = enriched.filter(r => r.is_incomplete)

	enriched.sort(compareRecords)

	return enriched
}

export async function getRecord(id: string): Promise<RecordDetail> {
	const row = await db.records.get(id)
	if (!row) throw new Error("Record not found.")
	const enriched = (await enrichRecords([row]))[0]
	if (!enriched) throw new Error("Record not found.")
	const allocations = await db.allocations.where("record_id").equals(id).toArray()
	const statementIds = allocations.map(a => a.statement_id)
	const [statements, statementAllocations, accountRows] = await Promise.all([
		statementIds.length ? db.statements.where("id").anyOf(statementIds).toArray() : [],
		statementIds.length
			? db.allocations.where("statement_id").anyOf(statementIds).toArray()
			: [],
		db.accounts.toArray(),
	])
	const byStatement = new Map(
		allocations.map(({ statement_id, record_id: _record, ...money }) => [statement_id, money]),
	)
	const totals = tallyStatementAllocations(statementAllocations)
	const accounts = new Map(accountRows.map(a => [a.id, a]))
	const duplicates = await duplicateStatementIds(accountRows)
	const pairs = await pendingPairs()

	return {
		...enriched,
		statements: statements
			.map(statement => ({
				...statement,
				...enrichStatement(statement, totals, duplicates, accounts, pairs),
				pivot: byStatement.get(statement.id) ?? { amount: 0 },
			}))
			.sort(compareStatements),
	}
}

/** `native_amount` is in the Record's currency, and only a Record in another currency has one. */
export type RecordStatementInput = { id: string; amount: number; native_amount?: number }

/**
 * What a Record write takes. The choices are already resolved: the editor builds them from its
 * form, so the logic never reads a form's source flags.
 */
export type RecordDraft = Money & {
	title: string
	people: string[]
	location: string | null
	/** A string, even an empty one, means the Record goes from `location` to here. */
	to_location: string | null
	description: string | null
	datetime: string
	category_id: string
	treatment: TreatmentChoice
	monthly_budget: MonthlyBudgetChoice
	statements: RecordStatementInput[]
}

function validateRecordDraft(draft: RecordDraft) {
	const v = new Validator()
	const title = v.text(draft.title, "title")
	const datetime = v.datetime(draft.datetime, "datetime")
	const { currency } = draft
	const amount = v.amount(draft.amount, "amount")
	const native_amount = currency && v.amount(draft.native_amount, "native_amount")
	if (currency && !isForeignCurrency(currency)) v.reject("currency", "Select a currency.")
	else if (native_amount && !amount && !v.errors.amount && !draft.statements.length)
		v.reject("amount", `Enter the ${baseCurrency()} value.`)
	const category_id = v.text(draft.category_id, "category_id", "Select a Category.")
	if (draft.treatment.kind === "explicit")
		v.oneOf(
			draft.treatment.value,
			"analytics_treatment",
			TREATMENT_VALUES,
			"Invalid Treatment.",
		)
	const description = v.nullableText(draft.description)
	const people = [...new Set(draft.people.map(p => p.trim()).filter(Boolean))]
	const split = typeof draft.to_location === "string"
	const rawLocation = split
		? v.text(draft.location, "location", "Enter where this started.")
		: v.nullableText(draft.location)
	const rawToLocation = split
		? v.text(draft.to_location, "to_location", "Enter where this ended.")
		: null
	const location = rawLocation ? normalizeLocation(rawLocation) : null
	const to_location = rawToLocation ? normalizeLocation(rawToLocation) : null
	if (split && rawLocation && !location) v.reject("location", "Enter where this started.")
	if (split && rawToLocation && !to_location) v.reject("to_location", "Enter where this ended.")
	v.throwIfInvalid()
	return {
		...draft,
		title,
		people,
		location,
		to_location,
		description,
		datetime,
		amount,
		currency,
		native_amount: currency && roundCurrency(native_amount ?? 0, currency),
		category_id,
	}
}

type ValidDraft = ReturnType<typeof validateRecordDraft>

async function checkMonthlyBudget({ monthly_budget: choice }: ValidDraft, existing?: RecordRow) {
	if (choice.kind !== "explicit") return
	const budget = await db.monthly_budgets.get(choice.id)
	const kept =
		existing?.monthly_budget_choice.kind === "explicit" &&
		existing.monthly_budget_choice.id === choice.id
	if (!budget || (budget.archived && !kept))
		throw new ValidationError({
			monthly_budget_id: [
				budget ? "Select an active Monthly Budget." : "Monthly Budget not found.",
			],
		})
}

async function validateAllocations(
	{ statements, currency }: Pick<ValidDraft, "statements" | "currency">,
	recordId?: string,
) {
	const v = new Validator()
	const existing = new Set(
		recordId
			? (await db.allocations.where("record_id").equals(recordId).toArray()).map(
					a => a.statement_id,
				)
			: [],
	)
	const ids = statements.map(s => s.id)
	const rows = ids.length ? await db.statements.where("id").anyOf(ids).toArray() : []
	const byId = new Map(rows.map(r => [r.id, r]))
	const totals = tallyStatementAllocations(
		await db.allocations.where("statement_id").anyOf(ids).toArray(),
	)
	statements.forEach((item, index) => {
		const statement = byId.get(item.id)
		if (ids.indexOf(item.id) !== index) {
			v.reject(
				`statements.${index}.id`,
				"This Statement is already allocated to this Record.",
			)
			return
		}
		if (!statement) {
			v.reject(`statements.${index}.id`, "Invalid Statement.")
			return
		}
		const amount = round2(Number(item.amount))
		if (!Number.isFinite(amount)) {
			v.reject(`statements.${index}.amount`, "Enter a valid amount.")
			return
		}
		if (statement.amount === 0) return
		if (amount === 0) v.reject(`statements.${index}.amount`, "Amount must not be zero.")
		else if (!existing.has(item.id) && allocableAmount(statement, totals) === 0)
			v.reject(`statements.${index}.amount`, "This Statement has nothing left to allocate.")
	})
	if (currency) checkNativeAmounts(v, currency, statements)
	v.throwIfInvalid()
}

function checkNativeAmounts(
	v: Validator,
	currency: ForeignCurrency,
	statements: RecordStatementInput[],
) {
	statements.forEach(({ amount, native_amount }, index) => {
		const field = `statements.${index}.native_amount`
		const native = Number(native_amount)
		if (!native) v.reject(field, `Enter the ${currency} amount.`)
		else if (native * Number(amount) < 0)
			v.reject(field, `Enter a ${amount < 0 ? "negative" : "positive"} ${currency} amount.`)
	})
}

async function checkAgainstStorage(dto: ValidDraft, existing?: RecordRow) {
	const category = await db.categories.get(dto.category_id)
	if (!category) throw new ValidationError({ category_id: ["Select a Category."] })
	await checkMonthlyBudget(dto, existing)
	await validateAllocations(dto, existing?.id)
	return category
}

export const recordWriteTables = () => [
	db.records,
	db.allocations,
	db.budgets,
	db.budget_records,
	db.categories,
	db.statements,
	db.monthly_budgets,
	db.locations,
	db.settings,
]

async function persistedFields(dto: ValidDraft) {
	const index = await loadLocations()
	return {
		title: dto.title,
		people: dto.people,
		location_id: await placeLocation(index, dto.location, "location"),
		to_location_id: await placeLocation(index, dto.to_location, "to_location"),
		description: dto.description,
		datetime: inputToStored(dto.datetime),
		amount: dto.amount,
		currency: dto.currency,
		native_amount: dto.native_amount,
		category_id: dto.category_id,
		treatment_choice: dto.treatment,
		monthly_budget_choice: dto.monthly_budget,
	}
}

async function writeAllocations(
	recordId: string,
	{ statements, currency }: Pick<ValidDraft, "statements" | "currency">,
) {
	for (const item of statements) {
		await db.allocations.add({
			statement_id: item.id,
			record_id: recordId,
			amount: round2(Number(item.amount)),
			...(currency && {
				currency,
				native_amount: roundCurrency(Number(item.native_amount), currency),
			}),
		})
	}
}

export async function createRecord(draft: RecordDraft) {
	const dto = validateRecordDraft(draft)

	return db.transaction("rw", recordWriteTables(), async () => {
		const category = await checkAgainstStorage(dto)

		const fields = await persistedFields(dto)
		const stored = { id: newId(), ...fields, revision: 1 }
		await db.records.add(stored)
		await writeAllocations(stored.id, dto)
		for (const budget of await db.budgets.toArray()) {
			if (budget.automatic && inPeriod(stored.datetime, budget)) {
				await db.budget_records.put({ budget_id: budget.id, record_id: stored.id })
			}
		}

		return resolveRecordChoices(stored, category)
	})
}

/**
 * Creates one Record per Statement from shared details; each takes its own Statement's
 * remaining amount and date. All or none are created.
 */
export async function createMatchingRecords(
	details: Omit<RecordDraft, "datetime" | "statements" | keyof Money>,
	statementIds: string[],
) {
	return db.transaction("rw", recordWriteTables(), async () => {
		const totals = tallyStatementAllocations(await db.allocations.toArray())
		const statements = (await db.statements.bulkGet(statementIds)).filter(s => s !== undefined)
		let created = 0
		for (const statement of statements) {
			const amount = allocableAmount(statement, totals)
			if (!amount || isOverAllocated(statement.amount, amount)) continue
			const money = {
				amount,
				currency: statement.currency,
				native_amount: allocableNativeAmount(statement, totals),
			}
			await createRecord({
				...details,
				datetime: inferRecordDatetime([statement]).value,
				...money,
				statements: [{ id: statement.id, ...money }],
			})
			created++
		}
		return created
	})
}

/** `revision` is the one the editor opened; a newer one in storage means another write got there first. */
export async function updateRecord(id: string, draft: RecordDraft, revision: number) {
	const dto = validateRecordDraft(draft)

	return db.transaction(
		"rw",
		[
			db.records,
			db.allocations,
			db.categories,
			db.statements,
			db.monthly_budgets,
			db.locations,
			db.settings,
		],
		async () => {
			const existing = await db.records.get(id)
			if (!existing) throw new Error("Record not found.")
			if (revision !== existing.revision) {
				throw new ConflictError("This Record changed while you were editing it.")
			}
			const category = await checkAgainstStorage(dto, existing)

			await db.records.update(id, {
				...(await persistedFields(dto)),
				revision: existing.revision + 1,
			})
			await pruneLocations()
			await db.allocations.where("record_id").equals(id).delete()
			await writeAllocations(id, dto)
			const updated = await db.records.get(id)
			if (!updated) throw new Error("Record not found.")

			return resolveRecordChoices(updated, category)
		},
	)
}

export async function deleteRecord(id: string) {
	await db.transaction(
		"rw",
		[db.records, db.allocations, db.budget_records, db.locations],
		async () => {
			await db.allocations.where("record_id").equals(id).delete()
			await db.budget_records.where("record_id").equals(id).delete()
			await db.records.delete(id)
			await pruneLocations()
		},
	)
}

export async function recordCompletions() {
	const [records, index] = await Promise.all([db.records.toArray(), loadLocations()])

	const unique = (values: (string | null)[]) =>
		[...new Set(values.filter((v): v is string => !!v?.trim()))].sort((a, b) =>
			a.localeCompare(b),
		)

	return {
		titles: unique(records.map(r => r.title)),
		/** Every Location as typed, with its parts so suggestions can show each one's type. */
		locations: [...index.byId.keys()]
			.map(id => ({ text: index.text(id) ?? "", parts: index.parts(id) }))
			.filter(option => option.text)
			.sort((a, b) => a.text.localeCompare(b.text)),
		people: byFrequency(records)(new Set(records.flatMap(r => r.people))),
		/** Every Location and the defaults, so a Location field can show where text would land. */
		locationTree: { rows: [...index.byId.values()], defaults: index.defaults },
	}
}
