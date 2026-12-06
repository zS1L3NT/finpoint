import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { PreviewDivider } from "@/components/dialogs/item-preview"
import SelectField from "@/components/form/select-field"
import {
	canUseDefaultMonthlyBudget,
	canUseMonthlyBudget,
	TREATMENTS,
	treatmentLabel,
} from "@/lib/analytics"
import { COLLAPSE_MOTION } from "@/lib/motion"
import { selectableMonthlyBudgets } from "@/lib/utils"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import type { AnalyticsTreatment } from "@/types"

const CATEGORY_DEFAULT = "category_default"
const UNBUDGETED = "unbudgeted"

export default function RecordAnalyticsFields({
	treatment,
	categoryTreatment,
	categoryName,
	amount,
	monthlyBudgetId,
	monthlyBudgetSource,
	categoryMonthlyBudgetId,
	monthlyBudgets: monthlyBudgetsProp,
	treatmentSuggestions,
	monthlyBudgetSuggestions,
	treatmentAutopopulated,
	monthlyBudgetAutopopulated,
	onTreatmentChange,
	onMonthlyBudgetChange,
}: {
	treatment: string
	categoryTreatment: AnalyticsTreatment | null | undefined
	/** Names the Category under a field that follows its default, as the preview does. */
	categoryName?: string
	amount: number
	monthlyBudgetId: string
	monthlyBudgetSource: "category" | "manual"
	categoryMonthlyBudgetId: string | null | undefined
	/** Prepared Monthly Budget lookup from the opening dialog; falls back to its own live query. */
	monthlyBudgets?: Awaited<ReturnType<typeof listMonthlyBudgets>>
	treatmentSuggestions?: React.ReactNode
	monthlyBudgetSuggestions?: React.ReactNode
	treatmentAutopopulated?: string
	monthlyBudgetAutopopulated?: string
	onTreatmentChange: (value: string) => void
	onMonthlyBudgetChange: (value: string, source: "category" | "manual") => void
}) {
	const queriedMonthlyBudgets = useLiveQuery(
		() => (monthlyBudgetsProp === undefined ? listMonthlyBudgets() : undefined),
		[monthlyBudgetsProp === undefined],
	)
	const monthlyBudgets = monthlyBudgetsProp ?? queriedMonthlyBudgets
	const effectiveTreatment = (treatment || categoryTreatment || "automatic") as AnalyticsTreatment
	const monthlyBudgetEligible = canUseMonthlyBudget(effectiveTreatment, amount)
	const categoryBudgetId = canUseDefaultMonthlyBudget(categoryTreatment)
		? categoryMonthlyBudgetId
		: null
	const categoryMonthlyBudget = monthlyBudgets?.find(
		monthlyBudget => monthlyBudget.id === categoryBudgetId,
	)
	const treatmentValue =
		treatment || (categoryTreatment !== undefined ? CATEGORY_DEFAULT : "automatic")
	const monthlyBudgetValue =
		monthlyBudgetSource === "category" && categoryMonthlyBudgetId !== undefined
			? CATEGORY_DEFAULT
			: monthlyBudgetId || UNBUDGETED

	const setBy = categoryName ? `Set by ${categoryName}` : "Category default"

	return (
		// A named rule rather than a card, with Treatment and Monthly budget side by side.
		<section className="grid gap-4">
			<PreviewDivider title="Analytics" />
			<div className="grid items-start gap-4 sm:grid-cols-2">
				<div className="grid min-w-0 gap-4">
					<SelectField
						id="analytics_treatment"
						label="Treatment"
						hint={treatmentValue === CATEGORY_DEFAULT ? setBy : undefined}
						autopopulated={treatmentAutopopulated}
						value={treatmentValue}
						items={[
							...(categoryTreatment !== undefined
								? [
										{
											value: CATEGORY_DEFAULT,
											label: `Category default · ${treatmentLabel(categoryTreatment)}`,
											short: treatmentLabel(categoryTreatment),
										},
									]
								: []),
							...TREATMENTS,
						]}
						onChange={value => {
							const treatment = value === CATEGORY_DEFAULT ? "" : value
							onTreatmentChange(treatment)
						}}
					/>
					{treatmentSuggestions}
				</div>
				<AnimatePresence initial={false}>
					{monthlyBudgetEligible ? (
						<motion.div
							key="monthly-budget"
							className="grid min-w-0 gap-4"
							{...COLLAPSE_MOTION}
						>
							<SelectField
								id="monthly_budget_id"
								label="Monthly budget"
								hint={monthlyBudgetValue === CATEGORY_DEFAULT ? setBy : undefined}
								autopopulated={monthlyBudgetAutopopulated}
								disabled={!monthlyBudgetEligible}
								value={monthlyBudgets === undefined ? "" : monthlyBudgetValue}
								placeholder={
									monthlyBudgets === undefined ? "Monthly budget" : "Unbudgeted"
								}
								items={[
									{ value: UNBUDGETED, label: "Unbudgeted" },
									...(categoryMonthlyBudgetId !== undefined
										? [
												{
													value: CATEGORY_DEFAULT,
													label: `Category default · ${categoryMonthlyBudget?.name ?? (categoryBudgetId ? "Default monthly budget" : "Unbudgeted")}`,
													short:
														categoryMonthlyBudget?.name ??
														(categoryBudgetId
															? "Default monthly budget"
															: "Unbudgeted"),
												},
											]
										: []),
									...selectableMonthlyBudgets(
										monthlyBudgets ?? [],
										monthlyBudgetId,
									).map(monthlyBudget => ({
										value: monthlyBudget.id,
										label: monthlyBudget.name,
										disabled: monthlyBudget.archived,
									})),
								]}
								onChange={value => {
									if (!value) return

									onMonthlyBudgetChange(
										value === CATEGORY_DEFAULT
											? (categoryBudgetId ?? "")
											: value === UNBUDGETED
												? ""
												: value,
										value === CATEGORY_DEFAULT ? "category" : "manual",
									)
								}}
							/>
							{monthlyBudgetSuggestions}
						</motion.div>
					) : null}
				</AnimatePresence>
			</div>
		</section>
	)
}
