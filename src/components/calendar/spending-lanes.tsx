"use client"

import { DateTime } from "luxon"
import { useState } from "react"
import { BudgetDot, PlanMeter } from "@/components/calendar/calendar-marks"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import ValueSwap from "@/components/value-swap"
import { useCalendarDay } from "@/hooks/use-calendar-day"
import { useElementWidth } from "@/hooks/use-element-width"
import { type RecordsSheetFilters, useRecordsSheet } from "@/hooks/use-records-sheet"
import { formatBarAmount, formatWholeCurrency } from "@/lib/chart-currency"
import { scaleCap } from "@/lib/chart-scale"
import { themeColor } from "@/lib/palette"
import { cn, formatCurrency, groupBy, pluralize } from "@/lib/utils"
import {
	type CalendarBudget,
	type CalendarDay,
	type CalendarRecord,
	type CalendarView,
	totalSpending,
} from "@/logic/dashboard-calendar"
import { UNBUDGETED } from "@/logic/dashboard-tables"

const FULL_MONTH_FROM = 860
const TWO_WEEKS_FROM = 560
const BAR_REM = 3.25

type Lane = CalendarBudget & { filters: RecordsSheetFilters; records: CalendarRecord[] }
type Shown = CalendarDay | null

const dayLabel = (day: CalendarDay) => DateTime.fromISO(day.date).toFormat("cccc d MMMM")
const on = (records: CalendarRecord[], day: CalendarDay) =>
	records.filter(record => record.datetime.startsWith(day.date))

/** Every day of the month on one axis: the running total, then a lane for each Monthly Budget. */
export default function SpendingLanes({ view }: { view: CalendarView }) {
	const { ref, width } = useElementWidth()
	return (
		<section ref={ref} aria-label="Spending by day and Monthly Budget" className="min-w-0">
			{width ? <Lanes view={view} width={width} /> : null}
		</section>
	)
}

function Lanes({ view, width }: { view: CalendarView; width: number }) {
	const sheet = useRecordsSheet()
	const { selected, select } = useCalendarDay(view)
	const [expanded, setExpanded] = useState<string[]>([])
	const isNarrow = width < FULL_MONTH_FROM
	const month = view.days.filter(day => day.in_month)
	const size = width < TWO_WEEKS_FROM ? 7 : 14
	const page = Math.floor(view.days.findIndex(day => day.date === selected) / size)
	const pages = Math.ceil(view.days.length / size)
	const shown: Shown[] = isNarrow
		? view.days.slice(page * size, page * size + size).map(day => (day.in_month ? day : null))
		: month
	const turn = (to: number) => {
		const next = view.days.slice(to * size, to * size + size).find(day => day.in_month)
		if (next) select(next.date)
	}

	const records = month.flatMap(day => day.records.filter(record => record.spending))
	const lanes = [
		...view.budgets
			.filter(budget => view.scope === "all" || budget.id === view.scope)
			.map(budget => ({ ...budget, filters: { monthly_budget_id: budget.id } })),
		...(view.unbudgeted && view.scope === "all"
			? [{ ...view.unbudgeted, filters: { show_unbudgeted: "true" } }]
			: []),
	].map(lane => ({
		...lane,
		color: themeColor(lane.color),
		records: records.filter(record => (record.monthly_budget_id ?? UNBUDGETED.id) === lane.id),
	}))
	const open = (day: CalendarDay, filters: RecordsSheetFilters) =>
		sheet.open({
			start_date: day.date,
			end_date: day.date,
			effective_spending: "true",
			...filters,
		})

	const axis = (
		<Row isNarrow={isNarrow} className="sticky top-0 z-10 border-b bg-card">
			{isNarrow ? null : <span className="rounded-tl-lg" />}
			<Days shown={shown}>
				{day => {
					const date = DateTime.fromISO(day.date)
					const isToday = day.date === view.period.today
					return (
						<button
							type="button"
							aria-label={`${dayLabel(day)}, ${formatCurrency(day.spending)}`}
							onClick={() => open(day, view.scopeFilters)}
							className="grid min-h-11 cursor-pointer content-center justify-items-center rounded-md text-xs leading-4 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
						>
							<span className="text-[0.6875rem] text-muted-foreground">
								{date.toFormat("ccc").slice(0, isNarrow ? 3 : 1)}
							</span>
							<span
								className={cn(
									"rounded-md px-1 font-medium tabular-nums",
									isToday && "bg-foreground text-background",
								)}
							>
								{date.day}
							</span>
						</button>
					)
				}}
			</Days>
		</Row>
	)
	const overview = (
		<Row isNarrow={isNarrow}>
			<Headline view={view} className={isNarrow ? "px-1 py-4" : "p-4 pr-3"} />
			<RunningTotal view={view} month={month} shown={isNarrow ? shown : null} />
		</Row>
	)
	const from = shown.find(Boolean)
	const to = shown.findLast(Boolean)

	return (
		<Card className="relative gap-0 overflow-visible py-0 pb-3 text-[0.8125rem]">
			{isNarrow ? null : <Weekends month={month} />}
			{isNarrow ? (
				<>
					{overview}
					<div className="flex items-center justify-between border-t px-3 py-2">
						<Button
							variant="outline"
							className="size-10"
							aria-label="Earlier days"
							disabled={page === 0}
							onClick={() => turn(page - 1)}
						>
							<IconifyIcon icon="lucide:chevron-left" />
						</Button>
						<p className="font-semibold">
							{from && to
								? `${DateTime.fromISO(from.date).toFormat("d MMM")} - ${DateTime.fromISO(to.date).toFormat("d MMM")}`
								: null}
						</p>
						<Button
							variant="outline"
							className="size-10"
							aria-label="Later days"
							disabled={page === pages - 1}
							onClick={() => turn(page + 1)}
						>
							<IconifyIcon icon="lucide:chevron-right" />
						</Button>
					</div>
					{axis}
				</>
			) : (
				<>
					{axis}
					{overview}
				</>
			)}
			{view.scope === "all" ? (
				<LaneRow
					lane={{
						id: "all",
						name: "All spending",
						color: "var(--foreground)",
						amount: view.standing.plan,
						spent: view.standing.spent,
						scheduled: view.standing.scheduled,
						filters: {},
						records,
					}}
					month={month}
					shown={shown}
					isNarrow={isNarrow}
					onOpen={open}
				/>
			) : null}
			{lanes.map(lane => {
				const isOpen = view.scope !== "all" || expanded.includes(lane.id)
				return (
					<LaneRow
						key={lane.id}
						lane={lane}
						month={month}
						shown={shown}
						isNarrow={isNarrow}
						isOpen={isOpen}
						onToggle={
							view.scope === "all" && lane.records.length
								? () =>
										setExpanded(ids =>
											ids.includes(lane.id)
												? ids.filter(id => id !== lane.id)
												: [...ids, lane.id],
										)
								: undefined
						}
						onOpen={open}
					/>
				)
			})}
		</Card>
	)
}

