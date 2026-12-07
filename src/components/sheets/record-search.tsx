import { useLiveQuery } from "dexie-react-hooks"
import { useDeferredValue, useEffect, useState } from "react"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
import { filterControlClass } from "@/components/table/filter-bar"
import { PendingBadge, RecordDetails } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { classForCurrency, cn, formatCurrency, parseDatetime, pluralize, round2 } from "@/lib/utils"
import { listRecords, type RecordFilters } from "@/logic/records"
import type { Record } from "@/types"

const PAGE = 40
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
	const [query, setQuery] = useState("")
	// Typing stays responsive; the list catches up at lower priority.
	const deferredQuery = useDeferredValue(query)
	const [widened, setWidened] = useState(false)
	const [limit, setLimit] = useState(PAGE)
	const [attachingId, setAttachingId] = useState<string | null>(null)
	const [selected, setSelected] = useState<Record[]>([])
	const [epoch, setEpoch] = useState(0)
	const submitLock = useSubmitLock(isOpen)
	useEffect(() => {
		if (!isOpen) {
			setEpoch(value => value + 1)
			setQuery("")
			setWidened(false)
			setLimit(PAGE)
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
	// Cache tag for the current filter set; readiness gates on the opening
	// epoch only, so prior rows stay mounted (dimmed) while a new read resolves.
	const queryKey = `${deferredQuery}|${widened}|${excludeBudgetId ?? ""}|${startDate ?? ""}|${endDate ?? ""}|${isAllocated ?? ""}`
	const data = useLiveQuery(async () => {
		if (!isOpen) return null
		const rows = await listRecords({
			query: deferredQuery || null,
			exclude_budget_id: excludeBudgetId,
			start_date: startDate,
			end_date: endDate,
			is_allocated: isAllocated,
		})
		return { epoch, key: queryKey, rows }
	}, [isOpen, epoch, deferredQuery, widened, excludeBudgetId, startDate, endDate, isAllocated])
	const current =
		isOpen && data !== undefined && data !== null && data.epoch === epoch ? data : undefined
	const records = current?.rows
	const stale = current !== undefined && (deferredQuery !== query || current.key !== queryKey)

	const remainingOf = (record: Record) => round2(record.amount - record.allocated_amount)
	const isMatch = (record: Record) =>
		target !== undefined && target !== 0 && remainingOf(record) === round2(target)
	const sorted =
		records === undefined
			? undefined
			: target === undefined
				? records
				: [...records.filter(isMatch), ...records.filter(record => !isMatch(record))]
	const visible = sorted?.slice(0, limit) ?? []
	const matches = sorted?.filter(isMatch).length ?? 0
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
		<Sheet open={isOpen} onOpenChange={setIsOpen}>
			{trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
			<SheetContent side="right" className="gap-0 md:data-[side=right]:max-w-xl">
				<SheetHeader className="gap-1 border-b p-4 pr-12 md:px-6">
					<SheetTitle className="text-base">{title}</SheetTitle>
					<SheetDescription>
						{description ? (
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
						)}
					</SheetDescription>
				</SheetHeader>

				<div className="flex items-center gap-2 border-b px-4 py-3 md:px-6">
					<div className="relative flex-1">
						<IconifyIcon
							icon="lucide:search"
							className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							type="search"
							autoFocus
							aria-label="Search records"
							placeholder={placeholder ?? "Search title, people, location..."}
							className="pl-8"
							value={query}
							onChange={event => {
								setQuery(event.target.value)
								setLimit(PAGE)
							}}
						/>
					</div>
					{canWiden ? (
						<Button
							type="button"
							variant="outline"
							className={filterControlClass(widened)}
							aria-pressed={widened}
							onClick={() => setWidened(value => !value)}
						>
							<IconifyIcon icon={WIDEN[widen].icon} data-icon="inline-start" />
							<span className="hidden sm:inline">{WIDEN[widen].label}</span>
							<span className="sm:hidden">{WIDEN[widen].short}</span>
						</Button>
					) : null}
				</div>

				<div
					className={cn(
						"flex-1 overflow-y-auto overscroll-contain transition-opacity duration-150 ease-out",
						stale && "opacity-70",
					)}
				>
					{sorted === undefined ? null : visible.length === 0 ? (
						<div className="grid place-items-center gap-2 px-6 py-16 text-center text-sm text-muted-foreground">
							<IconifyIcon icon="lucide:search-x" className="size-6" />
							No matching Records.
							{canWiden && !widened ? (
								<Button variant="link" size="sm" onClick={() => setWidened(true)}>
									{WIDEN[widen].empty}
								</Button>
							) : null}
						</div>
					) : (
						<ul className="grid gap-px p-2">
							{visible.map(record => (
								<li key={record.id}>
									<RecordOption
										record={record}
										remaining={remainingOf(record)}
										showAllocation={target !== undefined}
										match={isMatch(record)}
										selectable={multiple}
										checked={selectedIds.has(record.id)}
										busy={attachingId === record.id}
										disabled={
											multiple ? submitLock.locked : attachingId !== null
										}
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
								</li>
							))}
							{sorted.length > visible.length ? (
								<li className="p-2">
									<Button
										variant="ghost"
										className="w-full"
										onClick={() => setLimit(value => value + PAGE)}
									>
										Show more ({sorted.length - visible.length} left)
									</Button>
								</li>
							) : null}
						</ul>
					)}
				</div>

				{multiple ? (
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
				) : null}
			</SheetContent>
		</Sheet>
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
