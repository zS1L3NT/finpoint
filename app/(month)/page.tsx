"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { DateTime } from "luxon"
import Link from "next/link"
import { memo, useRef, useState } from "react"
import { toast } from "sonner"
import SpendingJournal from "@/components/calendar/spending-journal"
import SpendingLanes from "@/components/calendar/spending-lanes"
import SpendingWeek from "@/components/calendar/spending-week"
import CashflowChart from "@/components/charts/cashflow-chart"
import CategoryHistoryChart from "@/components/charts/category-history-chart"
import CategoryMovers from "@/components/charts/category-movers"
import DailySpendingChart from "@/components/charts/daily-spending-chart"
import MonthlyBudgetUsage from "@/components/charts/monthly-budget-usage"
import SpendingCalendar from "@/components/charts/spending-calendar"
import TotalSpendingChart from "@/components/charts/total-spending-chart"
import MonthlyBudgetDialog from "@/components/dialogs/monthly-budget"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import ExpectedPaymentsCard from "@/components/expected-payments-card"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { MonthHeaderPortal } from "@/components/layout/month-header-slot"
import { Metric as DashboardMetric, type Delta, MetricGrid } from "@/components/metric"
import MonthlyBudgetBadge from "@/components/monthly-budget-badge"
import RecordsSheet from "@/components/sheets/records-sheet"
import { FILTER_CONTROL_CLASS } from "@/components/table/filter-bar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useHistory } from "@/history"
import { useMonthParams } from "@/hooks/use-month-params"
import { STALE_MONTH_CLASS, useMonthTransition, useStaleDim } from "@/hooks/use-month-transition"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useRecordsSheet } from "@/hooks/use-records-sheet"
import { useStagedMount } from "@/hooks/use-staged-mount"
import { useUrlParams } from "@/hooks/use-url-params"
import { themeColor } from "@/lib/palette"
import { cn, formatCurrency, pluralize } from "@/lib/utils"
import type { AnalyticsSummary } from "@/logic/analytics"
import { listCategories } from "@/logic/categories"
import { getDashboardView, type TrendMonth } from "@/logic/dashboard"
import { getCalendarView } from "@/logic/dashboard-calendar"
import { listExpectedPayments, type PersonPayments } from "@/logic/expected-payments"
import { hasWorkspaceActivity, loadDemoWorkspace } from "@/logic/workspace"
import { pathAllocator, pathImporter, pathStatements } from "@/routes"

type DashboardView = Awaited<ReturnType<typeof getDashboardView>>
type DashboardData = DashboardView["dashboard"]
type DashboardMonthlyBudget = DashboardData["monthlyBudgets"][number]
type Comparison = DashboardData["comparison"]
type ComparisonValue = Comparison["income"]
type Projection = DashboardView["pace"]["projection"]
type PaceData = DashboardView["pace"]

const VIEWS = {
	journal: { label: "Journal", icon: "lucide:list" },
	week: { label: "Week", icon: "lucide:calendar-days" },
	lanes: { label: "Lanes", icon: "lucide:chart-no-axes-column" },
	summary: { label: "Summary", icon: "lucide:layout-dashboard" },
}
type ViewName = keyof typeof VIEWS
const isViewName = (value: string | null): value is ViewName => value !== null && value in VIEWS

