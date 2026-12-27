import { useStore } from "@tanstack/react-form"
import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { DateTime } from "luxon"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import CurrencyParts from "@/components/currency-parts"
import { scrollToSection } from "@/components/dialogs/item-preview"
import {
	AllocationsJump,
	focusMissing,
	RECORD_FIELDS,
	RecordAllocations,
	RecordAnalytics,
	RecordFields,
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
	type Money,
	moneyIn,
	usualCurrency,
	withMoney,
} from "@/lib/currencies"
import { COLLAPSE_MOTION } from "@/lib/motion"
import { cn, formatDatetime, pluralize } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { ENTERED_VALUE, moneyQuotes } from "@/logic/currency-lots"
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
	MonthlyBudgetChoice,
	RuleField,
	Statement,
	TreatmentChoice,
} from "@/types"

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
	const [rateFrom, setRateFrom] = useState<string>()
	const [follows, setFollows] = useState(true)
	const quotes = useLiveQuery(() => (isOpen ? moneyQuotes() : undefined), [isOpen])
	const selectedAccount = manualAccounts.find(account => account.id === accountId)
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
	// Learning this workspace's suggestion weights takes a moment, so it happens while the creator
	// is closed and the page has settled, never during its entrance; reopening after a create
	// relearns from the new Record (Safari lacks requestIdleCallback).
	useEffect(() => {
		if (isOpen) return
		const id = setTimeout(() => void prepareSuggestions(), 1000)
		return () => clearTimeout(id)
	}, [isOpen])
	const statementKey = statements.map(s => s.id).join(",")
	const similar = useLiveQuery(
		() => (ready ? similarStatements(statementKey.split(",").filter(Boolean)) : []),
		[ready, statementKey],
	)
	const [includeSimilar, setIncludeSimilar] = useState(false)
	const ruleSession = useRef("")
	const appliedAutofill = useRef(false)
	const touchedFields = useRef(new Set<RuleField>())
	const [autofilledBy, setAutofilledBy] = useState<Partial<Record<RuleField, string>>>({})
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
		},
		onSubmit: ({ value }) =>
			run(async () => {
				setSubmitError("")
				try {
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
					}
					if (accountId && !statements.length)
						await createManualRecord(accountId, { ...draft, rate_from: rateFrom })
					else await createRecord({ ...draft, statements: value.statements })
					// The selected Record already exists, so a failed batch must not invite a resubmit.
					if (includeSimilar && similar?.length)
						await createMatchingRecords(
							details,
							similar.map(s => s.id),
						).then(
							created =>
								toast.success(`Created ${pluralize(created + 1, "Record")}.`),
							() => toast.error("Created this Record, but not the similar ones."),
						)
					created.current = true
					setIsOpen(false)
					return true
				} catch (cause) {
					if (cause instanceof ValidationError) {
						api.setApiErrors(cause.errors)
						focusMissing(value.statements, value.currency)
						setSubmitError("Correct the highlighted fields, then save again.")
					} else {
						setSubmitError(
							"Unable to create this Record. Refresh the page and try again.",
						)
						toast.error("Unable to create this Record.")
					}
					return false
				}
			}),
		onSubmitInvalid: () => setSubmitError("Correct the highlighted fields, then save again."),
	})

	const rows = statements.map(statement => ({ statement, left: moneyLeft(statement) }))

	const analytics = useStore(form.store, state => ({
		treatment: state.values.treatment,
		categoryId: state.values.category_id,
		amount: state.values.amount,
		monthlyBudget: state.values.monthly_budget,
	}))
	const analyticsCategory = categoriesFlat.find(category => category.id === analytics.categoryId)

	const current = useStore(form.store, state => state.values)
	const spent = (account_id: string) => (native_amount: number, currency: ForeignCurrency) =>
		quotes?.({ account_id, datetime: current.datetime, currency, native_amount })?.amount
	const quote =
		accountId && current.currency && rateFrom !== ENTERED_VALUE
			? quotes?.({
					account_id: accountId,
					datetime: current.datetime,
					currency: current.currency,
					native_amount: current.native_amount,
					rate_from: rateFrom,
				})
			: undefined
	const quoted = quote?.amount
	const rateHint =
		quote && quote.parts.length > 1 ? (
			<CurrencyParts parts={quote.parts} />
		) : (
			formatRate(
				quote?.parts[0]?.bought ?? {
					amount: current.amount,
					currency: accountId ? current.currency : undefined,
					native_amount: current.native_amount,
				},
			)
		)
	useEffect(() => {
		if (quoted !== undefined) form.setFieldValue("amount", quoted)
	}, [form, quoted])
	const enterAmount = (base: boolean) => {
		setFollows(false)
		if (base && quote) setRateFrom(ENTERED_VALUE)
	}
	const enterMoney = (money: Money) => {
		form.setFieldValue("amount", money.amount)
		form.setFieldValue("currency", money.currency)
		form.setFieldValue("native_amount", money.native_amount ?? 0)
		setRateFrom(undefined)
		api.clearApiError("amount")
		api.clearApiError("native_amount")
	}
	const learned = useLiveQuery(
		() =>
			ready
				? recordSuggestions({
						statementIds: statementKey.split(",").filter(Boolean),
						title: current.title,
						datetime: current.datetime,
						people: current.people,
					})
				: undefined,
		[ready, statementKey, current.title, current.datetime, current.people.join("\n")],
	)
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
	useEffect(() => {
		if (!isOpen) {
			ruleSession.current = ""
			return
		}
		const session = statements.map(s => s.id).join(",") || "empty"
		if (ruleSession.current !== session) {
			ruleSession.current = session
			appliedAutofill.current = false
			setAutofilledBy({})
			touchedFields.current.clear()
			setAutofillSettled(false)
			setIncludeSimilar(false)
			setAccountId("")
			setRateFrom(undefined)
			setFollows(!!statements.length)
			form.reset()
		}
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
						form.getFieldValue("amount"),
					)
				)
					continue
			}
			applyRecommendation(recommendation)
			applied[field] = recommendation.rule_name
		}
		setAutofilledBy(applied)
		setAutofillSettled(true)
	}, [isOpen, statements, recommendations, form, categoriesFlat, applyRecommendation])
	const touch = (field: RuleField) => {
		touchedFields.current.add(field)
		setAutofilledBy(current => {
			const next = { ...current }
			delete next[field]
			return next
		})
	}
	const autofillNote = (field: RuleField) =>
		autofilledBy[field]
			? `Autofilled by the “${autofilledBy[field]}” Statement Rule.`
			: undefined
	const ruleSuggestions = (field: RuleField) => (
		<RuleSuggestions
			field={field}
			value={
				field === "location"
					? {
							from: current.location.trim(),
							to: current.split_location ? current.to_location.trim() : null,
						}
					: field === "analytics_treatment"
						? current.treatment.kind === "explicit"
							? current.treatment.value
							: ""
						: field === "monthly_budget_id"
							? current.monthly_budget.kind === "explicit"
								? current.monthly_budget.id
								: current.monthly_budget.kind === "category"
									? (analyticsCategory?.default_monthly_budget_id ?? "")
									: ""
							: current[field]
			}
			suggestions={autofillSettled ? (learned?.chips ?? []) : []}
			label={value => ruleValueLabel(field, value, categories, monthlyBudgets)}
			disabled={
				field === "monthly_budget_id" &&
				!canUseMonthlyBudget(
					effectiveTreatment(analytics.treatment, analyticsCategory?.analytics_treatment),
					analytics.amount,
				)
			}
			onApply={item => {
				touch(field)
				applyRecommendation(item)
			}}
		/>
	)
	const applyDatetime = (value: string) => {
		form.setFieldValue("datetime", value)
		api.clearApiError("datetime")
	}
	const autofill = {
		note: autofillNote,
		touch,
		suggestions: ruleSuggestions,
		datetime: statements.length ? datetimeNote : undefined,
		datetimeSuggestions: (
			<SuggestionChips
				label="Dates and times from the Statements"
				items={[
					...inferredDatetime.dates
						.filter(date => date !== current.datetime.slice(0, 10))
						.map(date => ({
							label: DateTime.fromISO(date).toFormat("d MMM yyyy"),
							reason: "Date from a Statement",
							onApply: () =>
								applyDatetime(`${date}T${current.datetime.slice(11) || "00:00"}`),
						})),
					...inferredDatetime.times
						.filter(time => time !== current.datetime.slice(11))
						.map(time => ({
							label: DateTime.fromISO(time).toFormat("h:mm a"),
							reason: "Time from a Statement",
							onApply: () =>
								applyDatetime(
									`${(current.datetime || inferredDatetime.value).slice(0, 10)}T${time}`,
								),
						})),
				]}
			/>
		),
		amount: statements.length
			? "Autopopulated from the available Statement amounts."
			: undefined,
	}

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
					form.reset()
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

								<RecordFields
									accountField={
										!statements.length &&
										(manualAccounts.length > 0 || accountId) ? (
											<SelectField
												id="account_id"
												label="Account"
												placeholder="None (allocate later)"
												value={accountId}
												errors={api.getApiFieldErrors("account_id")}
												items={[
													{ value: "", label: "None (allocate later)" },
													...manualAccounts.map(a => ({
														value: a.id,
														label: `${a.name} · ${formatBalance(a)}`,
														short: a.name,
													})),
												]}
												onChange={id => {
													const account = manualAccounts.find(
														a => a.id === id,
													)
													setAccountId(id)
													enterMoney(
														moneyIn(
															current.native_amount || current.amount,
															usualCurrency(account),
															spent(id),
														),
													)
													if (id && !form.getFieldValue("datetime")) {
														form.setFieldValue(
															"datetime",
															DateTime.now().toFormat(
																"yyyy-MM-dd'T'HH:mm",
															),
														)
														api.clearApiError("datetime")
													}
													api.clearApiError("account_id")
												}}
												hint={
													selectedAccount &&
													`Balance after saving ${formatBalance(
														withMoney(selectedAccount, {
															amount: current.amount,
															...(current.currency && {
																currency: current.currency,
																native_amount:
																	current.native_amount,
															}),
														}),
													)}`
												}
											/>
										) : null
									}
									manual={!statements.length && !!accountId}
									spending={
										!statements.length && accountId
											? {
													account_id: accountId,
													convert: (native, currency) =>
														rateFrom === ENTERED_VALUE
															? undefined
															: spent(accountId)(native, currency),
													autopopulated: !quoted
														? undefined
														: `${baseCurrency()} filled in from what this Account's money cost.`,
													hint: rateHint,
												}
											: undefined
									}
									rows={rows}
									onCurrencyChange={(tallied, next) => {
										if (statements.length) setFollows(follows || tallied)
										else
											enterMoney(
												moneyIn(
													current.native_amount || current.amount,
													next,
													accountId ? spent(accountId) : undefined,
												),
											)
									}}
									follows={follows && !!statements.length}
									onAmountChange={enterAmount}
									form={form}
									fields={RECORD_FIELDS}
									categories={categories}
									completions={completions}
									titleSuggestions={[
										...(learned?.ranked.title ?? []),
										...completions.titles,
									]}
									locationSuggestions={[
										...new Set([
											...(learned?.ranked.location ?? []),
											...completions.locations.map(option => option.text),
										]),
									]}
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
							</div>

							<div
								ref={allocationsSection}
								className={cn(
									"flex flex-col gap-4",
									!statements.length && "hidden",
								)}
							>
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
															Each takes these details with its own
															amount and date.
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
																{formatDatetime(statement.datetime)}{" "}
																·{" "}
																{formatMoney(moneyLeft(statement))}
															</span>
														</li>
													))}
												</ul>
											</div>
										</motion.div>
									) : null}
								</AnimatePresence>
							</div>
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
