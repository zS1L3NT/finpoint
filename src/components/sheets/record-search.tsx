import { useEffect, useState } from "react"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import SearchSheetShell from "@/components/sheets/search-sheet-shell"
import { PendingBadge, RecordDetails } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { classForCurrency, cn, formatCurrency, parseDatetime, pluralize, round2 } from "@/lib/utils"
import { listRecords, type RecordFilters } from "@/logic/records"
import type { Record } from "@/types"

const WIDEN = {
	older: {
		icon: "lucide:history",
		label: "Include older",
		short: "Older",
		empty: "Search older Records too",
	},
	all: {
		icon: "lucide:calendar-range",
		label: "All dates",
		short: "All",
		empty: "Search Records from all dates",
	},
}

export default function RecordSearchSheet({
	title,
	description,
	placeholder,
	filters,
	target,
	widen = "older",
	isOpen,
	setIsOpen,
	handler,
	onSelectMany,
	trigger,
}: {
	title: string
	description?: string
	placeholder?: string
	filters?: RecordFilters
	/** Amount being attached; Records whose remaining amount equals it are surfaced first. */
	target?: number
	/** What the date toggle widens to: "older" drops only `start_date`; "all" drops the whole range. */
	widen?: "older" | "all"
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	/** Single-pick callback (clicks act immediately). */
	handler?: (record: Record) => Promise<void>
	/** Multi-pick callback (rows toggle selection; footer confirms in one batch). */
	onSelectMany?: (records: Record[]) => Promise<void>
	trigger?: React.ReactNode
}) {
	const multiple = !!onSelectMany
	const [widened, setWidened] = useState(false)
	const [attachingId, setAttachingId] = useState<string | null>(null)
	const [selected, setSelected] = useState<Record[]>([])
	const submitLock = useSubmitLock(isOpen)
	useEffect(() => {
		if (!isOpen) {
			setWidened(false)
			setAttachingId(null)
			setSelected([])
		}
	}, [isOpen])
	const excludeBudgetId = filters?.exclude_budget_id ?? null
	const startDate = widened ? null : (filters?.start_date ?? null)
	const endDate = widened && widen === "all" ? null : (filters?.end_date ?? null)
	const canWiden =
		widen === "all" ? !!(filters?.start_date || filters?.end_date) : !!filters?.start_date
	const isAllocated = filters?.is_allocated

	const remainingOf = (record: Record) => round2(record.amount - record.allocated_amount)
	const isMatch = (record: Record) =>
		target !== undefined && target !== 0 && remainingOf(record) === round2(target)
	const selectedIds = new Set(selected.map(record => record.id))
	const selectedAmount = round2(selected.reduce((sum, record) => sum + record.amount, 0))

	const toggleRecord = (record: Record) =>
		setSelected(prev =>
			prev.some(item => item.id === record.id)
				? prev.filter(item => item.id !== record.id)
				: [...prev, record],
		)

	const confirmSelection = () =>
		submitLock.run(async () => {
			if (!onSelectMany || !selected.length) return false
			try {
				await onSelectMany(selected)
				return true
			} catch {
				return false
			}
		})

	return (
		<SearchSheetShell
			title={title}
			description={matches =>
				description ? (
					description
				) : target !== undefined ? (
					<>
						Allocating{" "}
						<span className="font-medium text-foreground tabular-nums">
							{formatCurrency(target)}
						</span>
						{matches
							? ` · ${pluralize(matches, "Record")} with exactly this amount remaining`
							: ". Select the Record it belongs to."}
					</>
				) : (
					"Select the Record to attach."
				)
			}
			searchLabel="Search records"
			placeholder={placeholder ?? "Search title, people, location..."}
			empty="No matching Records."
			isOpen={isOpen}
			setIsOpen={setIsOpen}
			read={query =>
				listRecords({
					query,
					exclude_budget_id: excludeBudgetId,
					start_date: startDate,
					end_date: endDate,
					is_allocated: isAllocated,
				})
			}
			filterKey={`${widened}|${excludeBudgetId ?? ""}|${startDate ?? ""}|${endDate ?? ""}|${isAllocated ?? ""}`}
			isMatch={isMatch}
			widen={
				canWiden
					? {
							...WIDEN[widen],
							pressed: widened,
							onToggle: () => setWidened(value => !value),
						}
					: undefined
			}
			renderRow={(record, match) => (
				<RecordOption
					record={record}
					remaining={remainingOf(record)}
					showAllocation={target !== undefined}
					match={match}
					selectable={multiple}
					checked={selectedIds.has(record.id)}
					busy={attachingId === record.id}
					disabled={multiple ? submitLock.locked : attachingId !== null}
					onSelect={async () => {
						if (multiple) {
							toggleRecord(record)
							return
						}
						if (!handler) return
						setAttachingId(record.id)
						try {
							await handler(record)
						} finally {
							setAttachingId(null)
						}
					}}
				/>
			)}
			footer={
				multiple ? (
					<div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm md:px-6">
						<span className="min-w-0 tabular-nums" aria-live="polite">
							{selected.length ? (
								<span className="font-medium text-foreground">
									{selected.length} selected · {formatCurrency(selectedAmount)}
								</span>
							) : (
								<span className="text-muted-foreground">
									Select Records to attach
								</span>
							)}
						</span>
						<div className="flex items-center gap-2">
							{selected.length ? (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={submitLock.locked}
									onClick={() => setSelected([])}
								>
									Clear
								</Button>
							) : null}
							<Button
								type="button"
								disabled={!selected.length || submitLock.locked}
								onClick={() => void confirmSelection()}
							>
								{selected.length
									? `Attach ${pluralize(selected.length, "Record")}`
									: "Attach Records"}
							</Button>
						</div>
					</div>
				) : null
			}
			trigger={trigger}
		/>
	)
}

