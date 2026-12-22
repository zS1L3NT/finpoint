// Owns: Record reads and writes, the Record read model and the Records list filters.
// Invariants: updateRecord throws ConflictError when storage holds a newer revision than the editor
// opened; createMatchingRecords is all or none; a new Monthly Budget choice must be active, but a
// Record keeps an archived one; People list by frequency (D-079).

import {
	type AllocationRow,
	type CategoryRow,
	db,
	type MonthlyBudgetRow,
	type RecordRow,
} from "@/data/db"
import { canUseMonthlyBudget, TREATMENT_VALUES } from "@/lib/analytics"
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
	type AllocationTally,
	incompleteBadges,
	isIncompleteRecord,
	pendingStatementIds,
	tallyAllocations,
} from "@/logic/incomplete-records"
import { loadLocations, placeLocation, pruneLocations } from "@/logic/locations"
import { resolveRecordChoices } from "@/logic/record-choices"
import { inferRecordDatetime } from "@/logic/record-defaults"
import { inPeriod, inputToStored, newId } from "@/logic/shared"
import {
	compareStatements,
	enrichStatement,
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

function locationCache(index: LocationIndex) {
	const cache = new Map<
		string,
		{
			text: string | null
			parts: ReturnType<LocationIndex["parts"]>
			short: string | null
		}
	>()
	return (id: string | null) => {
		if (!id) return null
		let cached = cache.get(id)
		if (!cached) {
			const text = index.text(id)
			const parts = index.parts(id)
			cached = {
				text,
				parts,
				short: partsText(shortParts(parts)),
			}
			cache.set(id, cached)
		}
		return cached
	}
}

type LocationLookup = ReturnType<typeof locationCache>

function subtitle(
	row: Pick<RecordRow, "people" | "location_id" | "to_location_id">,
	loc: LocationLookup,
) {
	const place = locationLabel(
		loc(row.location_id)?.short ?? null,
		loc(row.to_location_id)?.short ?? null,
	)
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

type RecordContext = {
	loc: LocationLookup
	categories: Map<string, CategoryRow>
	monthlyBudgets: Map<string, MonthlyBudgetRow>
	byRecord: Map<string, AllocationTally>
}

function readRecordsByDate(start?: string | null, end?: string | null) {
	if (!start && !end) return db.records.toArray()
	if (start && end) {
		if (start > end) return db.records.count().then(() => [] as RecordRow[])
		return db.records.where("datetime").between(start, `${end}\uffff`, true, true).toArray()
	}
	if (start) return db.records.where("datetime").aboveOrEqual(start).toArray()
	return db.records.where("datetime").belowOrEqual(`${end}\uffff`).toArray()
}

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

function hydrateRecords(rows: ReturnType<typeof resolveRecordChoices>[], context: RecordContext) {
	const { loc, categories, monthlyBudgets, byRecord } = context
	const hydratedCategories = new Map<
		string,
		CategoryRow & {
			can_delete: false
			records_count: 0
			default_monthly_budget: MonthlyBudgetRow | null
		}
	>()
	for (const category of categories.values()) {
		hydratedCategories.set(category.id, {
			...category,
			can_delete: false,
			records_count: 0,
			default_monthly_budget: category.default_monthly_budget_id
				? (monthlyBudgets.get(category.default_monthly_budget_id) ?? null)
				: null,
		})
	}
	return rows.map(row => {
		const entry = byRecord.get(row.id)
		const allocation = {
			allocated_amount: entry?.sum ?? 0,
			allocation_count: entry?.count ?? 0,
			pending_statement_count: entry?.pending ?? 0,
			is_incomplete: isIncompleteRecord(row.amount, entry),
		}
		const fromLoc = loc(row.location_id)
		const toLoc = loc(row.to_location_id)
		return {
			...row,
			...allocation,
			incomplete_reasons: incompleteBadges({ amount: row.amount, ...allocation }),
			location: fromLoc?.text ?? null,
			to_location: toLoc?.text ?? null,
			location_parts: fromLoc?.parts ?? [],
			to_location_parts: toLoc?.parts ?? [],
			subtitle: subtitle(row, loc),
			category: hydratedCategories.get(row.category_id) ?? missingCategory(row.category_id),
			monthly_budget: row.monthly_budget_id
				? (monthlyBudgets.get(row.monthly_budget_id) ?? null)
				: null,
		}
	})
}

export async function enrichRecords(rows: RecordRow[]) {
	const ids = [...new Set(rows.map(r => r.id))]
	const needsPeopleOrder = rows.some(r => r.people.length > 1)
	const [index, categoryRows, monthlyBudgetRows, pending, allocations, allRecords] =
		await db.transaction(
			"r",
			[
				db.locations,
				db.settings,
				db.categories,
				db.monthly_budgets,
				db.allocations,
				db.statements,
				db.records,
			],
			() =>
				Promise.all([
					loadLocations(),
					db.categories.toArray(),
					db.monthly_budgets.toArray(),
					pendingStatementIds(),
					ids.length
						? Promise.all(
								ids.map(id =>
									db.allocations.where("record_id").equals(id).toArray(),
								),
							).then(lists => lists.flat())
						: db.allocations.count().then(() => [] as AllocationRow[]),
					needsPeopleOrder ? db.records.toArray() : db.records.count().then(() => null),
				]),
		)
	const categories = new Map(categoryRows.map(c => [c.id, c]))
	const monthlyBudgets = new Map(monthlyBudgetRows.map(b => [b.id, b]))
	const byRecord = tallyAllocations(allocations, pending)
	const ordered = allRecords ? byFrequency(allRecords) : null
	const resolved = rows.map(stored =>
		resolveRecordChoices(
			ordered && stored.people.length > 1
				? { ...stored, people: ordered(stored.people) }
				: stored,
			categories.get(stored.category_id),
		),
	)
	return hydrateRecords(resolved, {
		loc: locationCache(index),
		categories,
		monthlyBudgets,
		byRecord,
	})
}

export async function listRecords(filters: RecordFilters = {}) {
	const { start_date, end_date, exclude_budget_id } = filters
	const [index, categoryRows, monthlyBudgetRows, allocations, pending, fetched, excludedLinks] =
		await db.transaction(
			"r",
			[
				db.locations,
				db.settings,
				db.categories,
				db.monthly_budgets,
				db.allocations,
				db.statements,
				db.records,
				...(exclude_budget_id ? [db.budget_records] : []),
			],
			() =>
				Promise.all([
					loadLocations(),
					db.categories.toArray(),
					db.monthly_budgets.toArray(),
					db.allocations.toArray(),
					pendingStatementIds(),
					readRecordsByDate(start_date, end_date),
					exclude_budget_id
						? db.budget_records.where("budget_id").equals(exclude_budget_id).toArray()
						: Promise.resolve(null),
				]),
		)
	const loc = locationCache(index)
	const categories = new Map(categoryRows.map(c => [c.id, c]))
	const monthlyBudgets = new Map(monthlyBudgetRows.map(b => [b.id, b]))
	const byRecord = tallyAllocations(allocations, pending)

	let raw = fetched
	const scope = filters.location
	if (scope)
		raw = raw.filter(
			record =>
				index.within(record.location_id, scope) ||
				index.within(record.to_location_id, scope),
		)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) raw = raw.filter(r => r.amount >= min_amount)
	if (max_amount !== undefined) raw = raw.filter(r => r.amount <= max_amount)
	if (filters.category_ids?.length) {
		const chosen = new Set(filters.category_ids)
		raw = raw.filter(r => {
			const parent = categories.get(r.category_id)?.parent_category_id
			return chosen.has(r.category_id) || (!!parent && chosen.has(parent))
		})
	}
	if (excludedLinks) {
		const attached = new Set(excludedLinks.map(r => r.record_id))
		raw = raw.filter(r => !attached.has(r.id))
	}
	if (filters.is_allocated === true)
		raw = raw.filter(r => !isIncompleteRecord(r.amount, byRecord.get(r.id)))
	if (filters.is_allocated === false)
		raw = raw.filter(r => isIncompleteRecord(r.amount, byRecord.get(r.id)))

	let rows = raw.map(stored => resolveRecordChoices(stored, categories.get(stored.category_id)))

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

	if (rows.some(r => r.people.length > 1)) {
		const ordered = byFrequency(start_date || end_date ? await db.records.toArray() : fetched)
		rows = rows.map(r => (r.people.length > 1 ? { ...r, people: ordered(r.people) } : r))
	}

	const enriched = hydrateRecords(rows, { loc, categories, monthlyBudgets, byRecord })
	enriched.sort(compareRecords)

	return searchRecords(enriched, filters.query)
}

/** Searches an enriched snapshot in its existing order, without another database read. */
export function searchRecords(records: AppRecord[], query?: string | null) {
	const q = (query ?? "").trim().toLowerCase()
	return q
		? records.filter(
				record =>
					record.title.toLowerCase().includes(q) ||
					record.people.some(person => person.toLowerCase().includes(q)) ||
					(record.location ?? "").toLowerCase().includes(q) ||
					(record.to_location ?? "").toLowerCase().includes(q) ||
					(record.description ?? "").toLowerCase().includes(q),
			)
		: records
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
	const amountByStatement = new Map(allocations.map(a => [a.statement_id, a.amount]))
	const totals = tallyStatementAllocations(statementAllocations)
	const accounts = new Map(accountRows.map(a => [a.id, a]))
	const duplicates = await duplicateStatementIds(accountRows)

	return {
		...enriched,
		statements: statements
			.map(statement => ({
				...statement,
				...enrichStatement(statement, totals, duplicates, accounts),
				pivot: { amount: amountByStatement.get(statement.id) ?? 0 },
			}))
			.sort(compareStatements),
	}
}

export type RecordStatementInput = { id: string; amount: number }

/**
 * What a Record write takes. The choices are already resolved: the editor builds them from its
 * form, so the logic never reads a form's source flags.
 */
export type RecordDraft = {
	title: string
	people: string[]
	location: string | null
	/** A string, even an empty one, means the Record goes from `location` to here. */
	to_location: string | null
	description: string | null
	datetime: string
	amount: number
	category_id: string
	treatment: TreatmentChoice
	monthly_budget: MonthlyBudgetChoice
	statements: RecordStatementInput[]
}

function validateRecordDraft(draft: RecordDraft) {
	const v = new Validator()
	const title = v.text(draft.title, "title")
	const datetime = v.datetime(draft.datetime, "datetime")
	const amount = v.amount(draft.amount, "amount")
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

async function validateAllocations(statements: RecordStatementInput[], recordId?: string) {
	const v = new Validator()
	const existing = new Map(
		recordId
			? (await db.allocations.where("record_id").equals(recordId).toArray()).map(a => [
					a.statement_id,
					a.amount,
				])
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
		const prior = existing.get(item.id) ?? 0
		const allocable = round2(statement.amount - (totals.get(item.id)?.sum ?? 0) + prior)
		if (statement.amount > 0) {
			if (amount <= 0) v.reject(`statements.${index}.amount`, "The amount must be positive.")
			else if (round2(allocable - amount) < 0) {
				v.reject(`statements.${index}.amount`, "This amount exceeds what can be allocated.")
			}
		} else if (statement.amount < 0) {
			if (amount >= 0) v.reject(`statements.${index}.amount`, "The amount must be negative.")
			else if (round2(allocable - amount) > 0) {
				v.reject(`statements.${index}.amount`, "This amount exceeds what can be allocated.")
			}
		}
	})
	v.throwIfInvalid()
}

async function checkAgainstStorage(dto: ValidDraft, existing?: RecordRow) {
	const category = await db.categories.get(dto.category_id)
	if (!category) throw new ValidationError({ category_id: ["Select a Category."] })
	await checkMonthlyBudget(dto, existing)
	await validateAllocations(dto.statements, existing?.id)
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
		category_id: dto.category_id,
		treatment_choice: dto.treatment,
		monthly_budget_choice: dto.monthly_budget,
	}
}

async function writeAllocations(recordId: string, statements: RecordStatementInput[]) {
	for (const item of statements) {
		await db.allocations.add({
			statement_id: item.id,
			record_id: recordId,
			amount: round2(Number(item.amount)),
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
		await writeAllocations(stored.id, dto.statements)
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
	details: Omit<RecordDraft, "datetime" | "amount" | "statements">,
	statementIds: string[],
) {
	return db.transaction("rw", recordWriteTables(), async () => {
		const allocations = await db.allocations.toArray()
		const statements = (await db.statements.bulkGet(statementIds)).filter(s => s !== undefined)
		let created = 0
		for (const statement of statements) {
			const amount = round2(
				allocations
					.filter(a => a.statement_id === statement.id)
					.reduce((left, a) => left - a.amount, statement.amount),
			)
			if (!amount) continue
			await createRecord({
				...details,
				datetime: inferRecordDatetime([statement]).value,
				amount,
				statements: [{ id: statement.id, amount }],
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
			await writeAllocations(id, dto.statements)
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
