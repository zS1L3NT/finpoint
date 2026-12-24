import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useRef, useState } from "react"
import CurrencyParts from "@/components/currency-parts"
import { ChooseRateDialog } from "@/components/dialogs/foreign-values"
import {
	AllocationList,
	allocatedOf,
	PreviewHeader,
	PreviewItem,
	PreviewSection,
	PreviewSections,
} from "@/components/dialogs/item-preview"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import { StatementEntryForm } from "@/components/dialogs/statement-entry"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime, IncompleteBadge, RecordDetails } from "@/components/table/record-columns"
import { StatementBadges } from "@/components/table/statement-columns"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { bankMeta } from "@/lib/banks"
import { formatNative, formatRate } from "@/lib/currencies"
import { themeColor } from "@/lib/palette"
import { classForCurrency, cn, formatCurrency, hasTime, parseDatetime, round2 } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { listCategories } from "@/logic/categories"
import { type RateSource, rateSources } from "@/logic/foreign-values"
import { getStatement, type StatementDetail } from "@/logic/statements"
import type { Statement } from "@/types"

export default function StatementDialog({
	statement,
	isOpen,
	setIsOpen: onOpenChange,
	container,
}: {
	statement: Statement
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	container?: HTMLElement | null
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [mode, setMode] = useState<"view" | "edit">("view")
	const [hasEdited, setHasEdited] = useState(false)
	const editButton = useRef<HTMLButtonElement>(null)
	const popup = useRef<HTMLDivElement>(null)
	const { locked, run } = useSubmitLock(isOpen && mode === "edit")
	const accounts = useLiveQuery(() => listAccounts(), [])
	const categories = useLiveQuery(() => listCategories(), []) ?? []
	const live = useLiveQuery(() => getStatement(statement.id).catch(() => null), [statement.id])
	const current: StatementDetail = live ?? { ...statement, records: [] }
	const manual = current.account.origin === "manual"
	const [choosing, setChoosing] = useState<RateSource[]>()
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()

	return (
		<Dialog
			open={open}
			onOpenChangeComplete={onOpenChangeComplete}
			onOpenChange={isOpen => {
				setIsOpen(isOpen)
				if (isOpen) {
					setMode("view")
					setHasEdited(false)
				}
			}}
		>
			{live === undefined || accounts === undefined ? null : (
				<DialogContent
					container={container}
					ref={popup}
					// Focus the dialog instead of its first Record when there is no Edit action.
					initialFocus={
						mode === "view"
							? current.is_pending || manual
								? editButton
								: popup
							: undefined
					}
					className={mode === "view" ? "md:max-w-2xl" : "md:max-w-4xl"}
				>
					{mode === "view" ? (
						<StatementPreview
							statement={current}
							editButton={editButton}
							focusEdit={hasEdited}
							onEdit={() => {
								setHasEdited(true)
								setMode("edit")
							}}
							onOpenRecord={handleEdit}
							onChooseRate={async () => setChoosing(await rateSources(current.id))}
						/>
					) : (
						<>
							<StatementDialogHeader
								statement={current}
								label="Edit Statement"
								compact
							/>
							<StatementEntryForm
								statement={current}
								accounts={accounts.filter(
									a =>
										(a.origin === "manual") === manual &&
										(!a.closed_at || a.id === current.account.id),
								)}
								locked={locked}
								run={run}
								focusFirstField
								onDone={() => setMode("view")}
								onDeleted={() => setIsOpen(false)}
								aside={<StatementAllocations statement={current} />}
							/>
						</>
					)}

					{choosing ? (
						<ChooseRateDialog
							statement={current}
							sources={choosing}
							isOpen
							setIsOpen={isOpen => {
								if (!isOpen) setChoosing(undefined)
							}}
							container={container}
						/>
					) : null}

					{editingRecord ? (
						<RecordEditorDialog
							record={editingRecord}
							statements={editingRecord.statements}
							categories={categories}
							isOpen
							setIsOpen={isOpen => {
								if (!isOpen) setEditingRecord(null)
							}}
							container={container}
						/>
					) : null}
				</DialogContent>
			)}
		</Dialog>
	)
}

function StatementDialogHeader({
	statement,
	label,
	compact,
}: {
	statement: Statement
	label: string
	compact?: boolean
}) {
	const bank = bankMeta(statement.account.bank)
	const native = formatNative(statement)
	return (
		<PreviewHeader
			media={
				<span
					aria-hidden="true"
					className="grid size-11 shrink-0 place-items-center rounded-md text-xs font-bold text-white"
					style={{ backgroundColor: themeColor(bank.color) }}
				>
					{bank.short}
				</span>
			}
			label={label}
			title={statement.description || "No description"}
			badge={<StatementBadges statement={statement} showUnallocated={false} />}
			amount={
				<span className="grid gap-1.5">
					<span className={classForCurrency(statement.amount)}>
						{formatCurrency(statement.amount)}
					</span>
					{native ? (
						<span className="text-sm leading-none font-medium tracking-normal text-muted-foreground tabular-nums">
							{native}
						</span>
					) : null}
				</span>
			}
			compact={compact}
		/>
	)
}

function StatementPreview({
	statement,
	editButton,
	focusEdit,
	onEdit,
	onOpenRecord,
	onChooseRate,
}: {
	statement: StatementDetail
	editButton: React.RefObject<HTMLButtonElement | null>
	focusEdit: boolean
	onEdit: () => void
	onOpenRecord?: (record: StatementDetail["records"][number]) => void
	onChooseRate: () => void
}) {
	useEffect(() => {
		if (focusEdit) editButton.current?.focus()
	}, [focusEdit, editButton])

	const when = parseDatetime(statement.datetime)
	const rate = formatRate(statement)
	const time = when.isValid && hasTime(when) ? when.toFormat("h:mm a") : null

	return (
		<>
			<StatementDialogHeader statement={statement} label="Statement" />

			<DialogBody>
				<PreviewSections
					className={cn(focusEdit && "fade-in animate-in duration-150 ease-out")}
				>
					<PreviewSection title="Statement information">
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
									statement.datetime
								)}
							</PreviewItem>
							<PreviewItem icon="lucide:landmark" label="Account">
								<span className="grid gap-0.5">
									{statement.account.name}
									<span className="text-xs text-muted-foreground">
										{bankMeta(statement.account.bank).label}
									</span>
								</span>
							</PreviewItem>
							{rate ? (
								<PreviewItem icon="lucide:arrow-left-right" label="Exchange rate">
									<span className="grid justify-items-start gap-0.5">
										{statement.rate && statement.rate.parts.length > 1 ? (
											<CurrencyParts parts={statement.rate.parts} rates />
										) : (
											<span className="tabular-nums">{rate}</span>
										)}
										{statement.rate?.refund_of ? (
											<span className="text-xs text-muted-foreground">
												Refund of {statement.rate.refund_of}
											</span>
										) : null}
										{statement.rate?.can_choose ? (
											<Button
												type="button"
												variant="link"
												size="sm"
												className="h-auto border-0 px-0"
												onClick={onChooseRate}
											>
												{statement.amount > 0
													? statement.rate.refund_of
														? "Change refund"
														: "Mark as refund"
													: "Change exchange"}
											</Button>
										) : null}
									</span>
								</PreviewItem>
							) : null}
							<PreviewItem
								icon={statement.is_pending ? "lucide:clock" : "lucide:circle-check"}
								label="Status"
							>
								{statement.is_pending ? (
									<span className="grid gap-0.5">
										Pending
										<span className="text-xs text-muted-foreground">
											Awaiting bank import
										</span>
									</span>
								) : (
									"Confirmed"
								)}
							</PreviewItem>
						</dl>
					</PreviewSection>

					<StatementAllocations statement={statement} onOpenRecord={onOpenRecord} />
				</PreviewSections>
			</DialogBody>

			{statement.is_pending || statement.account.origin === "manual" ? (
				<DialogFooter>
					<Button ref={editButton} type="button" onClick={onEdit}>
						<IconifyIcon icon="lucide:pencil" data-icon="inline-start" />
						Edit
					</Button>
				</DialogFooter>
			) : null}
		</>
	)
}

function StatementAllocations({
	statement,
	onOpenRecord,
}: {
	statement: StatementDetail
	onOpenRecord?: (record: StatementDetail["records"][number]) => void
}) {
	return (
		<PreviewSection
			title="Record Allocations"
			description={allocatedOf(
				round2(statement.amount - statement.allocable_amount),
				statement.amount,
				statement.records.length,
				"Record",
			)}
		>
			<AllocationList
				items={statement.records}
				noun="Record"
				empty="No Records allocated."
				render={record => ({
					media: <Icon {...record.category} size={14} />,
					title: record.title,
					badge: <IncompleteBadge record={record} />,
					details: (
						<RecordDetails
							record={record}
							details={[record.subtitle, formatRowTime(record.datetime, false)]
								.filter(Boolean)
								.join(" · ")}
						/>
					),
					allocated: record.pivot.amount,
					amount: record.amount,
				})}
				onOpen={onOpenRecord}
			/>
		</PreviewSection>
	)
}
