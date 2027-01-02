"use client"

import { DateTime } from "luxon"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { BudgetDot, recordColor } from "@/components/calendar/calendar-marks"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime, IncompleteBadge } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Card } from "@/components/ui/card"
import { useCalendarDay } from "@/hooks/use-calendar-day"
import { useElementWidth } from "@/hooks/use-element-width"
import { useRecordsSheet } from "@/hooks/use-records-sheet"
import { formatWholeCurrency } from "@/lib/chart-currency"
import { scaleCap } from "@/lib/chart-scale"
import { shortParts } from "@/lib/locations"
import { themeColor } from "@/lib/palette"
import { cn, formatCurrency, groupBy, pluralize } from "@/lib/utils"
import {
	type CalendarDay,
	type CalendarRecord,
	type CalendarView,
	type TimeBand,
	totalSpending,
} from "@/logic/dashboard-calendar"
import { pathRecord, pathRecords } from "@/routes"

const BANDS: { id: TimeBand; label: string; hours: string }[] = [
	{ id: "morning", label: "Morning", hours: "06:00 - 11:59" },
	{ id: "midday", label: "Midday", hours: "12:00 - 16:59" },
	{ id: "evening", label: "Evening", hours: "17:00 - 20:59" },
	{ id: "night", label: "Night", hours: "21:00 - 05:59" },
]
const COLUMNS = "grid grid-cols-[5.75rem_repeat(7,minmax(0,1fr))]"
const AGENDA_BELOW = 720
const AHEAD =
	"bg-[repeating-linear-gradient(-45deg,transparent_0_6px,color-mix(in_oklab,var(--foreground)_3%,transparent)_6px_12px)]"

const shortMoney = (value: number) =>
	Math.abs(value) < 100 ? formatCurrency(value) : formatWholeCurrency(value)
const spendingText = (value: number) => (value ? shortMoney(value) : "-")
const weekRange = (week: CalendarDay[]) =>
	[week[0], week.at(-1)]
		.map(day => (day ? DateTime.fromISO(day.date).toFormat("d MMM") : ""))
		.join(" - ")

/** What an ordinary Record costs here, which decides how loud each Record's card is. */
function typicalSpending(days: CalendarDay[]) {
	const spending = days
		.flatMap(day => day.records.map(record => record.spending))
		.filter(value => value > 0)
		.sort((a, b) => a - b)
	return spending[Math.floor(spending.length / 2)] ?? 0
}

/** One week by time of day, under the month's weeks. */
export default function SpendingWeek({
	view,
	onScope,
	onOpen,
}: {
	view: CalendarView
	onScope: (scope: string) => void
	onOpen: (record: CalendarRecord) => void
}) {
	const { selected, select, turn } = useCalendarDay(view)
	const { ref, width } = useElementWidth()
	const [band, setBand] = useState<TimeBand | null>(null)
	const weeks = Array.from({ length: view.days.length / 7 }, (_, index) =>
		view.days.slice(index * 7, index * 7 + 7),
	)
	const week = weeks.find(days => days.some(day => day.date === selected)) ?? []
	const records = week.flatMap(day => day.records)
	const card = {
		typical: typicalSpending(view.days),
		onOpen,
	}

	return (
		<div className="grid gap-4">
			<WeekPulse view={view} weeks={weeks} week={week} onSelect={select} />
			<section ref={ref} aria-label="Week by time of day" className="min-w-0">
				<Card className="gap-0 overflow-hidden py-0">
					<div className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2.5">
						<ButtonGroup>
							<Button
								variant="outline"
								size="icon"
								aria-label="Previous week"
								onClick={() => turn(-1)}
							>
								<IconifyIcon icon="lucide:chevron-left" />
							</Button>
							<Button
								variant="outline"
								size="icon"
								aria-label="Next week"
								onClick={() => turn(1)}
							>
								<IconifyIcon icon="lucide:chevron-right" />
							</Button>
						</ButtonGroup>
						<h3 className="text-sm font-semibold">{weekRange(week)}</h3>
						<Badge variant="secondary">{pluralize(records.length, "Record")}</Badge>
						<Button variant="outline" size="sm" className="ml-auto" asChild>
							<Link
								href={pathRecords({
									start_date: week[0]?.date,
									end_date: week.at(-1)?.date,
									monthly_budget_id: view.scopeFilters.monthly_budget_id,
								})}
							>
								Open in Records <IconifyIcon icon="lucide:arrow-up-right" />
							</Link>
						</Button>
					</div>
					{width === 0 ? null : width < AGENDA_BELOW ? (
						<DayAgenda
							view={view}
							week={week}
							selected={selected}
							band={band}
							onSelect={select}
							{...card}
						/>
					) : (
						<BandGrid view={view} week={week} band={band} {...card} />
					)}
					<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t bg-muted/20 px-3.5 py-2.5">
						<div className="flex flex-wrap items-center gap-1.5">
							{BANDS.map(({ id, label }) => {
								const total = totalSpending(records.filter(r => r.band === id))
								return (
									<Pill
										key={id}
										label={label}
										value={spendingText(total)}
										pressed={band === id}
										onClick={() => setBand(band === id ? null : id)}
									/>
								)
							})}
						</div>
						<div className="flex flex-wrap items-center gap-1.5">
							{view.budgets.map(({ id, name, color }) => (
								<Pill
									key={id}
									label={name}
									color={themeColor(color)}
									value={spendingText(
										totalSpending(
											records.filter(r => r.monthly_budget_id === id),
										),
									)}
									pressed={view.scope === id}
									onClick={() => onScope(view.scope === id ? "all" : id)}
								/>
							))}
						</div>
					</div>
				</Card>
			</section>
		</div>
	)
}

