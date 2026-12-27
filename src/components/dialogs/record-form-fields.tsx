import { createFormHook, createFormHookContexts, useStore } from "@tanstack/react-form"
import { AnimatePresence, motion } from "framer-motion"
import { Fragment, useEffect } from "react"
import { AllocationMismatch } from "@/components/allocate-bar"
import {
	AllocationEditCard,
	BankMark,
	NativeAmount,
	NettedBadge,
	PreviewAmount,
} from "@/components/dialogs/item-preview"
import AmountField from "@/components/form/amount-field"
import CategoryField from "@/components/form/category-field"
import DatetimeField from "@/components/form/datetime-field"
import ForeignAmountField from "@/components/form/foreign-amount-field"
import LocationField from "@/components/form/location-field"
import PeopleField from "@/components/form/people-field"
import RecordAnalyticsFields from "@/components/form/record-analytics-fields"
import TextField from "@/components/form/text-field"
import TextareaField from "@/components/form/textarea-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import type { useApiFormErrors } from "@/hooks/use-api-form-errors"
import {
	baseCurrency,
	CURRENCIES,
	type ForeignCurrency,
	formatMoney,
	isForeignCurrency,
	type Money,
	sgdAtRate,
} from "@/lib/currencies"
import { FIELD_NOTE_COLLAPSE_MOTION, SPRING, TRANSITION } from "@/lib/motion"
import { cn, round2 } from "@/lib/utils"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import {
	allocationIn,
	baseShare,
	positiveMoney,
	subtractMoney,
	sumMoney,
} from "@/logic/record-currency"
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
	currency?: ForeignCurrency
	/** 0 in the base currency. */
	native_amount: number
	category_id: string
	treatment: TreatmentChoice
	monthly_budget: MonthlyBudgetChoice
	description: string
	statements: { id: string; amount: number; native_amount?: number }[]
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
	currency: "currency",
	native_amount: "native_amount",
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
			convert: (native: number, currency: ForeignCurrency) => number | undefined
			/** Says why the base value was filled in, while the user has not entered their own. */
			autopopulated?: string
			hint?: React.ReactNode
		}
		rows: AllocationRow[]
		/** Told whether the Amount was the Allocations' total, so it can stay so. */
		onCurrencyChange: (tallied: boolean, currency?: ForeignCurrency) => void
		/** Keeps Amount at the Allocations' total. */
		follows?: boolean
		/** Told whether the base value was typed, rather than worked out. */
		onAmountChange?: (base: boolean) => void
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
		rows,
		onCurrencyChange,
		follows,
		onAmountChange,
		autofill,
	}) => {
		const place = useStore(group.store, state => ({
			location: state.values.location,
			to_location: state.values.to_location,
			split_location: state.values.split_location,
		}))
		const values = useStore(group.store, state => state.values)
		const { amount, currency, native_amount, statements } = values
		const missing = missingAmounts(statements, currency).length > 0
		const allocated = {
			...sumMoney(statements, currency),
			...(missing && { native_amount: 0 }),
		}
		const differs =
			allocated.amount !== round2(amount) ||
			(!!currency && allocated.native_amount !== native_amount)
		const isIncompleteAmount = !manual && !follows && !missing && differs
		const takeAllocated = () => {
			group.setFieldValue("amount", allocated.amount, { dontUpdateMeta: follows })
			group.setFieldValue("native_amount", allocated.native_amount ?? 0)
			api.clearApiError("amount")
			api.clearApiError("native_amount")
		}
		useEffect(() => {
			if (follows && differs) takeAllocated()
		})
		const changeCurrency = (next?: ForeignCurrency) => {
			const items = statements.map((item, i) => {
				const row = rows[i]
				return row
					? {
							id: item.id,
							...allocationIn(next, row.statement, row.left, round2(item.amount)),
						}
					: item
			})
			const total = sumMoney(items, next)
			const tallied = !!items.length && total.amount === round2(amount)
			group.setFieldValue("statements", items)
			group.setFieldValue("currency", next)
			group.setFieldValue("native_amount", tallied ? (total.native_amount ?? 0) : 0)
			onCurrencyChange(tallied, next)
		}
		const currencySelect = (
			<RecordCurrency
				currency={currency}
				own={rows.flatMap(({ statement }) => statement.currency ?? [])}
				onChange={changeCurrency}
			/>
		)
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
						{field =>
							currency ? (
								<ForeignAmountField
									id={field.name}
									nativeId="native_amount"
									label="Amount"
									placeholder="0"
									prefix={currencySelect}
									usualSign={allocated.amount < 0 ? -1 : 1}
									incomplete={isIncompleteAmount}
									autopopulated={
										spending?.autopopulated ??
										(field.state.meta.isDirty ? undefined : autofill?.amount)
									}
									currency={currency}
									amount={field.state.value}
									native={isUnknown(values, follows) ? undefined : native_amount}
									hint={spending?.hint}
									errors={api.mergeErrors(field.state.meta.errors, field.name)}
									nativeErrors={api.getApiFieldErrors("native_amount")}
									onNativeChange={(native = 0) => {
										const value =
											spending?.convert(native, currency) ??
											sgdAtRate(native, allocated) ??
											Math.abs(field.state.value) * (native < 0 ? -1 : 1)
										field.handleChange(value)
										group.setFieldValue("native_amount", native)
										onAmountChange?.(false)
										api.clearApiError(field.name)
										api.clearApiError("native_amount")
									}}
									onAmountChange={
										statements.length
											? undefined
											: value => {
													field.handleChange(value)
													onAmountChange?.(true)
													api.clearApiError(field.name)
												}
									}
								/>
							) : (
								<AmountField
									id={field.name}
									label="Amount"
									placeholder="0.00"
									prefix={currencySelect}
									usualSign={allocated.amount < 0 ? -1 : 1}
									incomplete={isIncompleteAmount}
									autopopulated={
										field.state.meta.isDirty ? undefined : autofill?.amount
									}
									value={field.state.value}
									errors={api.mergeErrors(field.state.meta.errors, field.name)}
									onChange={value => {
										field.handleChange(value)
										onAmountChange?.(true)
										api.clearApiError(field.name)
									}}
								/>
							)
						}
					</group.Field>
					{accountField}
				</div>
				<AnimatePresence initial={false}>
					{isIncompleteAmount && (
						<motion.div className="overflow-hidden" {...FIELD_NOTE_COLLAPSE_MOTION}>
							<AllocationMismatch
								allocated={
									allocated.native_amount === native_amount
										? { amount: allocated.amount }
										: allocated
								}
								onUseAllocated={takeAllocated}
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
	/** What it has left to allocate, this Record's own share included. */
	left: Money
	onRemove?: () => void
}

const nativeId = (index: number) => `statements[${index}].native_amount` as const

type FormStatements = RecordFormValues["statements"]

/** The Allocations whose amount in the Record's currency only the user knows. */
export const missingAmounts = (statements: FormStatements, currency?: ForeignCurrency) =>
	currency
		? statements.flatMap(({ amount, native_amount }, i) =>
				amount && !native_amount ? [i] : [],
			)
		: []

/** Focuses the first amount left to enter; answers whether there was one. */
export function focusMissing(statements: FormStatements, currency?: ForeignCurrency) {
	const [first] = missingAmounts(statements, currency)
	if (first === undefined) return false
	document.getElementById(nativeId(first))?.focus()
	return true
}

/** Whether a Record in another currency has a base value but no amount in its own yet. */
const isUnknown = (
	{ amount, currency, native_amount, statements }: RecordFormValues,
	follows?: boolean,
) =>
	!!currency &&
	(follows ? missingAmounts(statements, currency).length > 0 : !native_amount && !!round2(amount))

/** The Record's total as the form stands. */
export const RecordTotal = withFieldGroup<RecordFormValues, unknown, { follows: boolean }>({
	render: ({ group, follows }) => {
		const values = useStore(group.store, state => state.values)
		const { amount, currency, native_amount } = values
		return (
			<PreviewAmount
				money={{ amount, ...(currency && { currency, native_amount }) }}
				unknown={isUnknown(values, follows)}
			/>
		)
	},
})

/** The currency the whole Record is in, at the start of its Amount. */
function RecordCurrency({
	currency,
	own,
	onChange,
}: {
	currency?: ForeignCurrency
	/** The currencies its Statements are in, listed first. */
	own: ForeignCurrency[]
	onChange: (currency?: ForeignCurrency) => void
}) {
	const base = baseCurrency()
	const groups = [
		CURRENCIES.filter(({ code }) => code === base),
		CURRENCIES.filter(({ code }) => own.some(own => own === code)),
		CURRENCIES.filter(({ code }) => code !== base && !own.some(own => own === code)),
	].filter(group => group.length)

	return (
		<Select
			value={currency ?? base}
			onValueChange={code => {
				const next = isForeignCurrency(code) ? code : undefined
				if (next !== currency) onChange(next)
			}}
		>
			<SelectTrigger
				aria-label="Record currency"
				className={cn(
					"h-auto! shrink-0 gap-1 self-stretch rounded-r-none border-0 border-r py-0 font-medium [&_svg]:size-3!",
					currency ? "bg-foreground/5" : "bg-transparent text-muted-foreground",
				)}
			>
				<SelectValue>{currency ?? base}</SelectValue>
			</SelectTrigger>
			<SelectContent align="start">
				{groups.map((group, i) => (
					<Fragment key={group[0]?.code}>
						{i ? <SelectSeparator /> : null}
						<SelectGroup>
							{group.map(({ code, name }) => (
								<SelectItem key={code} value={code}>
									{code} · {name}
								</SelectItem>
							))}
						</SelectGroup>
					</Fragment>
				))}
			</SelectContent>
		</Select>
	)
}

/** On a narrow screen, the way down to a Record's Allocations. */
export const AllocationsJump = withFieldGroup<RecordFormValues, unknown, { onShow: () => void }>({
	render: ({ group, onShow }) => {
		const { currency, statements } = useStore(group.store, state => state.values)
		const missing = missingAmounts(statements, currency).length
		return (
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="w-fit max-sm:h-8 lg:hidden"
				onClick={() => {
					if (!focusMissing(statements, currency)) onShow()
				}}
			>
				<IconifyIcon icon="lucide:arrow-down" data-icon="inline-start" />
				Allocations <span aria-hidden="true">·</span>{" "}
				<span className={cn("tabular-nums", missing && "text-warning")}>
					{missing
						? `${missing} ${missing === 1 ? "needs" : "need"} ${currency}`
						: statements.length}
				</span>
			</Button>
		)
	},
})

export const RecordAllocations = withFieldGroup<
	RecordFormValues,
	unknown,
	{ rows: AllocationRow[]; api: Api }
>({
	render: ({ group, rows, api }) => {
		const { currency, statements } = useStore(group.store, state => state.values)
		return (
			<div className="relative flex flex-col gap-2">
				<AnimatePresence initial={false} mode="popLayout">
					{rows.map(({ statement, left, onRemove }, index) => (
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
									const errors = api.mergeErrors(
										field.state.meta.errors,
										field.name,
									)
									const nativeName = nativeId(index)
									const nativeErrors = api.getApiFieldErrors(nativeName)
									const shared = !!currency && statement.currency === currency
									const native = statements[index]?.native_amount || undefined
									const over = subtractMoney(left, {
										amount: field.state.value,
										...(shared && { currency, native_amount: native }),
									})
									const hint = isOverAllocated(statement.amount, over.amount) &&
										!errors.length &&
										!nativeErrors.length && (
											<span
												role="status"
												className="font-medium text-amber-700 dark:text-amber-400"
											>
												{formatMoney(positiveMoney(over))} over
											</span>
										)
									const usualSign = (left.amount || statement.amount) < 0 ? -1 : 1
									const partial = shared
										? native !== left.native_amount
										: field.state.value !== left.amount
									const suffix = partial
										? `of ${formatMoney(shared ? left : { amount: left.amount })}`
										: undefined
									const enterNative = (native?: number) => {
										group.setFieldValue(nativeName, native)
										api.clearApiError(nativeName)
									}
									const enterBase = (value: number) => {
										field.handleChange(value)
										api.clearApiError(field.name)
									}

									return (
										<AllocationEditCard
											title={statement.description || "No description"}
											badge={
												<>
													{statement.is_pending ? (
														<Badge
															variant="warning"
															className="shrink-0"
														>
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
													{shared ? null : (
														<NativeAmount statement={statement} />
													)}
												</>
											}
											invalid={!!errors.length || !!nativeErrors.length}
											removeLabel={
												onRemove &&
												`Remove ${statement.description || "No description"}`
											}
											onRemove={onRemove}
										>
											{currency ? (
												<ForeignAmountField
													id={field.name}
													nativeId={nativeName}
													ariaLabel="Amount"
													placeholder={`Enter ${currency} amount`}
													usualSign={usualSign}
													incomplete={!native}
													currency={currency}
													amount={field.state.value}
													native={native}
													errors={errors}
													nativeErrors={nativeErrors}
													suffix={suffix}
													hint={hint}
													onNativeChange={typed => {
														enterNative(typed)
														if (typed)
															enterBase(
																shared
																	? baseShare(
																			typed,
																			statement,
																			left,
																		)
																	: Math.abs(field.state.value) *
																			Math.sign(typed),
															)
													}}
													onAmountChange={shared ? undefined : enterBase}
												/>
											) : (
												<AmountField
													id={field.name}
													ariaLabel="Amount"
													placeholder="0.00"
													usualSign={usualSign}
													value={field.state.value}
													errors={errors}
													suffix={suffix}
													hint={hint}
													onChange={enterBase}
												/>
											)}
										</AllocationEditCard>
									)
								}}
							</group.Field>
						</motion.div>
					))}
				</AnimatePresence>
			</div>
		)
	},
})
