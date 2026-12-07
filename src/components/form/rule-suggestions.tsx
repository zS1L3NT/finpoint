import { motion } from "framer-motion"
import { UiIcon } from "@/components/icon"
import { treatmentLabel } from "@/lib/analytics"
import { hasLocationDetail, locationLabel, shortLocationLabel } from "@/lib/locations"
import { TRANSITION } from "@/lib/motion"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import type { RecordSuggestion } from "@/logic/suggestions"
import type { AnalyticsTreatment, CategoryWithChildren, RuleField, RuleValue } from "@/types"

/** Display text for a rule value: names for ids, labels for treatments, people and places as written. */
export function ruleValueLabel(
	field: RuleField,
	value: RuleValue | null,
	categories: CategoryWithChildren[],
	monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>> | undefined,
) {
	return field === "category_id"
		? (categories.flatMap(c => [c, ...c.children]).find(c => c.id === value)?.name ??
				"Unknown category")
		: field === "analytics_treatment"
			? treatmentLabel(value as AnalyticsTreatment)
			: field === "monthly_budget_id"
				? value === null
					? "Unbudgeted"
					: (monthlyBudgets?.find(b => b.id === value)?.name ?? "Unknown monthly budget")
				: Array.isArray(value)
					? value.join(", ")
					: typeof value === "object" && value !== null
						? (shortLocationLabel(value.from, value.to) ?? "")
						: (value ?? "")
}

/** One-click chips learned from past Records; the field's current value never repeats as a chip. */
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
			// People already chosen and the place already entered never repeat as chips.
			!(Array.isArray(value)
				? value.includes(item.value as string)
				: item.field === "location" && typeof value === "object" && value !== null
					? item.value.from === value.from && item.value.to === value.to
					: item.value === value),
	)
	if (!suggestions.length) return null
	return (
		<div className="flex flex-wrap gap-1.5" aria-label="Suggestions from past Records">
			{/* Suggestions resolve after the creator opens, so the chips rise in one by one. */}
			{suggestions.map((item, index) => {
				const itemKey =
					item.field === "location"
						? `${item.value.from}\u0000${item.value.to ?? ""}`
						: label(item.value)
				const fullPlace =
					item.field === "location" &&
					(hasLocationDetail(item.value.from) || hasLocationDetail(item.value.to))
						? locationLabel(item.value.from, item.value.to)
						: null
				return (
					<motion.button
						key={itemKey}
						initial={{ opacity: 0, y: 4 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ ...TRANSITION.fast, delay: index * 0.03 }}
						type="button"
						title={fullPlace ? `${fullPlace} · ${item.reason}` : item.reason}
						disabled={disabled}
						className="flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground transition-colors duration-150 ease-out hover:border-solid hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
						onClick={() => onApply(item)}
					>
						<UiIcon icon="lucide:sparkles" className="size-3 shrink-0" />
						<span className="truncate">{label(item.value)}</span>
					</motion.button>
				)
			})}
		</div>
	)
}
