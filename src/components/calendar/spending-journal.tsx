"use client"

import { DateTime } from "luxon"
import { BudgetDot, PlanMeter, recordColor } from "@/components/calendar/calendar-marks"
import { Card, CardTitle } from "@/components/ui/card"
import ValueSwap from "@/components/value-swap"
import { useChangeMonth } from "@/hooks/use-month-params"
import { useRecordsSheet } from "@/hooks/use-records-sheet"
import { formatWholeCurrency } from "@/lib/chart-currency"
import { scaleCap } from "@/lib/chart-scale"
import { themeColor } from "@/lib/palette"
import { cn, formatCurrency, groupBy, pluralize } from "@/lib/utils"
import {
	type CalendarDay,
	type CalendarRecord,
	type CalendarView,
	totalSpending,
} from "@/logic/dashboard-calendar"

const LINE =
	"grid w-full grid-cols-[3.5rem_minmax(0,1fr)_5.5rem] items-center gap-x-2.5 px-4 @[34rem]/log:grid-cols-[3.75rem_minmax(8rem,30%)_minmax(0,1fr)_5.5rem] @[34rem]/log:gap-x-4"

/** A month read as dated lines, newest first, beside where it stands and the year it is in. */
export default function SpendingJournal({
	view,
	onScope,
}: {
	view: CalendarView
	onScope: (scope: string) => void
}) {
	return (
		<div className="grid items-start gap-4 @[54rem]/page:grid-cols-[minmax(0,1fr)_19.5rem] @[54rem]/page:grid-rows-[auto_1fr]">
			<MonthFigures view={view} onScope={onScope} />
			<DayLog view={view} />
			<YearRail view={view} />
		</div>
	)
}

function MonthFigures({
	view: { month, standing, period, scope, budgets, unbudgeted },
	onScope,
}: {
	view: CalendarView
	onScope: (scope: string) => void
}) {
	const sheet = useRecordsSheet()
	const { plan, spent, scheduled, left, average } = standing
	const gap = average ? spent - average.spending : 0
	return (
		<section
			aria-label="Month so far"
			className="@[54rem]/page:col-start-2 @[54rem]/page:row-start-1"
		>
			<Card className="gap-0 p-4 text-[0.8125rem]">
				<p className="text-muted-foreground">
					{period.is_future
						? "Scheduled"
						: period.is_current
							? `Spent by ${DateTime.fromISO(period.today).day} ${month}`
							: "Spent"}
				</p>
				<p className="mt-0.5 mb-1 text-3xl font-semibold tracking-tight">
					<ValueSwap value={formatWholeCurrency(period.is_future ? scheduled : spent)} />
				</p>
				{average && !period.is_future ? (
					<p className="tabular-nums">
						{Math.abs(gap) < 0.5
							? "Same as"
							: `${formatWholeCurrency(Math.abs(gap))} ${gap > 0 ? "above" : "below"}`}{" "}
						<span className="text-muted-foreground">
							{average.months}-month average
							{period.is_current ? " to this day" : ""}
						</span>
					</p>
				) : null}
				<p className="text-muted-foreground tabular-nums">
					{left === null || plan === null
						? "No planned amount"
						: `${formatWholeCurrency(Math.abs(left))} ${left < 0 ? "over" : period.is_current || period.is_future ? "left of" : "under"} ${formatWholeCurrency(plan)}`}
					{scheduled && !period.is_future
						? `, with ${formatWholeCurrency(scheduled)} scheduled`
						: ""}
				</p>
				<div className="-mx-2 mt-3.5 -mb-2 grid">
					{budgets.map(budget => (
						<button
							key={budget.id}
							type="button"
							aria-pressed={scope === budget.id}
							onClick={() => onScope(scope === budget.id ? "all" : budget.id)}
							className="grid cursor-pointer gap-1.5 rounded-lg p-2 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
						>
							<BudgetFigures {...budget} color={themeColor(budget.color)} />
						</button>
					))}
					{unbudgeted && scope === "all" ? (
						<button
							type="button"
							onClick={() =>
								sheet.open({ show_unbudgeted: "true", effective_spending: "true" })
							}
							className="grid cursor-pointer gap-1.5 rounded-lg p-2 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
						>
							<BudgetFigures {...unbudgeted} color={themeColor(unbudgeted.color)} />
						</button>
					) : null}
				</div>
			</Card>
		</section>
	)
}