export default function DashboardPage() {
	const { params, setParams } = useUrlParams()
	const active = useLiveQuery(() => hasWorkspaceActivity(), [])
	const asked = params.get("view")
	const view = isViewName(asked) ? asked : "journal"

	return (
		<>
			{active === undefined ? null : (
				<ToggleGroup
					type="single"
					aria-label="Dashboard view"
					className="grid w-full grid-cols-4 sm:inline-flex sm:w-fit"
					value={view}
					onValueChange={value =>
						value && setParams({ view: value === "journal" ? null : value })
					}
				>
					{Object.entries(VIEWS).map(([name, { label, icon }]) => (
						<ToggleGroupItem
							key={name}
							value={name}
							className={cn("h-8 gap-1.5 sm:px-3", name === "summary" && "sm:ml-3")}
						>
							<IconifyIcon icon={icon} className="hidden size-3.5 sm:block" />
							{label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			)}
			{view === "summary" ? (
				<SummaryView active={active} />
			) : (
				<SpendingViews view={view} active={active} />
			)}
			{active === undefined ? null : <RecordsSheet />}
		</>
	)
}

function SpendingViews({
	view,
	active,
}: {
	view: Exclude<ViewName, "summary">
	active: boolean | undefined
}) {
	const { month, year } = useMonthParams()
	const contentRef = useRef<HTMLDivElement>(null)
	const { params, setParams } = useUrlParams()
	const storedScope = params.get("scope") ?? "all"
	const data = useLiveQuery(
		() => getCalendarView({ month, year, scope: storedScope }),
		[month, year, storedScope],
	)
	const categories = useLiveQuery(() => listCategories(), [])
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()
	const dataKey = data ? `${data.month}-${data.year}` : null
	const stale = dataKey !== null && dataKey !== `${month}-${year}`
	const dim = useStaleDim(stale)
	useMonthTransition(contentRef, dataKey)
	const setScope = (value: string) =>
		setParams({ scope: value === "all" ? null : value }, { replace: true })

	return data ? (
		<div
			ref={contentRef}
			aria-busy={stale}
			className={cn("reveal grid gap-5 md:gap-6", dim && STALE_MONTH_CLASS)}
		>
			<MonthHeaderPortal slot="controls">
				<ScopeSelect value={data.scope} budgets={data.budgets} onChange={setScope} />
			</MonthHeaderPortal>
			{data.period.is_future ? null : (
				<MonthHeaderPortal slot="status">
					<ReviewLinks data={data} month={data.month} year={data.year} />
				</MonthHeaderPortal>
			)}
			{active === false ? <DemoOffer /> : null}
			{view === "journal" ? (
				<SpendingJournal view={data} onScope={setScope} />
			) : view === "week" ? (
				<SpendingWeek view={data} onScope={setScope} onOpen={handleEdit} />
			) : (
				<SpendingLanes view={data} />
			)}
			{editingRecord ? (
				<RecordEditorDialog
					key={editingRecord.id}
					record={editingRecord}
					statements={editingRecord.statements}
					categories={categories ?? []}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) setEditingRecord(null)
					}}
				/>
			) : null}
		</div>
	) : null
}

function SummaryView({ active }: { active: boolean | undefined }) {
	const { month, year } = useMonthParams()
	const contentRef = useRef<HTMLDivElement>(null)
	const { params, setParams } = useUrlParams()
	const storedScope = params.get("scope") ?? "all"
	const view = useLiveQuery(
		() => getDashboardView({ month, year, scope: storedScope }),
		[month, year, storedScope],
	)
	const expected = useLiveQuery(() => listExpectedPayments(), [])
	const data = view?.dashboard
	const dataKey = data ? `${data.month}-${data.year}` : null
	const stale = dataKey !== null && dataKey !== `${month}-${year}`
	const dim = useStaleDim(stale)
	useMonthTransition(contentRef, dataKey)
	return view ? (
		<div
			ref={contentRef}
			aria-busy={stale}
			className={cn("reveal grid gap-5 md:gap-6", dim && STALE_MONTH_CLASS)}
		>
			<DashboardBody
				view={view}
				expected={expected}
				active={active}
				setParams={setParams}
				fallbackMonth={data?.month ?? month}
			/>
		</div>
	) : null
}

const DashboardBody = memo(function DashboardBody({
	view,
	expected,
	active,
	setParams,
	fallbackMonth,
}: {
	view: DashboardView
	expected: PersonPayments[] | undefined
	active: boolean | undefined
	fallbackMonth: string
	setParams: ReturnType<typeof useUrlParams>["setParams"]
}) {
	const sheet = useRecordsSheet()
	const data = view.dashboard
	const budgets = data.monthlyBudgets
	const paceData = view.pace
	const monthlyBudgetDailyData = view.monthlyBudgetDaily
	const setScope = (value: string) =>
		setParams({ scope: value === "all" ? null : value }, { replace: true })
	const stage = useStagedMount(5, true)
	const {
		scope,
		scopedBudgetIds,
		scopedCategories,
		scopedComparisonCount,
		scopedDaily,
		scopeLabel,
		scopeColor,
		scopeFilters,
		paceFilters,
	} = view
	const { period, summary, series, future_records_count } = data
	const dataMonth = data.month ?? fallbackMonth
	const dataYear = data.year
	const comparison = data.comparison
	const paceSeries = paceData.series
	const paceProjection = paceData.projection
	const paceAmount = paceData.paceMonthlyBudget
	const completedMonth = paceData.completedMonth
	const highestSpendingDay = paceData.highestSpendingDay
	const dailyLines = monthlyBudgetDailyData.monthlyBudgets.map(budget => ({
		...budget,
		dashed: budget.id === "unbudgeted",
	}))
	const categoryRecordHref = (id: string, at?: DateTime) =>
		sheet.href({
			category_ids: id,
			effective_spending: "true",
			start_date: at?.startOf("month").toISODate() ?? undefined,
			end_date: at?.endOf("month").toISODate() ?? undefined,
			...scopeFilters,
		})
	const openDay = (date: string) =>
		sheet.open({ start_date: date, end_date: date, ...scopeFilters })
	return (
		<>
			{active === false ? <DemoOffer /> : null}
			{period.is_future ? (
				<div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4">
					<div>
						<p className="text-sm font-semibold">
							Plan for {dataMonth} {dataYear}
						</p>
						<p className="mt-1 text-xs text-muted-foreground">
							Spending results begin on 1 {dataMonth}.
						</p>
					</div>
					<Button variant="outline" size="sm" asChild>
						<Link href={sheet.href()} scroll={false}>
							{future_records_count
								? `Review ${pluralize(future_records_count, "future-dated Record")}`
								: "Plan Records"}
							<IconifyIcon icon="lucide:arrow-up-right" />
						</Link>
					</Button>
				</div>
			) : (
				<SummaryBand
					summary={summary}
					comparison={comparison}
					trend={view.trend}
					through={period.through}
				/>
			)}
			<MonthHeaderPortal slot="controls">
				<ScopeSelect value={scope} budgets={budgets} onChange={setScope} />
			</MonthHeaderPortal>
			{!period.is_future ? (
				<MonthHeaderPortal slot="status">
					<ReviewLinks data={data} month={dataMonth} year={dataYear} />
				</MonthHeaderPortal>
			) : null}
			<div
				className={cn(
					"grid gap-5",
					!period.is_future && "xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
				)}
			>
				{!period.is_future ? (
					<Card className="min-w-0">
						<CardHeader>
							<ScopedCardTitle scope={scopeLabel} color={scopeColor}>
								Spending forecast
							</ScopedCardTitle>
							{paceProjection.available ? (
								<CardDescription>
									If recorded daily spending continues, plus scheduled spending.
								</CardDescription>
							) : null}
						</CardHeader>
						<CardContent className="flex min-h-0 flex-1 flex-col">
							<CashflowChart
								data={paceSeries}
								forecast={paceData.forecast}
								month={dataMonth}
								year={dataYear}
								amount={paceAmount?.amount ?? null}
								amountLabel={
									paceData.singleBudget ? (paceAmount?.name ?? null) : "Total"
								}
								showProjection={paceProjection.available}
								recordFilters={paceFilters}
							/>
							<PaceSummary
								projection={paceProjection}
								completedMonth={completedMonth}
								highestSpendingDay={highestSpendingDay}
								spending={paceData.spending}
								amount={paceAmount?.amount ?? null}
								remaining={paceData.remaining}
							/>
						</CardContent>
					</Card>
				) : null}
				<Card className="min-w-0">
					<CardHeader>
						<div className="flex items-start justify-between gap-3">
							<div>
								<CardTitle>Monthly Budgets</CardTitle>
								<CardDescription className="mt-1">
									Segment size = planned share · Fill = amount used
								</CardDescription>
							</div>
							<MonthlyBudgetDialog
								month={dataMonth}
								year={dataYear}
								trigger={
									<Button variant="outline" size="sm">
										<IconifyIcon icon="lucide:plus" /> Create Monthly Budget
									</Button>
								}
							/>
						</div>
					</CardHeader>
					<CardContent className="flex flex-1 flex-col">
						<MonthlyBudgetUsage
							budgets={budgets}
							unbudgeted={data.categories.reduce(
								(sum, category) =>
									sum + (category.monthly_budget_spending.unbudgeted ?? 0),
								0,
							)}
							selected={budgets.some(budget => budget.id === scope) ? scope : null}
							onSelect={setScope}
							edit={budget => (
								<MonthlyBudgetDialog
									monthlyBudget={budgets.find(item => item.id === budget.id)}
									month={dataMonth}
									year={dataYear}
									trigger={
										<Button
											variant="ghost"
											size="sm"
											className="min-h-8"
											onClick={event => event.stopPropagation()}
											aria-label={`Edit ${budget.name}`}
										>
											Edit
										</Button>
									}
								/>
							)}
						/>
					</CardContent>
				</Card>
			</div>
			{expected && <ExpectedPaymentsCard people={expected} allMonths />}
			{!period.is_future && stage > 0 ? (
				<CategoryHistoryChart
					key={`${dataMonth}-${dataYear}`}
					categories={scopedCategories}
					months={data.comparison_history}
					through={period.through}
					monthlyBudgetIds={scope === "all" ? null : scopedBudgetIds}
					recordHref={categoryRecordHref}
					badge={
						<ScopeLabel
							scope={scope === "all" ? "All budgets" : scopeLabel}
							color={scopeColor}
						/>
					}
				/>
			) : null}
			{!period.is_future && stage > 1 ? (
				<div className="grid gap-5 lg:grid-cols-2">
					<Card className="min-w-0">
						<CardHeader>
							<ScopedCardTitle
								scope={scope === "all" ? "All budgets" : scopeLabel}
								color={scopeColor}
							>
								Spending calendar
							</ScopedCardTitle>
						</CardHeader>
						<CardContent>
							<SpendingCalendar
								month={dataMonth}
								year={dataYear}
								daily={scopedDaily}
								through={period.through}
								onSelect={openDay}
							/>
						</CardContent>
					</Card>
					<Card className="min-w-0">
						<CardHeader>
							<ScopedCardTitle
								scope={scope === "all" ? "All budgets" : scopeLabel}
								color={scopeColor}
							>
								Biggest changes
							</ScopedCardTitle>
							<CardDescription>
								Categories that moved most against your usual spending.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<CategoryMovers
								categories={scopedCategories}
								comparisonCount={scopedComparisonCount}
								recordHref={categoryRecordHref}
							/>
						</CardContent>
					</Card>
				</div>
			) : null}
			{!period.is_future && stage > 2 ? (
				<Card className="min-w-0">
					<CardHeader>
						<ScopedCardTitle scope="All budgets">Surplus / shortfall</ScopedCardTitle>
						<CardDescription>
							Cumulative income minus all personal spending
						</CardDescription>
					</CardHeader>
					<CardContent>
						<TotalSpendingChart
							data={series}
							history={data.history}
							month={dataMonth}
							year={dataYear}
						/>
					</CardContent>
				</Card>
			) : null}
			{!period.is_future && stage > 3 ? (
				<Card>
					<CardHeader>
						<ScopedCardTitle scope="All budgets">Spending by day</ScopedCardTitle>
						<CardDescription>
							Net daily spending across all Monthly Budgets, refunds included.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<DailySpendingChart
							rows={monthlyBudgetDailyData.rows}
							monthlyBudgets={dailyLines}
							month={dataMonth}
							year={dataYear}
						/>
					</CardContent>
				</Card>
			) : null}

			{!period.is_future && stage > 4 ? <InvestmentRow summary={summary} /> : null}
		</>
	)
})

function DemoOffer() {
	const [loading, setLoading] = useState(false)

	const handleDemo = async () => {
		setLoading(true)
		try {
			await loadDemoWorkspace()
			toast.success("Demo workspace loaded.")
		} catch {
			toast.error("Could not load demo data.")
		} finally {
			setLoading(false)
		}
	}

	return (
		<div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4">
			<div>
				<p className="text-sm font-semibold">New to Finpoint?</p>
				<p className="mt-1 text-xs text-muted-foreground">
					3 Accounts and 5 months of Records. Reset any time from Data.
				</p>
			</div>
			<div className="flex flex-wrap gap-2">
				<Button variant="outline" size="sm" asChild>
					<Link href={pathImporter()}>
						<IconifyIcon icon="lucide:upload" />
						Import Statements
					</Link>
				</Button>
				<Button size="sm" disabled={loading} onClick={() => void handleDemo()}>
					<IconifyIcon icon="lucide:sparkles" />
					{loading ? "Loading…" : "Try demo data"}
				</Button>
			</div>
		</div>
	)
}

function ScopeSelect({
	value,
	budgets,
	onChange,
}: {
	value: string
	budgets: Pick<DashboardMonthlyBudget, "id" | "name" | "color">[]
	onChange: (value: string) => void
}) {
	return (
		<Select value={value} onValueChange={item => onChange(item ?? "all")}>
			<SelectTrigger
				aria-label="Spending scope"
				className={cn("w-full sm:w-52", FILTER_CONTROL_CLASS)}
			>
				<IconifyIcon icon="lucide:wallet-cards" />
				<SelectValue />
			</SelectTrigger>
			<SelectContent variant="filter">
				<SelectGroup>
					<SelectItem value="all">
						<span className="size-2 rounded-full bg-foreground" />
						All budgets
					</SelectItem>
					{budgets.map(budget => (
						<SelectItem key={budget.id} value={budget.id}>
							<span
								className="size-2 rounded-full"
								style={{ backgroundColor: themeColor(budget.color) }}
							/>
							{budget.name}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	)
}

function ScopedCardTitle({
	scope,
	color,
	children,
}: {
	scope: string
	color?: string
	children: React.ReactNode
}) {
	return (
		<CardTitle className="flex items-center gap-2">
			{children}
			<ScopeLabel scope={scope} color={color} />
		</CardTitle>
	)
}

function ScopeLabel({ scope, color }: { scope: string; color?: string }) {
	if (scope === "All budgets")
		return <MonthlyBudgetBadge name="All budgets" color="var(--foreground)" />
	return (
		<MonthlyBudgetBadge
			name={scope}
			color={color ?? (scope === "Daily" ? "var(--color-emerald-500)" : null)}
		/>
	)
}

function SummaryBand({
	summary,
	comparison,
	trend,
	through,
}: {
	summary: AnalyticsSummary
	comparison: Comparison
	trend: TrendMonth[]
	through: string | null
}) {
	const sheet = useRecordsSheet()
	const sparkPeriod = through ? `days 1-${DateTime.fromISO(through).day}` : undefined
	const surplusLabel =
		summary.surplus > 0 ? "Surplus" : summary.surplus < 0 ? "Shortfall" : "Balance"
	const tone = summary.surplus > 0 ? "positive" : summary.surplus < 0 ? "negative" : "neutral"
	return (
		<Card className="gap-0 overflow-hidden py-0">
			<MetricGrid className="rounded-none border-0">
				<DashboardMetric
					icon="lucide:circle-dollar-sign"
					label="Total income"
					value={formatCurrency(summary.income)}
					detail={comparisonText(comparison.income, comparison.count)}
					delta={deltaOf(comparison.income, comparison.count, "up")}
					spark={trend.map(month => month.income)}
					sparkColor="var(--income)"
					sparkPeriod={sparkPeriod}
					href={sheet.href({ effective_income: "true" })}
				/>
				<DashboardMetric
					icon="lucide:receipt-text"
					label={summary.spending < 0 ? "Total net refund" : "Total spending"}
					value={formatCurrency(Math.abs(summary.spending))}
					detail={comparisonText(comparison.spending, comparison.count)}
					delta={deltaOf(comparison.spending, comparison.count, "down")}
					spark={trend.map(month => month.spending)}
					sparkColor="var(--spending)"
					sparkPeriod={sparkPeriod}
					href={sheet.href({ effective_spending: "true" })}
				/>
				<DashboardMetric
					icon="lucide:scale"
					label={`Total ${surplusLabel.toLowerCase()}`}
					value={formatCurrency(Math.abs(summary.surplus))}
					detail="Income less personal spending"
					tone={tone}
					delta={deltaOf(comparison.surplus, comparison.count, "up")}
					spark={trend.map(month => month.surplus)}
					sparkColor="var(--foreground)"
					sparkPeriod={sparkPeriod}
				/>
				<DashboardMetric
					icon="lucide:percent"
					label="Total surplus rate"
					value={
						summary.surplus_rate === null ? "-" : `${summary.surplus_rate.toFixed(1)}%`
					}
					detail={
						summary.surplus_rate === null
							? "No positive net income"
							: comparisonRateText(comparison.surplus_rate, comparison.count)
					}
					tone={tone}
				/>
			</MetricGrid>
		</Card>
	)
}

function InvestmentRow({ summary }: { summary: AnalyticsSummary }) {
	const sheet = useRecordsSheet()
	const net = Math.round((summary.withdrawals - summary.contributions) * 100) / 100
	const rate = summary.income > 0 ? (net / summary.income) * 100 : null
	return (
		<section className="grid gap-4" aria-labelledby="investment-title">
			<div>
				<h3 id="investment-title" className="text-sm font-semibold">
					Saving and investment movements
				</h3>
			</div>
			<MetricGrid>
				<DashboardMetric
					icon="lucide:arrow-up-right"
					label="Contributions"
					value={formatCurrency(summary.contributions)}
					href={sheet.href({ effective_contributions: "true" })}
				/>
				<DashboardMetric
					icon="lucide:arrow-down-left"
					label="Withdrawals"
					value={formatCurrency(summary.withdrawals)}
					href={sheet.href({ effective_withdrawals: "true" })}
				/>
				<DashboardMetric
					icon="lucide:scale"
					label="Net withdrawals"
					value={formatCurrency(net)}
					detail="Withdrawals less contributions"
					tone={net > 0 ? "positive" : net < 0 ? "negative" : "neutral"}
				/>
				<DashboardMetric
					icon="lucide:percent"
					label="Net withdrawals / income"
					value={rate === null ? "-" : `${rate.toFixed(1)}%`}
					detail={rate === null ? "No positive net income" : undefined}
				/>
			</MetricGrid>
		</section>
	)
}

function PaceSummary({
	projection,
	completedMonth,
	highestSpendingDay,
	spending,
	amount,
	remaining,
}: {
	projection: Projection
	completedMonth: PaceData["completedMonth"]
	highestSpendingDay: PaceData["highestSpendingDay"]
	spending: number
	amount: number | null
	remaining: number | null
}) {
	const budget = projection.monthly_budget
	const result = completedMonth?.amount_difference ?? null
	const highest = {
		icon: "lucide:flame",
		label: "Highest-spend day",
		value: highestSpendingDay ? formatCurrency(highestSpendingDay.spending) : "-",
		detail: highestSpendingDay
			? DateTime.fromISO(highestSpendingDay.date).toFormat("d MMMM")
			: "No spending yet",
	}
	const daysLeft = `${pluralize(projection.remaining_days, "day")} left`
	const stats = projection.available
		? [
				highest,
				{
					icon: "lucide:gauge",
					label: budget ? `${budget.name} usage pace` : "Usage pace",
					value: budget
						? `${formatCurrency(budget.usage_pace)} / day`
						: "No monthly amount",
					detail: budget ? `Projected ${formatCurrency(budget.projected)}` : undefined,
				},
				{
					icon: "lucide:chart-no-axes-combined",
					label: "Projected month-end",
					value: formatCurrency(projection.projected_spending ?? 0),
					detail: `${formatCurrency(projection.daily_spending ?? 0)} daily pace${projection.scheduled_spending ? ` + ${formatCurrency(projection.scheduled_spending)} scheduled` : ""}`,
				},
				{
					icon: "lucide:circle-gauge",
					label: "Recommended pace",
					value:
						budget?.recommended_pace == null
							? "-"
							: `${formatCurrency(budget.recommended_pace)} / day`,
					detail: !budget
						? `${daysLeft} · No planned amount`
						: budget.remaining < 0
							? `${formatCurrency(-budget.remaining)} over after scheduled spending`
							: budget.remaining === 0
								? "Plan used up"
								: `${daysLeft} · To finish within ${formatCurrency(budget.amount)}`,
				},
			]
		: !completedMonth
			? [
					highest,
					{
						icon: "lucide:receipt-text",
						label: "Spent so far",
						value: formatCurrency(spending),
					},
					{
						icon: "lucide:clipboard-list",
						label: "Planned",
						value: amount === null ? "Not set" : formatCurrency(amount),
					},
					{
						icon: "lucide:wallet",
						label: remaining !== null && remaining < 0 ? "Over plan" : "Remaining",
						value: remaining === null ? "-" : formatCurrency(Math.abs(remaining)),
						detail: amount === null ? "No planned amount" : undefined,
					},
				]
			: [
					highest,
					{
						icon: "lucide:receipt-text",
						label: "Final month spending",
						value: formatCurrency(completedMonth.spending),
					},
					{
						icon: "lucide:circle-check-big",
						label: "Final plan result",
						value:
							result === null
								? "No planned amount"
								: Math.abs(result) < 0.005
									? "On plan"
									: `${formatCurrency(Math.abs(result))} ${result > 0 ? "under" : "over"}`,
						detail:
							completedMonth.amount == null
								? undefined
								: `Against ${formatCurrency(completedMonth.amount)} planned`,
					},
					{
						icon: "lucide:calendar-days",
						label: "Spending per day",
						value: `${formatCurrency(completedMonth.spending_per_day)} / day`,
						detail: "Full-month total ÷ calendar days",
					},
				]
	return (
		<div className="@container mt-3">
			<MetricGrid className="lg:grid-cols-2 @[52rem]:grid-cols-4 lg:@[52rem]:grid-cols-4">
				{stats.map(stat => (
					<DashboardMetric key={stat.label} {...stat} />
				))}
			</MetricGrid>
		</div>
	)
}

function ReviewLinks({
	data,
	month,
	year,
}: {
	data: { review: DashboardData["review"]; summary: { unbudgeted_count: number } }
	month: string
	year: number
}) {
	const { handlePush } = useHistory()
	const sheet = useRecordsSheet()
	const date = DateTime.fromFormat(`${month} ${year}`, "MMMM yyyy")
	const start = date.startOf("month").toISODate() ?? ""
	const end = date.endOf("month").toISODate() ?? ""
	// Keep the hit area steady: shrinking a pressed link loses clicks near its edges.
	return (
		<div className="flex flex-wrap items-center gap-2" aria-label="Review this month">
			{data.review.incomplete_records > 0 ? (
				<Button
					variant="outline"
					size="sm"
					className="active:not-aria-[haspopup]:scale-100"
					asChild
				>
					<Link href={sheet.href({ is_allocated: "false" })} scroll={false}>
						<IconifyIcon icon="lucide:circle-dashed" />
						{pluralize(data.review.incomplete_records, "Incomplete Record")}
					</Link>
				</Button>
			) : null}

			{data.review.pending_statements > 0 ? (
				<Button
					variant="outline"
					size="sm"
					className="active:not-aria-[haspopup]:scale-100"
					asChild
				>
					<Link
						onClick={handlePush("overview")}
						href={pathStatements({
							start_date: start,
							end_date: end,
							is_pending: "true",
						})}
					>
						<IconifyIcon icon="lucide:circle-dashed" />
						{pluralize(data.review.pending_statements, "Pending Statement")}
					</Link>
				</Button>
			) : null}
			{data.review.unallocated_statements > 0 ? (
				<Button
					variant="outline"
					size="sm"
					className="active:not-aria-[haspopup]:scale-100"
					asChild
				>
					<Link
						onClick={handlePush("overview")}
						href={pathAllocator({
							start_date: start,
							end_date: end,
						})}
					>
						<IconifyIcon icon="lucide:inbox" />
						{pluralize(data.review.unallocated_statements, "Unallocated Statement")}
					</Link>
				</Button>
			) : null}
			{data.summary.unbudgeted_count > 0 ? (
				<Button
					variant="outline"
					size="sm"
					className="active:not-aria-[haspopup]:scale-100"
					asChild
				>
					<Link
						href={sheet.href({ show_unbudgeted: "true", effective_spending: "true" })}
						scroll={false}
					>
						<IconifyIcon icon="lucide:wallet" />
						{pluralize(data.summary.unbudgeted_count, "Unbudgeted spending Record")}
					</Link>
				</Button>
			) : null}
		</div>
	)
}

function deltaOf(value: ComparisonValue, count: number, better: "up" | "down"): Delta | undefined {
	if (!count || value.difference === null || Math.abs(value.difference) < 0.005) return undefined
	const up = value.difference > 0
	return {
		text: `${up ? "↑" : "↓"} ${formatCurrency(Math.abs(value.difference)).replace(/\.\d\d$/, "")}`,
		good: up === (better === "up"),
	}
}

function comparisonText(value: ComparisonValue, count: number) {
	if (!count || value.difference === null) return "No comparison history"
	if (Math.abs(value.difference) < 0.005) return `Same as ${count}-month average`
	return `${formatCurrency(Math.abs(value.difference))} ${value.difference > 0 ? "above" : "below"} ${count}-mo avg`
}

function comparisonRateText(value: ComparisonValue, count: number) {
	if (!count || value.difference === null) return "No comparison history"
	if (Math.abs(value.difference) < 0.05) return `Same as ${count}-month average`
	return `${Math.abs(value.difference).toFixed(1)} points ${value.difference > 0 ? "above" : "below"} average`
}
