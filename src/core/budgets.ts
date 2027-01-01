// Owns: Budget reads and writes from rows, attaching and detaching Records, and a Budget's spending maths.
// Invariants: the rows may be whole tables or only those a read or write concerns, with the same answer;
// spent sums the attached Records by the Dashboard Treatment rule (D-090); the list is newest start date
// first (D-089); Records outside the window are Before and After points (D-038); an automatic Budget takes
// the Records dated in its window when it is created, and an edit changes no links.

import { DateTime } from "luxon"
import { compareRecords, contribution } from "@/core/analytics"
import type { Write, WriteContext } from "@/core/changes"
import { type Currency, fromCents } from "@/core/currencies"
import { inPeriod } from "@/core/dates"
import { effectiveTreatment } from "@/core/record-choices"
import { enrichRecords, type RecordReadRows } from "@/core/record-reads"
import { type BudgetRow, pickRows, type RecordRow, type Tables } from "@/core/rows"
import { Validator } from "@/core/validate"
import { round2 } from "@/lib/utils"
import type { Record as AppRecord, Budget, CategoryWithChildren } from "@/types"

export type BudgetDetail = Budget & { records: AppRecord[] }

export type BudgetFilters = { query?: string | null }

export type BudgetInput = {
	name: string
	amount: number
	start_date: string
	end_date: string
	automatic?: boolean
}

export function budgetSpent(records: Pick<AppRecord, "amount" | "analytics_treatment">[]) {
	return fromCents(
		records.reduce((sum, r) => sum + contribution(r.analytics_treatment, r.amount).spending, 0),
	)
}

type SpendingRecord = Pick<AppRecord, "amount" | "analytics_treatment" | "category">

export function inBudgetCategory(record: SpendingRecord, categoryId: string) {
	return (
		budgetSpent([record]) !== 0 &&
		(record.category.id === categoryId || record.category.parent_category_id === categoryId)
	)
}

/** A Budget's spending per top-level Category, in the Categories' order. A Category none of
 * whose Records moves spending is left out; one whose refunds cancel its spending stays. */
export function budgetCategorySpending(
	records: SpendingRecord[],
	categories: CategoryWithChildren[],
) {
	return categories
		.map(category => {
			const matching = records.filter(record => inBudgetCategory(record, category.id))
			const amount = budgetSpent(matching)
			return {
				id: category.id,
				name: category.name,
				icon: category.icon,
				color: category.color,
				spending: amount,
				outflow: amount,
				refunds: 0,
				records: matching.length,
			}
		})
		.filter(category => category.records > 0)
}

export function budgetList(
	rows: Pick<Tables, "budgets" | "budget_records" | "categories" | "records">,
	filters: BudgetFilters = {},
) {
	const q = (filters.query ?? "").trim().toLowerCase()
	const matching = q
		? rows.budgets.filter(
				budget =>
					budget.name.toLowerCase().includes(q) || String(budget.amount).includes(q),
			)
		: rows.budgets
	const matchingIds = new Set(matching.map(budget => budget.id))
	const categoryById = new Map(rows.categories.map(c => [c.id, c]))
	const recordById = new Map(rows.records.map(r => [r.id, r]))
	const recordsByBudget = new Map<string, Pick<AppRecord, "amount" | "analytics_treatment">[]>()
	for (const link of rows.budget_records) {
		if (!matchingIds.has(link.budget_id)) continue
		const record = recordById.get(link.record_id)
		if (!record) continue
		const analytics_treatment = effectiveTreatment(
			record.treatment_choice,
			categoryById.get(record.category_id)?.analytics_treatment,
		)
		let list = recordsByBudget.get(link.budget_id)
		if (!list) {
			list = []
			recordsByBudget.set(link.budget_id, list)
		}
		list.push({ amount: record.amount, analytics_treatment })
	}
	const enriched = matching.map(budget => ({
		...budget,
		used_amount: budgetSpent(recordsByBudget.get(budget.id) ?? []),
	}))
	enriched.sort((a, b) => b.start_date.localeCompare(a.start_date))

	return enriched
}

/** A Budget with its Records, already enriched. */
export function withBudgetRecords(budget: BudgetRow, records: AppRecord[]): BudgetDetail {
	return {
		...budget,
		used_amount: budgetSpent(records),
		records: [...records].sort(compareRecords),
	}
}

/** One Budget from whole tables. */
export function budgetDetail(
	rows: RecordReadRows & Pick<Tables, "budgets" | "budget_records" | "records">,
	id: string,
	base: Currency,
) {
	const budget = rows.budgets.find(b => b.id === id)
	if (!budget) throw new Error("Budget not found.")
	const attached = pickRows(
		rows.records,
		rows.budget_records.filter(link => link.budget_id === id).map(link => link.record_id),
	)
	return withBudgetRecords(budget, enrichRecords(attached, rows, rows.records, base))
}

export function validateBudget(input: BudgetInput, base: Currency) {
	const v = new Validator(base)
	const name = v.text(input.name, "name")
	const amount = v.amount(input.amount, "amount")
	if (amount < 0) v.reject("amount", "Amount must be zero or more.")
	const start_date = v.date(input.start_date, "start_date", "Enter a valid start date.")
	const end_date = v.date(input.end_date, "end_date", "Enter a valid end date.")
	if (start_date && end_date && end_date < start_date) {
		v.reject("end_date", "The end date must be on or after the start date.")
	}
	v.throwIfInvalid()

	return { name, amount, start_date, end_date, automatic: !!input.automatic }
}