function BudgetFigures({ name, color, amount, spent, scheduled }: CalendarView["budgets"][number]) {
	return (
		<>
			<span className="flex items-center gap-2">
				<BudgetDot color={color} />
				<span className="min-w-0 flex-1 truncate font-medium">{name}</span>
				<span className="shrink-0 tabular-nums">
					{formatWholeCurrency(spent)}
					{amount === null ? null : (
						<span className="text-muted-foreground">
							{" "}
							of {formatWholeCurrency(amount)}
						</span>
					)}
				</span>
			</span>
			{amount === null ? null : (
				<PlanMeter spent={spent} scheduled={scheduled} plan={amount} color={color} />
			)}
		</>
	)
}

/** A round top for the bars, so the scale reads `$0`, its half and the whole. */
function scaleTop(days: CalendarDay[]) {
	const cap = scaleCap(days.map(day => day.spending))
	const step = 10 ** Math.floor(Math.log10(Math.max(cap, 10)))
	return Math.ceil(cap / step) * step || step
}

function DayLog({ view }: { view: CalendarView }) {
	const sheet = useRecordsSheet()
	const { period, scopeFilters, usual_day } = view
	const days = view.days.filter(day => day.in_month)
	const top = scaleTop(days)
	const usual =
		usual_day !== null && usual_day >= 0.5 && usual_day < top ? (usual_day / top) * 100 : null
	const scheduled = days.filter(day => day.is_future && day.records.some(r => r.spending))
	const weeks = groupBy(
		days.filter(day => !day.is_future),
		day => DateTime.fromISO(day.date).startOf("week").toFormat("yyyy-MM-dd"),
	)
	const groups = [
		...(scheduled.length ? [{ title: "Scheduled", days: scheduled }] : []),
		...[...weeks.values()].reverse().map(week => ({
			title: week.some(day => day.date === period.today) ? "This week" : rangeLabel(week),
			days: week,
		})),
	]
	const open = (from: string, to: string) =>
		sheet.open({ start_date: from, end_date: to, effective_spending: "true", ...scopeFilters })

	return (
		<section
			aria-label="Spending day by day"
			className="min-w-0 @[54rem]/page:col-start-1 @[54rem]/page:row-span-2 @[54rem]/page:row-start-1"
		>
			<Card className="@container/log gap-0 overflow-visible pt-0 pb-2 text-[0.8125rem]">
				{groups.length ? (
					<div
						className={cn(
							LINE,
							"sticky top-0 z-10 h-10 rounded-t-lg border-b bg-card text-[0.6875rem] text-muted-foreground tabular-nums",
						)}
					>
						<span className="relative col-start-2 h-4">
							<span className="absolute left-0">{formatWholeCurrency(0)}</span>
							<span className="absolute left-1/2 -translate-x-1/2">
								{formatWholeCurrency(top / 2)}
							</span>
							<span className="absolute right-0">
								{formatWholeCurrency(top)}
								{days.some(day => day.spending > top) ? "+" : ""}
							</span>
						</span>
						{usual === null ? null : (
							<span className="hidden items-center justify-end gap-1.5 @[34rem]/log:col-span-2 @[34rem]/log:flex">
								<span
									aria-hidden="true"
									className="h-3 border-l-[1.5px] border-dashed border-muted-foreground"
								/>
								Usual day {formatWholeCurrency(usual_day ?? 0)}
							</span>
						)}
					</div>
				) : null}
				{groups.map(group => {
					const records = group.days.flatMap(day => day.records.filter(r => r.spending))
					const from = group.days[0]?.date ?? ""
					const to = group.days.at(-1)?.date ?? ""
					return (
						<section key={from} aria-label={group.title}>
							<button
								type="button"
								disabled={!records.length}
								aria-label={`${group.title}, ${formatCurrency(totalSpending(records))}, ${pluralize(records.length, "Record")}`}
								onClick={() => open(from, to)}
								className="mt-2 flex w-full cursor-pointer items-baseline gap-2.5 px-4 pt-3 pb-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default disabled:hover:bg-transparent"
							>
								<span className="font-semibold">{group.title}</span>
								<span className="text-muted-foreground">
									{pluralize(records.length, "Record")}
								</span>
								<span className="ml-auto font-semibold tabular-nums">
									{formatCurrency(totalSpending(records))}
								</span>
							</button>
							{group.days
								.slice()
								.reverse()
								.map(day => (
									<DayLine
										key={day.date}
										day={day}
										top={top}
										usual={usual}
										isToday={day.date === period.today}
										onOpen={() => open(day.date, day.date)}
									/>
								))}
						</section>
					)
				})}
				{groups.length ? null : (
					<p className="px-4 pt-5 pb-3 text-muted-foreground">No scheduled spending</p>
				)}
			</Card>
		</section>
	)
}

