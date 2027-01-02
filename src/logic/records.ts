// Owns: Record reads and writes, the Record read model and the Records list filters.
// Invariants: updateRecord throws ConflictError when storage holds a newer revision than the editor
// opened; createMatchingRecords is all or none; a Record in another currency holds an amount in it for
// every Allocation, and Mismatch still compares base values; its own base value may wait at 0, but
// Expected Payments and Statements need theirs; a new Monthly Budget choice must be
// active, but a Record keeps an archived one; an Allocation may run against its Statement and take it
// over, but a Statement with nothing left takes no new one (D-106); People list by frequency (D-079);
// a Record's People include everyone in its Expected Payments, and a save replaces them all.

import {
	type AllocationRow,
	type CategoryRow,
	db,
	type MonthlyBudgetRow,
	type RecordRow,
} from "@/data/db"
import { canUseMonthlyBudget, TREATMENT_VALUES } from "@/lib/analytics"
import {
	baseCurrency,
	type ForeignCurrency,
	isForeignCurrency,
	type Money,
	roundCurrency,
	signedAmount,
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
	type AllocationTally,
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
	ExpectedPayment,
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
	/** `mismatch`, `pending` or `expected`: Records showing that badge, so one showing several is under each. */
	status?: string | null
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
		status: "text",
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
		["is_allocated", "status"],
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

async function readRecordsByDate(start?: string | null, end?: string | null) {
	if (!start && !end) return db.records.toArray()
	if (start && end && start > end) return db.records.count().then(() => [] as RecordRow[])
	const last = `${end?.slice(0, 10)}\uffff`
	const dates = db.records.where("datetime")
	const rows = await (start && end
		? dates.between(start, last, true, true)
		: start
			? dates.aboveOrEqual(start)
			: dates.belowOrEqual(last)
	).toArray()
	// The index finds every candidate; a part of a date in the address (`2026-10`) is no day.
	return rows.filter(({ datetime }) => {
		const day = datetime.slice(0, 10)
		return (!start || day >= start) && (!end || day <= end)
	})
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
			allocated_native_amount: row.currency && (entry?.native ?? 0),
			allocation_count: entry?.count ?? 0,
			pending_statement_count: entry?.pending ?? 0,
			is_incomplete: isIncompleteRecord(row, entry),
		}
		const fromLoc = loc(row.location_id)
		const toLoc = loc(row.to_location_id)
		return {
			...row,
			...allocation,
			incomplete_reasons: incompleteBadges({ ...row, ...allocation }),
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
			async () =>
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
			async () =>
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
		raw = raw.filter(r => !isIncompleteRecord(r, byRecord.get(r.id)))
	if (filters.is_allocated === false)
		raw = raw.filter(r => isIncompleteRecord(r, byRecord.get(r.id)))

	let rows = raw.map(stored => resolveRecordChoices(stored, categories.get(stored.category_id)))

	if (filters.monthly_budget_id)
		rows = rows.filter(r => r.monthly_budget_id === filters.monthly_budget_id)
	if (filters.show_unbudgeted)
		rows = rows.filter(
			r =>
				canUseMonthlyBudget(r.analytics_treatment, signedAmount(r)) &&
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

	let enriched = hydrateRecords(rows, { loc, categories, monthlyBudgets, byRecord })
	if (filters.status)
		enriched = enriched.filter(r =>
			r.incomplete_reasons.some(({ label }) => label.toLowerCase() === filters.status),
		)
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
	const byStatement = new Map(
		allocations.map(({ statement_id, record_id: _record, ...money }) => [statement_id, money]),
	)
	const totals = tallyStatementAllocations(statementAllocations)
	const accounts = new Map(accountRows.map(a => [a.id, a]))
	const duplicates = await duplicateStatementIds(accountRows)
	const pairs = await pendingPairs(statements)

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
	expected_payments?: ExpectedPayment[]
}

function validateExpectedPayments(
	v: Validator,
	payments: ExpectedPayment[],
	currency: ForeignCurrency | undefined,
): ExpectedPayment[] {
	return payments.map((payment, index) => {
		const at = (field: string) => `expected_payments.${index}.${field}`
		const id = v.text(payment.id, at("id"))
		if (payments.findIndex(other => other.id === payment.id) !== index)
			v.reject(at("id"), "This Expected Payment is already on this Record.")
		const person = v.text(payment.person, at("person"), "Enter a person.")
		const typed = at(currency ? "native_amount" : "amount")
		const { amount, native_amount } = v.money(
			{ amount: payment.amount, currency, native_amount: payment.native_amount },
			{ amount: at("amount"), currency: at("currency"), native: at("native_amount") },
		)
		if ((currency ? native_amount : amount) === 0 && !v.errors[typed])
			v.reject(typed, "Amount must not be zero.")
		const due_date = payment.due_date && v.date(payment.due_date, at("due_date"))
		const notes = v.nullableText(payment.notes)
		return {
			id,
			person,
			amount,
			...(currency && { native_amount }),
			...(due_date && { due_date }),
			...(notes && { notes }),
		}
	})
}

function validateRecordDraft(draft: RecordDraft) {
	const v = new Validator()
	const title = v.text(draft.title, "title")
	const datetime = v.datetime(draft.datetime, "datetime")
	const { currency } = draft
	const amount = v.amount(draft.amount, "amount")
	const native_amount = currency && v.amount(draft.native_amount, "native_amount")
	if (currency && !isForeignCurrency(currency)) v.reject("currency", "Select a currency.")
	const unpricedPayments =
		!!native_amount && !amount && !draft.statements.length && !!draft.expected_payments?.length
	if (unpricedPayments && !v.errors.amount)
		v.reject("amount", `Enter the ${baseCurrency()} value to save Expected Payments.`)
	const category_id = v.text(draft.category_id, "category_id", "Select a Category.")
	if (draft.treatment.kind === "explicit")
		v.oneOf(
			draft.treatment.value,
			"analytics_treatment",
			TREATMENT_VALUES,
			"Invalid Treatment.",
		)
	const description = v.nullableText(draft.description)
	const expected = validateExpectedPayments(
		v,
		unpricedPayments ? [] : (draft.expected_payments ?? []),
		isForeignCurrency(currency) ? currency : undefined,
	)
	const people = [
		...new Set(
			[...draft.people.map(p => p.trim()), ...expected.map(p => p.person)].filter(Boolean),
		),
	]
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
		expected_payments: expected.length ? expected : undefined,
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
		expected_payments: dto.expected_payments,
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
	details: Omit<RecordDraft, "datetime" | "statements" | "expected_payments" | keyof Money>,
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