function Row({
	isNarrow,
	className,
	children,
}: {
	isNarrow: boolean
	className?: string
	children: React.ReactNode
}) {
	return (
		<div
			className={cn(
				isNarrow
					? "relative px-3"
					: "relative grid grid-cols-[12.25rem_minmax(0,1fr)] rounded-t-lg pr-4",
				className,
			)}
		>
			{children}
		</div>
	)
}

function Days({
	shown,
	children,
}: {
	shown: Shown[]
	children: (day: CalendarDay) => React.ReactNode
}) {
	return (
		<div
			className="grid min-w-0"
			style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
		>
			{shown.map((day, index) => (
				<div key={day?.date ?? `outside-${index}`} className="grid min-w-0">
					{day ? children(day) : null}
				</div>
			))}
		</div>
	)
}

function Weekends({ month }: { month: CalendarDay[] }) {
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-y-0 right-4 left-[12.25rem] grid"
			style={{ gridTemplateColumns: `repeat(${month.length}, minmax(0, 1fr))` }}
		>
			{month.map(day => (
				<span
					key={day.date}
					className={cn(DateTime.fromISO(day.date).weekday > 5 && "bg-muted/45")}
				/>
			))}
		</div>
	)
}

function Headline({
	view: { standing, period },
	className,
}: {
	view: CalendarView
	className: string
}) {
	const { plan, left, spent, scheduled, days_left } = standing
	const isOpen = period.is_current || period.is_future
	return (
		<div className={className}>
			<p className="text-muted-foreground">
				{left === null
					? "Spent"
					: left < 0
						? "Over plan"
						: isOpen
							? "Left to spend"
							: "Under plan"}
			</p>
			<p className="mt-0.5 text-3xl font-semibold tracking-tight">
				<ValueSwap value={formatWholeCurrency(left === null ? spent : Math.abs(left))} />
			</p>
			<p className="mt-1 leading-snug text-muted-foreground tabular-nums">
				{left === null || plan === null
					? "No planned amount"
					: days_left && left >= 0
						? `${formatWholeCurrency(left / days_left)} a day for ${pluralize(days_left, "day")}${scheduled ? ", after scheduled spending" : ""}`
						: `${formatWholeCurrency(spent + scheduled)} of ${formatWholeCurrency(plan)}`}
			</p>
		</div>
	)
}

