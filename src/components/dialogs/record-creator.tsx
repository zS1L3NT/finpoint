import { useStore } from "@tanstack/react-form"
import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { DateTime } from "luxon"
import { useContext, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { scrollToSection } from "@/components/dialogs/item-preview"
import { RecordExpectedPayments } from "@/components/dialogs/record-expected-payments"
import {
	AllocationsJump,
	type FormStore,
	focusMissing,
	type Learned,
	LearnedContext,
	LearnedLocationContext,
	RECORD_FIELDS,
	RecordAllocations,
	RecordAnalytics,
	RecordFields,
	type RecordFormValues,
	useAppForm,
} from "@/components/dialogs/record-form-fields"
import RuleSuggestions, { ruleValueLabel } from "@/components/form/rule-suggestions"
import SelectField from "@/components/form/select-field"
import SuggestionChips from "@/components/form/suggestion-chips"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useRetainedWhileClosing } from "@/hooks/use-retained-while-closing"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { type AnalyticsTreatment, canUseMonthlyBudget } from "@/lib/analytics"
import {
	baseCurrency,
	type ForeignCurrency,
	formatBalance,
	formatMoney,
	formatRate,
	heldMoney,
	type Money,
	moneyIn,
	signedAmount,
	spentAtRate,
	usualCurrency,
	withMoney,
} from "@/lib/currencies"
import { COLLAPSE_MOTION } from "@/lib/motion"
import { cn, formatDatetime, pluralize } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { pricePayments, retypedPayments, unexplained } from "@/logic/expected-entry"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { effectiveTreatment } from "@/logic/record-choices"
import { allocationIn, moneyLeft, sumMoney, usualRecordCurrency } from "@/logic/record-currency"
import { inferRecordDatetime } from "@/logic/record-defaults"
import { createMatchingRecords, createRecord, recordCompletions } from "@/logic/records"
import {
	type RuleRecommendation,
	statementRecommendations,
	winningRecommendations,
} from "@/logic/statement-rules"
import { createManualRecord } from "@/logic/statements"
import type { RecordSuggestion } from "@/logic/suggestion-engine"
import { prepareSuggestions, recordSuggestions, similarStatements } from "@/logic/suggestions"
import { ValidationError } from "@/logic/validate"
import type {
	CategoryWithChildren,
	ExpectedPayment,
	MonthlyBudgetChoice,
	RuleField,
	RuleValue,
	Statement,
	TreatmentChoice,
} from "@/types"

const EMPTY_AUTOFILL: Partial<Record<RuleField, string>> = {}
const EMPTY_LEARNED: Learned = { chips: [], title: [] }
const EMPTY_LOCATIONS: string[] = []