function Pill({
	label,
	value,
	color,
	pressed,
	onClick,
}: {
	label: string
	value: string
	color?: string
	pressed: boolean
	onClick: () => void
}) {
	return (
		<button
			type="button"
			aria-pressed={pressed}
			onClick={onClick}
			className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs transition-colors duration-150 ease-out outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-muted aria-pressed:font-medium"
		>
			{color ? <BudgetDot color={color} /> : null}
			{label}
			<span className="text-muted-foreground tabular-nums">{value}</span>
		</button>
	)
}

function WeekPulse({
	view: { days, standing, month },
	weeks,
	week,
	onSelect,
}: {
	view: CalendarView
	weeks: CalendarDay[][]
	week: CalendarDay[]
	onSelect: (day: string) => void
}) {
	const elapsed = week.filter(day => !day.is_future)
	const spent = totalSpending(elapsed)
	const scheduled = totalSpending(week.filter(day => day.is_future))
	const monthLength = days.filter(day => day.in_month).length
	const pace = standing.plan ? (standing.plan / monthLength) * elapsed.length : null
	const gap = pace === null || !elapsed.length ? null : spent - pace
	const top = scaleCap(days.map(day => day.spending)) || 1

	const strip = useRef<HTMLDivElement>(null)
	const index = weeks.indexOf(week)
	useEffect(() => {
		const shown = strip.current?.children[index]
		if (!strip.current || !(shown instanceof HTMLElement)) return
		strip.current.scrollLeft =
			shown.offsetLeft - (strip.current.clientWidth - shown.offsetWidth) / 2
	}, [index])

	return (
		<Card className="gap-3 p-4">
			<dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
				<Stat label="Week spending" value={formatCurrency(spent)} strong>
					{gap === null ? null : (
						<span
							title={`${formatWholeCurrency(standing.plan ?? 0)} planned for ${month}, spread evenly over its days`}
							className={cn(
								"rounded-full px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap",
								gap > 0
									? "bg-warning/10 text-warning"
									: "bg-creative/10 text-creative",
							)}
						>
							{shortMoney(Math.abs(gap))} {gap > 0 ? "over" : "under"} even pace
						</span>
					)}
				</Stat>
				<Stat
					label="Daily average"
					value={elapsed.length ? formatCurrency(spent / elapsed.length) : "-"}
				/>
				{scheduled ? <Stat label="Scheduled" value={formatCurrency(scheduled)} /> : null}
				<Stat label="Month total" value={formatCurrency(standing.spent)} />
			</dl>
			<div ref={strip} className="relative -mx-1 flex gap-2 overflow-x-auto p-1">
				{weeks.map(own => {
					const range = weekRange(own)
					const first = own.find(day => day.in_month)?.date ?? own[0]?.date ?? ""
					return (
						<button
							key={range}
							type="button"
							aria-pressed={own === week}
							aria-label={`${range}, ${formatCurrency(totalSpending(own))}`}
							onClick={() => onSelect(first)}
							className="grid min-w-38 flex-1 cursor-pointer gap-1.5 rounded-lg border border-transparent bg-muted/40 px-2.5 py-2 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-card"
						>
							<span className="flex items-baseline justify-between gap-1.5 text-[0.6875rem]">
								<span className="whitespace-nowrap text-muted-foreground">
									{range}
								</span>
								<span className="font-semibold tabular-nums">
									{spendingText(Math.round(totalSpending(own)))}
								</span>
							</span>
							<span
								aria-hidden="true"
								className="grid h-6 grid-cols-7 items-end gap-[3px]"
							>
								{own.map(day => (
									<PulseBar key={day.date} day={day} top={top} />
								))}
							</span>
						</button>
					)
				})}
			</div>
		</Card>
	)
}

