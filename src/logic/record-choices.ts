// Owns: resolving a Record's stored Treatment and Monthly Budget choices into effective values.
// Entry points: resolveRecordChoices (read model), formChoices (the form's two pickers to choices).
// Invariants: choices are the only persisted truth; analytics_treatment and monthly_budget_id are
// read models and are never written back.

import type { CategoryRow, RecordRow } from "@/data/db"
import { canUseDefaultMonthlyBudget, canUseMonthlyBudget } from "@/lib/analytics"
import type { AnalyticsTreatment, MonthlyBudgetChoice, TreatmentChoice } from "@/types"

/** Resolved fields are read models only; choices remain the sole persisted truth. */
export function resolveRecordChoices(row: RecordRow, category?: CategoryRow) {
	const analytics_treatment =
		row.treatment_choice.kind === "explicit"
			? row.treatment_choice.value
			: (category?.analytics_treatment ?? "automatic")
	const monthly_budget_id = canUseMonthlyBudget(analytics_treatment, row.amount)
		? row.monthly_budget_choice.kind === "explicit"
			? row.monthly_budget_choice.id
			: row.monthly_budget_choice.kind === "category" &&
					canUseDefaultMonthlyBudget(category?.analytics_treatment)
				? (category?.default_monthly_budget_id ?? null)
				: null
		: null
	return {
		...row,
		analytics_treatment,
		monthly_budget_id,
	}
}

/** The two choices a Record form's pickers describe: "" means the Category's Treatment, or no Monthly Budget. */
export function formChoices(form: {
	analytics_treatment: string
	monthly_budget_id: string
	monthly_budget_source: "category" | "manual"
}): { treatment: TreatmentChoice; monthly_budget: MonthlyBudgetChoice } {
	return {
		treatment: form.analytics_treatment
			? { kind: "explicit", value: form.analytics_treatment as AnalyticsTreatment }
			: { kind: "category" },
		monthly_budget:
			form.monthly_budget_source === "category"
				? { kind: "category" }
				: form.monthly_budget_id
					? { kind: "explicit", id: form.monthly_budget_id }
					: { kind: "unbudgeted" },
	}
}
