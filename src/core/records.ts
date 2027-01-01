// Owns: Record writes: create, matching create, update and delete, from rows to the rows to save.
// Invariants: each write checks its input and throws ValidationError or ConflictError, or answers with
// a Write; the rows may be whole tables or only those the write concerns, with the same answer; an
// update from an older revision than the stored one is refused; a Record in another currency holds an
// amount in it for every Allocation; a new Monthly Budget choice must be active, but a Record keeps an
// archived one; an Allocation may run against its Statement and take it over, but a Statement with
// nothing left takes no new one (D-106); a new Record joins the automatic Budgets it is dated in.

import type { Write, WriteContext } from "@/core/changes"
import {
	type Currency,
	type ForeignCurrency,
	isForeignCurrency,
	type Money,
	roundCurrency,
} from "@/core/currencies"
import { inPeriod, inputToStored } from "@/core/dates"
import { type LocationSettings, placeLocations, unusedLocations } from "@/core/locations"
import { resolveRecordChoices } from "@/core/record-choices"
import { inferRecordDatetime } from "@/core/record-defaults"
import type { AllocationRow, RecordRow, Tables } from "@/core/rows"
import {
	allocableAmount,
	allocableNativeAmount,
	isOverAllocated,
	tallyStatementAllocations,
} from "@/core/statement-allocations"
import { ValidationError, Validator } from "@/core/validate"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { normalizeLocation } from "@/lib/locations"
import { round2 } from "@/lib/utils"
import type { MonthlyBudgetChoice, TreatmentChoice } from "@/types"

export class ConflictError extends Error {
	constructor(message: string) {
		super(message)
		this.name = "ConflictError"
	}
}

/** `native_amount` is in the Record's currency, and only a Record in another currency has one. */
export type RecordStatementInput = { id: string; amount: number; native_amount?: number }

/**
 * What a Record write takes. The choices are already resolved: the editor builds them from its
 * form, so a write never reads a form's source flags.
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

/** A draft for several Records, each of which takes its Statement's date and money. */
export type MatchingDraft = Omit<RecordDraft, "datetime" | "statements" | keyof Money>

type CheckRows = Pick<Tables, "categories" | "monthly_budgets" | "statements" | "allocations">

/** `allocations` holds at least those of the draft's Statements. */
export type RecordCreateRows = CheckRows &
	Pick<Tables, "locations" | "budgets"> & { settings: LocationSettings }

/** `allocations` holds at least those of the draft's Statements and of the Record itself. */
export type RecordUpdateRows = CheckRows &
	Pick<Tables, "locations" | "records"> & { settings: LocationSettings }

export type RecordDeleteRows = Pick<
	Tables,
	"records" | "allocations" | "budget_records" | "locations"
>

export function validateRecordDraft(draft: RecordDraft, base: Currency) {
	const v = new Validator(base)
	const title = v.text(draft.title, "title")
	const datetime = v.datetime(draft.datetime, "datetime")
	const { currency } = draft
	const amount = v.amount(draft.amount, "amount")
	const native_amount = currency && v.amount(draft.native_amount, "native_amount")
	if (currency && !isForeignCurrency(currency, base)) v.reject("currency", "Select a currency.")
	else if (native_amount && !amount && !v.errors.amount && !draft.statements.length)
		v.reject("amount", `Enter the ${base} value.`)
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
		native_amount: currency && roundCurrency(native_amount ?? 0, currency, base),
		category_id,
	}
}

type ValidDraft = ReturnType<typeof validateRecordDraft>

