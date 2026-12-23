import SuggestionChips from "@/components/form/suggestion-chips"
import { type AnalyticsTreatment, treatmentLabel } from "@/lib/analytics"
import { locationLabel } from "@/lib/locations"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import type { RecordSuggestion } from "@/logic/suggestion-engine"
import type { CategoryWithChildren, RuleField, RuleValue } from "@/types"

export function ruleValueLabel(
	field: RuleField,
	value: RuleValue | null,
	categories: CategoryWithChildren[],
	monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>> | undefined,
) {
	return field === "category_id"
		? (categories.flatMap(c => [c, ...c.children]).find(c => c.id === value)?.name ??
				"Unknown Category")
		: field === "analytics_treatment"
			? treatmentLabel(value as AnalyticsTreatment)
			: field === "monthly_budget_id"
				? value === null
					? "Unbudgeted"
					: (monthlyBudgets?.find(b => b.id === value)?.name ?? "Unknown Monthly Budget")
				: Array.isArray(value)
					? value.join(", ")
					: typeof value === "object" && value !== null
						? (locationLabel(value.from, value.to) ?? "")
						: (value ?? "")
}

export default function RuleSuggestions({
	field,
	value,
	suggestions: all,
	label,
	onApply,
	disabled,
}: {
	field: RuleField
	value: RuleValue
	suggestions: RecordSuggestion[]
	label: (value: RuleValue | null) => string
	onApply: (item: RecordSuggestion) => void
	disabled?: boolean
}) {
	const suggestions = all.filter(
		item =>
			item.field === field &&
			!(Array.isArray(value)
				? value.includes(item.value as string)
				: item.field === "location" && typeof value === "object" && value !== null
					? item.value.from === value.from && item.value.to === value.to
					: item.value === value),
	)
	return (
		<SuggestionChips
			label="Suggestions from past Records"
			items={suggestions.map(item => ({
				label: label(item.value),
				reason: item.reason,
				onApply: () => onApply(item),
			}))}
			disabled={disabled}
		/>
	)
}
