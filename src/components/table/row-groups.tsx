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
	ref,
	group,
	groupKey,
	rows,
	columns,
	index,
	entrance,
	skipEnter,
	dataIndex,
	ariaRowIndex,
}: {
	ref?: React.Ref<HTMLTableRowElement>
	group: RowGroup<TData>
	groupKey: string
	rows: TData[]
	columns: { id: string; className?: string }[]
	index: number
	entrance: RowEntrance
	skipEnter?: boolean
	dataIndex?: number
	ariaRowIndex?: number
}) {
	const enter = skipEnter ? undefined : rowEnter(index, entrance)
	const hasTotal = !!group.total && columns.some(column => column.id === "amount")
	const labelIndex = group.leading ? 1 : 0
	const className = cn("bg-muted/40 hover:bg-muted/40", enter?.className)
	if (!hasTotal) {
		return (
			<TableRow
				ref={ref}
				data-index={dataIndex}
				aria-rowindex={ariaRowIndex}
				style={enter?.style}
				className={className}
			>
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
		<TableRow
			ref={ref}
			data-index={dataIndex}
			aria-rowindex={ariaRowIndex}
			style={enter?.style}
			className={className}
		>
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

export function MobileRow({
	index,
	entrance,
	skipEnter,
	className,
	style,
	...props
}: React.ComponentProps<"div"> & { index: number; entrance: RowEntrance; skipEnter?: boolean }) {
	const enter = skipEnter ? undefined : rowEnter(index, entrance)
	return (
		<div
			{...props}
			style={enter?.style ? { ...enter.style, ...style } : style}
			className={cn(MOBILE_ROW_CLASS, enter?.className, className)}
		/>
	)
}

export function MobileGroupHeader<TData>({
	ref,
	group,
	groupKey,
	rows,
	index,
	entrance,
	skipEnter,
	dataIndex,
	role,
	ariaSetsize,
	ariaPosinset,
}: {
	ref?: React.Ref<HTMLDivElement>
	group: RowGroup<TData>
	groupKey: string
	rows: TData[]
	index: number
	entrance: RowEntrance
	skipEnter?: boolean
	dataIndex?: number
	role?: string
	ariaSetsize?: number
	ariaPosinset?: number
}) {
	const enter = skipEnter ? undefined : rowEnter(index, entrance)
	return (
		<div
			ref={ref}
			data-index={dataIndex}
			role={role}
			aria-setsize={ariaSetsize}
			aria-posinset={ariaPosinset}
			style={enter?.style}
			className={cn(
				MOBILE_ROW_CLASS,
				"bg-muted/50 px-3 py-1.5 text-sm",
				group.totalPrefix && "flex",
				enter?.className,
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
		</div>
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

const SHORT_MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
] as const
const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

let cachedTodayEpoch = Number.NaN
let cachedTodayYear = 0
const dayLabelCache = new Map<string, string>()

export function dayLabel(day: string) {
	const now = new Date()
	const todayYear = now.getFullYear()
	const todayEpoch = Date.UTC(todayYear, now.getMonth(), now.getDate()) / MS_PER_DAY
	if (todayEpoch !== cachedTodayEpoch) {
		cachedTodayEpoch = todayEpoch
		cachedTodayYear = todayYear
		dayLabelCache.clear()
	}
	const cached = dayLabelCache.get(day)
	if (cached !== undefined) return cached
	const match = ISO_DAY.exec(day)
	let label: string
	if (!match) {
		const date = DateTime.fromISO(day)
		if (!date.isValid) return day
		const today = DateTime.now().startOf("day")
		const diff = Math.round(today.diff(date.startOf("day"), "days").days)
		label =
			diff === 0
				? "Today"
				: diff === 1
					? "Yesterday"
					: date.toFormat(date.year === today.year ? "ccc, d MMM" : "ccc, d MMM yyyy")
	} else {
		const year = Number(match[1])
		const month = Number(match[2])
		const date = Number(match[3])
		const utc = new Date(Date.UTC(year, month - 1, date))
		if (
			utc.getUTCFullYear() !== year ||
			utc.getUTCMonth() !== month - 1 ||
			utc.getUTCDate() !== date
		) {
			return day
		}
		const diff = todayEpoch - utc.getTime() / MS_PER_DAY
		if (diff === 0) label = "Today"
		else if (diff === 1) label = "Yesterday"
		else {
			const base = `${SHORT_WEEKDAYS[utc.getUTCDay()]}, ${date} ${SHORT_MONTHS[month - 1]}`
			label = year === cachedTodayYear ? base : `${base} ${match[1]}`
		}
	}
	dayLabelCache.set(day, label)
	return label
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
