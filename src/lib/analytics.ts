export function canUseDefaultMonthlyBudget(treatment: AnalyticsTreatment | null | undefined) {
	return treatment === "spending" || treatment === "automatic" || treatment == null
}

export function canUseMonthlyBudget(treatment: AnalyticsTreatment, amount: number) {
	return treatment === "spending" || (treatment === "automatic" && amount < 0)
}

export const TREATMENT_VALUES = [
	"income",
	"spending",
	"saving_investment",
	"neutral",
	"automatic",
] as const

export type AnalyticsTreatment = (typeof TREATMENT_VALUES)[number]

const TREATMENT_LABELS: Record<AnalyticsTreatment, string> = {
	income: "Income",
	spending: "Spending",
	saving_investment: "Saving / investment",
	neutral: "Transfer / excluded",
	automatic: "Automatic",
}

export const TREATMENTS = TREATMENT_VALUES.map(value => ({ value, label: TREATMENT_LABELS[value] }))

export function treatmentLabel(treatment: AnalyticsTreatment | null | undefined) {
	return TREATMENTS.find(item => item.value === (treatment ?? "automatic"))?.label ?? ""
}