export default function RecordCreatorDialog({
	statements: statementsProp,
	categories,
	clear,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	statements: Statement[]
	categories: CategoryWithChildren[]
	clear?: () => void
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const created = useRef(false)
	const allocationsSection = useRef<HTMLDivElement>(null)
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, open => {
		onOpenChange(open)
		if (!open && created.current) {
			created.current = false
			clear?.()
		}
	})
	const statements = useRetainedWhileClosing(statementsProp, isOpen)

	const manualAccounts =
		useLiveQuery(
			async () =>
				isOpen && !statements.length
					? (await listAccounts()).filter(a => a.origin === "manual" && !a.closed_at)
					: [],
			[isOpen, statements.length],
		) ?? []
	const [accountId, setAccountId] = useState("")
	const [typedBase, setTypedBase] = useState(false)
	const [follows, setFollows] = useState(true)
	const selectedAccount = manualAccounts.find(account => account.id === accountId)
	const spent =
		(account: typeof selectedAccount) => (native: number, currency: ForeignCurrency) =>
			account && spentAtRate(native, heldMoney(account, currency))
	const completions = useLiveQuery(() => recordCompletions(), []) ?? {
		titles: [],
		locations: [],
		people: [],
		locationTree: undefined,
	}
	const monthlyBudgets = useLiveQuery(() => listMonthlyBudgets(), [])

	// Rules, learned chips and similar Statements read the whole workspace, so they wait for the
	// popup to finish entering: run during its fade, they block the frames it needs.
	const [entered, setEntered] = useState(false)
	const ready = isOpen && entered
	const recommendationKey = `${ready}:${statements.map(s => s.id).join(",")}`
	const recommendationQuery = useLiveQuery(
		async () => ({
			key: recommendationKey,
			items: ready ? await statementRecommendations(statements.map(s => s.id)) : undefined,
		}),
		[recommendationKey],
	)
	const recommendations =
		recommendationQuery?.key === recommendationKey ? recommendationQuery.items : undefined
	// Learning this workspace's suggestion weights takes a moment, so it happens in idle time while
	// the creator is closed; reopening after a create relearns from the new Record.
	useEffect(() => {
		if (isOpen) return
		const id = setTimeout(() => void prepareSuggestions(), 100)
		return () => clearTimeout(id)
	}, [isOpen])
	const statementKey = statements.map(s => s.id).join(",")
	const similar = useLiveQuery(
		() => (ready && statementKey ? similarStatements(statementKey.split(",")) : []),
		[ready, statementKey],
	)
	const [includeSimilar, setIncludeSimilar] = useState(false)
	const ruleSession = useRef("")
	const appliedAutofill = useRef(false)
	const touchedFields = useRef(new Set<RuleField>())
	const [autofilledBy, setAutofilledBy] =
		useState<Partial<Record<RuleField, string>>>(EMPTY_AUTOFILL)
	const [autofillSettled, setAutofillSettled] = useState(false)

	const [submitError, setSubmitError] = useState("")

	const api = useApiFormErrors()
	const { locked, run } = useSubmitLock(isOpen)

	const inferredDatetime = inferRecordDatetime(statements)
	const datetimeNote = (value: string) => ({
		date:
			value.slice(0, 10) !== inferredDatetime.value.slice(0, 10)
				? undefined
				: inferredDatetime.source === "description"
					? "Inferred from the Statement description."
					: "Copied from the Statement date.",
		time:
			value.slice(11) !== inferredDatetime.value.slice(11) || !inferredDatetime.hasTime
				? undefined
				: inferredDatetime.source === "description"
					? "From the description."
					: "From the Statement.",
	})
	const categoriesFlat = categories.flatMap(category => [category, ...category.children])

	const currency = usualRecordCurrency(statements)
	const allocations = statements.map(statement => ({
		id: statement.id,
		...allocationIn(currency, statement, moneyLeft(statement)),
	}))
	const total = sumMoney(allocations, currency)

	const form = useAppForm({
		defaultValues: {
			title: "",
			people: [] as string[],
			location: "",
			to_location: "",
			split_location: false,
			datetime: inferredDatetime.value,
			amount: total.amount,
			currency,
			native_amount: total.native_amount ?? 0,
			category_id: "",
			treatment: { kind: "category" } as TreatmentChoice,
			monthly_budget: { kind: "category" } as MonthlyBudgetChoice,
			description: "",
			statements: allocations,
			expected_payments: [] as ExpectedPayment[],
		},
		onSubmit: ({ value }) => {
			const similarIds = includeSimilar ? (similar ?? []).map(s => s.id) : []

			return run(async () => {
				setSubmitError("")
				try {
					await saveRecord(
						{
							...value,
							expected_payments: pricePayments(value, follows && !!statements.length),
						},
						similarIds,
						statements.length ? "" : accountId,
					)
					created.current = true
					setIsOpen(false)
					return true
				} catch (cause) {
					if (cause instanceof ValidationError) {
						api.setApiErrors(cause.errors)
						focusMissing(value)
						setSubmitError("Correct the highlighted fields, then save again.")
					} else {
						setSubmitError(
							"Unable to create this Record. Refresh the page and try again.",
						)
						toast.error("Unable to create this Record.")
					}
					return false
				}
			})
		},
		onSubmitInvalid: () => setSubmitError("Correct the highlighted fields, then save again."),
	})

	const rows = statements.map(statement => ({ statement, left: moneyLeft(statement) }))

	const enterAmount = (base: boolean) => {
		setFollows(false)
		if (base) setTypedBase(true)
	}
	const enterMoney = (money: Money, payments = form.getFieldValue("expected_payments")) => {
		form.setFieldValue("expected_payments", retypedPayments(money.currency, payments))
		form.setFieldValue("amount", money.amount)
		form.setFieldValue("currency", money.currency)
		form.setFieldValue("native_amount", money.native_amount ?? 0)
		setTypedBase(false)
		api.clearApiError("amount")
		api.clearApiError("native_amount")
	}
	const applyRecommendation = (item: RecordSuggestion | RuleRecommendation) => {
		if (item.field === "people")
			form.setFieldValue(
				"people",
				Array.isArray(item.value)
					? item.value
					: [...form.getFieldValue("people"), item.value],
			)
		else if (item.field === "location") {
			form.setFieldValue("location", item.value.from)
			form.setFieldValue("to_location", item.value.to ?? "")
			form.setFieldValue("split_location", item.value.to !== null)
			api.clearApiError("to_location")
		} else if (item.field === "analytics_treatment")
			form.setFieldValue(
				"treatment",
				item.value
					? { kind: "explicit", value: item.value as AnalyticsTreatment }
					: { kind: "category" },
			)
		else if (item.field === "monthly_budget_id")
			form.setFieldValue(
				"monthly_budget",
				item.value && item.value !== "unbudgeted"
					? { kind: "explicit", id: item.value }
					: { kind: "unbudgeted" },
			)
		else form.setFieldValue(item.field, item.value ?? "")
		api.clearApiError(item.field)
	}
	const resetSession = (session: string) => {
		ruleSession.current = session
		appliedAutofill.current = false
		touchedFields.current.clear()
		setAutofilledBy(EMPTY_AUTOFILL)
		setAutofillSettled(false)
		setIncludeSimilar(false)
		setAccountId("")
		setTypedBase(false)
		setFollows(!!statements.length)
		form.reset()
	}
	useEffect(() => {
		if (!isOpen) {
			ruleSession.current = ""
			return
		}
		const session = statementKey || "empty"
		if (ruleSession.current !== session) resetSession(session)
		if (recommendations === undefined || appliedAutofill.current) return
		appliedAutofill.current = true
		const applied: Partial<Record<RuleField, string>> = {}
		const winners = winningRecommendations(recommendations)
		for (const field of [
			"category_id",
			"analytics_treatment",
			"monthly_budget_id",
			"title",
			"people",
			"location",
		] as const) {
			const recommendation = winners.get(field)
			if (!recommendation || touchedFields.current.has(field)) continue
			if (field === "monthly_budget_id") {
				const category = categoriesFlat.find(
					c => c.id === form.getFieldValue("category_id"),
				)
				if (
					!canUseMonthlyBudget(
						effectiveTreatment(
							form.getFieldValue("treatment"),
							category?.analytics_treatment,
						),
						signedAmount(form.state.values),
					)
				)
					continue
			}
			applyRecommendation(recommendation)
			applied[field] = recommendation.rule_name
		}
		setAutofilledBy(Object.keys(applied).length ? applied : EMPTY_AUTOFILL)
		setAutofillSettled(true)
	}, [
		isOpen,
		statementKey,
		recommendations,
		form,
		categoriesFlat,
		applyRecommendation,
		resetSession,
	])
	const chooseAccount = (id: string) => {
		const account = manualAccounts.find(account => account.id === id)
		setAccountId(id)
		enterMoney(
			moneyIn(
				form.getFieldValue("native_amount") || form.getFieldValue("amount"),
				usualCurrency(account),
				spent(account),
			),
		)
		if (id && !form.getFieldValue("datetime")) {
			form.setFieldValue("datetime", DateTime.now().toFormat("yyyy-MM-dd'T'HH:mm"))
			api.clearApiError("datetime")
		}
		api.clearApiError("account_id")
	}
	const touch = (field: RuleField) => {
		touchedFields.current.add(field)
		setAutofilledBy(current => {
			if (!(field in current)) return current

			const next = { ...current }
			delete next[field]
			return Object.keys(next).length ? next : EMPTY_AUTOFILL
		})
	}
	const autofillNote = (field: RuleField) =>
		autofilledBy[field]
			? `Autofilled by the “${autofilledBy[field]}” Statement Rule.`
			: undefined
	const autofill = {
		note: autofillNote,
		touch,
		suggestions: (field: RuleField) =>
			ready ? (
				<FieldSuggestions
					store={form.store}
					field={field}
					categories={categories}
					monthlyBudgets={monthlyBudgets}
					onApply={item => {
						touch(field)
						applyRecommendation(item)
					}}
				/>
			) : null,
		datetime: statements.length ? datetimeNote : undefined,
		datetimeSuggestions: (
			<DatetimeSuggestions
				store={form.store}
				inferred={inferredDatetime}
				onApply={value => {
					form.setFieldValue("datetime", value)
					api.clearApiError("datetime")
				}}
			/>
		),
		amount: statements.length
			? "Autopopulated from the available Statement amounts."
			: undefined,
	}

	const expectedPayments = (
		<RecordExpectedPayments
			form={form}
			fields={RECORD_FIELDS}
			suggestions={completions.people}
			api={api}
			manual={!statements.length && !!accountId}
			follows={follows && !!statements.length}
		/>
	)

	return (
		<Dialog
			open={open}
			onOpenChangeComplete={open => {
				setEntered(open)
				onOpenChangeComplete(open)
			}}
			onOpenChange={isOpen => {
				setIsOpen(isOpen)
				if (isOpen) {
					resetSession(statementKey || "empty")
					api.resetApiErrors()
					setSubmitError("")
				}
			}}
		>
			{trigger && <DialogTrigger render={trigger} />}
			{monthlyBudgets === undefined ? null : (
				<DialogContent className={statements.length ? "md:max-w-4xl" : "md:max-w-lg"}>
					{/* biome-ignore lint/plugin: a header bleeding out of the dialog's px-4 so its border spans the dialog, not a field gap */}
					<DialogHeader className="-mx-4 border-b px-4 pr-12 pb-4">
						<DialogTitle>Create Record</DialogTitle>
						{statements.length ? (
							<AllocationsJump
								form={form}
								fields={RECORD_FIELDS}
								onShow={() => scrollToSection(allocationsSection.current)}
							/>
						) : null}
					</DialogHeader>

					<DialogBody>
						<form
							id="allocate-record-form"
							className={cn(
								"grid gap-8",
								statements.length && "lg:grid-cols-[2fr_3fr]",
							)}
							onSubmit={event => {
								event.preventDefault()
								void form.handleSubmit()
							}}
						>
							<div className="flex flex-col gap-5">
								{statements.length ? (
									<h3 className="text-sm font-semibold">Record information</h3>
								) : null}

								<LearnedSuggestions
									store={form.store}
									ready={ready}
									statementKey={statementKey}
									settled={autofillSettled}
								>
									<RecordFields
										accountField={
											!statements.length &&
											(manualAccounts.length > 0 || accountId) ? (
												<ManualAccountField
													store={form.store}
													accounts={manualAccounts}
													accountId={accountId}
													errors={api.getApiFieldErrors("account_id")}
													onChange={chooseAccount}
												/>
											) : null
										}
										manual={!statements.length && !!accountId}
										spending={
											!statements.length && accountId
												? {
														account_id: accountId,
														convert: (native, currency) =>
															typedBase
																? undefined
																: spent(selectedAccount)(
																		native,
																		currency,
																	),
														autopopulated: ({
															currency,
															native_amount = 0,
														}) =>
															!typedBase &&
															currency &&
															spent(selectedAccount)(
																native_amount,
																currency,
															)
																? `${baseCurrency()} filled in from what this Account's money cost.`
																: undefined,
														hint: formatRate,
													}
												: undefined
										}
										rows={rows}
										onCurrencyChange={(tallied, next, typed, payments) => {
											if (statements.length) {
												setFollows(follows || tallied)
												return
											}
											enterMoney(
												moneyIn(typed, next, spent(selectedAccount)),
												payments,
											)
										}}
										follows={follows && !!statements.length}
										onAmountChange={enterAmount}
										form={form}
										fields={RECORD_FIELDS}
										categories={categories}
										completions={completions}
										titleSuggestions={completions.titles}
										locationSuggestions={completions.locations.map(
											option => option.text,
										)}
										api={api}
										autofill={autofill}
									/>
									<RecordAnalytics
										form={form}
										fields={RECORD_FIELDS}
										categories={categories}
										monthlyBudgets={monthlyBudgets}
										autofill={autofill}
									/>
								</LearnedSuggestions>

								{statements.length ? null : expectedPayments}
							</div>

							{statements.length ? (
								<div ref={allocationsSection} className="flex flex-col gap-4">
									<h3 className="text-sm leading-7 font-semibold">
										Statement Allocations
									</h3>

									<ScrollArea className="h-fit max-h-200">
										<RecordAllocations
											form={form}
											fields={RECORD_FIELDS}
											rows={rows}
											api={api}
										/>
									</ScrollArea>

									{expectedPayments}

									<AnimatePresence initial={false}>
										{similar?.length ? (
											<motion.div
												className="overflow-hidden"
												{...COLLAPSE_MOTION}
											>
												<div className="grid gap-3 rounded-lg border border-dashed p-3">
													<label
														htmlFor="include-similar"
														className="flex cursor-pointer items-start gap-2.5 text-sm"
													>
														<Checkbox
															id="include-similar"
															className="mt-0.5"
															checked={includeSimilar}
															onCheckedChange={checked =>
																setIncludeSimilar(checked === true)
															}
														/>
														<span className="grid gap-0.5">
															<span className="font-medium">
																Also create a Record for{" "}
																{similar.length === 1
																	? "1 similar Statement"
																	: `each of ${similar.length} similar Statements`}
															</span>
															<span className="text-xs text-muted-foreground">
																Each takes these details with its
																own amount and date.
															</span>
														</span>
													</label>
													<ul className="grid gap-1 text-xs">
														{similar.map(statement => (
															<li
																key={statement.id}
																className="flex min-w-0 items-baseline justify-between gap-3"
															>
																<span className="min-w-0 truncate">
																	{statement.description}
																</span>
																<span className="shrink-0 text-muted-foreground tabular-nums">
																	{formatDatetime(
																		statement.datetime,
																	)}{" "}
																	·{" "}
																	{formatMoney(
																		moneyLeft(statement),
																	)}
																</span>
															</li>
														))}
													</ul>
												</div>
											</motion.div>
										) : null}
									</AnimatePresence>
								</div>
							) : null}
						</form>
					</DialogBody>

					<DialogFooter>
						{submitError ? (
							<p
								className="fade-in animate-in text-xs text-destructive duration-150 ease-out sm:mr-auto"
								aria-live="polite"
							>
								{submitError}
							</p>
						) : null}
						<DialogClose
							render={
								<Button type="button" variant="outline">
									Cancel
								</Button>
							}
						/>
						<Button type="submit" form="allocate-record-form" disabled={locked}>
							Create Record
						</Button>
					</DialogFooter>
				</DialogContent>
			)}
		</Dialog>
	)
}

