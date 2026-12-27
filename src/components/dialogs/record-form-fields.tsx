import { createFormHook, createFormHookContexts, useStore } from "@tanstack/react-form"
import { AnimatePresence, motion } from "framer-motion"
import { AllocationMismatch } from "@/components/allocate-bar"
import {
	AllocationEditCard,
	BankMark,
	NativeAmount,
	NettedBadge,
} from "@/components/dialogs/item-preview"
import AmountField from "@/components/form/amount-field"
import CategoryField from "@/components/form/category-field"
import DatetimeField from "@/components/form/datetime-field"
import LocationField from "@/components/form/location-field"
import MoneyField from "@/components/form/money-field"
import PeopleField from "@/components/form/people-field"
import RecordAnalyticsFields from "@/components/form/record-analytics-fields"
import TextField from "@/components/form/text-field"
import TextareaField from "@/components/form/textarea-field"
import { formatRowTime } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { FieldGroup } from "@/components/ui/field"
import type { useApiFormErrors } from "@/hooks/use-api-form-errors"
import type { ForeignCurrency, Money } from "@/lib/currencies"
import { FIELD_NOTE_COLLAPSE_MOTION, SPRING, TRANSITION } from "@/lib/motion"
import { formatCurrency, round2 } from "@/lib/utils"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { isOverAllocated } from "@/logic/statement-enrichment"
import type {
	CategoryWithChildren,
	MonthlyBudgetChoice,
	RuleField,
	Statement,
	TreatmentChoice,
} from "@/types"

type RecordFormValues = {
	title: string
	people: string[]
	location: string
	to_location: string
	split_location: boolean
	datetime: string
	amount: number
	category_id: string
	treatment: TreatmentChoice
	monthly_budget: MonthlyBudgetChoice
	description: string
	statements: { id: string; amount: number }[]
}

type Completions = {
	people: string[]
	locations: React.ComponentProps<typeof LocationField>["places"]
	locationTree?: React.ComponentProps<typeof LocationField>["tree"]
}

type Autofill = {
	note: (field: RuleField) => string | undefined
	touch: (field: RuleField) => void
	suggestions: (field: RuleField) => React.ReactNode
	datetime?: (value: string) => { date?: string; time?: string }
	datetimeSuggestions?: React.ReactNode
	amount?: string
}

type Api = Pick<
	ReturnType<typeof useApiFormErrors>,
	"getApiFieldErrors" | "mergeErrors" | "clearApiError"
>

// The editor's form carries a revision the creator's does not, so one `withForm` over both would not
// type: each block takes the fields both forms have, mapped one to one.
export const RECORD_FIELDS = {
	title: "title",
	people: "people",
	location: "location",
	to_location: "to_location",
	split_location: "split_location",
	datetime: "datetime",
	amount: "amount",
	category_id: "category_id",
	treatment: "treatment",
	monthly_budget: "monthly_budget",
	description: "description",
	statements: "statements",
} as const

const { fieldContext, formContext } = createFormHookContexts()

export const { useAppForm, withFieldGroup } = createFormHook({
	fieldContext,
	formContext,
	fieldComponents: {},
	formComponents: {},
})

export const RecordFields = withFieldGroup<
	RecordFormValues,
	unknown,
	{
		categories: CategoryWithChildren[]
		completions: Completions
		titleSuggestions: string[]
		locationSuggestions: string[]
		api: Api
		accountField?: React.ReactNode
		manual?: boolean
		spending?: {
			account_id: string
			foreign?: Omit<Money, "amount">
			convert: (native: number, currency: ForeignCurrency) => number | undefined
			onChange: (money: Money) => void
		}
		autofill?: Autofill
	}
