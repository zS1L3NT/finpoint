import type { CellContext, ColumnDef, Row } from "@tanstack/react-table"
import Link from "next/link"
import { useMemo } from "react"
import Icon from "@/components/icon"
import MonthlyBudgetBadge from "@/components/monthly-budget-badge"
import { Badge } from "@/components/ui/badge"
import { useIsMobile } from "@/hooks/use-mobile"
import { canUseMonthlyBudget, treatmentLabel } from "@/lib/analytics"
import { formatMoney, type Money } from "@/lib/currencies"
import { locationLabel, partsText, shortParts } from "@/lib/locations"
import { classForCurrency, cn, formatCurrency } from "@/lib/utils"
import { comparedMoney } from "@/logic/record-currency"
import { pathRecord } from "@/routes"
import type { Allocation, Record } from "@/types"

type RecordRow = Record & { pivot?: Allocation }

type RecordTableOptions<TRecord extends RecordRow> = {
	amount?: "amount" | "allocated"
	/** Opens the Record. Pass the same handler as the table's `onRowClick`, so the whole row opens it. */
	onOpen?: (record: TRecord) => void | Promise<unknown>
	extraActions?: (record: TRecord) => React.ReactNode
	grouped?: boolean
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
const ROW_DATETIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const

export function formatRowTime(datetime: string, grouped: boolean) {
	const match = ROW_DATETIME.exec(datetime)
	if (!match) return datetime
	const year = Number(match[1])
	const month = Number(match[2])
	const day = Number(match[3])
	const hour = Number(match[4])
	const minute = Number(match[5])
	const leap = month === 2 && ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)
	if (
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > (DAYS_IN_MONTH[month] ?? 0) + (leap ? 1 : 0) ||
		hour > 23 ||
		minute > 59
	) {
		return datetime
	}
	const timed = hour !== 0 || minute !== 0
	if (grouped && !timed) return ""
	const time = `${hour % 12 || 12}:${match[5]} ${hour < 12 ? "AM" : "PM"}`
	if (grouped) return time
	const monthName = SHORT_MONTHS[month - 1]
	return timed ? `${day} ${monthName}, ${time}` : `${day} ${monthName} ${match[1]}`
}

const INCOMPLETE_VARIANT = {
	Mismatch: "warning",
	Pending: "pending",
	Expected: "expected",
} as const

export function IncompleteBadge({ record }: { record: Record }) {
	const badges = record.incomplete_reasons
	const [first] = badges
	if (!first) return null
	if (badges.length === 1) {
		return (
			<Badge
				variant={INCOMPLETE_VARIANT[first.label]}
				className="shrink-0"
				title={first.reason}
			>
				{first.label}
			</Badge>
		)
	}
	return (
		<span className="inline-flex flex-wrap items-center gap-1">
			{badges.map(badge => (
				<Badge
					key={badge.label}
					variant={INCOMPLETE_VARIANT[badge.label]}
					className="shrink-0"
					title={badge.reason}
				>
					{badge.label}
				</Badge>
			))}
		</span>
	)
}

export function RecordDetails({
	record,
	details,
	status,
	className,
}: {
	record: Record
	details: React.ReactNode
	status?: React.ReactNode
	className?: string
}) {
	const full = locationLabel(record.location, record.to_location)
	const fullPlace =
		full !==
		locationLabel(
			partsText(shortParts(record.location_parts)),
			partsText(shortParts(record.to_location_parts)),
		)
			? (full ?? undefined)
			: undefined
	return (
		<p className={cn("flex min-w-0 items-center gap-1 text-muted-foreground", className)}>
			{status}
			<RecordMonthlyBudget record={record} inline />
			{details ? (
				<span className="min-w-0 truncate" title={fullPlace}>
					· {details}
				</span>
			) : null}
		</p>
	)
}

function RecordMonthlyBudget({ record, inline = false }: { record: Record; inline?: boolean }) {
	const className = inline ? "border-0 bg-transparent p-0" : undefined
	if (record.monthly_budget)
		return (
			<MonthlyBudgetBadge
				name={record.monthly_budget.name}
				color={record.monthly_budget.color}
				className={className}
			/>
		)
	if (canUseMonthlyBudget(record.analytics_treatment, record.amount))
		return <MonthlyBudgetBadge name="Unbudgeted" color={null} className={className} />
	return <span className="shrink-0">{treatmentLabel(record.analytics_treatment)}</span>
}

