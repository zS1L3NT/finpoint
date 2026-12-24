import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
	AllocationList,
	allocatedOf,
	BankMark,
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
import { getStatement, type StatementDetail } from "@/logic/statements"
import { linkTransfer, transferCandidates, unlinkTransfer } from "@/logic/transfers"
import { deleteFailureMessage } from "@/logic/validate"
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
	const current: StatementDetail = live ?? { ...statement, records: [], transfer: null }
	const manual = current.account.origin === "manual"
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
}: {
	statement: StatementDetail
	editButton: React.RefObject<HTMLButtonElement | null>
	focusEdit: boolean
	onEdit: () => void
	onOpenRecord?: (record: StatementDetail["records"][number]) => void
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
									<span className="tabular-nums">{rate}</span>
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

					<StatementTransfer statement={statement} />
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
	const own = round2(statement.amount - (statement.transfer_amount ?? 0))
	if (statement.transfer && !own) return null

	return (
		<PreviewSection
			title="Record Allocations"
			description={allocatedOf(
				round2(own - statement.allocable_amount),
				own,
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

function StatementTransfer({ statement }: { statement: StatementDetail }) {
	const [choosing, setChoosing] = useState(false)
	const { transfer } = statement
	const candidates =
		useLiveQuery(
			() =>
				statement.transfer_id || statement.allocation_count
					? []
					: transferCandidates(statement.id),
			[statement.id, statement.transfer_id, statement.allocation_count],
		) ?? []

	const save = async (operation: () => Promise<void>, message: string) => {
		try {
			await operation()
			setChoosing(false)
		} catch (cause) {
			toast.error(deleteFailureMessage(cause, message))
		}
	}

	if (transfer)
		return (
			<PreviewSection
				title="Transfer"
				description={
					transfer.cost
						? `${transfer.cost > 0 ? "Cost" : "Gained"} ${formatCurrency(Math.abs(transfer.cost))}`
						: undefined
				}
				action={
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() =>
							void save(
								() => unlinkTransfer(statement.id),
								"Unable to unlink this Transfer.",
							)
						}
					>
						<IconifyIcon icon="lucide:unlink" />
						Unlink
					</Button>
				}
			>
				<div className="flex items-start gap-3 rounded-lg border bg-muted/40 px-3.5 py-3">
					<TransferSide statement={transfer.statement} />
				</div>
			</PreviewSection>
		)
	if (!candidates.length) return null

	return (
		<PreviewSection
			title="Transfer"
			action={
				<Button
					type="button"
					variant="outline"
					size="sm"
					aria-expanded={choosing}
					onClick={() => setChoosing(open => !open)}
				>
					<IconifyIcon icon="lucide:link" />
					Link other side
				</Button>
			}
		>
			{choosing ? (
				<ul
					aria-label="Other side"
					className="fade-in max-h-64 animate-in divide-y overflow-y-auto rounded-lg border bg-muted/40 duration-150 ease-out"
				>
					{candidates.map(candidate => (
						<li key={candidate.id}>
							<button
								type="button"
								className="flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left outline-none transition-colors duration-150 ease-out hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
								onClick={() =>
									void save(
										() => linkTransfer(statement.id, candidate.id),
										"Unable to link these Statements.",
									)
								}
							>
								<TransferSide statement={candidate} />
							</button>
						</li>
					))}
				</ul>
			) : null}
		</PreviewSection>
	)
}

function TransferSide({ statement }: { statement: Statement }) {
	const native = formatNative(statement)
	return (
		<>
			<BankMark bank={statement.account.bank} />
			<span className="grid min-w-0 flex-1 gap-0.5">
				<span className="text-sm leading-5 font-medium break-words">
					{statement.description || "No description"}
				</span>
				<span className="text-xs text-muted-foreground">
					{statement.account.name} · {formatRowTime(statement.datetime, false)}
				</span>
			</span>
			<span className="grid shrink-0 justify-items-end gap-0.5 tabular-nums">
				<span
					className={cn(
						"text-sm leading-5 font-medium",
						classForCurrency(statement.amount),
					)}
				>
					{formatCurrency(statement.amount)}
				</span>
				{native ? <span className="text-xs text-muted-foreground">{native}</span> : null}
			</span>
		</>
	)
}
