// Owns: Record reads and writes, the Record read model and the Records list filters.
// Entry points: listRecords, getRecord, createRecord, createMatchingRecords, updateRecord,
// deleteRecord, recordCompletions, parseRecordFilters, RECORD_FILTERS, enrichRecords,
// ConflictError.
// Invariants: updateRecord takes the revision the editor opened and throws ConflictError when
// storage holds a newer one; createMatchingRecords creates all or none; an explicit Monthly
// Budget must be active, but a Record keeps an archived one; People list by frequency (D-079).

import { db, type RecordRow } from "@/data/db"
import { canUseMonthlyBudget } from "@/lib/analytics"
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
import { loadLocations, placeLocation, pruneLocations } from "@/logic/locations"
import { isIncompleteRecord, pendingStatementIds, tallyAllocations } from "@/logic/pending"
import { resolveRecordChoices } from "@/logic/record-choices"
import { inferRecordDatetime } from "@/logic/record-defaults"
import { inputToStored, newId, TREATMENT_VALUES } from "@/logic/shared"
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
	// `query`, `is_allocated` and `treatment` count by their raw value; Categories and the four
	// effective flags count when they parse to something set.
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

/** A list row shows each end's Place and Area, or its City and Country when it has neither. */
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

/**
 * People ordered by how many Records name them across the whole workspace, the most common
 * first; ties read alphabetically.
 */
