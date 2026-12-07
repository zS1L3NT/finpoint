import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useRef, useState } from "react"
import {
	AllocationList,
	allocatedOf,
	PreviewHeader,
	PreviewItem,
	PreviewSection,
	PreviewSections,
} from "@/components/dialogs/item-preview"
import { PendingStatementForm } from "@/components/dialogs/pending-statement"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime, PendingBadge, RecordDetails } from "@/components/table/record-columns"
import { StatementBadges } from "@/components/table/statement-columns"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { bankMeta } from "@/lib/banks"
import { themeColor } from "@/lib/palette"
import { classForCurrency, cn, formatCurrency, parseDatetime, round2 } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { listCategories } from "@/logic/categories"
import { getStatement, type StatementDetail } from "@/logic/statements"
import type { Statement } from "@/types"

/**
 * A Statement in a modal, read-only, with its allocated Records. A Pending Statement's Edit swaps
 * the same modal to its form; imported Statements change only by importing again.
 */
export default function StatementDialog({
	statement,
	isOpen,
	setIsOpen: onOpenChange,
	container,
}: {
	statement: Statement
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	/** Where the dialog mounts: the sheet it was opened from, when there is one. */
	container?: HTMLElement | null
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [mode, setMode] = useState<"view" | "edit">("view")
	// Whether this opening has been to the form, so the preview hands focus back to Edit.
	const [hasEdited, setHasEdited] = useState(false)
	const editButton = useRef<HTMLButtonElement>(null)
	const popup = useRef<HTMLDivElement>(null)
	const { locked, run } = useSubmitLock(isOpen && mode === "edit")
	const accounts = useLiveQuery(() => listAccounts(), [])
	const categories = useLiveQuery(() => listCategories(), []) ?? []
	// The preview follows saves, from this form or another tab, as they land.
	const live = useLiveQuery(() => getStatement(statement.id).catch(() => null), [statement.id])
	const current: StatementDetail = live ?? { ...statement, records: [] }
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
					// A Pending one opens on Edit; an imported one has no action, so the dialog itself
					// takes focus rather than its first Record row.
					initialFocus={
						mode === "view" ? (current.is_pending ? editButton : popup) : undefined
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
						/>
					) : (
						<>
							<StatementDialogHeader
								statement={current}
								label="Edit Pending Statement"
								compact
							/>
							<PendingStatementForm
								statement={current}
								accounts={accounts}
								locked={locked}
								run={run}
								focusFirstField
								onDone={() => setMode("view")}
								onDeleted={() => setIsOpen(false)}
								// Allocations change from a Record or the Allocator, so here they stay read-only.
								aside={<StatementAllocations statement={current} />}
							/>
						</>
					)}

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
				<span className={classForCurrency(statement.amount)}>
					{formatCurrency(statement.amount)}
				</span>
			}
			compact={compact}
		/>
	)
}

/** What a row opens: the Statement and the Records it is allocated to. */
function StatementPreview({
	statement,
	editButton,
	focusEdit,
	onEdit,
	onOpenRecord,
}: {
	statement: StatementDetail
	editButton: React.RefObject<HTMLButtonElement | null>
	/** Back from the form: Edit takes focus again, where the Save or Cancel press left off. */
	focusEdit: boolean
	onEdit: () => void
	onOpenRecord?: (record: StatementDetail["records"][number]) => void
}) {
	useEffect(() => {
		if (focusEdit) editButton.current?.focus()
	}, [focusEdit, editButton])

	const when = parseDatetime(statement.datetime)
	// Midnight means "no time recorded".
	const time =
		when.isValid && when.toFormat("h:mm a") !== "12:00 AM" ? when.toFormat("h:mm a") : null

	return (
		<>
			<StatementDialogHeader statement={statement} label="Statement" />

			<DialogBody>
				{/* Back from the form, the preview fades in where it was; opening, the popup enters whole. */}
				{/* One column: the facts, then the Allocations. The header carries the description and amount. */}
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
							<PreviewItem
								icon={statement.is_pending ? "lucide:clock" : "lucide:circle-check"}
								label="Status"
							>
								{statement.is_pending ? (
									<span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
										Pending
										<span className="text-xs text-muted-foreground">
											Awaiting confirmation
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

			{/* Imported Statements are read-only; the corner X and Escape close. */}
			{statement.is_pending ? (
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

/** The Records this Statement is allocated to, in the same place in both modes. */
function StatementAllocations({
	statement,
	onOpenRecord,
}: {
	statement: StatementDetail
	onOpenRecord?: (record: StatementDetail["records"][number]) => void
}) {
	return (
		<PreviewSection
			title="Record allocations"
			description={allocatedOf(
				round2(statement.amount - statement.allocable_amount),
				statement.amount,
				statement.records.length,
				"Record",
			)}
		>
			<AllocationList
				items={statement.records}
				noun="record"
				empty="No Records allocated. Allocate this Statement from a Record or the Allocator."
				render={record => ({
					media: <Icon {...record.category} size={14} />,
					title: record.title,
					badge: <PendingBadge record={record} />,
					// The Records list's line: Monthly Budget, who and where, then when.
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
