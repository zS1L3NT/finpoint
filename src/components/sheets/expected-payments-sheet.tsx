"use client"

import type { ColumnDef, Row } from "@tanstack/react-table"
import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import {
	AllocationEditCard,
	BankMark,
	NativeAmount,
	NettedBadge,
	PreviewSection,
	PreviewSections,
} from "@/components/dialogs/item-preview"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import StatementDialog from "@/components/dialogs/statement"
import DueDate from "@/components/due-date"
import AmountField from "@/components/form/amount-field"
import ForeignAmountField from "@/components/form/foreign-amount-field"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import StatementSearchSheet from "@/components/sheets/statement-search"
import DataTable from "@/components/table/data-table"
import { formatRowTime, IncompleteBadge, RecordDetails } from "@/components/table/record-columns"
import { useTableSelection } from "@/components/table/use-table-selection"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet"
import { type FieldErrorItem, useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useIsMobile } from "@/hooks/use-mobile"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useRetainedWhileClosing } from "@/hooks/use-retained-while-closing"
import { useDefaultFilterStartDate } from "@/hooks/use-settings"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { useUrlParams } from "@/hooks/use-url-params"
import { formatMoney, type Money, sgdAtRate } from "@/lib/currencies"
import { classForCurrency, cn, formatCurrency, pluralize, round2 } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import {
	atStatementRate,
	fitSettlement,
	type OutstandingPayment,
	type PersonPayments,
	settleExpectedPayments,
	settlementNet,
	statementsAgainst,
} from "@/logic/expected-payments"
import { moneyLeft, positiveMoney, sumMoney } from "@/logic/record-currency"
import { ConflictError, listRecords, type RecordDetail } from "@/logic/records"
import { pathRecord } from "@/routes"
import type { Record, Statement } from "@/types"

const PAYMENT_COLUMNS: ColumnDef<OutstandingPayment>[] = [{ id: "payment" }]

/** One person's Expected Payments, settled against a Statement. */
export default function ExpectedPaymentsSheet({ people }: { people: PersonPayments[] }) {
	const router = useRouter()
	const { params, setParams } = useUrlParams()
	const isMobile = useIsMobile()
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)
	const [content, setContent] = useState<HTMLDivElement | null>(null)
	const person = params.get("expected")
	const group = people.find(item => item.person === person)
	const shown = useRetainedWhileClosing(group, !!group)

	// A sheet opened from the page pushed a history entry, so closing pops it; one that was
	// already open on load has nothing to pop and is closed in place.
	const opened = useRef(false)
	const wasOpen = useRef(!!person)
	useEffect(() => {
		opened.current = !!person && (opened.current || !wasOpen.current)
		wasOpen.current = !!person
	}, [person])
	const dismiss = () =>
		opened.current
			? router.back()
			: setParams({ expected: null }, { replace: true, urgent: true })

	const settledAll = !!person && !group
	useEffect(() => {
		if (settledAll) dismiss()
	}, [settledAll])

	return (
		<Sheet open={!!group} onOpenChange={isOpen => !isOpen && dismiss()}>
			<SheetContent
				ref={setContent}
				onEscapeKeyDown={event =>
					(editingRecord || openStatement) && event.preventDefault()
				}
				side={isMobile ? "bottom" : "right"}
				overlayClassName="supports-backdrop-filter:backdrop-blur-xs"
				className="gap-0 data-[side=bottom]:max-h-[85dvh] data-[side=bottom]:rounded-t-2xl md:data-[side=right]:max-w-xl"
			>
				{isMobile ? (
					<span
						aria-hidden="true"
						className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40"
					/>
				) : null}
				{shown ? (
					<PersonSettlement
						key={shown.person}
						group={shown}
						container={content}
						editingRecord={editingRecord}
						openStatement={openStatement}
						onOpenRecord={id => void handleEdit({ id })}
						onCloseRecord={() => setEditingRecord(null)}
						onOpenStatement={setOpenStatement}
						onCloseStatement={() => setOpenStatement(null)}
					/>
				) : null}
			</SheetContent>
		</Sheet>
	)
}