async function saveRecord(value: RecordFormValues, similarIds: string[], accountId: string) {
	const details = {
		title: value.title,
		people: value.people,
		location: value.location,
		to_location: value.split_location ? value.to_location : null,
		description: value.description,
		category_id: value.category_id,
		treatment: value.treatment,
		monthly_budget: value.monthly_budget,
	}
	const draft = {
		...details,
		datetime: value.datetime,
		amount: value.amount,
		currency: value.currency,
		native_amount: value.currency && value.native_amount,
		expected_payments: value.expected_payments,
	}
	if (accountId) await createManualRecord(accountId, draft)
	else await createRecord({ ...draft, statements: value.statements })
	// The selected Record already exists, so a failed batch must not invite a resubmit.
	if (similarIds.length)
		await createMatchingRecords(details, similarIds).then(
			created => toast.success(`Created ${pluralize(created + 1, "Record")}.`),
			() => toast.error("Created this Record, but not the similar ones."),
		)
}

/** Picks the Manual Account that pays; only its balance preview follows the Amount being typed. */
function ManualAccountField({
	store,
	accounts,
	accountId,
	errors,
	onChange,
}: {
	store: FormStore
	accounts: Awaited<ReturnType<typeof listAccounts>>
	accountId: string
	errors: React.ComponentProps<typeof SelectField>["errors"]
	onChange: (id: string) => void
}) {
	const amount = useStore(store, state => state.values.amount)
	const currency = useStore(store, state => state.values.currency)
	const native_amount = useStore(store, state => state.values.native_amount)
	const expected_payments = useStore(store, state => state.values.expected_payments)
	const record = { amount, ...(currency && { currency, native_amount }) }
	const selected = accounts.find(account => account.id === accountId)
	return (
		<SelectField
			id="account_id"
			label="Account"
			placeholder="None (allocate later)"
			value={accountId}
			errors={errors}
			items={[
				{ value: "", label: "None (allocate later)" },
				...accounts.map(a => ({
					value: a.id,
					label: `${a.name} · ${formatBalance(a)}`,
					short: a.name,
				})),
			]}
			onChange={onChange}
			hint={
				selected &&
				`Balance after saving ${formatBalance(
					withMoney(
						selected,
						unexplained(
							record,
							[],
							pricePayments({ ...record, statements: [], expected_payments }),
						),
					),
				)}`
			}
		/>
	)
}

