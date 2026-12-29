// Owns: Budget reads and writes, attaching and detaching Records, and a Budget's spending maths.
// Invariants: spent sums the attached Records by the Dashboard Treatment rule (D-090); the list is
// newest start date first (D-089); Records outside the window are Before and After points (D-038).

import { DateTime } from "luxon"
import { db } from "@/data/db"
import { round2 } from "@/lib/utils"
import { compareRecords, contribution } from "@/logic/analytics"
import { effectiveTreatment } from "@/logic/record-choices"
import { enrichRecords } from "@/logic/records"
import { fromCents, newId } from "@/logic/shared"
import { Validator } from "@/logic/validate"
import type { Record as AppRecord, Budget, CategoryWithChildren } from "@/types"

type BudgetDetail = Budget & { records: AppRecord[] }

type BudgetFilters = { query?: string | null }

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

export async function listBudgets(filters: BudgetFilters = {}) {
	const [allBudgets, links, categories, records] = await db.transaction(
		"r",
		[db.budgets, db.budget_records, db.categories, db.records],
		async () =>
			Promise.all([
				db.budgets.toArray(),
				db.budget_records.toArray(),
				db.categories.toArray(),
				db.records.toArray(),
			]),
	)
	const q = (filters.query ?? "").trim().toLowerCase()
	const rows = q
		? allBudgets.filter(
				budget =>
					budget.name.toLowerCase().includes(q) || String(budget.amount).includes(q),
			)
		: allBudgets
	const matchingIds = new Set(rows.map(budget => budget.id))
	const categoryById = new Map(categories.map(c => [c.id, c]))
	const recordById = new Map(records.map(r => [r.id, r]))
	const recordsByBudget = new Map<string, Pick<AppRecord, "amount" | "analytics_treatment">[]>()
	for (const link of links) {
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
	const enriched = rows.map(budget => ({
		...budget,
		used_amount: budgetSpent(recordsByBudget.get(budget.id) ?? []),
	}))
	enriched.sort((a, b) => b.start_date.localeCompare(a.start_date))

	return enriched
}

export async function getBudget(id: string): Promise<BudgetDetail> {
	const [budget, links] = await db.transaction("r", [db.budgets, db.budget_records], async () =>
		Promise.all([
			db.budgets.get(id),
			db.budget_records.where("budget_id").equals(id).toArray(),
		]),
	)
	if (!budget) throw new Error("Budget not found.")
	const records = links.length
		? (await db.records.bulkGet(links.map(l => l.record_id))).filter(r => r !== undefined)
		: []
	const enriched = (await enrichRecords(records)).sort(compareRecords)

	return { ...budget, used_amount: budgetSpent(enriched), records: enriched }
}

function validateBudget(input: {
	name: string
	amount: number
	start_date: string
	end_date: string
}) {
	const v = new Validator()
	const name = v.text(input.name, "name")
	const amount = v.amount(input.amount, "amount")
	if (amount < 0) v.reject("amount", "Amount must be zero or more.")
	const start_date = v.date(input.start_date, "start_date", "Enter a valid start date.")
	const end_date = v.date(input.end_date, "end_date", "Enter a valid end date.")
	if (start_date && end_date && end_date < start_date) {
		v.reject("end_date", "The end date must be on or after the start date.")
	}
	v.throwIfInvalid()

	return { name, amount, start_date, end_date }
}

export async function createBudget(input: {
	name: string
	amount: number
	start_date: string
	end_date: string
	automatic?: boolean
}) {
	const dto = validateBudget(input)
	const automatic = !!input.automatic

	return db.transaction("rw", [db.budgets, db.records, db.budget_records], async () => {
		const id = newId()
		await db.budgets.add({ id, ...dto, automatic })
		if (automatic) {
			const recordIds = await db.records
				.where("datetime")
				.between(dto.start_date, `${dto.end_date}\uffff`, true, true)
				.primaryKeys()
			await db.budget_records.bulkAdd(
				recordIds.map(record_id => ({ budget_id: id, record_id })),
			)
		}
		const created = await db.budgets.get(id)
		if (!created) throw new Error("Budget not found.")
		return created
	})
}

export async function updateBudget(
	id: string,
	input: {
		name: string
		amount: number
		start_date: string
		end_date: string
		automatic?: boolean
	},
) {
	const dto = validateBudget(input)

	await db.budgets.update(id, { ...dto, automatic: !!input.automatic })
	const updated = await db.budgets.get(id)
	if (!updated) throw new Error("Budget not found.")

	return updated
}

export async function deleteBudget(id: string) {
	await db.transaction("rw", [db.budgets, db.budget_records], async () => {
		await db.budget_records.where("budget_id").equals(id).delete()
		await db.budgets.delete(id)
	})
}

export async function attachBudgetRecords(budgetId: string, recordIds: string[]) {
	const ids = [...new Set(recordIds)]
	if (!ids.length) return

	await db.transaction("rw", [db.budgets, db.records, db.budget_records], async () => {
		if (!(await db.budgets.get(budgetId))) throw new Error("Budget not found.")
		const found = await db.records.bulkGet(ids)
		if (found.some(record => !record)) throw new Error("Record not found.")
		await db.budget_records.bulkPut(ids.map(record_id => ({ budget_id: budgetId, record_id })))
	})
}

export async function detachBudgetRecords(budgetId: string, recordIds: string[]) {
	const ids = [...new Set(recordIds)]
	if (!ids.length) return

	await db.budget_records.bulkDelete(
		ids.map(recordId => [budgetId, recordId] as [string, string]),
	)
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
