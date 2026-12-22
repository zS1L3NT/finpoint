import { createFormHook, createFormHookContexts, useStore } from "@tanstack/react-form"
import { AnimatePresence, motion } from "framer-motion"
import { createContext, useContext } from "react"
import { AllocationMismatch } from "@/components/allocate-bar"
import { AllocationEditCard, BankMark } from "@/components/dialogs/item-preview"
import AmountField from "@/components/form/amount-field"
import CategoryField from "@/components/form/category-field"
import DatetimeField from "@/components/form/datetime-field"
import LocationField from "@/components/form/location-field"
import PeopleField from "@/components/form/people-field"
import RecordAnalyticsFields from "@/components/form/record-analytics-fields"
import TextField from "@/components/form/text-field"
import TextareaField from "@/components/form/textarea-field"
import { formatRowTime } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { FieldGroup } from "@/components/ui/field"
import type { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { FIELD_NOTE_COLLAPSE_MOTION, SPRING, TRANSITION } from "@/lib/motion"
import { formatCurrency, round2 } from "@/lib/utils"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import type { RecordSuggestion } from "@/logic/suggestion-engine"
import type {
	CategoryWithChildren,
	MonthlyBudgetChoice,
	RuleField,
	Statement,
	TreatmentChoice,
} from "@/types"

export type RecordFormValues = {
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

export type Learned = { chips: RecordSuggestion[]; title: string[] }

// The creator's learned suggestions reach the fields that show them through context, so a
// keystroke re-renders those fields alone, not the dialog that owns the form. Location has its own
// context because its list rarely changes while the Title does.
export const LearnedContext = createContext<Learned>({ chips: [], title: [] })
export const LearnedLocationContext = createContext<string[]>([])

function LearnedTitleField({
	base,
	...props
}: Omit<React.ComponentProps<typeof TextField>, "suggestions"> & { base: string[] }) {
	const { title } = useContext(LearnedContext)

	return <TextField {...props} suggestions={[...title, ...base]} />
}

function LearnedLocationField({
	base,
	...props
}: Omit<React.ComponentProps<typeof LocationField>, "suggestions"> & { base: string[] }) {
	const ranked = useContext(LearnedLocationContext)

	return <LocationField {...props} suggestions={[...new Set([...ranked, ...base])]} />
}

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
		autofill,
	}) => {
		const location = useStore(group.store, state => state.values.location)
		const to_location = useStore(group.store, state => state.values.to_location)
		const split_location = useStore(group.store, state => state.values.split_location)
		const amount = useStore(group.store, state => round2(state.values.amount))
		const allocated = useStore(group.store, state =>
			round2(state.values.statements.reduce((acc, el) => acc + el.amount, 0)),
		)
		const isIncompleteAmount = !manual && allocated !== amount
		const grouped = (field: RuleField, input: React.ReactNode) =>
			autofill ? (
				<div className="grid gap-2">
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
							<LearnedTitleField
								id={field.name}
								label="Title"
								placeholder="What was this for?"
								autopopulated={autofill?.note("title")}
								value={field.state.value}
								base={titleSuggestions}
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
					<LearnedLocationField
						id="location"
						label="Location"
						placeholder="e.g. Shop, Area, City"
						value={{ location, to_location, split_location }}
						places={completions.locations}
						tree={completions.locationTree}
						base={locationSuggestions}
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
				<div className={accountField ? "grid gap-3" : "contents"}>
					<group.Field name="amount">
						{field => (
							<AmountField
								id={field.name}
								incomplete={isIncompleteAmount}
								label="Amount"
								placeholder="0.00"
								autopopulated={
									field.state.meta.isDirty ? undefined : autofill?.amount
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
					{accountField}
				</div>
				<AnimatePresence initial={false}>
					{isIncompleteAmount && (
						<motion.div className="overflow-hidden" {...FIELD_NOTE_COLLAPSE_MOTION}>
							<AllocationMismatch
								allocated={allocated}
								onUseAllocated={() => {
									group.setFieldValue("amount", allocated)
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
		const treatment = useStore(group.store, state => state.values.treatment)
		const categoryId = useStore(group.store, state => state.values.category_id)
		const amount = useStore(group.store, state => state.values.amount)
		const monthlyBudget = useStore(group.store, state => state.values.monthly_budget)
		const category = categories
			.flatMap(category => [category, ...category.children])
			.find(category => category.id === categoryId)

		return (
			<div>
				<RecordAnalyticsFields
					treatment={treatment}
					categoryTreatment={category?.analytics_treatment}
					categoryName={category?.name}
					amount={amount}
					monthlyBudget={monthlyBudget}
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

								return (
									<AllocationEditCard
										title={statement.description || "No description"}
										badge={
											statement.is_pending ? (
												<Badge variant="warning" className="shrink-0">
													Pending
												</Badge>
											) : null
										}
										media={<BankMark bank={statement.account.bank} />}
										details={
											<>
												{statement.account.name} ·{" "}
												<span className="whitespace-nowrap">
													{formatRowTime(statement.datetime, false)}
												</span>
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