>({
	render: ({
		group,
		categories,
		completions,
		titleSuggestions,
		locationSuggestions,
		api,
		accountField,
		manual,
		spending,
		autofill,
	}) => {
		const place = useStore(group.store, state => ({
			location: state.values.location,
			to_location: state.values.to_location,
			split_location: state.values.split_location,
		}))
		const mismatch = useStore(group.store, state => ({
			amount: round2(state.values.amount),
			allocated: round2(state.values.statements.reduce((acc, el) => acc + el.amount, 0)),
		}))
		const isIncompleteAmount = !manual && mismatch.allocated !== mismatch.amount
		const grouped = (field: RuleField, input: React.ReactNode) =>
			autofill ? (
				<div className="grid grid-cols-1 gap-2">
					{input}
					{autofill.suggestions(field)}
				</div>
			) : (
				input
			)

		return (
			<FieldGroup>
				{grouped(
					"title",
					<group.Field name="title">
						{field => (
							<TextField
								id={field.name}
								label="Title"
								placeholder="What was this for?"
								autopopulated={autofill?.note("title")}
								value={field.state.value}
								suggestions={titleSuggestions}
								errors={api.mergeErrors(field.state.meta.errors, field.name)}
								onChange={value => {
									autofill?.touch("title")
									field.handleChange(value)
									api.clearApiError(field.name)
								}}
							/>
						)}
					</group.Field>,
				)}
				{grouped(
					"people",
					<group.Field name="people">
						{field => (
							<PeopleField
								id={field.name}
								label="People"
								placeholder="Add People"
								autopopulated={autofill?.note("people")}
								value={field.state.value}
								suggestions={completions.people}
								errors={api.mergeErrors(field.state.meta.errors, field.name)}
								onChange={value => {
									field.handleChange(value)
									autofill?.touch("people")
									api.clearApiError(field.name)
								}}
							/>
						)}
					</group.Field>,
				)}
				{grouped(
					"location",
					<LocationField
						id="location"
						label="Location"
						placeholder="e.g. Shop, Area, City"
						value={place}
						places={completions.locations}
						tree={completions.locationTree}
						suggestions={locationSuggestions}
						autopopulated={autofill?.note("location")}
						errors={{
							location: api.getApiFieldErrors("location"),
							to_location: api.getApiFieldErrors("to_location"),
						}}
						onChange={next => {
							autofill?.touch("location")
							group.setFieldValue("location", next.location)
							group.setFieldValue("to_location", next.to_location)
							group.setFieldValue("split_location", next.split_location)
							api.clearApiError("location")
							api.clearApiError("to_location")
						}}
					/>,
				)}
				<div className="grid gap-2">
					<group.Field name="datetime">
						{field => (
							<DatetimeField
								id={field.name}
								autopopulated={
									field.state.value
										? autofill?.datetime?.(field.state.value)
										: undefined
								}
								value={field.state.value}
								errors={api.mergeErrors(field.state.meta.errors, field.name)}
								onChange={value => {
									field.handleChange(value)
									api.clearApiError(field.name)
								}}
							/>
						)}
					</group.Field>
					{autofill?.datetimeSuggestions}
				</div>
				<div className={accountField ? "grid gap-3" : "contents"}>
					<group.Field name="amount">
						{field => (
							<MoneyField
								key={spending?.account_id}
								id={field.name}
								incomplete={isIncompleteAmount}
								label="Amount"
								placeholder="0.00"
								autopopulated={
									field.state.meta.isDirty ? undefined : autofill?.amount
								}
								value={{ ...spending?.foreign, amount: field.state.value }}
								currencySelect={!!spending}
								errors={api.mergeErrors(field.state.meta.errors, field.name)}
								nativeErrors={api.getApiFieldErrors("native_amount")}
								convert={spending?.convert}
								onChange={value => {
									field.handleChange(value.amount)
									spending?.onChange(value)
									api.clearApiError(field.name)
									api.clearApiError("native_amount")
								}}
							/>
						)}
					</group.Field>
					{accountField}
				</div>
				<AnimatePresence initial={false}>
					{isIncompleteAmount && (
						<motion.div className="overflow-hidden" {...FIELD_NOTE_COLLAPSE_MOTION}>
							<AllocationMismatch
								allocated={mismatch.allocated}
								onUseAllocated={() => {
									group.setFieldValue("amount", mismatch.allocated)
									api.clearApiError("amount")
								}}
							/>
						</motion.div>
					)}
				</AnimatePresence>
				{grouped(
					"category_id",
					<group.Field name="category_id">
						{field => (
							<CategoryField
								id={field.name}
								label="Category"
								autopopulated={autofill?.note("category_id")}
								value={field.state.value}
								categories={categories}
								errors={api.mergeErrors(field.state.meta.errors, field.name)}
								onChange={value => {
									autofill?.touch("category_id")
									field.handleChange(value?.id ?? "")
									api.clearApiError(field.name)
								}}
							/>
						)}
					</group.Field>,
				)}
				<group.Field name="description">
					{field => (
						<TextareaField
							id={field.name}
							label="Description"
							placeholder="Optional notes"
							value={field.state.value}
							errors={api.mergeErrors(field.state.meta.errors, field.name)}
							onChange={value => {
								field.handleChange(value)
								api.clearApiError(field.name)
							}}
						/>
					)}
				</group.Field>
			</FieldGroup>
		)
	},
})