/** The month's spending added up day by day, so each step sits above the day that caused it. */
function RunningTotal({
	view: { standing, period, month: name },
	month,
	shown,
}: {
	view: CalendarView
	month: CalendarDay[]
	shown: Shown[] | null
}) {
	const { plan, spent, scheduled } = standing
	let running = 0
	const totals = month.map(day => {
		running += day.spending
		return running
	})
	const top = Math.max(plan ?? 0, ...totals, 1) * 1.15
	const bottom = Math.min(0, ...totals)
	const x = (index: number) => ((index + 0.5) / month.length) * 100
	const y = (value: number) => 100 - ((value - bottom) / (top - bottom)) * 94
	const last = month.findLastIndex(day => !day.is_future)
	const points = totals.map((total, index) => `${x(index)},${y(total)}`)
	const window = shown?.flatMap(day => (day ? [month.indexOf(day)] : []))
	const isNearPlan = plan !== null && Math.abs(y(spent) - y(plan)) < 20
	return (
		<div className="relative mx-1 mb-3 h-32 @[54rem]/page:mx-0 @[54rem]/page:mb-0 @[54rem]/page:h-37">
			{window?.length ? (
				<span
					aria-hidden="true"
					className="absolute inset-y-0 rounded-md bg-muted/70"
					style={{
						left: `${((window[0] ?? 0) / month.length) * 100}%`,
						width: `${(window.length / month.length) * 100}%`,
					}}
				/>
			) : null}
			<svg
				viewBox="0 0 100 100"
				preserveAspectRatio="none"
				role="img"
				aria-label={`Running total for ${name}: ${formatCurrency(spent)} spent${scheduled ? `, ${formatCurrency(scheduled)} scheduled` : ""}${plan === null ? "" : `, against ${formatCurrency(plan)} planned`}`}
				className="absolute inset-0 size-full overflow-visible"
			>
				{last >= 0 ? (
					<>
						<polygon
							points={`${x(0)},${y(bottom)} ${points.slice(0, last + 1).join(" ")} ${x(last)},${y(bottom)}`}
							fill="var(--foreground)"
							opacity={0.06}
						/>
						<polyline
							points={points.slice(0, last + 1).join(" ")}
							fill="none"
							stroke="var(--foreground)"
							strokeWidth={2}
							strokeLinejoin="round"
							vectorEffect="non-scaling-stroke"
						/>
					</>
				) : null}
				<polyline
					points={points.slice(Math.max(last, 0)).join(" ")}
					fill="none"
					stroke="var(--foreground)"
					strokeWidth={2}
					strokeDasharray="2 5"
					strokeLinecap="round"
					vectorEffect="non-scaling-stroke"
				/>
				{plan === null ? null : (
					<line
						x1={0}
						x2={100}
						y1={y(plan)}
						y2={y(plan)}
						stroke="var(--muted-foreground)"
						strokeWidth={1.5}
						strokeDasharray="6 4"
						vectorEffect="non-scaling-stroke"
					/>
				)}
			</svg>
			{plan === null ? null : (
				<span
					className="absolute left-1 -translate-y-full pb-0.5 text-[0.6875rem] text-muted-foreground tabular-nums"
					style={{ top: `${y(plan)}%` }}
				>
					Planned {formatWholeCurrency(plan)}
				</span>
			)}
			{last >= 0 ? (
				<>
					<span
						aria-hidden="true"
						className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-card bg-foreground"
						style={{ left: `${x(last)}%`, top: `${y(spent)}%` }}
					/>
					<span
						className={cn(
							"absolute text-xs font-semibold tabular-nums",
							isNearPlan ? "translate-y-1.5" : "-translate-y-[calc(100%+0.375rem)]",
							x(last) > 20 && "-translate-x-full",
						)}
						style={{ left: `${x(last)}%`, top: `${y(spent)}%` }}
					>
						{formatWholeCurrency(spent)}
					</span>
				</>
			) : null}
			{scheduled && period.is_current ? (
				<span
					className="absolute right-1 translate-y-1.5 text-[0.6875rem] text-muted-foreground tabular-nums"
					style={{ top: `${y(running)}%` }}
				>
					{formatWholeCurrency(running)} with scheduled
				</span>
			) : null}
		</div>
	)
}

