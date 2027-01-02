import { useStore } from "@tanstack/react-form"
import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { DateTime } from "luxon"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
	AllocationList,
	allocatedOf,
	NativeAmount,
	NettedBadge,
	PreviewAmount,
	PreviewHeader,
	PreviewItem,
	PreviewRoute,
	PreviewSection,
	PreviewSections,
	scrollToSection,
} from "@/components/dialogs/item-preview"
import {
	ExpectedPaymentRows,
	RecordExpectedPayments,
} from "@/components/dialogs/record-expected-payments"
import {
	AllocationsJump,
	focusMissing,
	RECORD_FIELDS,
	RecordAllocations,
	RecordAnalytics,
	RecordFields,
	RecordTotal,
	useAppForm,
} from "@/components/dialogs/record-form-fields"
import StatementDialog from "@/components/dialogs/statement"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import MonthlyBudgetBadge from "@/components/monthly-budget-badge"
import StatementSearchSheet from "@/components/sheets/statement-search"
import { formatRowTime, IncompleteBadge } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useDefaultFilterEndDateToday, useDefaultFilterStartDate } from "@/hooks/use-settings"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { canUseMonthlyBudget, treatmentLabel } from "@/lib/analytics"
import { signedAmount } from "@/lib/currencies"
import { TRANSITION } from "@/lib/motion"
import { cn, hasTime, parseDatetime } from "@/lib/utils"
import { pricePayments, unexplained } from "@/logic/expected-entry"
import { incompleteBadges, isIncompleteRecord } from "@/logic/incomplete-records"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { allocationIn, moneyLeft, payRest, sumMoney } from "@/logic/record-currency"
import {
	ConflictError,
	deleteRecord,
	getRecord,
	recordCompletions,
	updateRecord,
} from "@/logic/records"
import { ValidationError } from "@/logic/validate"
import type { Allocation, CategoryWithChildren, Record, Statement } from "@/types"

type RecordStatement = Statement & { pivot?: Allocation }

export default function RecordEditorDialog({
	record,
	statements,
	categories,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
	container,
	initialMode = "view",
	previewAction,
}: {
	record: Record
	statements: RecordStatement[]
	categories: CategoryWithChildren[]
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
	container?: HTMLElement | null
	initialMode?: "view" | "edit"
	previewAction?: React.ReactNode
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [mode, setMode] = useState(initialMode)
	const [hasEdited, setHasEdited] = useState(false)
	const editButton = useRef<HTMLButtonElement>(null)
	const { locked, run } = useSubmitLock(isOpen && mode === "edit")
	const monthlyBudgets = useLiveQuery(() => listMonthlyBudgets(), [])
	const live = useLiveQuery(() => getRecord(record.id).catch(() => null), [record.id])
	const current = live ?? { ...record, statements }
	const seed =
		initialMode === "edit"
			? { record, statements }
			: { record: current, statements: current.statements }
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)

	const edit = () => {
		setHasEdited(true)
		setMode("edit")
	}
	const finishEditing = () => (initialMode === "view" ? setMode("view") : setIsOpen(false))

	return (
		<Dialog
			open={open}
			onOpenChangeComplete={onOpenChangeComplete}
			onOpenChange={isOpen => {
				setIsOpen(isOpen)
				if (isOpen) {
					setMode(initialMode)
					setHasEdited(false)
				}
			}}
		>
			{trigger && <DialogTrigger render={trigger} />}
			{monthlyBudgets === undefined || live === undefined ? null : (
				<DialogContent
					container={container}
					initialFocus={mode === "view" ? editButton : undefined}
					className={mode === "view" ? "md:max-w-2xl" : "md:max-w-4xl"}
				>
					{mode === "view" ? (
						<RecordPreview
							record={current}
							categories={categories}
							editButton={editButton}
							focusEdit={hasEdited}
							onEdit={edit}
							onOpenStatement={setOpenStatement}
							previewAction={previewAction}
						/>
					) : (
						<RecordEditForm
							record={seed.record}
							statements={seed.statements}
							categories={categories}
							monthlyBudgets={monthlyBudgets}
							locked={locked}
							run={run}
							focusFirstField={initialMode === "view"}
							close={() => setIsOpen(false)}
							container={container}
							onDone={finishEditing}
						/>
					)}

					{openStatement ? (
						<StatementDialog
							statement={openStatement}
							isOpen
							setIsOpen={isOpen => {
								if (!isOpen) setOpenStatement(null)
							}}
							container={container}
						/>
					) : null}
				</DialogContent>
			)}
		</Dialog>
	)
}