/** The payments and the Statement as they were when it was chosen, so a later change is caught. */
type Draft = { statement: Statement; payments: OutstandingPayment[]; shares: Money[] }

function PersonSettlement({
	group,
	container,
	editingRecord,
	openStatement,
	onOpenRecord,
	onCloseRecord,
	onOpenStatement,
	onCloseStatement,
}: {
	group: PersonPayments
	container: HTMLElement | null
	editingRecord: RecordDetail | null
	openStatement: Statement | null
	onOpenRecord: (id: string) => void
	onCloseRecord: () => void
	onOpenStatement: (statement: Statement) => void
	onCloseStatement: () => void
}) {
	const { person, owed_to_me, i_owe, net, payments } = group
	const categories = useLiveQuery(() => listCategories(), [])
	const recordsQuery = useLiveQuery(() => listRecords({ status: "expected" }), [])
	const defaultFilterStartDate = useDefaultFilterStartDate()
	const [selectedIds, setSelectedIds] = useState<string[]>([])
	const [isChoosing, setIsChoosing] = useState(false)
	const [draft, setDraft] = useState<Draft | null>(null)
	const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
	const { getApiFieldErrors, resetApiErrors, failSave } = useApiFormErrors()
	const { locked, run } = useSubmitLock(true)

	// Prune ids settled or removed after commit so LeavingRows plays their exit fade first.
	useEffect(() => {
		const present = new Set(payments.map(payment => payment.id))
		setSelectedIds(prev => {
			const next = prev.filter(id => present.has(id))
			return next.length === prev.length ? prev : next
		})
	}, [payments])

	const recordsById = useMemo(
		() => new Map((recordsQuery ?? []).map(record => [record.id, record])),
		[recordsQuery],
	)

	const { allCheckbox, rowCheckbox, clearSelection } = useTableSelection<OutstandingPayment>({
		rows: payments,
		selectedIds,
		setSelectedIds,
		rowLabel: payment => `Select ${payment.record_title}`,
		allLabel: "Select all Expected Payments",
		groupLabel: key => key,
		// A 42px target (14px past the 14px box), clear of the row that opens the preview.
		targetClassName: "after:-inset-3.5",
	})
	const selected = payments.filter(payment => selectedIds.includes(payment.id))
	const selectedNet = sumMoney(selected).amount
	const target = draft ? settlementNet(draft.shares, draft.statement).amount : selectedNet
	const unsuitable = useLiveQuery(() => (target ? statementsAgainst(target) : []), [target])

	const paymentRow = useMemo(
		() => (row: Row<OutstandingPayment>) => {
			const payment = row.original
			const record = recordsById.get(payment.record_id)
			const extraBadges = record?.incomplete_reasons.filter(
				reason => reason.label !== "Expected",
			)
			const details = (
				<>
					{formatRowTime(payment.record_datetime, false)}
					{payment.due_date ? (
						<>
							{" · "}
							<DueDate date={payment.due_date} />
						</>
					) : null}
					{payment.notes ? ` · ${payment.notes}` : null}
				</>
			)

			return (
				<>
					<div className="flex min-w-0 items-center gap-3">
						<span className="flex w-6 shrink-0 justify-center">
							{rowCheckbox(payment)}
						</span>
						{record ? <Icon {...record.category} size={14} /> : null}
						<div className="min-w-0 flex-1">
							<p className="flex min-w-0 items-center gap-1.5">
								<Link
									href={pathRecord(payment.record_id)}
									data-opens-in-place
									aria-label={`Open ${payment.record_title}`}
									className="min-w-0 truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
									onClick={event => {
										if (
											event.metaKey ||
											event.ctrlKey ||
											event.shiftKey ||
											event.altKey
										)
											return
										event.preventDefault()
										onOpenRecord(payment.record_id)
									}}
								>
									{payment.record_title}
								</Link>
								{record && extraBadges?.length ? (
									<IncompleteBadge
										record={{ ...record, incomplete_reasons: extraBadges }}
									/>
								) : null}
							</p>
							{record ? (
								<RecordDetails
									record={record}
									details={details}
									className="text-xs"
								/>
							) : (
								<p className="truncate text-xs text-muted-foreground">{details}</p>
							)}
						</div>
					</div>
					<span className="grid justify-items-end gap-0.5 text-right tabular-nums">
						<span className={cn("font-medium", classForCurrency(payment.amount))}>
							{formatMoney(payment)}
						</span>
						{payment.currency ? (
							<span className="text-[0.6875rem] text-muted-foreground">
								{formatCurrency(payment.amount)}
							</span>
						) : null}
					</span>
					<span />
				</>
			)
		},
		[recordsById, rowCheckbox, onOpenRecord],
	)

	const choose = async (statement: Statement) => {
		resetApiErrors()
		setDraft({
			statement,
			payments: selected,
			shares: fitSettlement(draft?.shares ?? selected, statement),
		})
		setIsChoosing(false)
	}

	const setShare = (index: number, share: Money) => {
		resetApiErrors()
		setDraft(
			current =>
				current && {
					...current,
					shares: atStatementRate(
						current.shares.map((item, at) => (at === index ? share : item)),
						current.statement,
						moneyLeft(current.statement),
					),
				},
		)
	}

	const settle = ({ statement, payments, shares }: Draft) =>
		run(async () => {
			try {
				await settleExpectedPayments(
					statement.id,
					payments.map(({ payment_id, record_id, revision }, index) => ({
						payment_id,
						record_id,
						revision,
						...(shares[index] ?? { amount: 0 }),
					})),
				)
				setDraft(null)
				setSelectedIds([])
				toast.success("Settlement saved.")
			} catch (cause) {
				if (cause instanceof ConflictError) {
					setDraft(null)
					toast.error(cause.message)
				} else failSave(cause, "Unable to settle these Expected Payments.")
			}
			return false
		})

	return (
		<>
			<SheetHeader className="gap-1 border-b p-4 md:px-6">
				<SheetTitle className="pr-8 text-base break-words">{person}</SheetTitle>
				<SheetDescription className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
					<span>{pluralize(payments.length, "payment")}</span>
					<span className="inline-flex items-baseline gap-1.5">
						{owed_to_me && i_owe ? "Net" : i_owe ? "You owe" : "Owes you"}{" "}
						<span className={cn("text-sm font-semibold", classForCurrency(net))}>
							{formatCurrency(owed_to_me && i_owe ? net : Math.abs(net))}
						</span>
					</span>
				</SheetDescription>
			</SheetHeader>

			{draft ? (
				<SettlementForm
					draft={draft}
					recordsById={recordsById}
					locked={locked}
					errorsOf={getApiFieldErrors}
					onShare={setShare}
					onOpenStatement={onOpenStatement}
					onChange={() => setIsChoosing(true)}
					onBack={() => setDraft(null)}
					onSubmit={() => void settle(draft)}
				/>
			) : (
				<>
					<div
						ref={setScrollElement}
						className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:px-6"
					>
						<DataTable
							data={payments}
							columns={PAYMENT_COLUMNS}
							mobileRow={paymentRow}
							selectedIds={selectedIds}
							loading={recordsQuery === undefined}
							listHeader={
								<>
									<span className="flex w-6 shrink-0 justify-center">
										{allCheckbox}
									</span>
									<span className="flex-1">Record</span>
									{selected.length ? (
										<span className="text-xs font-normal text-muted-foreground tabular-nums">
											{selected.length} of {payments.length} selected
										</span>
									) : null}
								</>
							}
							layout="list"
							virtualize
							scrollElement={scrollElement}
							onRowClick={payment => onOpenRecord(payment.record_id)}
						/>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm md:px-6">
						<span className="min-w-0 font-medium tabular-nums" aria-live="polite">
							{selected.length
								? selectedNet
									? `${selected.length} selected · ${formatCurrency(selectedNet)}`
									: "Payments cancel out"
								: null}
						</span>
						<div className="ml-auto flex items-center gap-2">
							{selected.length ? (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={clearSelection}
								>
									Clear
								</Button>
							) : null}
							<Button
								disabled={!selectedNet || !unsuitable}
								onClick={() => setIsChoosing(true)}
							>
								Settle with Statement
							</Button>
						</div>
					</div>
				</>
			)}

			<StatementSearchSheet
				title="Settle with Statement"
				target={target}
				filters={{
					is_unallocated: true,
					exclude_ids: unsuitable,
					start_date: defaultFilterStartDate ?? undefined,
				}}
				isOpen={isChoosing}
				setIsOpen={setIsChoosing}
				handler={choose}
			/>
			{editingRecord ? (
				<RecordEditorDialog
					record={editingRecord}
					statements={editingRecord.statements}
					categories={categories ?? []}
					container={container}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) onCloseRecord()
					}}
				/>
			) : null}
			{openStatement ? (
				<StatementDialog
					statement={openStatement}
					container={container}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) onCloseStatement()
					}}
				/>
			) : null}
		</>
	)
}

