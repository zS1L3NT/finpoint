// Owns: the tools that change Budgets, Monthly Budgets and Categories.
// Invariants: an edit keeps every field it does not name, the amount rule of a Monthly Budget's month
// included; a call that would change nothing is refused; a Category is named by the id it is shown under.

import { z } from "zod"
import { monthlyBudgetAmountSource } from "@/core/monthly-budgets"
import { TREATMENT_VALUES } from "@/lib/analytics"
import {
	ADDS,
	change,
	checkNamesAField,
	createdId,
	nameInput,
	OVERWRITES,
	restored,
	WAITS,
} from "@/mcp/changes"
import { ToolError } from "@/mcp/failures"
import { amountRule, budgetAnswer, categoriesAnswer, monthlyBudgetsAnswer } from "@/mcp/read-tools"
import {
	type Call,
	categoryId,
	dayInput,
	defineTool,
	idInput,
	MOST_ROWS,
	missing,
	moneyInput,
	monthInput,
} from "@/mcp/tool"

const budgetFields = {
	name: nameInput.describe("Such as Japan trip."),
	amount: moneyInput.min(0).describe("The Budget amount, in the base currency."),
	start_date: dayInput.describe("Its first day, yyyy-MM-dd."),
	end_date: dayInput.describe("Its last day, yyyy-MM-dd."),
}

const createBudget = defineTool({
	name: "create_budget",
	title: "Create Budget",
	description: `Creates a Budget for its own dates. For an amount every month, use save_monthly_budget. ${WAITS}`,
	input: z.strictObject({
		...budgetFields,
		automatic: z
			.boolean()
			.default(false)
			.describe("true attaches every Record in its dates, now and as they are created."),
	}),
	annotations: ADDS,
	run: (budget, call) =>
		change(call, "budget.create", { budget }, ({ write, rows }) => ({
			budget: budgetAnswer(call, createdId(write, "budgets"), rows),
			attached_records: write.put.budget_records?.length ?? 0,
		})),
})

const updateBudget = defineTool({
	name: "update_budget",
	title: "Edit Budget",
	description: `Changes the fields given of one Budget and keeps the rest. Its attached Records stay the same, even when its dates change. ${WAITS}`,
	input: z.strictObject({
		id: idInput.describe("The Budget's id."),
		...z.strictObject(budgetFields).partial().shape,
		automatic: z
			.boolean()
			.optional()
			.describe("true attaches each Record created in its dates from now on."),
	}),
	annotations: OVERWRITES,
	run({ id, name, ...edit }, call) {
		checkNamesAField({ name, ...edit })
		const stored = call.view.rows.budgets.find(budget => budget.id === id)
		if (!stored) throw missing("Budget")
		const budget = {
			name: restored(call.privacy, name, stored.name),
			amount: edit.amount ?? stored.amount,
			start_date: edit.start_date ?? stored.start_date,
			end_date: edit.end_date ?? stored.end_date,
			automatic: edit.automatic ?? stored.automatic,
		}
		return change(call, "budget.update", { id, budget }, ({ rows }) => ({
			budget: budgetAnswer(call, id, rows),
		}))
	},
})

const changeBudgetRecords = defineTool({
	name: "change_budget_records",
	title: "Attach or detach Records",
	description: `Attaches Records to a Budget, or detaches them. The Records themselves stay as they are. ${WAITS}`,
	input: z.strictObject({
		id: idInput.describe("The Budget's id."),
		action: z.enum(["attach", "detach"]).describe("One for all the Records given."),
		record_ids: z.array(idInput).min(1).max(MOST_ROWS).describe("From search_records."),
	}),
	annotations: OVERWRITES,
	run({ id, action, record_ids }, call) {
		const { rows } = call.view
		budgetAnswer(call, id)
		const ids = [...new Set(record_ids)]
		const known = new Set(rows.records.map(record => record.id))
		const unknown = ids.filter(record => !known.has(record))
		if (unknown.length)
			throw new ToolError(`record_ids: No Record has the id ${unknown.join(", ")}.`)
		const attached = new Set(
			rows.budget_records.filter(link => link.budget_id === id).map(link => link.record_id),
		)
		const changing = ids.filter(record => attached.has(record) === (action === "detach"))
		if (!changing.length)
			throw new ToolError(
				`record_ids: ${action === "attach" ? "All of these are attached already." : "None of these is attached to this Budget."}`,
			)
		return change(
			call,
			`budget.${action}`,
			{ id, record_ids: changing },
			({ rows: after }) => ({
				[`${action}ed_record_ids`]: changing,
				unchanged_record_ids: ids.filter(record => !changing.includes(record)),
				budget: budgetAnswer(call, id, after),
			}),
		)
	},
})