function checkMonthlyBudget(
	{ monthly_budgets }: CheckRows,
	{ monthly_budget: choice }: ValidDraft,
	existing?: RecordRow,
) {
	if (choice.kind !== "explicit") return
	const budget = monthly_budgets.find(b => b.id === choice.id)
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

function checkAllocations(
	rows: CheckRows,
	{ statements, currency }: ValidDraft,
	base: Currency,
	recordId?: string,
) {
	const v = new Validator(base)
	const ids = statements.map(s => s.id)
	const allocations = rows.allocations.filter(a => ids.includes(a.statement_id))
	const existing = new Set(
		allocations.filter(a => a.record_id === recordId).map(a => a.statement_id),
	)
	const byId = new Map(rows.statements.map(s => [s.id, s]))
	const totals = tallyStatementAllocations(allocations, base)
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

function checkAgainstRows(rows: CheckRows, dto: ValidDraft, base: Currency, existing?: RecordRow) {
	const category = rows.categories.find(c => c.id === dto.category_id)
	if (!category) throw new ValidationError({ category_id: ["Select a Category."] })
	checkMonthlyBudget(rows, dto, existing)
	checkAllocations(rows, dto, base, existing?.id)
	return category
}

function storedFields(
	rows: Pick<RecordCreateRows, "locations" | "settings">,
	dto: ValidDraft,
	newId: () => string,
) {
	const { put, ...places } = placeLocations(rows.locations, rows.settings, dto, newId)
	return {
		locations: put,
		fields: {
			title: dto.title,
			people: dto.people,
			...places,
			description: dto.description,
			datetime: inputToStored(dto.datetime),
			amount: dto.amount,
			currency: dto.currency,
			native_amount: dto.native_amount,
			category_id: dto.category_id,
			treatment_choice: dto.treatment,
			monthly_budget_choice: dto.monthly_budget,
		},
	}
}

const allocationRows = (
	recordId: string,
	{ statements, currency }: ValidDraft,
	base: Currency,
): AllocationRow[] =>
	statements.map(item => ({
		statement_id: item.id,
		record_id: recordId,
		amount: round2(Number(item.amount)),
		...(currency && {
			currency,
			native_amount: roundCurrency(Number(item.native_amount), currency, base),
		}),
	}))

export function recordCreate(
	rows: RecordCreateRows,
	draft: RecordDraft,
	{ base, newId }: WriteContext,
) {
	const dto = validateRecordDraft(draft, base)
	const category = checkAgainstRows(rows, dto, base)

	const { locations, fields } = storedFields(rows, dto, newId)
	const record: RecordRow = { id: newId(), ...fields, revision: 1 }
	return {
		put: {
			locations,
			records: [record],
			allocations: allocationRows(record.id, dto, base),
			budget_records: rows.budgets
				.filter(budget => budget.automatic && inPeriod(record.datetime, budget))
				.map(budget => ({ budget_id: budget.id, record_id: record.id })),
		},
		remove: {},
		record: resolveRecordChoices(record, category),
	} satisfies Write & { record: unknown }
}

/**
 * One Record per Statement from shared details; each takes its own Statement's remaining amount
 * and date. All are created or, when one is refused, none.
 */
export function recordCreateMatching(
	rows: RecordCreateRows,
	details: MatchingDraft,
	statementIds: string[],
	context: WriteContext,
) {
	const byId = new Map(rows.statements.map(s => [s.id, s]))
	const chosen = new Set(statementIds)
	const allocations = rows.allocations.filter(a => chosen.has(a.statement_id))
	const totals = tallyStatementAllocations(allocations, context.base)
	const locations = new Map(rows.locations.map(row => [row.id, row]))
	const placed = new Set<string>()
	const records: Tables["records"] = []
	const allocated: Tables["allocations"] = []
	const budget_records: Tables["budget_records"] = []
	for (const statement of statementIds.flatMap(id => byId.get(id) ?? [])) {
		const amount = allocableAmount(statement, totals)
		if (!amount || isOverAllocated(statement.amount, amount)) continue
		const money = {
			amount,
			currency: statement.currency,
			native_amount: allocableNativeAmount(statement, totals, context.base),
		}
		const { put } = recordCreate(
			{
				...rows,
				locations: [...locations.values()],
				allocations: [...allocations, ...allocated],
			},
			{
				...details,
				datetime: inferRecordDatetime([statement]).value,
				...money,
				statements: [{ id: statement.id, ...money }],
			},
			context,
		)
		for (const row of put.locations) {
			locations.set(row.id, row)
			placed.add(row.id)
		}
		records.push(...put.records)
		allocated.push(...put.allocations)
		budget_records.push(...put.budget_records)
	}
	return {
		put: {
			locations: [...locations.values()].filter(row => placed.has(row.id)),
			records,
			allocations: allocated,
			budget_records,
		},
		remove: {},
		created: records.length,
	} satisfies Write & { created: number }
}

/** Refuses a missing Record, and one with a newer revision than the editor opened. */
export function checkRevision(existing: RecordRow | undefined, revision: number) {
	if (!existing) throw new Error("Record not found.")
	if (revision !== existing.revision)
		throw new ConflictError("This Record changed while you were editing it.")
	return existing
}

const sameMoney = (a: Money, b: Money) =>
	a.amount === b.amount && a.currency === b.currency && a.native_amount === b.native_amount

export function recordUpdate(
	rows: RecordUpdateRows,
	id: string,
	draft: RecordDraft,
	revision: number,
	{ base, newId }: WriteContext,
) {
	const dto = validateRecordDraft(draft, base)
	const existing = checkRevision(
		rows.records.find(r => r.id === id),
		revision,
	)
	const category = checkAgainstRows(rows, dto, base, existing)

	const { locations, fields } = storedFields(rows, dto, newId)
	const record: RecordRow = { ...existing, ...fields, revision: existing.revision + 1 }
	const before = new Map(
		rows.allocations.filter(a => a.record_id === id).map(a => [a.statement_id, a]),
	)
	const allocations = allocationRows(id, dto, base)
	const kept = new Set(allocations.map(a => a.statement_id))
	return {
		put: {
			locations,
			records: [record],
			allocations: allocations.filter(a => {
				const stored = before.get(a.statement_id)
				return !stored || !sameMoney(stored, a)
			}),
		},
		remove: {
			locations: unusedLocations(
				[...rows.locations, ...locations],
				rows.records.map(r => (r.id === id ? record : r)),
			),
			allocations: [...before.keys()]
				.filter(statement => !kept.has(statement))
				.map((statement): [string, string] => [statement, id]),
		},
		record: resolveRecordChoices(record, category),
	} satisfies Write & { record: unknown }
}

/** Removes a Record with its Allocations, its Budget links and the Locations only it used. */
export function recordDelete(rows: RecordDeleteRows, id: string) {
	return {
		put: {},
		remove: {
			records: rows.records.filter(r => r.id === id).map(r => r.id),
			allocations: rows.allocations
				.filter(a => a.record_id === id)
				.map((a): [string, string] => [a.statement_id, id]),
			budget_records: rows.budget_records
				.filter(b => b.record_id === id)
				.map((b): [string, string] => [b.budget_id, id]),
			locations: unusedLocations(
				rows.locations,
				rows.records.filter(r => r.id !== id),
			),
		},
	} satisfies Write
}