function SettlementForm({
	draft,
	recordsById,
	locked,
	errorsOf,
	onShare,
	onOpenStatement,
	onChange,
	onBack,
	onSubmit,
}: {
	draft: Draft
	recordsById: Map<string, Record>
	locked: boolean
	errorsOf: (path: string) => FieldErrorItem[]
	onShare: (index: number, share: Money) => void
	onOpenStatement: (statement: Statement) => void
	onChange: () => void
	onBack: () => void
	onSubmit: () => void
}) {
	const { statement, payments, shares } = draft
	const total = settlementNet(shares, statement)
	const left = moneyLeft(statement)
	const partly = round2(left.amount) !== round2(statement.amount)

	return (
		<form
			className="flex min-h-0 flex-1 flex-col"
			onSubmit={event => {
				event.preventDefault()
				onSubmit()
			}}
		>
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:px-6">
				<PreviewSections className="[&>section]:gap-3 [&>section]:py-4">
					<PreviewSection
						title="Statement"
						action={
							<Button
								type="button"
								variant="outline"
								size="sm"
								className="w-fit"
								onClick={onChange}
							>
								Change
							</Button>
						}
					>
						<div className="overflow-hidden rounded-lg border bg-muted/40">
							<button
								type="button"
								aria-label={`Open ${statement.description || "No description"}`}
								className="flex w-full min-w-0 cursor-pointer items-start gap-3 px-3.5 py-3 text-left outline-none transition-colors duration-150 ease-out hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted"
								onClick={() => onOpenStatement(statement)}
							>
								<BankMark bank={statement.account.bank} />
								<span className="grid min-w-0 flex-1 gap-0.5">
									<span className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-1">
										<span className="min-w-0 text-sm leading-5 font-medium break-words">
											{statement.description || "No description"}
										</span>
										{statement.is_pending ? (
											<Badge variant="pending" className="shrink-0">
												Pending
											</Badge>
										) : null}
									</span>
									<span className="min-w-0 text-xs text-muted-foreground">
										{statement.account.name} ·{" "}
										<span className="whitespace-nowrap">
											{formatRowTime(statement.datetime, false)}
										</span>
										<NativeAmount statement={statement} />
									</span>
								</span>
								<span className="grid shrink-0 justify-items-end gap-0.5 text-right tabular-nums">
									<span
										className={cn(
											"text-sm leading-5 font-medium whitespace-nowrap",
											classForCurrency(left.amount),
										)}
									>
										{formatMoney(left)}
									</span>
									<span className="text-[0.6875rem] whitespace-nowrap text-muted-foreground">
										{left.currency
											? formatCurrency(left.amount)
											: partly
												? `of ${formatCurrency(statement.amount)}`
												: "Unallocated"}
									</span>
								</span>
							</button>
						</div>
					</PreviewSection>

					<PreviewSection title="Expected Payments">
						<div className="flex flex-col gap-2">
							{payments.map((payment, index) => (
								<ShareField
									key={payment.id}
									id={`share_${index}`}
									payment={payment}
									record={recordsById.get(payment.record_id)}
									share={shares[index] ?? { amount: 0 }}
									statement={statement}
									errors={errorsOf(`items.${index}.amount`)}
									nativeErrors={errorsOf(`items.${index}.native_amount`)}
									onChange={share => onShare(index, share)}
								/>
							))}
							<FieldError errors={[...errorsOf("items"), ...errorsOf("statement")]} />
						</div>
					</PreviewSection>
				</PreviewSections>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm md:px-6">
				<span className="tabular-nums" aria-live="polite">
					<span className="font-medium">{formatMoney(total)}</span>
					<span className="text-muted-foreground">
						{" of "}
						{formatMoney(total.currency ? left : { amount: left.amount })}
					</span>
				</span>
				<div className="flex items-center gap-2">
					<Button type="button" variant="ghost" disabled={locked} onClick={onBack}>
						Back
					</Button>
					<Button type="submit" disabled={locked || !total.amount}>
						<IconifyIcon icon="lucide:check" data-icon="inline-start" />
						Settle
					</Button>
				</div>
			</div>
		</form>
	)
}

