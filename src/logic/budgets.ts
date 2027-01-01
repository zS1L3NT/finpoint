// Owns: Budget reads and writes in the app: each reads the rows core needs (`src/core/budgets.ts`), and a
// write saves core's result.
// Invariants: each write is one transaction; input that is invalid on its own is refused before anything
// is read.

import {
	type BudgetDetail,
	type BudgetFilters,
	type BudgetInput,
	budgetAttach,
	budgetCreate,
	budgetDelete,
	budgetDetach,
	budgetList,
	budgetUpdate,
	validateBudget,
	withBudgetRecords,
} from "@/core/budgets"
import { db } from "@/data/db"
import { enrichRecords } from "@/logic/records"
import { saveWrite, writeContext } from "@/logic/writes"

export {
	type BudgetProgressPoint,
	budgetCategorySpending,
	budgetProgress,
	budgetSpent,
	inBudgetCategory,
} from "@/core/budgets"

export async function listBudgets(filters: BudgetFilters = {}) {
	const [budgets, budget_records, categories, records] = await db.transaction(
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

	return budgetList({ budgets, budget_records, categories, records }, filters)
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

	return withBudgetRecords(budget, await enrichRecords(records))
}

export async function createBudget(input: BudgetInput) {
	const context = writeContext()
	const { automatic, start_date, end_date } = validateBudget(input, context.base)

	return db.transaction("rw", [db.budgets, db.records, db.budget_records], async () => {
		const records = automatic
			? await db.records
					.where("datetime")
					.between(start_date, `${end_date}\uffff`, true, true)
					.toArray()
			: []
		const write = budgetCreate({ records }, input, context)
		await saveWrite(write, {})

		return write.budget
	})
}

export async function updateBudget(id: string, input: BudgetInput) {
	const context = writeContext()
	validateBudget(input, context.base)

	return db.transaction("rw", db.budgets, async () => {
		const budget = await db.budgets.get(id)
		const rows = { budgets: budget ? [budget] : [] }
		const write = budgetUpdate(rows, id, input, context)
		await saveWrite(write, rows)

		return write.budget
	})
}

export async function deleteBudget(id: string) {
	await db.transaction("rw", [db.budgets, db.budget_records], async () => {
		const rows = {
			budget_records: await db.budget_records.where("budget_id").equals(id).toArray(),
		}
		await saveWrite(budgetDelete(rows, id), rows)
	})
}

export async function attachBudgetRecords(budgetId: string, recordIds: string[]) {
	const ids = [...new Set(recordIds)]
	if (!ids.length) return

	await db.transaction("rw", [db.budgets, db.records, db.budget_records], async () => {
		const [budget, records, links] = await Promise.all([
			db.budgets.get(budgetId),
			db.records.bulkGet(ids),
			db.budget_records.bulkGet(ids.map((id): [string, string] => [budgetId, id])),
		])
		const rows = {
			budgets: budget ? [budget] : [],
			records: records.filter(r => r !== undefined),
			budget_records: links.filter(link => link !== undefined),
		}
		await saveWrite(budgetAttach(rows, budgetId, ids), rows)
	})
}

export async function detachBudgetRecords(budgetId: string, recordIds: string[]) {
	await db.transaction("rw", db.budget_records, async () =>
		saveWrite(budgetDetach(budgetId, recordIds), {}),
	)
}
