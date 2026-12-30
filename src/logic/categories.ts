// Owns: Category and Subcategory reads and writes in the app: each reads the rows core needs
// (`src/core/categories.ts`), and a write saves core's result.
// Invariants: usage is counted on the Category index, so a live list ignores Records that stay in their
// Category; each write is one transaction, and input that is invalid on its own is refused before anything
// is read.

import {
	type CategoryInput,
	categoryCreate,
	categoryDelete,
	categoryIcons,
	categoryList,
	categoryUpdate,
	validateCategory,
} from "@/core/categories"
import { db } from "@/data/db"
import { saveWrite, writeContext } from "@/logic/writes"
import type { CategoryWithChildren } from "@/types"

export async function listCategoryIconNames() {
	return categoryIcons({ categories: await db.categories.toArray() })
}

const countRecords = async (id: string) =>
	[id, await db.records.where("category_id").equals(id).count()] as const

export async function listCategories(): Promise<CategoryWithChildren[]> {
	const categories = await db.categories.toArray()
	const monthly_budgets = await db.monthly_budgets.toArray()
	const counts = new Map(
		await db.transaction("r", db.records, async () =>
			Promise.all(categories.map(({ id }) => countRecords(id))),
		),
	)
	const statement_rules = await db.statement_rules.toArray()

	return categoryList({ categories, monthly_budgets, statement_rules }, counts)
}

async function readSaveRows({ default_monthly_budget_id: id }: CategoryInput) {
	const [categories, monthlyBudget] = await Promise.all([
		db.categories.toArray(),
		id ? db.monthly_budgets.get(id) : undefined,
	])
	return { categories, monthly_budgets: monthlyBudget ? [monthlyBudget] : [] }
}

export async function createCategory(input: CategoryInput) {
	const context = writeContext()
	validateCategory(input, context.base)

	return db.transaction("rw", [db.categories, db.monthly_budgets], async () => {
		const rows = await readSaveRows(input)
		const write = categoryCreate(rows, input, context)
		await saveWrite(write, rows)

		return write.category
	})
}

export async function updateCategory(currentId: string, input: CategoryInput) {
	const context = writeContext()
	const moved = validateCategory(input, context.base, currentId).id !== currentId

	const tables = [db.categories, db.records, db.monthly_budgets, db.statement_rules]
	return db.transaction("rw", tables, async () => {
		const rows = {
			...(await readSaveRows(input)),
			records: moved ? await db.records.where("category_id").equals(currentId).toArray() : [],
			statement_rules: moved ? await db.statement_rules.toArray() : [],
		}
		const write = categoryUpdate(rows, currentId, input, context)
		await saveWrite(write, rows)

		return write.category
	})
}

export async function deleteCategory(id: string) {
	await db.transaction("rw", [db.categories, db.records, db.statement_rules], async () => {
		const counts = new Map([await countRecords(id)])
		const rows = {
			categories: await db.categories.toArray(),
			statement_rules: await db.statement_rules.toArray(),
		}
		await saveWrite(categoryDelete(rows, counts, id), rows)
	})
}