function Stat({
	label,
	value,
	strong = false,
	children,
}: {
	label: string
	value: string
	strong?: boolean
	children?: React.ReactNode
}) {
	return (
		<div className="flex items-baseline gap-1.5">
			<dt className="text-muted-foreground">{label}</dt>
			<dd
				className={cn(
					"flex items-baseline gap-1.5 font-semibold tabular-nums",
					strong ? "text-base" : "text-sm",
				)}
			>
				{value}
				{children}
			</dd>
		</div>
	)
}

function PulseBar({ day, top }: { day: CalendarDay; top: number }) {
	if (day.spending <= 0) return <span className="h-0.5 rounded-sm bg-border" />
	const largest = day.records.reduce((a, b) => (b.spending > a.spending ? b : a))
	return (
		<span
			className={cn(
				"rounded-xs",
				day.is_future && "border border-dashed border-muted-foreground",
				!day.in_month && "opacity-30",
			)}
			style={{
				height: `${Math.max(18, Math.min(1, day.spending / top) * 100)}%`,
				backgroundColor: day.is_future ? undefined : recordColor(largest),
			}}
		/>
	)
}

type CardOptions = { typical: number; onOpen: (record: CalendarRecord) => void }

function BandGrid({
	view: { period, scopeFilters },
	week,
	band,
	typical,
	onOpen,
}: CardOptions & { view: CalendarView; week: CalendarDay[]; band: TimeBand | null }) {
	const sheet = useRecordsSheet()
	const rows = [
		{ id: null, label: "No time", hours: "Date only" },
		...BANDS.map(row => ({ ...row })),
	].filter(row => row.id || week.some(day => day.records.some(record => !record.band)))
	return (
		<div>
			<div className={cn(COLUMNS, "border-b")}>
				<span className="self-end px-2.5 py-2.5 text-[0.6875rem] text-muted-foreground">
					Time
				</span>
				{week.map(day => {
					const date = DateTime.fromISO(day.date)
					return (
						<button
							key={day.date}
							type="button"
							aria-label={`${date.toFormat("cccc d MMMM")}, ${formatCurrency(day.spending)}, ${pluralize(day.records.length, "Record")}`}
							onClick={() =>
								sheet.open({
									start_date: day.date,
									end_date: day.date,
									...scopeFilters,
								})
							}
							className={cn(
								"grid min-w-0 cursor-pointer gap-1.5 border-l p-2.5 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
								!day.in_month && "opacity-45",
								day.is_future && AHEAD,
							)}
						>
							<span className="flex items-center justify-between">
								<span className="text-[0.6875rem] text-muted-foreground uppercase">
									{date.toFormat("ccc")}
								</span>
								<DayNumber day={date.day} isToday={day.date === period.today} />
							</span>
							<span className="flex items-baseline justify-between gap-1 tabular-nums">
								<span
									className={cn(
										"text-sm font-semibold",
										!day.spending && "font-normal text-muted-foreground",
										day.spending < 0 && "text-creative",
									)}
								>
									{spendingText(day.spending)}
								</span>
								{day.records.length ? (
									<span className="text-[0.6875rem] text-muted-foreground">
										{day.records.length}
									</span>
								) : null}
							</span>
							<DayMix day={day} />
						</button>
					)
				})}
			</div>
			{rows.map(row => {
				const inRow = (day: CalendarDay) => day.records.filter(r => r.band === row.id)
				return (
					<section
						key={row.label}
						aria-label={row.label}
						className={cn(
							COLUMNS,
							"border-b transition-opacity duration-200 ease-out last:border-b-0",
							band && band !== row.id && "opacity-30",
						)}
					>
						<div className="flex flex-col justify-between gap-1.5 bg-muted/20 p-2">
							<div>
								<p className="text-xs font-semibold">{row.label}</p>
								<p className="text-[0.625rem] whitespace-nowrap text-muted-foreground tabular-nums">
									{row.hours}
								</p>
							</div>
							<p className="text-[0.6875rem] font-semibold text-muted-foreground tabular-nums">
								{spendingText(totalSpending(week.flatMap(inRow)))}
							</p>
						</div>
						{week.map(day => (
							<div
								key={day.date}
								className={cn(
									"flex min-w-0 flex-col gap-1.5 border-l p-1.5",
									row.id ? "min-h-20" : "min-h-10",
									day.date === period.today && "bg-foreground/[0.025]",
									!day.in_month && "opacity-45",
									day.is_future && AHEAD,
								)}
							>
								{inRow(day).map(record => (
									<RecordCard
										key={record.id}
										record={record}
										isScheduled={day.is_future}
										typical={typical}
										onOpen={onOpen}
									/>
								))}
							</div>
						))}
					</section>
				)
			})}
		</div>
	)
}