/** The other dates and times the Statements offer, less the ones the Record already has. */
function DatetimeSuggestions({
	store,
	inferred,
	onApply,
}: {
	store: FormStore
	inferred: ReturnType<typeof inferRecordDatetime>
	onApply: (value: string) => void
}) {
	const datetime = useStore(store, state => state.values.datetime)

	return (
		<SuggestionChips
			label="Dates and times from the Statements"
			items={[
				...inferred.dates
					.filter(date => date !== datetime.slice(0, 10))
					.map(date => ({
						label: DateTime.fromISO(date).toFormat("d MMM yyyy"),
						reason: "Date from a Statement",
						onApply: () => onApply(`${date}T${datetime.slice(11) || "00:00"}`),
					})),
				...inferred.times
					.filter(time => time !== datetime.slice(11))
					.map(time => ({
						label: DateTime.fromISO(time).toFormat("h:mm a"),
						reason: "Time from a Statement",
						onApply: () =>
							onApply(`${(datetime || inferred.value).slice(0, 10)}T${time}`),
					})),
			]}
		/>
	)
}

/** The value the last render held, while the new one reads the same, so what depends on it holds still. */
function useSame<T>(next: T) {
	const [kept, setKept] = useState(next)
	const same = JSON.stringify(kept) === JSON.stringify(next)
	if (!same) setKept(next)
	return same ? kept : next
}