const SCOPES = {
	default: "inherit",
	override_one_month: "month",
	override_default: "default",
} as const

const colorInput = z
	.string()
	.regex(/^#[0-9a-fA-F]{6}$/, "Use #RRGGBB.")
	.optional()
	.describe("#RRGGBB. Only when the user asks for one.")

const NEW_COLOR = "#64748b"
const NEW_ICON = "tag"

/** The month's rule and amount: as given, or as they are. */
function amountOf(
	{ rows }: Call["view"],
	id: string | undefined,
	month: string,
	rule: keyof typeof SCOPES | undefined,
	amount: number | null | undefined,
) {
	if (rule) return { scope: SCOPES[rule], amount: amount ?? null }
	if (!id) return { scope: SCOPES.default, amount: null }
	const { override, ownDefault } = monthlyBudgetAmountSource(rows, id, month)
	return {
		scope: SCOPES[amountRule(rows, id, month)],
		amount: (override ?? ownDefault)?.amount ?? null,
	}
}

const saveMonthlyBudget = defineTool({
	name: "save_monthly_budget",
	title: "Create or edit Monthly Budget",
	description: `Creates a Monthly Budget, or with its id edits one and keeps what is not given. To set an amount, give amount_rule with it. ${WAITS}`,
	input: z.strictObject({
		id: idInput.optional().describe("From list_monthly_budgets. Leave out to create one."),
		name: nameInput.optional().describe("Required for a new one."),
		amount_rule: z
			.enum(["default", "override_one_month", "override_default"])
			.optional()
			.describe(
				"override_default: this amount from `month` onward. override_one_month: only in `month`. default: `month` gets no amount of its own and follows the latest earlier override_default.",
			),
		amount: moneyInput
			.min(0)
			.nullable()
			.optional()
			.describe("In the base currency, for either override. null means no amount."),
		month: monthInput
			.optional()
			.describe("The month amount_rule applies to, yyyy-MM. This month when left out."),
		archived: z
			.boolean()
			.optional()
			.describe(
				"true hides it from new Records. Refused while a Category or Statement Rule uses it.",
			),
		color: colorInput,
	}),
	annotations: OVERWRITES,
	run({ id, name, amount_rule, amount, month, archived, color }, call) {
		const { view, privacy } = call
		const stored = view.rows.monthly_budgets.find(row => row.id === id)
		if (id && !stored) throw missing("Monthly Budget")
		if (!stored && name === undefined)
			throw new ToolError(
				"name: Name the new Monthly Budget, or give the id of the one to edit.",
			)
		if (!stored && archived) throw new ToolError("archived: A new one cannot be archived.")
		if (!amount_rule && (amount !== undefined || month !== undefined))
			throw new ToolError(
				"amount_rule: Say whether the amount is for one month (override_one_month) or from that month onward (override_default).",
			)
		if (amount_rule === "default" && typeof amount === "number")
			throw new ToolError("amount: The default rule takes no amount of its own.")
		if (amount_rule && amount_rule !== "default" && amount === undefined)
			throw new ToolError("amount: Give the amount, or null for none.")
		checkNamesAField({ name, amount_rule, archived, color })

		const first = `${month ?? view.today.slice(0, 7)}-01`
		const monthly_budget = {
			id,
			name: restored(privacy, name, stored?.name ?? ""),
			color: color ?? stored?.color ?? NEW_COLOR,
			archived: archived ?? stored?.archived,
			month: first,
			...amountOf(view, id, first, amount_rule, amount),
		}
		return change(call, "monthly_budget.save", { monthly_budget }, ({ write, rows }) => {
			const saved = write.put.monthly_budgets?.[0]?.id
			const { monthly_budgets, ...rest } = monthlyBudgetsAnswer(call, first, rows)
			return {
				...rest,
				monthly_budget: monthly_budgets.find(row => "id" in row && row.id === saved),
			}
		})
	},
})

const saveCategory = defineTool({
	name: "save_category",
	title: "Create or edit Category",
	description: `Creates a Category or Subcategory, or with its id edits one and keeps what is not given. Renaming one gives it a new id, which the answer names; its Records, Subcategories and Statement Rules follow. ${WAITS}`,
	input: z.strictObject({
		id: idInput.optional().describe("From list_categories. Leave out to create one."),
		name: nameInput.optional().describe("Required for a new one."),
		parent_category_id: idInput
			.nullable()
			.optional()
			.describe("The Category it is a Subcategory of. null makes it a Category of its own."),
		analytics_treatment: z
			.enum(TREATMENT_VALUES)
			.optional()
			.describe(
				"How its Records count. automatic: income or spending by sign. neutral: in no total.",
			),
		default_monthly_budget_id: idInput
			.nullable()
			.optional()
			.describe("The Monthly Budget its Records usually go to. null for none."),
		icon: z
			.string()
			.regex(/^[a-z0-9-]{1,50}$/, "Use a Lucide icon's name.")
			.optional()
			.describe("A Lucide icon's name, such as utensils."),
		color: colorInput,
	}),
	annotations: OVERWRITES,
	run({ id: shownId, name, ...edit }, call) {
		const { view, privacy } = call
		const id = shownId && categoryId(call, shownId)
		const find = (id: string | null | undefined) =>
			view.rows.categories.find(category => category.id === id)
		const stored = find(id)
		if (id && !stored) throw missing("Category")
		if (!stored && name === undefined)
			throw new ToolError("name: Name the new Category, or give the id of the one to edit.")
		checkNamesAField({ name, ...edit })
		if (stored?.parent_category_id === null && edit.parent_category_id)
			throw new ToolError(
				"parent_category_id: A top-level Category cannot become a Subcategory.",
			)

		const parent_category_id =
			edit.parent_category_id === undefined
				? (stored?.parent_category_id ?? null)
				: edit.parent_category_id && categoryId(call, edit.parent_category_id)
		const like = stored ?? find(parent_category_id)
		const category = {
			name: restored(privacy, name, stored?.name ?? ""),
			icon: edit.icon ?? like?.icon ?? NEW_ICON,
			color: edit.color ?? like?.color ?? NEW_COLOR,
			parent_category_id,
			analytics_treatment: edit.analytics_treatment ?? like?.analytics_treatment,
			default_monthly_budget_id:
				edit.default_monthly_budget_id === undefined
					? like?.default_monthly_budget_id
					: edit.default_monthly_budget_id,
		}
		const saved = ({ write, rows }: Parameters<Parameters<typeof change>[3]>[0]) => {
			const newId = privacy.text(write.put.categories?.[0]?.id ?? "")
			const isRenamed = shownId !== undefined && shownId !== newId
			return {
				category: categoriesAnswer(rows, privacy)
					.flatMap(row => [row, ...(row.children as (typeof row)[])])
					.find(row => row.id === newId),
				...(isRenamed && {
					id_change: `Its id was ${shownId} and is now ${newId}, because a Category's id comes from its name. Use the new one from here on.`,
				}),
			}
		}
		return id
			? change(call, "category.update", { id, category }, saved)
			: change(call, "category.create", { category }, saved)
	},
})

export const PLANNING_TOOLS = [
	createBudget,
	updateBudget,
	changeBudgetRecords,
	saveMonthlyBudget,
	saveCategory,
]