/** Typed as a plain amount; the payment gives it its sign. */
function ShareField({
	id,
	payment,
	record,
	share,
	statement,
	errors,
	nativeErrors,
	onChange,
}: {
	id: string
	payment: OutstandingPayment
	record?: Record
	share: Money
	statement: Statement
	errors: FieldErrorItem[]
	nativeErrors: FieldErrorItem[]
	onChange: (share: Money) => void
}) {
	const sign = payment.amount < 0 ? -1 : 1
	const { currency } = payment
	const field = {
		ariaLabel: `Amount for ${payment.record_title}`,
		min: 0,
		suffix: `of ${formatMoney(positiveMoney(payment))}`,
		errors,
	}

	return (
		<AllocationEditCard
			media={record ? <Icon {...record.category} size={14} /> : undefined}
			title={payment.record_title}
			badge={<NettedBadge statement={statement} allocated={payment.amount} />}
			details={
				<>
					{sign < 0 ? "You owe" : "Owes you"} ·{" "}
					<span className="whitespace-nowrap">
						{formatRowTime(payment.record_datetime, false)}
					</span>
					{payment.due_date ? (
						<>
							{" · "}
							<DueDate date={payment.due_date} />
						</>
					) : null}
					{payment.notes ? ` · ${payment.notes}` : null}
				</>
			}
			invalid={!!errors.length || !!nativeErrors.length}
		>
			{!currency ? (
				<AmountField
					{...field}
					id={id}
					value={Math.abs(share.amount)}
					max={Math.abs(payment.amount)}
					onChange={amount => onChange({ amount: amount * sign })}
					onClear={() => onChange({ amount: 0 })}
				/>
			) : (
				<ForeignAmountField
					{...field}
					id={id}
					nativeId={`native_${id}`}
					currency={currency}
					amount={Math.abs(share.amount)}
					native={Math.abs(share.native_amount ?? 0) || undefined}
					nativeErrors={nativeErrors}
					max={Math.abs(payment.native_amount ?? 0)}
					onNativeChange={(native = 0) =>
						onChange({
							currency,
							native_amount: native * sign,
							amount: sgdAtRate(native * sign, payment) ?? 0,
						})
					}
					onAmountChange={
						statement.currency === currency
							? undefined
							: amount => onChange({ ...share, amount: amount * sign })
					}
				/>
			)}
		</AllocationEditCard>
	)
}