/** Learns from the Title, date and People as they change, and hands the result to the fields below. */
function LearnedSuggestions({
	store,
	ready,
	statementKey,
	settled,
	children,
}: {
	store: FormStore
	ready: boolean
	statementKey: string
	settled: boolean
	children: React.ReactNode
}) {
	const [learned, setLearned] = useState<Learned>(EMPTY_LEARNED)
	const [location, setLocation] = useState<string[]>(EMPTY_LOCATIONS)
	if (!ready && (learned !== EMPTY_LEARNED || location !== EMPTY_LOCATIONS)) {
		setLearned(EMPTY_LEARNED)
		setLocation(EMPTY_LOCATIONS)
	}

	return (
		<LearnedContext.Provider value={ready ? learned : EMPTY_LEARNED}>
			<LearnedLocationContext.Provider value={ready ? location : EMPTY_LOCATIONS}>
				{ready ? (
					<LearnedSuggestionsQuery
						store={store}
						statementKey={statementKey}
						settled={settled}
						onLearned={setLearned}
						onLocation={setLocation}
					/>
				) : null}
				{children}
			</LearnedLocationContext.Provider>
		</LearnedContext.Provider>
	)
}

function LearnedSuggestionsQuery({
	store,
	statementKey,
	settled,
	onLearned,
	onLocation,
}: {
	store: FormStore
	statementKey: string
	settled: boolean
	onLearned: (value: Learned) => void
	onLocation: (value: string[]) => void
}) {
	const title = useStore(store, state => state.values.title)
	const datetime = useStore(store, state => state.values.datetime)
	const people = useStore(store, state => state.values.people)
	const learned = useLiveQuery(
		() =>
			recordSuggestions({
				statementIds: statementKey.split(",").filter(Boolean),
				title,
				datetime,
				people,
			}),
		[statementKey, title, datetime, people.join("\n")],
	)
	const chips = useSame(settled ? (learned?.chips ?? []) : [])
	const ranked = useSame(learned?.ranked.title ?? [])
	const location = useSame(learned?.ranked.location ?? [])

	useEffect(() => {
		onLearned(chips.length || ranked.length ? { chips, title: ranked } : EMPTY_LEARNED)
	}, [chips, ranked, onLearned])
	useEffect(() => {
		onLocation(location.length ? location : EMPTY_LOCATIONS)
	}, [location, onLocation])

	return null
}

