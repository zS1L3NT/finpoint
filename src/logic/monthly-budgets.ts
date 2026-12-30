// Owns: Monthly Budget reads and writes in the app: each reads the rows core needs
// (`src/core/monthly-budgets.ts`), and a save stores core's result.
// Invariants: the list reads only this month's amounts and the defaults they fall back to, so a live list
// ignores other months' amounts; a save is one transaction, and input that is invalid on its own is refused
// before anything is read.

import { DateTime } from "luxon"
import {
	isArchiving,
	type MonthlyBudgetInput,
	monthlyBudgetAmountSource,
	monthlyBudgetList,
	monthlyBudgetSave,
	monthOf,
	validateMonthlyBudget,
} from "@/core/monthly-budgets"
import { db } from "@/data/db"
import { saveWrite, writeContext } from "@/logic/writes"

export { defaultAmountFor } from "@/core/monthly-budgets"

const readDefaults = (id: string) =>
	db.monthly_budget_defaults.where("monthly_budget_id").equals(id).toArray()

export async function listMonthlyBudgets() {
	const today = DateTime.now().toFormat("yyyy-MM-dd")
	const monthly_budgets = await db.monthly_budgets.toArray()
	const overrides = await db.monthly_budget_amounts.bulkGet(
		monthly_budgets.map(({ id }): [string, string] => [id, monthOf(today)]),
	)
	const defaults = await Promise.all(
		monthly_budgets.filter((_, i) => !overrides[i]).map(({ id }) => readDefaults(id)),
	)

	return monthlyBudgetList(
		{
			monthly_budgets,
			monthly_budget_amounts: overrides.filter(row => row !== undefined),
			monthly_budget_defaults: defaults.flat(),
		},
		today,
	)
}

async function readAmounts(id: string, month: string) {
	const [override, monthly_budget_defaults] = await Promise.all([
		db.monthly_budget_amounts.get([id, month]),
		readDefaults(id),
	])
	return { monthly_budget_amounts: override ? [override] : [], monthly_budget_defaults }
}

export async function getMonthlyBudgetAmountSource(monthlyBudgetId: string, month: string) {
	return monthlyBudgetAmountSource(
		await readAmounts(monthlyBudgetId, month),
		monthlyBudgetId,
		month,
	)
}

export async function upsertMonthlyBudget(input: MonthlyBudgetInput) {
	const context = writeContext()
	const { month } = validateMonthlyBudget(input, context.base)

	return db.transaction(
		"rw",
		[
			db.monthly_budgets,
			db.monthly_budget_defaults,
			db.monthly_budget_amounts,
			db.categories,
			db.statement_rules,
		],
		async () => {
			const monthly_budgets = await db.monthly_budgets.toArray()
			const archiving = isArchiving({ monthly_budgets }, input)
			const rows = {
				monthly_budgets,
				...(input.id
					? await readAmounts(input.id, month)
					: { monthly_budget_amounts: [], monthly_budget_defaults: [] }),
				categories: archiving ? await db.categories.toArray() : [],
				statement_rules: archiving ? await db.statement_rules.toArray() : [],
			}
			const write = monthlyBudgetSave(rows, input, context)
			await saveWrite(write, rows)

			return write.monthly_budget
		},
	)
}