/** `records` holds at least those dated in the Budget's window. */
export function budgetCreate(
	rows: { records: Pick<RecordRow, "id" | "datetime">[] },
	input: BudgetInput,
	{ base, newId }: WriteContext,
) {
	const dto = validateBudget(input, base)
	const budget: BudgetRow = { id: newId(), ...dto }
	return {
		put: {
			budgets: [budget],
			budget_records: budget.automatic
				? rows.records
						.filter(record => inPeriod(record.datetime, budget))
						.map(record => ({ budget_id: budget.id, record_id: record.id }))
				: [],
		},
		remove: {},
		budget,
	} satisfies Write & { budget: BudgetRow }
}

export function budgetUpdate(
	rows: Pick<Tables, "budgets">,
	id: string,
	input: BudgetInput,
	{ base }: WriteContext,
) {
	const dto = validateBudget(input, base)
	const existing = rows.budgets.find(b => b.id === id)
	if (!existing) throw new Error("Budget not found.")
	const budget: BudgetRow = { ...existing, ...dto }
	return { put: { budgets: [budget] }, remove: {}, budget } satisfies Write & {
		budget: BudgetRow
	}
}

export function budgetDelete(rows: Pick<Tables, "budget_records">, id: string) {
	return {
		put: {},
		remove: {
			budgets: [id],
			budget_records: rows.budget_records
				.filter(link => link.budget_id === id)
				.map((link): [string, string] => [id, link.record_id]),
		},
	} satisfies Write
}

/**
 * Attaches every Record or, when one is missing, none. `budget_records` holds at least the links these
 * Records already have to the Budget.
 */
export function budgetAttach(
	rows: Pick<Tables, "budgets" | "records" | "budget_records">,
	id: string,
	recordIds: string[],
) {
	const ids = [...new Set(recordIds)]
	if (ids.length && !rows.budgets.some(b => b.id === id)) throw new Error("Budget not found.")
	const records = new Set(rows.records.map(r => r.id))
	if (ids.some(record => !records.has(record))) throw new Error("Record not found.")
	const linked = new Set(
		rows.budget_records.filter(link => link.budget_id === id).map(link => link.record_id),
	)
	return {
		put: {
			budget_records: ids
				.filter(record => !linked.has(record))
				.map(record_id => ({ budget_id: id, record_id })),
		},
		remove: {},
	} satisfies Write
}

export function budgetDetach(id: string, recordIds: string[]) {
	return {
		put: {},
		remove: {
			budget_records: [...new Set(recordIds)].map((record): [string, string] => [id, record]),
		},
	} satisfies Write
}

export type BudgetProgressPoint = {
	/** `before` and `after` gather the attached Records dated outside the Budget's window. */
	key: "before" | "after" | string
	usage: number | null
	projection: number | null
	/** Spending by Records dated after today that land on this point. */
	scheduled: number
}

/**
 * A Budget's cumulative spending by day. Records dated outside the window keep their own
 * point at either end, and Records dated after today are scheduled: they step the projection
 * up on their day, and never count towards the daily pace.
 */
export function budgetProgress(
	records: Pick<AppRecord, "amount" | "analytics_treatment" | "datetime">[],
	start: string,
	end: string,
	today: string,
) {
	const first = DateTime.fromISO(start)
	const dayCount = Math.max(Math.floor(DateTime.fromISO(end).diff(first, "days").days), 0) + 1
	const days = Array.from({ length: dayCount }, (_, index) =>
		first.plus({ days: index }).toFormat("yyyy-MM-dd"),
	)
	const elapsedDays = days.filter(day => day <= today).length
	const actual = new Map<string, number>()
	const scheduled = new Map<string, number>()
	const keys = new Set<string>(days)
	for (const record of records) {
		const day = record.datetime.slice(0, 10)
		const key = day < start ? "before" : day > end ? "after" : day
		const amounts = day > today ? scheduled : actual
		keys.add(key)
		amounts.set(key, (amounts.get(key) ?? 0) + budgetSpent([record]))
	}

	const ordered = [
		...(keys.has("before") ? ["before"] : []),
		...days,
		...(keys.has("after") ? ["after"] : []),
	]
	const reached = (key: string) =>
		key === "before" || (key === "after" ? today > end : key <= today)
	let spent = 0
	const usage = ordered.map(key => {
		if (!reached(key)) return null
		spent = round2(spent + (actual.get(key) ?? 0))
		return spent
	})
	const inWindow = round2(days.reduce((sum, day) => sum + (actual.get(day) ?? 0), 0))
	const pace = elapsedDays ? inWindow / elapsedDays : 0
	const scheduledTotal = round2([...scheduled.values()].reduce((sum, value) => sum + value, 0))

	const from = Math.max(
		usage.findLastIndex(value => value !== null),
		0,
	)
	const ahead = elapsedDays < dayCount || scheduledTotal !== 0
	let projected = spent
	const points = ordered.map((key, index): BudgetProgressPoint => {
		if (index >= from)
			projected += (scheduled.get(key) ?? 0) + (index > from && key.length === 10 ? pace : 0)
		return {
			key,
			usage: usage[index] ?? null,
			projection: ahead && index >= from ? round2(projected) : null,
			scheduled: round2(scheduled.get(key) ?? 0),
		}
	})

	return {
		points,
		dayCount,
		elapsedDays,
		remainingDays: dayCount - elapsedDays,
		spent,
		scheduled: scheduledTotal,
		pace: round2(pace),
		projected: round2(projected),
	}
}