function RecordAmountCell({
	record,
	money,
	showAllocated,
}: {
	record: Record
	money: Money
	showAllocated: boolean
}) {
	const baseValue = money.currency ? formatCurrency(money.amount) : null
	const allocated =
		showAllocated && record.allocated_amount !== record.amount
			? `${
					comparedMoney(
						{
							amount: record.allocated_amount,
							currency: record.currency,
							native_amount: record.allocated_native_amount,
						},
						record,
					)[0]
				} allocated`
			: null
	return (
		<span className="grid justify-items-end gap-0.5 text-right">
			<span className={cn("font-medium tabular-nums", classForCurrency(money.amount))}>
				{formatMoney(money)}
			</span>
			{baseValue || allocated ? (
				<span
					className={cn(
						"text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums",
						!baseValue && "hidden sm:block",
					)}
				>
					{baseValue}
					{allocated ? (
						<span className={baseValue ? "hidden sm:inline" : undefined}>
							{baseValue ? " · " : null}
							{allocated}
						</span>
					) : null}
				</span>
			) : null}
		</span>
	)
}

function RecordTitle<TRecord extends RecordRow>({
	record,
	onOpen,
}: {
	record: TRecord
	onOpen?: (record: TRecord) => void | Promise<unknown>
}) {
	if (!onOpen) return <span className="min-w-0 truncate font-medium">{record.title}</span>
	return (
		<Link
			href={pathRecord(record.id)}
			data-opens-in-place
			aria-label={`Open ${record.title}`}
			className="min-w-0 truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
			onClick={event => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
				event.preventDefault()
				void onOpen(record)
			}}
		>
			{record.title}
		</Link>
	)
}

export function useRecordColumns<TRecord extends RecordRow>({
	amount = "amount",
	onOpen,
	extraActions,
	grouped = false,
}: RecordTableOptions<TRecord>): ColumnDef<TRecord>[] {
	return useMemo(
		(): ColumnDef<TRecord>[] => [
			{
				header: "Record",
				meta: { width: "w-2/5" },
				cell: ({ row }) => (
					<div className="flex items-center gap-3">
						<Icon {...row.original.category} size={14} />
						<div className="min-w-0 flex-1">
							<p className="flex items-center gap-1.5">
								<RecordTitle record={row.original} onOpen={onOpen} />
								<IncompleteBadge record={row.original} />
							</p>
							<RecordDetails
								record={row.original}
								details={row.original.subtitle}
								className="text-xs"
							/>
						</div>
					</div>
				),
			},
			{
				id: "amount",
				header: () => <span className="block text-right">Amount</span>,
				meta: { width: "w-36" },
				cell: ({ row }) => (
					<RecordAmountCell
						record={row.original}
						money={
							amount === "allocated"
								? (row.original.pivot ?? { amount: 0 })
								: row.original
						}
						showAllocated={amount === "amount" && row.original.is_incomplete}
					/>
				),
			},
			{
				header: grouped ? "Time" : "Date",
				meta: { width: grouped ? "w-28 pl-8" : "w-42 pl-8" },
				cell: ({ row }) => (
					<span className="text-muted-foreground tabular-nums">
						{formatRowTime(row.original.datetime, grouped)}
					</span>
				),
			},
			{
				header: "Description",
				cell: ({ row }) => (
					<p
						className="truncate text-muted-foreground"
						title={row.original.description ?? undefined}
					>
						{row.original.description}
					</p>
				),
			},
			...(extraActions
				? [
						{
							id: "actions",
							meta: { width: "w-14" },
							cell: ({ row }: CellContext<TRecord, unknown>) => (
								<div className="flex justify-end">{extraActions(row.original)}</div>
							),
						},
					]
				: []),
		],
		[amount, onOpen, extraActions, grouped],
	)
}

export function useRecordMobileRow<TRecord extends RecordRow>({
	amount = "amount",
	onOpen,
	extraActions,
	leading,
	grouped = false,
}: RecordTableOptions<TRecord> & {
	leading?: (record: TRecord) => React.ReactNode
}): (row: Row<TRecord>) => React.ReactNode {
	const isMobile = useIsMobile()
	return useMemo(
		() => (row: Row<TRecord>) => {
			const record = row.original
			const status = <IncompleteBadge record={record} />
			const money = amount === "allocated" ? (record.pivot ?? { amount: 0 }) : record

			return (
				<>
					<div className="flex min-w-0 items-center gap-3">
						{leading?.(record)}
						<Icon {...record.category} size={14} />
						<div className="min-w-0 flex-1">
							<p className="flex min-w-0 items-center gap-1.5">
								<RecordTitle record={record} onOpen={onOpen} />
								{isMobile ? null : status}
							</p>
							<RecordDetails
								record={record}
								status={isMobile ? status : null}
								details={[record.subtitle, formatRowTime(record.datetime, grouped)]
									.filter(Boolean)
									.join(" · ")}
								className="text-xs"
							/>
						</div>
					</div>
					<RecordAmountCell
						record={record}
						money={money}
						showAllocated={amount === "amount" && record.is_incomplete}
					/>
					{extraActions ? (
						<div className="flex justify-end">{extraActions(record)}</div>
					) : (
						<span />
					)}
				</>
			)
		},
		[amount, onOpen, extraActions, leading, grouped, isMobile],
	)
}
