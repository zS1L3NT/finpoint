import { AnimatePresence, LayoutGroup, motion } from "framer-motion"
import { DateTime } from "luxon"
import { TableCell, TableRow } from "@/components/ui/table"
import type { Currency } from "@/lib/currencies"
import { type RowEntrance, rowEnter } from "@/lib/motion"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"

export type RowGroup<TData> = {
	key: (row: TData) => string
	label: (key: string, rows: TData[]) => React.ReactNode
	leading?: (key: string, rows: TData[]) => React.ReactNode
	total?: (rows: TData[]) => number
	totalLabel?: string
	totalPrefix?: string
	currency?: Currency
}

export const MOBILE_LIST_CLASS = "grid grid-cols-[minmax(0,1fr)_auto_auto]"
const MOBILE_ROW_CLASS =
	"col-span-full grid grid-cols-subgrid items-center [&>*:first-child]:pr-3 [&>*:nth-child(3):not(:empty)]:pl-3"

export function groupStarts<TData>(rows: TData[], group: RowGroup<TData> | undefined) {
	const starts = new Map<number, { key: string; rows: TData[] }>()
	if (!group) return starts
	let current: { key: string; rows: TData[] } | null = null
	rows.forEach((row, index) => {
		const key = group.key(row)
		if (!current || current.key !== key) {
			current = { key, rows: [] }
			starts.set(index, current)
		}
		current.rows.push(row)
	})
	return starts
}

function GroupTotal({
	value,
	label,
	prefix,
	currency,
}: {
	value: number
	label?: string
	prefix?: string
	currency?: Currency
}) {
	return (
		<span className="flex shrink-0 items-baseline justify-end gap-1.5">
			{prefix ? (
				<span className="text-[0.6875rem] text-muted-foreground">{prefix}</span>
			) : null}
			<span
				title={label}
				className={cn("font-semibold tabular-nums", classForCurrency(value))}
			>
				{formatCurrency(value, currency)}
			</span>
		</span>
	)
}

export function GroupHeaderRow<TData>({
	group,
	groupKey,
	rows,
	columns,
	enter,
}: {
	group: RowGroup<TData>
	groupKey: string
	rows: TData[]
	columns: { id: string; className?: string }[]
	enter?: Partial<React.ComponentProps<typeof TableRow>>
}) {
	const hasTotal = !!group.total && columns.some(column => column.id === "amount")
	const labelIndex = group.leading ? 1 : 0
	if (!hasTotal) {
		return (
			<TableRow className="bg-muted/40 hover:bg-muted/40" {...enter}>
				{group.leading ? (
					<TableCell className={cn("py-1.5", columns[0]?.className)}>
						<div className="flex justify-center">{group.leading(groupKey, rows)}</div>
					</TableCell>
				) : null}
				<TableCell colSpan={columns.length - labelIndex} className="py-1.5">
					{group.label(groupKey, rows)}
				</TableCell>
			</TableRow>
		)
	}
	return (
		<TableRow className="bg-muted/40 hover:bg-muted/40" {...enter}>
			{columns.map((column, index) => (
				<TableCell
					key={column.id}
					className={cn(
						"py-1.5",
						index === labelIndex && "overflow-visible",
						column.className,
					)}
				>
					{index === 0 && group.leading ? (
						<div className="flex justify-center">{group.leading(groupKey, rows)}</div>
					) : null}
					{index === labelIndex ? group.label(groupKey, rows) : null}
					{column.id === "amount" && group.total ? (
						<GroupTotal
							value={group.total(rows)}
							label={group.totalLabel}
							prefix={group.totalPrefix}
							currency={group.currency}
						/>
					) : null}
				</TableCell>
			))}
		</TableRow>
	)
}

export function LeavingRows({ children }: { children: React.ReactNode }) {
	return (
		<LayoutGroup>
			<AnimatePresence>{children}</AnimatePresence>
		</LayoutGroup>
	)
}

export function MobileRow({
	index,
	entrance,
	className,
	...props
}: React.ComponentProps<typeof motion.div> & { index: number; entrance: RowEntrance }) {
	return (
		<motion.div
			{...rowEnter(index, entrance)}
			{...props}
			className={cn(MOBILE_ROW_CLASS, className)}
		/>
	)
}

export function MobileGroupHeader<TData>({
	group,
	groupKey,
	rows,
	index,
	entrance,
	leave,
}: {
	group: RowGroup<TData>
	groupKey: string
	rows: TData[]
	index: number
	entrance: RowEntrance
	leave?: Partial<React.ComponentProps<typeof motion.div>>
}) {
	return (
		<motion.div
			{...rowEnter(index, entrance)}
			{...leave}
			className={cn(
				MOBILE_ROW_CLASS,
				"bg-muted/50 px-3 py-1.5 text-sm",
				group.totalPrefix && "flex",
			)}
		>
			<div className="flex min-w-0 flex-1 items-center gap-3">
				{group.leading?.(groupKey, rows)}
				<div className="min-w-0">{group.label(groupKey, rows)}</div>
			</div>
			{group.total ? (
				<GroupTotal
					value={group.total(rows)}
					label={group.totalLabel}
					prefix={group.totalPrefix}
					currency={group.currency}
				/>
			) : (
				<span />
			)}
			<span />
		</motion.div>
	)
}

/**
 * Clicks on controls inside a clickable row must not also trigger the row, and
 * neither must the click that ends a text selection.
 */
export function isInteractiveTarget(target: EventTarget | null) {
	if (typeof window !== "undefined" && window.getSelection()?.toString()) return true
	return (
		target instanceof Element &&
		!!target.closest("a, button, input, label, select, textarea, [role='checkbox']")
	)
}

export function dayLabel(day: string) {
	const date = DateTime.fromISO(day)
	if (!date.isValid) return day
	const today = DateTime.now().startOf("day")
	const diff = Math.round(today.diff(date.startOf("day"), "days").days)
	if (diff === 0) return "Today"
	if (diff === 1) return "Yesterday"
	return date.toFormat(date.year === today.year ? "ccc, d MMM" : "ccc, d MMM yyyy")
}

export function byDay<TData extends { datetime: string; amount: number }>(
	noun: string,
	amount: (row: TData) => number = row => row.amount,
	totalLabel?: string,
	currency?: Currency,
): RowGroup<TData> {
	return {
		key: row => row.datetime.slice(0, 10),
		label: (key, rows) => (
			<span className="flex flex-wrap items-baseline gap-x-2 text-xs whitespace-nowrap">
				<span className="font-semibold text-foreground">{dayLabel(key)}</span>
				<span className="text-muted-foreground tabular-nums">
					{pluralize(rows.length, noun)}
				</span>
			</span>
		),
		total: rows => rows.reduce((sum, row) => sum + amount(row), 0),
		totalLabel,
		currency,
	}
}
