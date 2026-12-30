// Owns: Monthly Budget reads and writes from rows, and the amount rules (Default, Override one month,
// Override default).
// Invariants: the rows may be whole tables or only those a read or write concerns, with the same answer;
// a month has one rule; an empty amount means none and zero is valid; a Default month looks back to the
// latest earlier Override default; names are unique; one that a Category or Statement Rule uses cannot be
// archived.

import { DateTime } from "luxon"
import type { Write, WriteContext } from "@/core/changes"
import type { Currency } from "@/core/currencies"
import type { MonthlyBudgetDefaultRow, MonthlyBudgetRow, Tables } from "@/core/rows"
import { ValidationError, Validator } from "@/core/validate"

/** Holds at least the Monthly Budget's row for the month, and all its defaults when there is none. */
type AmountRows = Pick<Tables, "monthly_budget_amounts" | "monthly_budget_defaults">

export type MonthlyBudgetInput = {
	/** Left out to create one. */
	id?: string
	name: string
	color: string
	archived?: boolean
	/** "yyyy-MM-dd" (first of month) */
	month: string
	amount: unknown
	scope: string
}

const monthAmount = (
	{ monthly_budget_amounts }: Pick<Tables, "monthly_budget_amounts">,
	id: string,
	month: string,
) => monthly_budget_amounts.find(row => row.monthly_budget_id === id && row.month === month) ?? null

export function defaultAmountFor(
	defaults: MonthlyBudgetDefaultRow[],
	monthlyBudgetId: string,
	month: string,
): number | null {
	return (
		defaults
			.filter(d => d.monthly_budget_id === monthlyBudgetId && d.effective_month <= month)
			.sort((a, b) => b.effective_month.localeCompare(a.effective_month))[0]?.amount ?? null
	)
}

export function amountFor(rows: AmountRows, id: string, month: string): number | null {
	const override = monthAmount(rows, id, month)
	return override ? override.amount : defaultAmountFor(rows.monthly_budget_defaults, id, month)
}

/** The first day of a "yyyy-MM-dd" day's month. */
export const monthOf = (day: string) => `${day.slice(0, 7)}-01`

/** `today` is the user's local "yyyy-MM-dd"; each amount is its month's. */
export function monthlyBudgetList(
	rows: AmountRows & Pick<Tables, "monthly_budgets">,
	today: string,
) {
	return [...rows.monthly_budgets]
		.sort((a, b) => a.display_order - b.display_order)
		.map(row => ({ ...row, amount: amountFor(rows, row.id, monthOf(today)) }))
}

/** The rows that decide a month's amount. `rows` holds all the Monthly Budget's defaults. */
export function monthlyBudgetAmountSource(rows: AmountRows, id: string, month: string) {
	const defaults = rows.monthly_budget_defaults
		.filter(row => row.monthly_budget_id === id)
		.sort((a, b) => a.effective_month.localeCompare(b.effective_month))
	return {
		override: monthAmount(rows, id, month),
		ownDefault: defaults.find(row => row.effective_month === month) ?? null,
		previousDefault: defaults.filter(row => row.effective_month < month).at(-1) ?? null,
		nextDefault: defaults.find(row => row.effective_month > month) ?? null,
	}
}

export function validateMonthlyBudget(input: MonthlyBudgetInput, base: Currency) {
	const v = new Validator(base)
	const name = v.text(input.name, "name")
	const color = v.text(input.color, "color")
	const month = v.date(input.month, "month", "Invalid month.")
	const date = DateTime.fromISO(month)
	if (!date.isValid || date.day !== 1) v.reject("month", "Choose the first day of a valid month.")
	const scope = v.oneOf(
		input.scope,
		"scope",
		["month", "default", "inherit"] as const,
		"Invalid scope.",
	)
	const amount =
		scope === "inherit" ||
		input.amount === null ||
		input.amount === undefined ||
		input.amount === ""
			? null
			: v.amount(input.amount, "amount", "Amount must be zero or more.")
	if (amount !== null && amount < 0) v.reject("amount", "Amount must be zero or more.")
	v.throwIfInvalid()
	return { name, color, month, scope, amount }
}

/** Whether saving this needs every Category and Statement Rule, to refuse archiving one in use. */
export const isArchiving = (
	rows: Pick<Tables, "monthly_budgets">,
	{ id, archived }: Pick<MonthlyBudgetInput, "id" | "archived">,
) => !!archived && rows.monthly_budgets.some(row => row.id === id && !row.archived)

function checkUnused({ categories, statement_rules }: SaveRows, id: string) {
	const users = [
		...categories
			.filter(c => c.default_monthly_budget_id === id)
			.map(c => `the default of the Category ${c.name}`),
		...statement_rules
			.filter(rule => rule.actions.monthly_budget_id?.value === id)
			.map(rule => `the Statement Rule ${rule.name}`),
	]
	if (users.length)
		throw new ValidationError({
			archived: [
				`This Monthly Budget is still used by ${users.join(", ")}. Change ${users.length > 1 ? "them" : "it"} first.`,
			],
		})
}

type SaveRows = AmountRows & Pick<Tables, "monthly_budgets" | "categories" | "statement_rules">

function savedRow(
	rows: SaveRows,
	input: MonthlyBudgetInput,
	{ name, color }: ReturnType<typeof validateMonthlyBudget>,
	newId: () => string,
): MonthlyBudgetRow {
	const existing = rows.monthly_budgets.find(row => row.id === input.id)
	if (input.id && !existing) throw new Error("Monthly Budget not found.")
	if (rows.monthly_budgets.some(row => row.name === name && row !== existing))
		throw new ValidationError({ name: ["This Monthly Budget name is already taken."] })
	if (!existing) {
		const last = Math.max(0, ...rows.monthly_budgets.map(row => row.display_order))
		return { id: newId(), name, color, display_order: last + 10, archived: false }
	}
	if (isArchiving(rows, input)) checkUnused(rows, existing.id)
	return { ...existing, name, color, archived: input.archived ?? false }
}

/** Creates or edits a Monthly Budget and sets the amount rule of one month; a new one is never archived. */
export function monthlyBudgetSave(
	rows: SaveRows,
	input: MonthlyBudgetInput,
	{ base, newId }: WriteContext,
) {
	const dto = validateMonthlyBudget(input, base)
	const monthly_budget = savedRow(rows, input, dto, newId)

	const { id } = monthly_budget
	const { month, scope, amount } = dto
	const { override, ownDefault } = monthlyBudgetAmountSource(rows, id, month)
	const key: [string, string] = [id, month]
	return {
		put: {
			monthly_budgets: [monthly_budget],
			monthly_budget_defaults:
				scope === "default"
					? [{ monthly_budget_id: id, effective_month: month, amount }]
					: [],
			monthly_budget_amounts:
				scope === "month" ? [{ monthly_budget_id: id, month, amount }] : [],
		},
		remove: {
			monthly_budget_defaults: ownDefault && scope !== "default" ? [key] : [],
			monthly_budget_amounts: override && scope !== "month" ? [key] : [],
		},
		monthly_budget,
	} satisfies Write & { monthly_budget: MonthlyBudgetRow }
}
