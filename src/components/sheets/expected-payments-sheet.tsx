"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { NettedBadge } from "@/components/dialogs/item-preview"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import DueDate from "@/components/due-date"
import AmountField from "@/components/form/amount-field"
import ForeignAmountField from "@/components/form/foreign-amount-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import StatementSearchSheet from "@/components/sheets/statement-search"
import { formatRowTime } from "@/components/table/record-columns"
import { useTableSelection } from "@/components/table/use-table-selection"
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
import { classForCurrency, cn, formatCurrency, parseDatetime, pluralize } from "@/lib/utils"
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
import { ConflictError, type RecordDetail } from "@/logic/records"
import type { Statement } from "@/types"

/** One person's Expected Payments, settled against a Statement. */
export default function ExpectedPaymentsSheet({ people }: { people: PersonPayments[] }) {
	const router = useRouter()
	const { params, setParams } = useUrlParams()
	const isMobile = useIsMobile()
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()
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
				onEscapeKeyDown={event => editingRecord && event.preventDefault()}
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
						onOpenRecord={id => void handleEdit({ id })}
						onCloseRecord={() => setEditingRecord(null)}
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
	onOpenRecord,
	onCloseRecord,
}: {
	group: PersonPayments
	container: HTMLElement | null
	editingRecord: RecordDetail | null
	onOpenRecord: (id: string) => void
	onCloseRecord: () => void
}) {
	const { person, owed_to_me, i_owe, net, payments } = group
	const categories = useLiveQuery(() => listCategories(), [])
	const defaultFilterStartDate = useDefaultFilterStartDate()
	const [selectedIds, setSelectedIds] = useState<string[]>([])
	const [isChoosing, setIsChoosing] = useState(false)
	const [draft, setDraft] = useState<Draft | null>(null)
	const { getApiFieldErrors, resetApiErrors, failSave } = useApiFormErrors()
	const { locked, run } = useSubmitLock(true)

	const { allCheckbox, rowCheckbox } = useTableSelection<OutstandingPayment>({
		rows: payments,
		selectedIds,
		setSelectedIds,
		rowLabel: payment => `Select ${payment.record_title}`,
		allLabel: "Select all Expected Payments",
		groupLabel: key => key,
		targetClassName: "after:-inset-3.5",
	})
	const selected = payments.filter(payment => selectedIds.includes(payment.id))
	const selectedNet = sumMoney(selected).amount
	const target = draft ? settlementNet(draft.shares, draft.statement).amount : selectedNet
	const unsuitable = useLiveQuery(() => (target ? statementsAgainst(target) : []), [target])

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
			<SheetHeader className="gap-3 border-b px-4 py-4 md:px-6 md:py-5">
				<SheetTitle className="pr-8 text-base font-semibold break-words">
					{person}
				</SheetTitle>
				<SheetDescription className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
					<span>{pluralize(payments.length, "payment")}</span>
					<span className="inline-flex items-baseline gap-2">
						{owed_to_me && i_owe ? "Net" : i_owe ? "You owe" : "Owes you"}{" "}
						<span
							className={cn(
								"text-lg font-semibold tracking-tight",
								classForCurrency(net),
							)}
						>
							{formatCurrency(owed_to_me && i_owe ? net : Math.abs(net))}
						</span>
					</span>
				</SheetDescription>
			</SheetHeader>

			{draft ? (
				<SettlementForm
					draft={draft}
					locked={locked}
					errorsOf={getApiFieldErrors}
					onShare={setShare}
					onChange={() => setIsChoosing(true)}
					onBack={() => setDraft(null)}
					onSubmit={() => void settle(draft)}
				/>
			) : (
				<>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 md:px-6">
						{payments.length > 1 && (
							<div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
								<label className="flex min-h-8 cursor-pointer items-center gap-3 pl-3 font-medium text-foreground">
									{allCheckbox}Select all
								</label>
								<span className="pr-3 tabular-nums">
									{selected.length} of {payments.length} selected
								</span>
							</div>
						)}
						<ul className="divide-y divide-border overflow-hidden rounded-lg border">
							{payments.map(payment => (
								<PaymentRow
									key={payment.id}
									payment={payment}
									checkbox={rowCheckbox(payment)}
									onOpen={() => onOpenRecord(payment.record_id)}
								/>
							))}
						</ul>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm md:px-6">
						<span className="font-medium tabular-nums" aria-live="polite">
							{selected.length
								? selectedNet
									? formatCurrency(selectedNet)
									: "Payments cancel out"
								: null}
						</span>
						<Button
							disabled={!selectedNet || !unsuitable}
							className="ml-auto"
							onClick={() => setIsChoosing(true)}
						>
							Settle with Statement
						</Button>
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
		</>
	)
}

function PaymentRow({
	payment,
	checkbox,
	onOpen,
}: {
	payment: OutstandingPayment
	checkbox: React.ReactNode
	onOpen: () => void
}) {
	return (
		<li className="flex items-center gap-1 pr-1 transition-colors duration-150 ease-out hover:bg-muted/40 has-[[aria-checked=true]]:bg-muted/70">
			<label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-3">
				{checkbox}
				<span className="grid min-w-0 flex-1 gap-0.5">
					<span className="truncate text-sm font-medium">{payment.record_title}</span>
					<span className="truncate text-muted-foreground">
						{parseDatetime(payment.record_datetime).toFormat("d MMM yyyy")}
						{payment.due_date ? (
							<>
								{" · "}
								<DueDate date={payment.due_date} />
							</>
						) : null}
						{payment.notes ? ` · ${payment.notes}` : null}
					</span>
				</span>
				<span className="grid justify-items-end tabular-nums">
					<span className={cn("text-sm font-semibold", classForCurrency(payment.amount))}>
						{formatMoney(payment)}
					</span>
					{payment.currency ? (
						<span className="text-muted-foreground">
							{formatCurrency(payment.amount)}
						</span>
					) : null}
				</span>
			</label>
			<Button
				variant="ghost"
				size="icon"
				className="size-9 shrink-0 text-muted-foreground"
				aria-label={`Open ${payment.record_title}`}
				onClick={onOpen}
			>
				<IconifyIcon icon="lucide:arrow-up-right" />
			</Button>
		</li>
	)
}

function SettlementForm({
	draft,
	locked,
	errorsOf,
	onShare,
	onChange,
	onBack,
	onSubmit,
}: {
	draft: Draft
	locked: boolean
	errorsOf: (path: string) => FieldErrorItem[]
	onShare: (index: number, share: Money) => void
	onChange: () => void
	onBack: () => void
	onSubmit: () => void
}) {
	const { statement, payments, shares } = draft
	const total = settlementNet(shares, statement)
	const left = moneyLeft(statement)

	return (
		<form
			className="flex min-h-0 flex-1 flex-col"
			onSubmit={event => {
				event.preventDefault()
				onSubmit()
			}}
		>
			<div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain p-4 md:px-6">
				<div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-3">
					<span className="grid min-w-0 flex-1">
						<span className="truncate text-sm font-medium">
							{statement.description || "No description"}
						</span>
						<span className="truncate text-muted-foreground">
							{statement.account.name} · {formatRowTime(statement.datetime, false)}
						</span>
					</span>
					<Button type="button" variant="outline" size="sm" onClick={onChange}>
						Change
					</Button>
				</div>
				{payments.map((payment, index) => (
					<ShareField
						key={payment.id}
						id={`share_${index}`}
						payment={payment}
						share={shares[index] ?? { amount: 0 }}
						statement={statement}
						errors={errorsOf(`items.${index}.amount`)}
						nativeErrors={errorsOf(`items.${index}.native_amount`)}
						onChange={share => onShare(index, share)}
					/>
				))}
				<FieldError errors={[...errorsOf("items"), ...errorsOf("statement")]} />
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
	share,
	statement,
	errors,
	nativeErrors,
	onChange,
}: {
	id: string
	payment: OutstandingPayment
	share: Money
	statement: Statement
	errors: FieldErrorItem[]
	nativeErrors: FieldErrorItem[]
	onChange: (share: Money) => void
}) {
	const sign = payment.amount < 0 ? -1 : 1
	const { currency } = payment
	const field = {
		label: (
			<>
				<span className="min-w-0 truncate">{payment.record_title}</span>
				<NettedBadge statement={statement} allocated={payment.amount} />
				<span className="ml-auto shrink-0 font-normal text-muted-foreground">
					{sign < 0 ? "You owe" : "Owes you"}
				</span>
			</>
		),
		min: 0,
		suffix: `of ${formatMoney(positiveMoney(payment))}`,
		errors,
	}

	if (!currency)
		return (
			<AmountField
				{...field}
				id={id}
				value={Math.abs(share.amount)}
				max={Math.abs(payment.amount)}
				onChange={amount => onChange({ amount: amount * sign })}
				onClear={() => onChange({ amount: 0 })}
			/>
		)
	return (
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
	)
}