function byFrequency(records: Pick<RecordRow, "people">[]) {
	const counts = new Map<string, number>()
	for (const record of records)
		for (const person of record.people) counts.set(person, (counts.get(person) ?? 0) + 1)
	return (people: Iterable<string>) =>
		[...people].sort(
			(a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
		)
}

/** Everything the Record read model joins in, loaded once for a whole read. */
async function loadRecordContext() {
	const index = await loadLocations()
	const categories = new Map((await db.categories.toArray()).map(c => [c.id, c]))
	const monthlyBudgets = new Map((await db.monthly_budgets.toArray()).map(b => [b.id, b]))
	const byRecord = tallyAllocations(await db.allocations.toArray(), await pendingStatementIds())
	const records = await db.records.toArray()
	return { index, categories, monthlyBudgets, byRecord, records, ordered: byFrequency(records) }
}

type RecordContext = Awaited<ReturnType<typeof loadRecordContext>>

/** A Record whose Category row is gone still lists, under its id. */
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
		return {
			...row,
			allocated_amount: entry?.sum ?? 0,
			allocation_count: entry?.count ?? 0,
			pending_statement_count: entry?.pending ?? 0,
			is_incomplete: isIncompleteRecord(row.amount, entry),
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
	// Each `effective_*` flag keeps the Records that count towards that Dashboard total.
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
	const amountByStatement = new Map(allocations.map(a => [a.statement_id, a.amount]))
	const totals = tallyStatementAllocations(statementAllocations)
	const accounts = new Map(accountRows.map(a => [a.id, a]))
	const duplicates = await duplicateStatementIds()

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
	const people = [...new Set(draft.people.map(p => p.trim()).filter(Boolean))]
	// Going somewhere needs both ends; a single place stays optional.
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
	return { ...draft, title, people, location, to_location, datetime, amount, category_id }
}

/**
 * An explicit Monthly Budget must exist and be active; a Record that already has an archived
 * one keeps it, so its history stays editable.
 */
async function checkMonthlyBudget({ monthly_budget: choice }: RecordDraft, existing?: RecordRow) {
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
	statements: RecordStatementInput[],
	existing: Map<string, number> = new Map(),
) {
	const v = new Validator()
	const ids = statements.map(s => s.id)
	const rows = ids.length ? await db.statements.where("id").anyOf(ids).toArray() : []
	const byId = new Map(rows.map(r => [r.id, r]))
	const sums = new Map<string, number>()
	for (const allocation of await db.allocations.where("statement_id").anyOf(ids).toArray()) {
		sums.set(
			allocation.statement_id,
			round2((sums.get(allocation.statement_id) ?? 0) + allocation.amount),
		)
	}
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
		const allocable = round2(statement.amount - (sums.get(item.id) ?? 0) + prior)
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

function budgetCovers(budget: { start_date: string; end_date: string }, datetime: string): boolean {
	const day = datetime.slice(0, 10)
	return budget.start_date <= day && day <= budget.end_date
}

export async function createRecord(draft: RecordDraft) {
	const dto = validateRecordDraft(draft)

	const statements = dto.statements

	return db.transaction(
		"rw",
		[
			db.records,
			db.allocations,
			db.budgets,
			db.budget_records,
			db.categories,
			db.statements,
			db.monthly_budgets,
			db.locations,
			db.settings,
		],
		async () => {
			const category = await db.categories.get(dto.category_id)
			if (!category) throw new ValidationError({ category_id: ["Select a Category."] })
			await checkMonthlyBudget(dto)
			await validateAllocations(statements)
			const index = await loadLocations()
			const location_id = await placeLocation(index, dto.location, "location")
			const to_location_id = await placeLocation(index, dto.to_location, "to_location")

			const id = newId()
			await db.records.add({
				id,
				title: dto.title.trim(),
				people: dto.people,
				location_id,
				to_location_id,
				description: dto.description?.trim() || null,
				datetime: inputToStored(dto.datetime),
				amount: dto.amount,
				category_id: dto.category_id,
				treatment_choice: dto.treatment,
				monthly_budget_choice: dto.monthly_budget,
				revision: 1,
			})
			for (const item of statements) {
				await db.allocations.add({
					statement_id: item.id,
					record_id: id,
					amount: round2(Number(item.amount)),
				})
			}
			const stored = await db.records.get(id)
			if (!stored) throw new Error("Record not found.")
			const budgets = (await db.budgets.toArray()).filter(
				b => b.automatic && budgetCovers(b, stored.datetime),
			)
			for (const budget of budgets) {
				await db.budget_records.put({ budget_id: budget.id, record_id: id })
			}

			return resolveRecordChoices(stored, category)
		},
	)
}

/**
 * Creates one Record per Statement from shared details; each takes its own Statement's
 * remaining amount and date. All or none are created.
 */
export async function createMatchingRecords(
	details: Omit<RecordDraft, "datetime" | "amount" | "statements">,
	statementIds: string[],
) {
	return db.transaction(
		"rw",
		[
			db.records,
			db.allocations,
			db.budgets,
			db.budget_records,
			db.categories,
			db.statements,
			db.monthly_budgets,
			db.locations,
			db.settings,
		],
		async () => {
			const allocations = await db.allocations.toArray()
			const statements = (await db.statements.bulkGet(statementIds)).filter(
				s => s !== undefined,
			)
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
		},
	)
}

/** `revision` is the one the editor opened; a newer one in storage means another write got there first. */
export async function updateRecord(id: string, draft: RecordDraft, revision: number) {
	const dto = validateRecordDraft(draft)

	const statements = dto.statements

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
			const category = await db.categories.get(dto.category_id)
			if (!category) throw new ValidationError({ category_id: ["Select a Category."] })
			const currentAllocations = await db.allocations.where("record_id").equals(id).toArray()
			const prior = new Map(currentAllocations.map(a => [a.statement_id, a.amount]))
			await checkMonthlyBudget(dto, existing)
			await validateAllocations(statements, prior)
			const index = await loadLocations()
			const location_id = await placeLocation(index, dto.location, "location")
			const to_location_id = await placeLocation(index, dto.to_location, "to_location")

			await db.records.update(id, {
				title: dto.title.trim(),
				people: dto.people,
				location_id,
				to_location_id,
				description: dto.description?.trim() || null,
				datetime: inputToStored(dto.datetime),
				amount: dto.amount,
				category_id: dto.category_id,
				treatment_choice: dto.treatment,
				monthly_budget_choice: dto.monthly_budget,
				revision: existing.revision + 1,
			})
			await pruneLocations()
			await db.allocations.where("record_id").equals(id).delete()
			for (const item of statements) {
				await db.allocations.add({
					statement_id: item.id,
					record_id: id,
					amount: round2(Number(item.amount)),
				})
			}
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