function RecordOption({
	record,
	remaining,
	showAllocation,
	match,
	selectable,
	checked,
	busy,
	disabled,
	onSelect,
}: {
	record: Record
	remaining: number
	showAllocation: boolean
	match: boolean
	selectable: boolean
	checked: boolean
	busy: boolean
	disabled: boolean
	onSelect: () => void
}) {
	const progress =
		record.amount === 0 ? 0 : Math.min(Math.abs(record.allocated_amount / record.amount), 1)
	const date = parseDatetime(record.datetime)
	return (
		<button
			type="button"
			role={selectable ? "checkbox" : undefined}
			aria-checked={selectable ? checked : undefined}
			disabled={disabled}
			onClick={onSelect}
			className={cn(
				"group grid w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-muted active:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none disabled:cursor-default",
				selectable
					? "grid-cols-[auto_auto_minmax(0,1fr)_auto]"
					: "grid-cols-[auto_minmax(0,1fr)_auto]",
				checked && "bg-muted/70",
				match && "bg-emerald-500/5 ring-1 ring-emerald-500/30 ring-inset",
				disabled && !busy && "opacity-60",
			)}
		>
			{selectable ? (
				<span
					aria-hidden="true"
					className={cn(
						"flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150 ease-out",
						checked
							? "border-primary bg-primary text-primary-foreground"
							: "border-input dark:bg-input/30",
					)}
				>
					{checked ? <IconifyIcon icon="lucide:check" className="size-3" /> : null}
				</span>
			) : null}
			<Icon icon={record.category.icon} color={record.category.color} size={16} />
			<span className="min-w-0">
				<span className="flex items-center gap-1.5">
					<span className="truncate text-sm font-medium">{record.title}</span>
					{showAllocation ? (
						match ? (
							<Badge className="shrink-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
								Exact match
							</Badge>
						) : null
					) : (
						<PendingBadge record={record} />
					)}
				</span>
				<RecordDetails
					record={record}
					details={[
						date.isValid ? date.toFormat("d MMM yyyy") : record.datetime,
						record.subtitle,
					]
						.filter(Boolean)
						.join(" · ")}
					className="text-xs"
				/>
				{showAllocation ? (
					<span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-muted group-hover:bg-background">
						<span
							className="block h-full rounded-full bg-foreground/50"
							style={{ width: `${progress * 100}%` }}
						/>
					</span>
				) : null}
			</span>
			<span className="grid justify-items-end gap-0.5">
				<span
					className={cn(
						"text-sm font-semibold tabular-nums",
						classForCurrency(record.amount),
					)}
				>
					{formatCurrency(record.amount)}
				</span>
				{showAllocation ? (
					<span className="text-[0.6875rem] text-muted-foreground tabular-nums">
						{busy ? (
							<IconifyIcon
								icon="lucide:loader-circle"
								className="size-3 animate-spin"
							/>
						) : remaining !== 0 ? (
							`${formatCurrency(Math.abs(remaining))} left`
						) : record.pending_statement_count ? (
							"Awaiting bank statement"
						) : (
							"Fully allocated"
						)}
					</span>
				) : null}
			</span>
		</button>
	)
}
