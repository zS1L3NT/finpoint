// Owns: Statement Rules: matching a Statement's description and autofilling Record fields.
// Invariants: a rule matches the description only and only autofills (D-094); an earlier rule
// wins a conflict; a missing Category or an archived Monthly Budget is skipped.

import { db, type StatementRow } from "@/data/db"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { normalizeLocation } from "@/lib/locations"
import { newId } from "@/logic/shared"
import { compareStatements, maskDescription } from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { LocationValue, RuleCondition, RuleField, RuleValue, StatementRule } from "@/types"

export const RULE_FIELDS: { value: RuleField; label: string }[] = [
	{ value: "title", label: "Title" },
	{ value: "people", label: "People" },
	{ value: "location", label: "Location" },
	{ value: "category_id", label: "Category" },
	{ value: "analytics_treatment", label: "Treatment" },
	{ value: "monthly_budget_id", label: "Monthly Budget" },
]
export const RULE_OPERATORS: { value: RuleCondition["operator"]; label: string }[] = [
	{ value: "contains", label: "contains" },
	{ value: "equals", label: "is exactly" },
	{ value: "regex", label: "matches regex" },
]

export function conditionPattern({ operator, value }: RuleCondition) {
	const text = value.trim()
	if (!text) return null
	const literal = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
	try {
		return new RegExp(
			operator === "regex" ? text : operator === "equals" ? `^${literal}$` : literal,
			"i",
		)
	} catch {
		return null
	}
}

/** Compiles the rule's patterns once, for a caller that asks about many Statements. */
export function statementMatcher({ conditions }: Pick<StatementRule, "conditions">) {
	const patterns = conditions.items.map(conditionPattern)
	return ({ description }: Pick<StatementRow, "description">): boolean => {
		const matches = (pattern: RegExp | null) => pattern?.test(description) ?? false
		return (
			patterns.length > 0 &&
			(conditions.mode === "all" ? patterns.every(matches) : patterns.some(matches))
		)
	}
}

export function matchesStatement(
	rule: Pick<StatementRule, "conditions">,
	statement: Pick<StatementRow, "description">,
): boolean {
	return statementMatcher(rule)(statement)
}

const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })
const byCreation = (a: StatementRule, b: StatementRule) =>
	a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

export async function listStatementRules() {
	const [rules, statements] = await Promise.all([
		db.statement_rules.toArray(),
		db.statements.toArray(),
	])
	return rules
		.sort((a, b) => NAME_ORDER.compare(a.name, b.name) || byCreation(a, b))
		.map(rule => ({
			...rule,
			matches: statements.filter(statementMatcher(rule)).length,
		}))
}

export type RuleInput = Omit<StatementRule, "id" | "created_at" | "updated_at">
export async function saveStatementRule(input: RuleInput, id?: string) {
	const v = new Validator()
	const name = v.text(input.name, "name", "Name this Statement Rule.")
	if (typeof input.enabled !== "boolean")
		v.reject("enabled", "Choose whether this Statement Rule is on.")
	v.oneOf(input.conditions?.mode, "conditions.mode", ["all", "any"])
	if (!Array.isArray(input.conditions?.items) || !input.conditions.items.length)
		v.reject("conditions", "Add at least one condition.")
	for (const [i, condition] of (input.conditions?.items ?? []).entries()) {
		v.oneOf(
			condition.operator,
			`conditions.items.${i}.operator`,
			RULE_OPERATORS.map(o => o.value),
		)
		if (
			v.text(condition.value, `conditions.items.${i}.value`, "Enter text to look for.") &&
			condition.operator === "regex" &&
			!conditionPattern(condition)
		)
			v.reject(`conditions.items.${i}.value`, "Enter a valid regular expression.")
	}
	if (!Object.keys(input.actions ?? {}).length)
		v.reject("actions", "Fill in at least one Record field.")
	for (const [field, action] of Object.entries(input.actions ?? {})) {
		v.oneOf(
			field,
			"actions",
			RULE_FIELDS.map(f => f.value),
		)
		const value: unknown = action?.value
		if (field === "people") {
			if (!Array.isArray(value) || !value.some(p => typeof p === "string" && p.trim()))
				v.reject(`actions.${field}.value`, "Add at least one person.")
		} else if (field === "location") {
			const place = value as Partial<LocationValue> | null
			const from = v.text(place?.from, `actions.${field}.value`, "Enter a Location.")
			if (from && !normalizeLocation(from))
				v.reject(`actions.${field}.value`, "Enter a Location.")
			if (place?.to !== null && place?.to !== undefined) {
				const to = v.text(place.to, `actions.${field}.value`, "Enter where this ended.")
				if (to && !normalizeLocation(to))
					v.reject(`actions.${field}.value`, "Enter where this ended.")
			}
		} else if (!(field === "monthly_budget_id" && value === null))
			v.text(value, `actions.${field}.value`, "Enter a value.")
		if (field === "analytics_treatment")
			v.oneOf(action?.value, `actions.${field}.value`, TREATMENT_VALUES)
	}
	v.throwIfInvalid()

	return db.transaction(
		"rw",
		[db.statement_rules, db.categories, db.monthly_budgets],
		async () => {
			if (
				input.actions.category_id &&
				!(await db.categories.get(input.actions.category_id.value))
			)
				v.reject("actions.category_id.value", "Select an existing Category.")
			if (input.actions.monthly_budget_id?.value) {
				const budget = await db.monthly_budgets.get(input.actions.monthly_budget_id.value)
				if (!budget || budget.archived)
					v.reject("actions.monthly_budget_id.value", "Select an active Monthly Budget.")
			}
			v.throwIfInvalid()
			const existing = id ? await db.statement_rules.get(id) : undefined
			if (id && !existing)
				throw new ValidationError({ name: ["This Statement Rule no longer exists."] })
			const rule: StatementRule = {
				id: id ?? newId(),
				name,
				enabled: input.enabled,
				conditions: {
					...input.conditions,
					items: input.conditions.items.map(item => ({
						...item,
						value: item.value.trim(),
					})),
				},
				actions: Object.fromEntries(
					Object.entries(input.actions).map(([field, { value }]) => [
						field,
						{
							value: Array.isArray(value)
								? [...new Set(value.map(p => p.trim()).filter(Boolean))]
								: typeof value === "object" && value !== null
									? {
											from:
												normalizeLocation(value.from) ?? value.from.trim(),
											to: normalizeLocation(value.to),
										}
									: (value?.trim() ?? null),
						},
					]),
				) as StatementRule["actions"],
				created_at: existing?.created_at ?? new Date().toISOString(),
				updated_at: new Date().toISOString(),
			}
			await db.statement_rules.put(rule)
			return rule
		},
	)
}

