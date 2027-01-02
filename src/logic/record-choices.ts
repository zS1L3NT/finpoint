// Owns: resolving a Record's stored Treatment and Monthly Budget choices into effective values.
// Invariants: choices are the only persisted truth; analytics_treatment and monthly_budget_id are
// read models and are never written back.

import type { CategoryRow, RecordRow } from "@/data/db"
import {
	type AnalyticsTreatment,
	canUseDefaultMonthlyBudget,
	canUseMonthlyBudget,
} from "@/lib/analytics"
import { signedAmount } from "@/lib/currencies"
import type { TreatmentChoice } from "@/types"

export function effectiveTreatment(
	choice: TreatmentChoice,
	categoryTreatment?: AnalyticsTreatment | null,
): AnalyticsTreatment {
	return choice.kind === "explicit" ? choice.value : (categoryTreatment ?? "automatic")
}

export function resolveRecordChoices(row: RecordRow, category?: CategoryRow) {
	const analytics_treatment = effectiveTreatment(
		row.treatment_choice,
		category?.analytics_treatment,
	)
	const monthly_budget_id = canUseMonthlyBudget(analytics_treatment, signedAmount(row))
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