export const RecordAnalytics = withFieldGroup<
	RecordFormValues,
	unknown,
	{
		categories: CategoryWithChildren[]
		monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>>
		autofill?: Autofill
	}
>({
	render: ({ group, categories, monthlyBudgets, autofill }) => {
		const analytics = useStore(group.store, state => ({
			treatment: state.values.treatment,
			categoryId: state.values.category_id,
			amount: state.values.amount,
			monthlyBudget: state.values.monthly_budget,
		}))
		const category = categories
			.flatMap(category => [category, ...category.children])
			.find(category => category.id === analytics.categoryId)

		return (
			<div>
				<RecordAnalyticsFields
					treatment={analytics.treatment}
					categoryTreatment={category?.analytics_treatment}
					categoryName={category?.name}
					amount={analytics.amount}
					monthlyBudget={analytics.monthlyBudget}
					categoryMonthlyBudgetId={category?.default_monthly_budget_id}
					monthlyBudgets={monthlyBudgets}
					treatmentSuggestions={autofill?.suggestions("analytics_treatment")}
					monthlyBudgetSuggestions={autofill?.suggestions("monthly_budget_id")}
					treatmentAutopopulated={autofill?.note("analytics_treatment")}
					monthlyBudgetAutopopulated={autofill?.note("monthly_budget_id")}
					onTreatmentChange={choice => {
						autofill?.touch("analytics_treatment")
						group.setFieldValue("treatment", choice)
					}}
					onMonthlyBudgetChange={choice => {
						autofill?.touch("monthly_budget_id")
						group.setFieldValue("monthly_budget", choice)
					}}
				/>
			</div>
		)
	},
})

type AllocationRow = {
	statement: Statement
	allocable: number
	onRemove?: () => void
}

export const RecordAllocations = withFieldGroup<
	RecordFormValues,
	unknown,
	{ rows: AllocationRow[]; api: Api }
>({
	render: ({ group, rows, api }) => (
		<div className="relative flex flex-col gap-2">
			<AnimatePresence initial={false} mode="popLayout">
				{rows.map(({ statement, allocable, onRemove }, index) => (
					<motion.div
						key={statement.id}
						layout="position"
						initial={{ opacity: 0, y: 6 }}
						animate={{ opacity: 1, y: 0, transition: TRANSITION.base }}
						exit={{ opacity: 0, scale: 0.98, transition: TRANSITION.fast }}
						transition={{ layout: SPRING.snappy }}
					>
						<group.Field name={`statements[${index}].amount` as const}>
							{field => {
								const errors = api.mergeErrors(field.state.meta.errors, field.name)
								const left = round2(allocable - field.state.value)
								const isOver = isOverAllocated(statement.amount, left)

								return (
									<AllocationEditCard
										title={statement.description || "No description"}
										badge={
											<>
												{statement.is_pending ? (
													<Badge variant="warning" className="shrink-0">
														Pending
													</Badge>
												) : null}
												<NettedBadge
													statement={statement}
													allocated={field.state.value}
												/>
											</>
										}
										media={<BankMark bank={statement.account.bank} />}
										details={
											<>
												{statement.account.name} ·{" "}
												<span className="whitespace-nowrap">
													{formatRowTime(statement.datetime, false)}
												</span>
												<NativeAmount statement={statement} />
											</>
										}
										invalid={!!errors.length}
										removeLabel={
											onRemove &&
											`Remove ${statement.description || "No description"}`
										}
										onRemove={onRemove}
									>
										<AmountField
											id={field.name}
											ariaLabel="Amount"
											placeholder="0.00"
											value={field.state.value}
											errors={errors}
											suffix={`of ${formatCurrency(allocable)}`}
											hint={
												isOver && !errors.length ? (
													<span
														role="status"
														className="font-medium text-amber-700 dark:text-amber-400"
													>
														{formatCurrency(Math.abs(left))} over
													</span>
												) : null
											}
											onChange={value => {
												field.handleChange(value)
												api.clearApiError(field.name)
											}}
										/>
									</AllocationEditCard>
								)
							}}
						</group.Field>
					</motion.div>
				))}
			</AnimatePresence>
		</div>
	),
})