function RecordEditForm({
	record,
	statements,
	categories,
	monthlyBudgets,
	locked,
	run,
	focusFirstField,
	close,
	onDone,
	container,
}: {
	record: Record
	statements: RecordStatement[]
	categories: CategoryWithChildren[]
	monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>>
	locked: boolean
	run: (operation: () => Promise<boolean>) => Promise<void>
	focusFirstField: boolean
	close: () => void
	onDone: () => void
	container?: HTMLElement | null
}) {
	const defaultFilterStartDate = useDefaultFilterStartDate()
	const defaultFilterEndDateToday = useDefaultFilterEndDateToday()
	const defaultFilterEndDate = defaultFilterEndDateToday
		? DateTime.now().toFormat("yyyy-MM-dd")
		: undefined

	const completions = useLiveQuery(() => recordCompletions(), []) ?? {
		titles: [],
		locations: [],
		people: [],
		locationTree: undefined,
	}
	const [attached, setAttached] = useState(statements)
	const [isAttachingStatement, setIsAttachingStatement] = useState(false)
	const [submitError, setSubmitError] = useState("")
	const [armed, setArmed] = useState(false)
	const [follows, setFollows] = useState(false)
	const unpriced = !record.amount && !!record.native_amount
	const [fillsBase, setFillsBase] = useState(unpriced)
	const allocations = statements.map(statement => ({
		id: statement.id,
		...(statement.pivot ?? allocationIn(record.currency, statement, moneyLeft(statement))),
	}))

	const api = useApiFormErrors()
	const formElement = useRef<HTMLFormElement>(null)
	useEffect(() => {
		// Fine pointers only: on touch screens a focused field would raise the keyboard unasked.
		if (focusFirstField && matchMedia("(pointer: fine)").matches) {
			formElement.current?.querySelector("input")?.focus()
		}
	}, [focusFirstField])

	const form = useAppForm({
		defaultValues: {
			title: record.title,
			people: record.people,
			location: record.location ?? "",
			to_location: record.to_location ?? "",
			split_location: record.to_location !== null,
			datetime: record.datetime.replace(" ", "T"),
			amount: record.amount,
			currency: record.currency,
			native_amount: record.native_amount ?? 0,
			category_id: record.category.id,
			treatment: record.treatment_choice,
			monthly_budget: record.monthly_budget_choice,
			description: record.description ?? "",
			statements: unpriced ? payRest(record, allocations) : allocations,
			expected_payments: record.expected_payments ?? [],
			// The revision the form was seeded from, so a write from another tab still conflicts.
			revision: record.revision,
		},
		onSubmit: ({ value }) =>
			run(async () => {
				setSubmitError("")
				const to_location = value.split_location ? value.to_location : null
				try {
					await updateRecord(
						record.id,
						{
							title: value.title,
							people: value.people,
							location: value.location,
							to_location,
							description: value.description,
							datetime: value.datetime,
							amount: value.amount,
							currency: value.currency,
							native_amount: value.native_amount,
							category_id: value.category_id,
							treatment: value.treatment,
							monthly_budget: value.monthly_budget,
							statements: value.statements,
							expected_payments: pricePayments(value, follows),
						},
						value.revision,
					)
					onDone()
					return true
				} catch (cause) {
					if (cause instanceof ValidationError) {
						api.setApiErrors(cause.errors)
						focusMissing(value)
						setSubmitError("Correct the highlighted fields, then save again.")
					} else if (cause instanceof ConflictError) {
						setSubmitError(cause.message)
						toast.error(cause.message)
					} else {
						setSubmitError(
							"Unable to save this Record. Refresh the page and try again.",
						)
						toast.error("Unable to save this Record.")
					}
					return false
				}
			}),
		onSubmitInvalid: () => setSubmitError("Correct the highlighted fields, then save again."),
	})

	const handleDelete = async () => {
		if (!armed) {
			setArmed(true)
			return
		}
		await run(async () => {
			try {
				await deleteRecord(record.id)
				close()
				return true
			} catch {
				setArmed(false)
				toast.error("Unable to delete this Record.")
				return false
			}
		})
	}

	const unallocated = useStore(
		form.store,
		({ values }) =>
			unexplained(
				{ amount: values.amount },
				values.statements,
				pricePayments(values, follows),
			).amount,
	)
	const allocatedIds = useStore(
		form.store,
		state => state.values.statements.map(s => s.id),
		(a, b) => a.length === b.length && a.every((id, i) => id === b[i]),
	)
	const known = new Map([...attached, ...statements].map(statement => [statement.id, statement]))
	const rows = allocatedIds.map(id => {
		// biome-ignore lint/style/noNonNullAssertion: Every form Statement is in the prop or was attached here
		const statement = known.get(id)!

		return {
			statement,
			left: moneyLeft(statement, statement.pivot),
			onRemove: () =>
				form.setFieldValue(
					"statements",
					form.getFieldValue("statements").filter(s => s.id !== id),
				),
		}
	})

	const deleteButton = (className: string) => (
		<Button
			type="button"
			variant="destructive"
			disabled={locked}
			onClick={handleDelete}
			className={className}
		>
			<IconifyIcon icon="lucide:trash-2" data-icon="inline-start" />
			{armed ? "Yes, delete Record" : "Delete"}
		</Button>
	)

	const allocationsSection = useRef<HTMLDivElement>(null)
	const attachStatementsSheet = (
		<StatementSearchSheet
			title="Allocate Statements to Record"
			placeholder="Search Statements with amounts available to allocate..."
			target={unallocated}
			filters={{
				is_unallocated: true,
				exclude_ids: allocatedIds,
				start_date: defaultFilterStartDate ?? undefined,
				end_date: defaultFilterEndDate,
			}}
			isOpen={isAttachingStatement}
			setIsOpen={setIsAttachingStatement}
			handler={async statement => {
				if (form.getFieldValue("statements").some(s => s.id === statement.id)) {
					return
				}

				setAttached(prev =>
					prev.some(s => s.id === statement.id) ? prev : [...prev, statement],
				)
				const { statements, expected_payments, ...values } = form.state.values
				const next = [
					...statements,
					{
						id: statement.id,
						...allocationIn(values.currency, statement, moneyLeft(statement)),
					},
				]
				form.setFieldValue(
					"statements",
					fillsBase ? payRest(unexplained(values, [], expected_payments), next) : next,
				)
			}}
			trigger={
				<Button variant="outline" className="w-fit">
					<IconifyIcon icon="lucide:link-2" data-icon="inline-start" />
					Allocate Statement
				</Button>
			}
		/>
	)

	return (
		<>
			<RecordDialogHeader
				record={record}
				badge={
					<form.Subscribe selector={state => state.values}>
						{values => {
							const expected_payments = pricePayments(values, follows)
							const allocated = sumMoney(values.statements, values.currency)
							const count = values.statements.length
							const pending = values.statements.filter(
								s => known.get(s.id)?.is_pending,
							).length
							const draft = { ...values, expected_payments }
							const incomplete_reasons = incompleteBadges({
								...draft,
								allocated_amount: allocated.amount,
								allocated_native_amount: allocated.native_amount,
								allocation_count: count,
								pending_statement_count: pending,
								is_incomplete: isIncompleteRecord(draft, {
									sum: allocated.amount,
									native: allocated.native_amount,
									count,
									pending,
								}),
							})
							return <IncompleteBadge record={{ ...record, incomplete_reasons }} />
						}}
					</form.Subscribe>
				}
				label="Edit Record"
				amount={<RecordTotal form={form} fields={RECORD_FIELDS} follows={follows} />}
				compact
			>
				<AllocationsJump
					form={form}
					fields={RECORD_FIELDS}
					onShow={() => scrollToSection(allocationsSection.current)}
				/>
			</RecordDialogHeader>

			<DialogBody>
				<form
					id="record-editor-form"
					ref={formElement}
					className={cn(
						"grid gap-6 lg:grid-cols-[2fr_3fr] lg:gap-8",
						focusFirstField && "fade-in animate-in duration-150 ease-out",
					)}
					onSubmit={event => {
						event.preventDefault()
						void form.handleSubmit()
					}}
				>
					<div className="flex min-w-0 flex-col gap-5">
						<PreviewSection title="Record information">
							<RecordFields
								form={form}
								fields={RECORD_FIELDS}
								categories={categories}
								completions={completions}
								titleSuggestions={completions.titles}
								locationSuggestions={completions.locations.map(
									option => option.text,
								)}
								api={api}
								rows={rows}
								onCurrencyChange={tallied => {
									setFollows(tallied)
									if (allocatedIds.length) setFillsBase(false)
								}}
								follows={follows}
								fillsBase={fillsBase}
								onAmountChange={base => {
									setFollows(false)
									if (base) setFillsBase(!form.getFieldValue("amount"))
								}}
							/>
						</PreviewSection>

						<RecordAnalytics
							form={form}
							fields={RECORD_FIELDS}
							categories={categories}
							monthlyBudgets={monthlyBudgets}
						/>
					</div>

					<div ref={allocationsSection} className="flex min-w-0 flex-col gap-6">
						<PreviewSection
							title="Statement Allocations"
							action={!!allocatedIds.length && attachStatementsSheet}
						>
							<div className="flex flex-col gap-2">
								<RecordAllocations
									form={form}
									fields={RECORD_FIELDS}
									rows={rows}
									api={api}
								/>

								<AnimatePresence initial={false}>
									{!allocatedIds.length && (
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
													<EmptyTitle>No Statements</EmptyTitle>
												</EmptyHeader>
												<EmptyContent>{attachStatementsSheet}</EmptyContent>
											</Empty>
										</motion.div>
									)}
								</AnimatePresence>
							</div>
						</PreviewSection>

						<RecordExpectedPayments
							form={form}
							fields={RECORD_FIELDS}
							suggestions={completions.people}
							api={api}
							follows={follows}
							container={container}
						/>
					</div>

					{deleteButton("w-full sm:hidden")}
				</form>
			</DialogBody>

			<DialogFooter className="sm:items-center">
				<div
					className={cn(
						"mr-auto flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center",
						!submitError && "max-sm:hidden",
					)}
				>
					{deleteButton("max-sm:hidden")}
					{submitError ? (
						<p
							className="fade-in animate-in text-xs text-destructive duration-150 ease-out"
							aria-live="polite"
						>
							{submitError}
						</p>
					) : null}
				</div>
				<Button type="button" variant="outline" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" form="record-editor-form" disabled={locked}>
					Save changes
				</Button>
			</DialogFooter>
		</>
	)
}