function rangeLabel(days: CalendarDay[]) {
	const label = (day?: CalendarDay) => (day ? DateTime.fromISO(day.date).toFormat("d MMM") : "")
	return days.length === 1 ? label(days[0]) : `${label(days[0])} - ${label(days.at(-1))}`
}

function DayLine({
	day,
	top,
	usual,
	isToday,
	onOpen,
}: {
	day: CalendarDay
	top: number
	usual: number | null
	isToday: boolean
	onOpen: () => void
}) {
	const date = DateTime.fromISO(day.date)
	const records = day.records
		.filter(record => record.spending)
		.sort((a, b) => Math.abs(b.spending) - Math.abs(a.spending))
	const when = (
		<span className="flex items-center gap-1.5">
			<span className="w-7 text-muted-foreground">{date.toFormat("ccc")}</span>
			<span
				className={cn(
					"min-w-6 rounded-md px-1 text-center tabular-nums",
					records.length && "font-semibold",
					isToday && "bg-foreground font-semibold text-background",
				)}
			>
				{date.day}
			</span>
		</span>
	)
	const usualMark =
		usual === null ? null : (
			<span
				aria-hidden="true"
				className="absolute inset-y-0 border-l-[1.5px] border-dashed border-muted-foreground/55"
				style={{ left: `${usual}%` }}
			/>
		)
	if (!records.length)
		return (
			<div className={cn(LINE, "min-h-7 text-xs text-muted-foreground")}>
				{when}
				<span className="relative self-stretch @max-[34rem]/log:hidden">{usualMark}</span>
				<span>No spending</span>
			</div>
		)
	return (
		<button
			type="button"
			aria-label={`${date.toFormat("cccc d MMMM")}, ${formatCurrency(day.spending)}, ${pluralize(records.length, "Record")}`}
			onClick={onOpen}
			className={cn(
				LINE,
				"min-h-14 cursor-pointer gap-y-1 py-2 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @[34rem]/log:min-h-9.5 @[34rem]/log:py-0",
			)}
		>
			{when}
			<span className="relative flex min-h-4 items-center gap-0.5 self-stretch">
				<DayBar day={day} top={top} />
				{usualMark}
			</span>
			<span className="col-span-2 col-start-2 row-start-2 flex min-w-0 gap-2 text-muted-foreground @[34rem]/log:col-span-1 @[34rem]/log:col-start-3 @[34rem]/log:row-start-1">
				<span className="truncate">
					{records.slice(0, 3).map((record, index) => (
						<span key={record.id}>
							{index ? ", " : ""}
							<span className="text-foreground">{record.title}</span>{" "}
							<span className="tabular-nums">
								{formatWholeCurrency(record.spending)}
							</span>
						</span>
					))}
				</span>
				{records.length > 3 ? (
					<span className="shrink-0 tabular-nums">+{records.length - 3}</span>
				) : null}
			</span>
			<span
				className={cn(
					"col-start-3 row-start-1 text-right font-semibold tabular-nums @[34rem]/log:col-start-4",
					day.spending < 0 && "text-creative",
				)}
			>
				{formatCurrency(day.spending)}
			</span>
		</button>
	)
}

