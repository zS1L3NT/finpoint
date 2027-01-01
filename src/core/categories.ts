// Owns: Category and Subcategory reads and writes from rows, with each one's usage count.
// Invariants: how many Records each Category holds is given, since the app counts them by index and a
// backup counts its rows (recordCounts); the id is the name's slug, so a rename moves the Category to a new
// id with its Subcategories, Records and Statement Rules; the Treatment defaults to Automatic (D-092); a
// Category with Records, Subcategories or Statement Rules cannot be deleted; a stored default Monthly
// Budget stays once archived.

import type { Write, WriteContext } from "@/core/changes"
import type { Currency } from "@/core/currencies"
import type { CategoryRow, RecordRow, Tables } from "@/core/rows"
import { ValidationError, Validator } from "@/core/validate"
import { TREATMENT_VALUES } from "@/lib/analytics"

export type CategoryInput = {
	name: string
	icon: string
	color: string
	parent_category_id?: string | null
	analytics_treatment?: string | null
	default_monthly_budget_id?: string | null
}

/** How many Records each Category holds; one it leaves out holds none. */
export type RecordCounts = Map<string, number>

export function recordCounts(records: Pick<RecordRow, "category_id">[]): RecordCounts {
	const counts: RecordCounts = new Map()
	for (const { category_id } of records)
		counts.set(category_id, (counts.get(category_id) ?? 0) + 1)
	return counts
}

function usage(
	{ categories, statement_rules }: Pick<Tables, "categories" | "statement_rules">,
	records: RecordCounts,
) {
	const children = new Map<string, number>()
	for (const { parent_category_id: parent } of categories)
		if (parent) children.set(parent, (children.get(parent) ?? 0) + 1)
	const filled = new Set(statement_rules.map(rule => rule.actions.category_id?.value))
	return (id: string) => {
		const records_count = records.get(id) ?? 0
		const children_count = children.get(id) ?? 0
		return {
			records_count,
			children_count,
			can_delete: !records_count && !children_count && !filled.has(id),
		}
	}
}

export const categoryIcons = (rows: Pick<Tables, "categories">) => [
	...new Set(rows.categories.map(category => category.icon)),
]

/** Top-level Categories with their Subcategories, each by name. */
export function categoryList(
	rows: Pick<Tables, "categories" | "monthly_budgets" | "statement_rules">,
	records: RecordCounts,
) {
	const monthlyBudgets = new Map(rows.monthly_budgets.map(b => [b.id, b]))
	const usageOf = usage(rows, records)
	const listed = rows.categories
		.map(category => ({
			...category,
			...usageOf(category.id),
			default_monthly_budget: category.default_monthly_budget_id
				? (monthlyBudgets.get(category.default_monthly_budget_id) ?? null)
				: null,
		}))
		.sort((a, b) => a.name.localeCompare(b.name))
	return listed
		.filter(category => !category.parent_category_id)
		.map(category => ({
			...category,
			children: listed.filter(child => child.parent_category_id === category.id),
		}))
}

/** `currentId` is the Category being edited. */
export function validateCategory(input: CategoryInput, base: Currency, currentId?: string) {
	const v = new Validator(base)
	const dto = {
		name: v.text(input.name, "name"),
		icon: v.text(input.icon, "icon"),
		color: v.text(input.color, "color"),
		parent_category_id: input.parent_category_id ?? null,
		analytics_treatment:
			v.oneOf(
				input.analytics_treatment || "automatic",
				"analytics_treatment",
				TREATMENT_VALUES,
				"Invalid Treatment.",
			) ?? "automatic",
		default_monthly_budget_id: input.default_monthly_budget_id ?? null,
	}
	const id = v.slug(dto.name)
	v.throwIfInvalid()
	if (dto.parent_category_id === id || dto.parent_category_id === currentId)
		throw new ValidationError({ parent_category_id: ["A Category cannot be its own parent."] })
	return { id, ...dto }
}

type SaveRows = Pick<Tables, "categories" | "monthly_budgets">

function checkIdFree({ categories }: SaveRows, id: string) {
	if (categories.some(c => c.id === id))
		throw new ValidationError({ name: ["A Category with a similar name already exists."] })
}

function checkReferences(rows: SaveRows, row: CategoryRow, existing?: CategoryRow) {
	if (row.parent_category_id) {
		const parent = rows.categories.find(c => c.id === row.parent_category_id)
		if (!parent || parent.parent_category_id)
			throw new ValidationError({ parent_category_id: ["Invalid parent Category."] })
	}
	const { default_monthly_budget_id } = row
	if (default_monthly_budget_id) {
		const budget = rows.monthly_budgets.find(b => b.id === default_monthly_budget_id)
		if (!budget)
			throw new ValidationError({ default_monthly_budget_id: ["Monthly Budget not found."] })
		if (budget.archived && default_monthly_budget_id !== existing?.default_monthly_budget_id)
			throw new ValidationError({
				default_monthly_budget_id: ["Select an active Monthly Budget."],
			})
	}
	// IndexedDB's unique index on the name refuses this too, and a backup with two would not restore.
	if (rows.categories.some(c => c.name === row.name && c.id !== row.id))
		throw new Error("Another Category id already has this name.")
}

/** `monthly_budgets` holds at least the one the input names. */
export function categoryCreate(rows: SaveRows, input: CategoryInput, { base }: WriteContext) {
	const category: CategoryRow = validateCategory(input, base)
	checkIdFree(rows, category.id)
	checkReferences(rows, category)
	return { put: { categories: [category] }, remove: {}, category } satisfies Write & {
		category: CategoryRow
	}
}

/** `records` holds at least the Category's when its id changes, and `statement_rules` every one. */
export function categoryUpdate(
	rows: SaveRows & Pick<Tables, "records" | "statement_rules">,
	currentId: string,
	input: CategoryInput,
	{ base }: WriteContext,
) {
	const dto = validateCategory(input, base, currentId)
	const { id } = dto
	const existing = rows.categories.find(c => c.id === currentId)
	if (!existing) throw new Error("Category not found.")
	const moved = id !== currentId
	if (moved) checkIdFree(rows, id)
	const category: CategoryRow = {
		...existing,
		...dto,
		parent_category_id: existing.parent_category_id === null ? null : dto.parent_category_id,
	}
	checkReferences(rows, category, existing)

	if (!moved)
		return { put: { categories: [category] }, remove: {}, category } satisfies Write & {
			category: CategoryRow
		}
	return {
		put: {
			categories: [
				category,
				...rows.categories
					.filter(c => c.parent_category_id === currentId)
					.map(c => ({ ...c, parent_category_id: id })),
			],
			records: rows.records
				.filter(r => r.category_id === currentId)
				.map(r => ({ ...r, category_id: id })),
			statement_rules: rows.statement_rules
				.filter(rule => rule.actions.category_id?.value === currentId)
				.map(rule => ({
					...rule,
					actions: { ...rule.actions, category_id: { value: id } },
				})),
		},
		remove: { categories: [currentId] },
		category,
	} satisfies Write & { category: CategoryRow }
}

/** `records` counts at least this Category's. */
export function categoryDelete(
	rows: Pick<Tables, "categories" | "statement_rules">,
	records: RecordCounts,
	id: string,
) {
	if (!usage(rows, records)(id).can_delete)
		throw new ValidationError({ category: ["This Category is still in use."] })
	return { put: {}, remove: { categories: [id] } } satisfies Write
}