export async function setStatementRuleEnabled(id: string, enabled: boolean) {
	await db.statement_rules.update(id, { enabled, updated_at: new Date().toISOString() })
}

export async function deleteStatementRule(id: string) {
	await db.statement_rules.delete(id)
}

/** Every Statement as the rule preview shows it, newest first; `matched` is the text a rule reads. */
export async function previewStatements() {
	const [statements, accounts] = await Promise.all([
		db.statements.toArray(),
		db.accounts.toArray(),
	])
	const names = new Map(accounts.map(a => [a.id, a.name]))
	return statements
		.map(s => ({
			id: s.id,
			datetime: s.datetime,
			index: s.index,
			description: maskDescription(s.description),
			matched: s.description,
			amount: s.amount,
			account: { name: names.get(s.account_id) ?? s.account_id },
		}))
		.sort(compareStatements)
}

export function previewStatementRule(
	rule: Pick<StatementRule, "conditions">,
	statements: Awaited<ReturnType<typeof previewStatements>>,
) {
	const matches = statementMatcher(rule)
	return statements.filter(s => matches({ description: s.matched }))
}

export type RuleRecommendation = {
	[F in RuleField]: { rule_id: string; rule_name: string; field: F; value: RuleValue<F> }
}[RuleField]
/** Earlier rules win autofill conflicts. */
export async function statementRecommendations(
	statementIds: string[],
): Promise<RuleRecommendation[]> {
	if (!statementIds.length) return []
	const statements = (await db.statements.bulkGet(statementIds)).filter(s => s !== undefined)
	const result: RuleRecommendation[] = []
	for (const rule of (await db.statement_rules.toArray()).sort(byCreation)) {
		if (!rule.enabled) continue
		if (!statements.some(statementMatcher(rule))) continue
		for (const { value: field } of RULE_FIELDS) {
			const action = rule.actions[field]
			if (!action) continue
			if (
				field === "category_id" &&
				!(await db.categories.get(rule.actions.category_id?.value ?? ""))
			)
				continue
			const budgetId = field === "monthly_budget_id" && rule.actions.monthly_budget_id?.value
			if (budgetId) {
				const budget = await db.monthly_budgets.get(budgetId)
				if (!budget || budget.archived) continue
			}
			result.push({
				rule_id: rule.id,
				rule_name: rule.name,
				field,
				value: action.value,
			} as RuleRecommendation)
		}
	}
	return result
}

export function winningRecommendations(recommendations: RuleRecommendation[]) {
	const winners = new Map<RuleField, RuleRecommendation>()
	for (const item of recommendations) if (!winners.has(item.field)) winners.set(item.field, item)
	return winners
}

export function recommendationAutofill(recommendations: RuleRecommendation[]) {
	const values: { [F in RuleField]?: RuleValue<F> } = {}
	for (const item of winningRecommendations(recommendations).values())
		Object.assign(values, { [item.field]: item.value })
	return values
}