/** One day's spending on the shared scale, split by Monthly Budget; refunds shorten it. */
function DayBar({ day, top }: { day: CalendarDay; top: number }) {
	const colours = new Map<string, number>()
	const order = (record: CalendarRecord) => record.monthly_budget?.display_order ?? Infinity
	for (const record of day.records.slice().sort((a, b) => order(a) - order(b)))
		if (record.spending)
			colours.set(
				recordColor(record),
				(colours.get(recordColor(record)) ?? 0) + record.spending,
			)
	const parts = [...colours].filter(([, spending]) => spending > 0)
	const gross = parts.reduce((sum, [, spending]) => sum + spending, 0)
	const shown = gross ? (Math.min(top, Math.max(0, day.spending)) / gross / top) * 100 : 0
	return (
		<>
			{parts.map(([color, spending], index) => (
				<span
					key={color}
					aria-hidden="true"
					className={cn(
						"h-3.5 min-w-0.5 transition-[width] duration-300 ease-out motion-reduce:transition-none",
						index === parts.length - 1 && "rounded-r",
					)}
					style={{
						width: `${spending * shown}%`,
						...(day.is_future
							? { boxShadow: `inset 0 0 0 1.5px ${color}` }
							: { backgroundColor: color }),
					}}
				/>
			))}
			{day.spending > top ? (
				<span
					aria-hidden="true"
					className="absolute inset-y-0 right-3 w-1 -skew-x-[18deg] bg-card"
				/>
			) : null}
		</>
	)
}

function YearRail({ view: { year, month, months, scope, budgets } }: { view: CalendarView }) {
	const changeMonth = useChangeMonth()
	const top = scaleCap(months.flatMap(({ spent, scheduled }) => [...spent, ...scheduled])) || 1
	const color = budgets.find(budget => budget.id === scope)?.color
	return (
		<section
			aria-label="Spending by month"
			className="@[54rem]/page:col-start-2 @[54rem]/page:row-start-2"
		>
			<Card className="gap-1 px-2 pt-3.5 pb-2">
				<CardTitle className="px-2 pb-1">{year}</CardTitle>
				<div
					className="grid"
					style={
						{
							"--bar": color ? themeColor(color) : "var(--foreground)",
						} as React.CSSProperties
					}
				>
					{months.map(({ date, spent, scheduled }) => {
						const at = DateTime.fromISO(date)
						const isShown = at.monthLong === month
						const total = [...spent, ...scheduled].reduce(
							(sum, value) => sum + value,
							0,
						)
						const spending = spent.length ? spent.reduce((sum, v) => sum + v, 0) : total
						return (
							<button
								key={date}
								type="button"
								aria-current={isShown ? "true" : undefined}
								aria-label={`${at.toFormat("MMMM yyyy")}, ${formatCurrency(spending)}${spent.length ? "" : " scheduled"}`}
								onClick={() => changeMonth(at)}
								className="group grid min-h-9 cursor-pointer grid-cols-[1.9rem_minmax(0,1fr)_3.5rem] items-end gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-4 transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-muted aria-[current]:font-semibold"
							>
								<span>{at.toFormat("LLL")}</span>
								<span aria-hidden="true" className="flex h-6 items-end gap-[1.5px]">
									{[...spent, ...scheduled].map((value, index) => (
										<span
											key={index}
											className={cn(
												"flex-1 rounded-t-[1px]",
												value <= 0
													? "h-px bg-border"
													: index < spent.length
														? "bg-(--bar) opacity-40 group-aria-[current]:opacity-100"
														: "border border-b-0 border-(--bar)",
											)}
											style={
												value > 0
													? {
															height: `${Math.max(6, Math.min(1, value / top) * 100)}%`,
														}
													: undefined
											}
										/>
									))}
								</span>
								<span
									className={cn(
										"text-right tabular-nums",
										!spent.length && "text-muted-foreground",
									)}
								>
									{formatWholeCurrency(spending)}
								</span>
							</button>
						)
					})}
				</div>
			</Card>
		</section>
	)
}