function RecordDialogHeader({
	record,
	badge = <IncompleteBadge record={record} />,
	label,
	amount = <PreviewAmount money={record} />,
	compact,
	children,
}: {
	record: Record
	badge?: React.ReactNode
	label: string
	amount?: React.ReactNode
	compact?: boolean
	children?: React.ReactNode
}) {
	return (
		<PreviewHeader
			media={<Icon {...record.category} size={22} className="rounded-md" />}
			label={label}
			title={record.title}
			badge={badge}
			amount={amount}
			compact={compact}
		>
			{children}
		</PreviewHeader>
	)
}

function RecordPreview({
	record,
	categories,
	editButton,
	focusEdit,
	onEdit,
	onOpenStatement,
	previewAction,
}: {
	record: Record & { statements: RecordStatement[] }
	categories: CategoryWithChildren[]
	editButton: React.RefObject<HTMLButtonElement | null>
	focusEdit: boolean
	onEdit: () => void
	onOpenStatement?: (statement: RecordStatement) => void
	previewAction?: React.ReactNode
}) {
	useEffect(() => {
		if (focusEdit) editButton.current?.focus()
	}, [focusEdit, editButton])

	const usesMonthlyBudget = canUseMonthlyBudget(record.analytics_treatment, signedAmount(record))
	const parentCategory = categories.find(c => c.id === record.category.parent_category_id)
	const when = parseDatetime(record.datetime)
	const time = when.isValid && hasTime(when) ? when.toFormat("h:mm a") : null

	return (
		<>
			<RecordDialogHeader record={record} label="Record" />

			<DialogBody>
				<PreviewSections
					className={cn(
						"[&>section]:gap-2 [&>section]:py-3 [&_h3]:leading-5",
						focusEdit && "fade-in animate-in duration-150 ease-out",
					)}
				>
					<PreviewSection title="Record information">
						<dl className="grid gap-3">
							<PreviewItem icon="lucide:calendar-clock" label="Date & time">
								{when.isValid ? (
									<span className="grid gap-0.5">
										{when.toFormat("cccc, d MMMM y")}
										{time ? (
											<span className="text-xs text-muted-foreground tabular-nums">
												{time}
											</span>
										) : null}
									</span>
								) : (
									record.datetime
								)}
							</PreviewItem>
							<PreviewItem icon="lucide:tag" label="Category">
								<span className="flex min-w-0 flex-wrap items-center gap-1.5">
									{parentCategory ? (
										<>
											<span className="text-muted-foreground">
												{parentCategory.name}
											</span>
											<IconifyIcon
												icon="lucide:chevron-right"
												aria-label="then"
												className="size-3 shrink-0 text-muted-foreground"
											/>
										</>
									) : null}
									<span className="inline-flex items-center gap-1.5">
										<Icon {...record.category} size={10} />
										{record.category.name}
									</span>
								</span>
							</PreviewItem>
							<PreviewItem icon="lucide:users" label="People">
								{record.people.length ? (
									<span className="flex flex-wrap gap-1">
										{record.people.map(person => (
											<span
												key={person}
												className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs"
											>
												{person}
											</span>
										))}
									</span>
								) : null}
							</PreviewItem>
							<PreviewItem icon="lucide:map-pin" label="Location">
								{record.location || record.to_location ? (
									<PreviewRoute
										from={record.location_parts}
										to={record.to_location_parts}
									/>
								) : null}
							</PreviewItem>
							<PreviewItem icon="lucide:text" label="Description">
								{record.description ? (
									<span className="whitespace-pre-wrap">
										{record.description}
									</span>
								) : null}
							</PreviewItem>
						</dl>
					</PreviewSection>

					<PreviewSection title="Analytics">
						<dl className="grid gap-3">
							<PreviewItem icon="lucide:chart-pie" label="Treatment">
								<span className="grid gap-0.5">
									{treatmentLabel(record.analytics_treatment)}
									<span className="text-xs text-muted-foreground">
										{record.treatment_choice.kind === "category"
											? `Set by ${record.category.name}`
											: "Set manually"}
									</span>
								</span>
							</PreviewItem>
							<PreviewItem icon="lucide:wallet" label="Monthly Budget">
								{usesMonthlyBudget ? (
									<span className="grid justify-items-start gap-0.5">
										<MonthlyBudgetBadge
											className={cn(
												"h-5 bg-muted py-0",
												record.monthly_budget && "text-foreground",
											)}
											name={record.monthly_budget?.name ?? "Unbudgeted"}
											color={record.monthly_budget?.color}
										/>
										<span className="text-xs text-muted-foreground">
											{record.monthly_budget_choice.kind === "category"
												? `Set by ${record.category.name}`
												: "Set manually"}
										</span>
									</span>
								) : (
									<span className="text-muted-foreground">Not counted</span>
								)}
							</PreviewItem>
						</dl>
					</PreviewSection>

					<PreviewSection
						title="Statement Allocations"
						description={allocatedOf(
							{
								amount: record.allocated_amount,
								currency: record.currency,
								native_amount: record.allocated_native_amount,
							},
							unexplained(record, [], record.expected_payments ?? []),
							record.statements.length,
							"Statement",
						)}
					>
						<AllocationList
							items={record.statements}
							noun="Statement"
							empty="No Statements allocated."
							render={statement => ({
								title: statement.description || "No description",
								// Only Pending: the Statements list's Duplicate? badge is a link, and the row is a button.
								badge: (
									<>
										{statement.is_pending ? (
											<Badge variant="pending" className="shrink-0">
												Pending
											</Badge>
										) : null}
										<NettedBadge
											statement={statement}
											allocated={statement.pivot?.amount ?? 0}
										/>
									</>
								),
								details: (
									<>
										{statement.account.name} ·{" "}
										<span className="whitespace-nowrap">
											{formatRowTime(statement.datetime, false)}
										</span>
										{statement.pivot?.currency === statement.currency ? null : (
											<NativeAmount statement={statement} />
										)}
									</>
								),
								allocated: statement.pivot ?? { amount: 0 },
								whole: statement,
							})}
							onOpen={onOpenStatement}
						/>
					</PreviewSection>

					{record.expected_payments?.length ? (
						<PreviewSection title="Expected Payments">
							<ExpectedPaymentRows
								payments={record.expected_payments}
								currency={record.currency}
							/>
						</PreviewSection>
					) : null}
				</PreviewSections>
			</DialogBody>

			<DialogFooter>
				{previewAction}
				<Button ref={editButton} type="button" onClick={onEdit}>
					<IconifyIcon icon="lucide:pencil" data-icon="inline-start" />
					Edit
				</Button>
			</DialogFooter>
		</>
	)
}