function DayNumber({ day, isToday }: { day: number; isToday: boolean }) {
	return (
		<span
			className={cn(
				"grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums",
				isToday && "bg-foreground text-background",
			)}
		>
			{day}
		</span>
	)
}

function DayMix({ day }: { day: CalendarDay }) {
	const spending = day.records.filter(record => record.spending > 0)
	const colours = groupBy(spending, recordColor)
	const total = totalSpending(spending)
	return (
		<span
			aria-hidden="true"
			className="flex h-[3px] gap-px overflow-hidden rounded-full bg-muted"
		>
			{[...colours].map(([color, records]) => (
				<span
					key={color}
					style={{
						width: `${(totalSpending(records) / total) * 100}%`,
						backgroundColor: color,
					}}
				/>
			))}
		</span>
	)
}

/** A phone's week: a strip of days over the chosen day's Records. */
function DayAgenda({
	view: { period, scopeFilters },
	week,
	selected,
	band,
	onSelect,
	typical,
	onOpen,
}: CardOptions & {
	view: CalendarView
	week: CalendarDay[]
	selected: string
	band: TimeBand | null
	onSelect: (day: string) => void
}) {
	const sheet = useRecordsSheet()
	const day = week.find(({ date }) => date === selected)
	if (!day) return null
	const title = DateTime.fromISO(day.date).toFormat("cccc d MMMM")
	const groups = [{ id: null, label: "No time", hours: "Date only" }, ...BANDS]
		.map(group => ({ ...group, records: day.records.filter(r => r.band === group.id) }))
		.filter(group => group.records.length)
	return (
		<>
			<div className="grid grid-cols-7 gap-1 border-b px-2.5 py-2">
				{week.map(({ date, spending, in_month }) => {
					const at = DateTime.fromISO(date)
					return (
						<button
							key={date}
							type="button"
							aria-pressed={date === selected}
							aria-label={`${at.toFormat("cccc d MMMM")}, ${formatCurrency(spending)}`}
							onClick={() => onSelect(date)}
							className={cn(
								"grid min-h-16 cursor-pointer justify-items-center gap-0.5 rounded-lg border border-transparent py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground aria-pressed:bg-muted",
								!in_month && "opacity-45",
							)}
						>
							<span className="text-[0.625rem] text-muted-foreground uppercase">
								{at.toFormat("ccc")}
							</span>
							<DayNumber day={at.day} isToday={date === period.today} />
							<span className="text-[0.625rem] text-muted-foreground tabular-nums">
								{spending ? formatWholeCurrency(spending) : "-"}
							</span>
						</button>
					)
				})}
			</div>
			<div className="grid gap-4 p-3">
				{day.records.length ? (
					<button
						type="button"
						aria-label={`${title}, ${pluralize(day.records.length, "Record")}`}
						onClick={() =>
							sheet.open({
								start_date: day.date,
								end_date: day.date,
								...scopeFilters,
							})
						}
						className="-m-1 flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-1 text-left text-sm font-semibold outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
					>
						{title}
						<span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
							{pluralize(day.records.length, "Record")}
							<IconifyIcon icon="lucide:chevron-right" className="size-3.5" />
						</span>
					</button>
				) : (
					<p className="py-4 text-center text-muted-foreground">No Records on {title}</p>
				)}
				{groups.map(({ id, label, hours, records }) => (
					<section
						key={label}
						aria-label={label}
						className={cn(
							"grid gap-1.5 transition-opacity duration-200 ease-out",
							band && band !== id && "opacity-30",
						)}
					>
						<p className="flex items-baseline justify-between border-b pb-1 font-medium text-muted-foreground">
							<span>
								{label} · {hours}
							</span>
							<span className="tabular-nums">
								{spendingText(totalSpending(records))}
							</span>
						</p>
						{records.map(record => (
							<RecordCard
								key={record.id}
								record={record}
								isWide
								isScheduled={day.is_future}
								typical={typical}
								onOpen={onOpen}
							/>
						))}
					</section>
				))}
			</div>
		</>
	)
}