function LaneRow({
	lane,
	month,
	shown,
	isNarrow,
	isOpen = false,
	onToggle,
	onOpen,
}: {
	lane: Lane
	month: CalendarDay[]
	shown: Shown[]
	isNarrow: boolean
	isOpen?: boolean
	onToggle?: () => void
	onOpen: (day: CalendarDay, filters: RecordsSheetFilters) => void
}) {
	const { id, name, color, amount, spent, scheduled, filters, records } = lane
	const top = scaleCap(month.map(day => totalSpending(on(records, day)))) || 1
	const categories = isOpen
		? [...groupBy(records, record => record.group.id)]
				.map(([category, own]) => ({
					id: category,
					name: own[0]?.group.name ?? "",
					records: own,
				}))
				.sort((a, b) => totalSpending(b.records) - totalSpending(a.records))
		: []
	const title = (
		<>
			<BudgetDot color={color} />
			<span className="min-w-0 truncate">{name}</span>
		</>
	)
	return (
		<section aria-label={name} className="relative border-t">
			<Row isNarrow={isNarrow}>
				<div className={cn("min-w-0", isNarrow ? "px-1 pt-3 pb-1" : "py-3 pr-3.5 pl-4")}>
					<div className={cn(isNarrow && "flex items-center justify-between gap-3")}>
						{onToggle ? (
							<button
								type="button"
								aria-expanded={isOpen}
								onClick={onToggle}
								className="group flex w-full min-w-0 cursor-pointer items-center gap-2 rounded font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{title}
								<IconifyIcon
									icon="lucide:chevron-down"
									className={cn(
										"ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out group-hover:text-foreground motion-reduce:transition-none",
										isNarrow && "order-first ml-0",
										isOpen && "rotate-180",
									)}
								/>
							</button>
						) : (
							<p className="flex min-w-0 items-center gap-2 font-semibold">{title}</p>
						)}
						<p className="shrink-0 text-xs text-muted-foreground tabular-nums">
							<span className="font-semibold text-foreground">
								{formatWholeCurrency(spent)}
							</span>
							{amount === null ? "" : ` of ${formatWholeCurrency(amount)}`}
						</p>
					</div>
					{amount === null ? null : (
						<PlanMeter
							spent={spent}
							scheduled={scheduled}
							plan={amount}
							color={color}
							className="mt-2"
						/>
					)}
				</div>
				<Days shown={shown}>
					{day => {
						const own = on(records, day)
						if (!own.length) return null
						const total = totalSpending(own)
						return (
							<button
								type="button"
								aria-label={`${dayLabel(day)}, ${name}, ${formatCurrency(total)}`}
								title={own
									.map(
										record =>
											`${record.title} ${formatCurrency(record.spending)}`,
									)
									.join("\n")}
								onClick={() => onOpen(day, filters)}
								className="flex h-20 cursor-pointer flex-col items-center justify-end gap-0.5 rounded-t-md text-[0.6875rem] leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
							>
								<span
									className={cn("tabular-nums", id === "all" && "font-semibold")}
								>
									{formatBarAmount(total)}
								</span>
								{total > 0 ? (
									<span
										aria-hidden="true"
										className={cn(
											"relative min-h-0.5 w-[62%] max-w-5 overflow-hidden rounded-t transition-[height] duration-300 ease-out motion-reduce:transition-none",
											day.is_future && "border-[1.5px] border-b-0",
										)}
										style={{
											height: `${Math.min(1, total / top) * BAR_REM}rem`,
											...(day.is_future
												? { borderColor: color }
												: { backgroundColor: color }),
										}}
									>
										{total > top ? (
											<span className="absolute inset-x-0 top-2.5 h-1 -skew-y-[18deg] bg-card" />
										) : null}
									</span>
								) : null}
							</button>
						)
					}}
				</Days>
			</Row>
			{categories.map(category => (
				<Row key={category.id} isNarrow={isNarrow} className="last:pb-2">
					<p
						className={cn(
							"flex min-w-0 items-center gap-2 text-xs",
							isNarrow ? "pt-1.5 pl-5" : "pr-3.5 pl-8",
						)}
					>
						<span className="truncate">{category.name}</span>
						<span className="ml-auto tabular-nums">
							{formatWholeCurrency(totalSpending(category.records))}
						</span>
					</p>
					<Days shown={shown}>
						{day => {
							const own = on(category.records, day)
							if (!own.length) return <span className="h-7" />
							const total = totalSpending(own)
							return (
								<button
									type="button"
									aria-label={`${dayLabel(day)}, ${category.name}, ${formatCurrency(total)}`}
									onClick={() =>
										onOpen(day, { ...filters, category_ids: category.id })
									}
									className="grid h-7 cursor-pointer place-items-center rounded-md text-[0.6875rem] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
								>
									<span
										className="min-w-[min(1.5rem,100%)] rounded px-0.5 py-px text-center tabular-nums"
										style={
											day.is_future
												? { boxShadow: `inset 0 0 0 1px ${color}` }
												: {
														backgroundColor: `color-mix(in oklab, ${color} 20%, transparent)`,
													}
										}
									>
										{formatBarAmount(total)}
									</span>
								</button>
							)
						}}
					</Days>
				</Row>
			))}
		</section>
	)
}