function ruleFieldValue(
	field: RuleField,
	values: RecordFormValues,
	categories: CategoryWithChildren[],
): RuleValue {
	if (field === "location")
		return {
			from: values.location.trim(),
			to: values.split_location ? values.to_location.trim() : null,
		}
	if (field === "analytics_treatment")
		return values.treatment.kind === "explicit" ? values.treatment.value : ""
	if (field === "monthly_budget_id")
		return values.monthly_budget.kind === "explicit"
			? values.monthly_budget.id
			: values.monthly_budget.kind === "category"
				? (flatCategory(categories, values.category_id)?.default_monthly_budget_id ?? "")
				: ""
	return values[field]
}

const flatCategory = (categories: CategoryWithChildren[], id: string) =>
	categories.flatMap(category => [category, ...category.children]).find(c => c.id === id)

const sameRuleValue = (a: RuleValue, b: RuleValue) =>
	a === b ||
	(typeof a === "object" &&
		typeof b === "object" &&
		a !== null &&
		b !== null &&
		"from" in a &&
		"from" in b &&
		a.from === b.from &&
		a.to === b.to)

/** The chips for one field, reading only that field's value so other fields' typing leaves it alone. */
function FieldSuggestions({
	store,
	field,
	categories,
	monthlyBudgets,
	onApply,
}: {
	store: FormStore
	field: RuleField
	categories: CategoryWithChildren[]
	monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>> | undefined
	onApply: (item: RecordSuggestion) => void
}) {
	const { chips } = useContext(LearnedContext)
	const value = useStore(
		store,
		state => ruleFieldValue(field, state.values, categories),
		sameRuleValue,
	)
	const disabled = useStore(
		store,
		state =>
			field === "monthly_budget_id" &&
			!canUseMonthlyBudget(
				effectiveTreatment(
					state.values.treatment,
					flatCategory(categories, state.values.category_id)?.analytics_treatment,
				),
				signedAmount(state.values),
			),
	)

	return (
		<RuleSuggestions
			field={field}
			value={value}
			suggestions={chips}
			label={item => ruleValueLabel(field, item, categories, monthlyBudgets)}
			disabled={disabled}
			onApply={onApply}
		/>
	)
}