/** A small payment is one quiet line, an ordinary one a card, and a large one a tinted card. */
function RecordCard({
	record,
	isWide = false,
	isScheduled,
	typical,
	onOpen,
}: {
	record: CalendarRecord
	/** Room for the amount beside the title, instead of under it. */
	isWide?: boolean
	isScheduled: boolean
	typical: number
	onOpen: (record: CalendarRecord) => void
}) {
	const color = recordColor(record)
	const isIn = record.amount > 0
	const isQuiet =
		!isScheduled &&
		!record.incomplete_reasons.length &&
		record.spending > 0 &&
		record.spending < typical
	const isLarge = typical > 0 && record.spending >= typical * 4
	const meta = [formatRowTime(record.datetime, true), shortParts(record.location_parts)[0]?.name]
		.filter(Boolean)
		.join(" · ")
	const amount = (
		<span
			className={cn(
				"shrink-0 tabular-nums",
				isQuiet ? "text-muted-foreground" : "font-semibold",
				isIn && "text-creative",
			)}
		>
			{isIn ? "+" : ""}
			{shortMoney(Math.abs(record.amount))}
		</span>
	)
	return (
		<Link
			href={pathRecord(record.id)}
			data-opens-in-place
			aria-label={`Open ${record.title}`}
			title={[record.title, formatCurrency(record.amount), meta].filter(Boolean).join(" · ")}
			onClick={event => {
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
				event.preventDefault()
				onOpen(record)
			}}
			className={cn(
				"relative min-w-0 rounded-md text-xs transition-colors duration-150 ease-out outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
				isQuiet
					? "flex items-center gap-1 px-1 py-1"
					: "grid grid-cols-[minmax(0,1fr)] gap-0.5 border bg-card py-1.5 pr-2 pl-2.5 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-(--record) before:content-['']",
				isLarge &&
					"border-[color-mix(in_oklab,var(--record)_28%,var(--border))] bg-[color-mix(in_oklab,var(--record)_9%,var(--card))]",
				isScheduled && "border-dashed",
			)}
			style={{ "--record": color } as React.CSSProperties}
		>
			{isQuiet ? (
				<>
					<BudgetDot color={color} className="size-1.5" />
					<span className="min-w-0 flex-1 truncate">{record.title}</span>
					{amount}
				</>
			) : (
				<>
					<span className="flex items-baseline justify-between gap-1.5">
						<span className="min-w-0 truncate font-medium">{record.title}</span>
						{isWide ? amount : null}
					</span>
					{isWide && !meta ? null : (
						<span className="line-clamp-2 text-[0.6875rem] leading-4 text-muted-foreground">
							{isWide ? null : <span className="text-foreground">{amount}</span>}
							{isWide || !meta ? "" : " · "}
							{meta}
						</span>
					)}
					{record.incomplete_reasons.length || isScheduled ? (
						<span className="flex flex-wrap gap-1 pt-0.5">
							<IncompleteBadge record={record} />
							{isScheduled ? <Badge variant="secondary">Scheduled</Badge> : null}
						</span>
					) : null}
				</>
			)}
		</Link>
	)
}
