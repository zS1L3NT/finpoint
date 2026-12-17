import { useStore } from "@tanstack/react-form"
import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
	RECORD_FIELDS,
	RecordAllocations,
	RecordAnalytics,
	RecordFields,
	useAppForm,
} from "@/components/dialogs/record-form-fields"
import RuleSuggestions, { ruleValueLabel } from "@/components/form/rule-suggestions"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { canUseMonthlyBudget } from "@/lib/analytics"
import { COLLAPSE_MOTION, TRANSITION } from "@/lib/motion"
import { cn, formatCurrency, formatDatetime, pluralize, round2 } from "@/lib/utils"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { formChoices } from "@/logic/record-choices"
import { inferRecordDatetime } from "@/logic/record-defaults"
import { createMatchingRecords, createRecord, recordCompletions } from "@/logic/records"
import { recommendationAutofill, statementRecommendations } from "@/logic/statement-rules"
import {
	prepareSuggestions,
	type RecordSuggestion,
	recordSuggestions,
	similarStatements,
} from "@/logic/suggestions"
import { ValidationError } from "@/logic/validate"
import type {
	AnalyticsTreatment,
	CategoryWithChildren,
	LocationValue,
	RuleField,
	RuleValue,
	Statement,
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
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, open => {
		onOpenChange(open)
		if (!open && created.current) {
			created.current = false
			clear?.()
		}
	})
	// Keep the last open list if the parent changes its selection while closing, so
	// the attached statements don't vanish while the dialog fades out.
	const [openStatements, setOpenStatements] = useState(statementsProp)
	if (isOpen && openStatements !== statementsProp) setOpenStatements(statementsProp)
	const statements = isOpen ? statementsProp : openStatements

	const completions = useLiveQuery(() => recordCompletions(), []) ?? {
		titles: [],
		locations: [],
		people: [],
		locationTree: undefined,
	}
	// Resolve the Monthly Budget lookup before the popup mounts so the
	// Analytics select keeps its laid-out label from the first frame.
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
	// Other allocable Statements of the same kind can take this Record's details in one go.
	const similar = useLiveQuery(
		() => (ready ? similarStatements(statementKey.split(",").filter(Boolean)) : []),
		[ready, statementKey],
	)
	const [includeSimilar, setIncludeSimilar] = useState(false)
	const ruleSession = useRef("")
	const appliedAutofill = useRef(false)
	const touchedFields = useRef(new Set<RuleField>())
	// Rule name per autofilled field; editing the field drops its mark.
	const [autofilledBy, setAutofilledBy] = useState<Partial<Record<RuleField, string>>>({})
	// Learned chips wait for rule autofill, so a chip for the value a rule is about to fill never
	// flashes in and out.
	const [autofillSettled, setAutofillSettled] = useState(false)

	const [submitError, setSubmitError] = useState("")

	const api = useApiFormErrors()
	const { locked, run } = useSubmitLock(isOpen)

	const inferredDatetime = inferRecordDatetime(statements)
	// The date and the time are filled in, and edited away, independently.
	const datetimeNote = (value: string) => ({
		date:
			value.slice(0, 10) !== inferredDatetime.value.slice(0, 10)
				? undefined
				: inferredDatetime.source === "description"
					? "Inferred from the statement description."
					: "Copied from the statement date.",
		// The date and the time are marked apart: a date without a time fills midnight, which
		// leaves the time unmarked as if the user had not been given one.
		time:
			value.slice(11) !== inferredDatetime.value.slice(11) || !inferredDatetime.hasTime
				? undefined
				: inferredDatetime.source === "description"
					? "From the description."
					: "From the statement.",
	})
	const categoriesFlat = categories.flatMap(category => [category, ...category.children])

	const form = useAppForm({
		defaultValues: {
			title: "",
			people: [] as string[],
			location: "",
			to_location: "",
			split_location: false,
			datetime: inferredDatetime.value,
			amount: round2(
				statements.reduce((acc, statement) => acc + statement.allocable_amount, 0),
			),
			category_id: "",
			analytics_treatment: "",
			monthly_budget_id: "",
			monthly_budget_source: "category" as "category" | "manual",
			description: "",
			statements: statements.map(statement => ({
				id: statement.id,
				amount: round2(statement.allocable_amount),
			})),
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
						...formChoices(value),
					}
					await createRecord({
						...details,
						datetime: value.datetime,
						amount: value.amount,
						statements: value.statements,
					})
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
						setSubmitError("Correct the highlighted fields, then save again.")
					} else {
						setSubmitError(
							"Unable to create this Record. Refresh the page and try again.",
						)
						toast.error("Unable to create this record.")
					}
					return false
				}
			}),
		onSubmitInvalid: () => setSubmitError("Correct the highlighted fields, then save again."),
	})

	const analytics = useStore(form.store, state => ({
		treatment: state.values.analytics_treatment,
		categoryId: state.values.category_id,
		amount: state.values.amount,
		monthlyBudgetId: state.values.monthly_budget_id,
		monthlyBudgetSource: state.values.monthly_budget_source,
	}))
	const analyticsCategory = categoriesFlat.find(category => category.id === analytics.categoryId)

	const current = useStore(form.store, state => state.values)
	// A typed title and an entered time join the evidence; how much each counts is learned from
	// this workspace.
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
	// A rule names everyone and a chip adds one person; either way a place comes whole.
	const applyRecommendation = (
		item: RecordSuggestion | { field: RuleField; value: RuleValue | null },
	) => {
		if (item.field === "people")
			form.setFieldValue(
				"people",
				Array.isArray(item.value)
					? item.value
					: [...form.getFieldValue("people"), String(item.value)],
			)
		else if (item.field === "location") {
			const place = item.value as LocationValue
			form.setFieldValue("location", place.from)
			form.setFieldValue("to_location", place.to ?? "")
			form.setFieldValue("split_location", place.to !== null)
			api.clearApiError("to_location")
		} else
			form.setFieldValue(
				item.field,
				item.field === "monthly_budget_id" && item.value === "unbudgeted"
					? ""
					: String(item.value ?? ""),
			)
		api.clearApiError(item.field)
		if (
			item.field === "category_id" &&
			form.getFieldValue("monthly_budget_source") === "category"
		) {
			form.setFieldValue(
				"monthly_budget_id",
				categoriesFlat.find(c => c.id === item.value)?.default_monthly_budget_id ?? "",
			)
		}
		if (item.field === "monthly_budget_id")
			form.setFieldValue("monthly_budget_source", "manual")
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
			form.reset()
		}
		if (recommendations === undefined || appliedAutofill.current) return
		appliedAutofill.current = true
		const values = recommendationAutofill(recommendations)
		const applied: Partial<Record<RuleField, string>> = {}
		for (const field of [
			"category_id",
			"analytics_treatment",
			"monthly_budget_id",
			"title",
			"people",
			"location",
		] as const) {
			if (!(field in values) || touchedFields.current.has(field)) continue
			if (field === "monthly_budget_id") {
				const category = categoriesFlat.find(
					c => c.id === form.getFieldValue("category_id"),
				)
				if (
					!canUseMonthlyBudget(
						(form.getFieldValue("analytics_treatment") ||
							category?.analytics_treatment ||
							"automatic") as AnalyticsTreatment,
						form.getFieldValue("amount"),
					)
				)
					continue
			}
			applyRecommendation({ field, value: values[field] ?? null })
			applied[field] = recommendations.find(r => r.field === field)?.rule_name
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
		autofilledBy[field] ? `Autofilled by the “${autofilledBy[field]}” rule.` : undefined
	const ruleSuggestions = (field: RuleField) => (
		<RuleSuggestions
			field={field}
			value={
				field === "location"
					? {
							from: current.location.trim(),
							to: current.split_location ? current.to_location.trim() : null,
						}
					: current[field]
			}
			suggestions={autofillSettled ? (learned?.chips ?? []) : []}
			label={value => ruleValueLabel(field, value, categories, monthlyBudgets)}
			disabled={
				field === "monthly_budget_id" &&
				!canUseMonthlyBudget(
					(analytics.treatment ||
						analyticsCategory?.analytics_treatment ||
						"automatic") as AnalyticsTreatment,
					analytics.amount,
				)
			}
			onApply={item => {
				touch(field)
				applyRecommendation(item)
			}}
		/>
	)
	const autofill = {
		note: autofillNote,
		touch,
		suggestions: ruleSuggestions,
		datetime: statements.length ? datetimeNote : undefined,
		amount: statements.length
			? "Autopopulated from the available statement amounts."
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
						<DialogTitle>Create New Record</DialogTitle>
						<DialogDescription>
							{statements.length
								? `Allocate ${pluralize(statements.length, "statement")} to a new record.`
								: "Add the details now; Statements can be allocated to it later."}
						</DialogDescription>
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

							{/* With none to allocate, the form is the whole dialog. */}
							<div
								className={cn(
									"flex flex-col gap-4",
									!statements.length && "hidden",
								)}
							>
								<h3 className="text-sm leading-7 font-semibold">
									Statement allocations
								</h3>

								<ScrollArea className="h-fit max-h-200">
									<RecordAllocations
										form={form}
										fields={RECORD_FIELDS}
										rows={statements.map(statement => ({
											statement,
											allocable: statement.allocable_amount,
										}))}
										api={api}
									/>

									<AnimatePresence initial={false}>
										{!statements.length && (
											<motion.div
												key="empty"
												initial={{ opacity: 0, y: 6 }}
												animate={{
													opacity: 1,
													y: 0,
													transition: TRANSITION.base,
												}}
												exit={{
													opacity: 0,
													scale: 0.98,
													transition: TRANSITION.fast,
												}}
											>
												<Empty className="rounded-lg border border-dashed">
													<EmptyHeader>
														<EmptyMedia variant="icon">
															<IconifyIcon icon="lucide:credit-card" />
														</EmptyMedia>
														<EmptyTitle>
															Nothing to allocate yet
														</EmptyTitle>
														<EmptyDescription>
															The Record starts without Statements.
														</EmptyDescription>
													</EmptyHeader>
												</Empty>
											</motion.div>
										)}
									</AnimatePresence>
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
															className="flex items-baseline justify-between gap-3"
														>
															<span className="min-w-0 truncate">
																{statement.description}
															</span>
															<span className="shrink-0 text-muted-foreground tabular-nums">
																{formatDatetime(statement.datetime)}{" "}
																·{" "}
																{formatCurrency(
																	statement.allocable_amount,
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
