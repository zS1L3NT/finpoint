import { expect, test } from "bun:test"
import { liveQuery } from "dexie"
import { type CategoryRow, db } from "@/data/db"
import { getDashboardView } from "@/logic/dashboard"
import { getMonthlyRecords, parseMonthlyFilters } from "@/logic/monthly"
import { upsertMonthlyBudget } from "@/logic/monthly-budgets"
import { listRecords, parseRecordFilters } from "@/logic/records"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

const FOOD = "cat-food"
const GENERAL = "cat-general"
const category = (id: string, name: string, treatment: CategoryRow["analytics_treatment"]) => ({
	id,
	name,
	icon: "circle",
	color: "#000000",
	parent_category_id: null,
	analytics_treatment: treatment,
	default_monthly_budget_id: null,
})

workspace("empty", {
	categories: [category(FOOD, "Food", "spending"), category(GENERAL, "General", "automatic")],
	analytics_months: [
		{
			month: "2026-09-01",
			coverage: "complete",
			covered_through: "2026-09-30",
			excluded_from_comparisons: false,
		},
	],
})

const october = { month: "October", year: 2026 }

const budget = (name: string, amount: number | null, color = "#123456") =>
	upsertMonthlyBudget({ name, color, month: "2026-10-01", amount, scope: "month" })

const spend = (title: string, amount: number, datetime: string, monthlyBudget: string | null) =>
	createRecord({
		title,
		amount,
		datetime,
		categoryId: FOOD,
		treatment: "spending",
		monthlyBudget: monthlyBudget ? { id: monthlyBudget } : "unbudgeted",
	})

test("Spending forecast: rises by a scheduled payment on its day and marks that day's amount as Scheduled", async () => {
	const food = await budget("Food", 500)
	await spend("Groceries", -150, "2026-10-01T12:00", food.id)
	await spend("Refund", 30, "2026-10-02T12:00", food.id)
	await spend("Insurance", -40, "2026-10-20T12:00", food.id)

	const { pace } = await getDashboardView({ ...october, scope: food.id })
	const points = pace.forecast[0].points
	expect(points[18].projected_spending).toBe(152)
	expect(points[19].projected_spending).toBe(200)
	expect(points[19].scheduled_spending).toBe(40)
	expect(points[18].scheduled_spending).toBe(0)
	expect(points[30].projected_spending).toBe(288)
	expect(pace.projection.scheduled_spending).toBe(40)
})

test("Spending forecast: projects from the net pace after refunds, and Projected month-end and Usage pace share that rate", async () => {
	const food = await budget("Food", 500)
	await spend("Groceries", -150, "2026-10-01T12:00", food.id)
	await spend("Refund", 30, "2026-10-02T12:00", food.id)
	await spend("Insurance", -40, "2026-10-20T12:00", food.id)

	const { pace } = await getDashboardView({ ...october, scope: "all" })
	const points = pace.forecast[0].points
	expect(points[4].spending).toBe(120)
	expect(points[14].spending).toBe(120)
	expect(points[14].projected_spending).toBe(120)
	expect(points[15].projected_spending).toBe(128)
	expect(pace.projection.daily_spending).toBe(8)
	expect(pace.projection.projected_spending).toBe(288)
	expect(pace.projection.monthly_budget).toMatchObject({
		usage_pace: 8,
		projected: 288,
		remaining: 340,
	})
})

test("Spending forecast: compares against the selected Monthly Budget, or against Total for every budget", async () => {
	const travel = await budget("Travel", 100)
	await budget("Food", 200)

	const scoped = await getDashboardView({ ...october, scope: travel.id })
	expect(scoped.pace.projection.available).toBe(true)
	expect(scoped.pace.projection.monthly_budget).toMatchObject({ name: "Travel", amount: 100 })
	expect(scoped.scopeLabel).toBe("Travel")
	expect(scoped.scopeFilters).toEqual({ monthly_budget_id: travel.id })
	expect(scoped.paceFilters).toEqual({ monthly_budget_id: travel.id })

	const all = await getDashboardView({ ...october, scope: "all" })
	expect(all.pace.projection.monthly_budget).toMatchObject({ name: "Total", amount: 300 })
	expect(all.scopeLabel).toBe("All budgets")
	expect(all.scopeFilters).toEqual({ monthly_budget_id: undefined })
})

test("Spending forecast: stays available without a comparison amount, and compares against an amount of zero", async () => {
	const travel = await budget("Travel", null)
	for (const scope of [travel.id, "all"]) {
		const { pace } = await getDashboardView({ ...october, scope })
		expect(pace.projection.available).toBe(true)
		expect(pace.projection.monthly_budget).toBeNull()
		expect(pace.paceMonthlyBudget?.amount ?? null).toBeNull()
	}

	await upsertMonthlyBudget({
		id: travel.id,
		name: "Travel",
		color: "#123456",
		month: "2026-10-01",
		amount: 0,
		scope: "month",
	})
	const { pace } = await getDashboardView({ ...october, scope: travel.id })
	expect(pace.projection.monthly_budget?.amount).toBe(0)
})

test("Spending forecast: each Monthly Budget and Unbudgeted get a line, and the Total line is their sum", async () => {
	const travel = await budget("Travel", 100, "#111111")
	const food = await budget("Food", 100, "#222222")
	for (const [title, amount, id] of [
		["Flight", -30, travel.id],
		["Lunch", -20, food.id],
		["Taxi", -10, null],
	] as const) {
		await spend(title, amount, "2026-10-01T12:00", id)
		await spend(`September ${title}`, amount * 2, "2026-09-01T12:00", id)
	}

	const all = (await getDashboardView({ ...october, scope: "all" })).pace
	expect(all.forecast.map(line => line.name)).toEqual(["Total", "Travel", "Food", "Unbudgeted"])
	expect(all.forecast.map(line => line.color).slice(1, 3)).toEqual(["#111111", "#222222"])
	expect(all.paceMonthlyBudget?.amount).toBe(200)
	const [total, ...lines] = all.forecast
	expect(lines.map(line => line.points[14].spending)).toEqual([30, 20, 10])
	expect(total.points[14].spending).toBe(60)
	expect(total.points[30].projected_spending).toBe(124)
	expect(lines[0].points[30].projected_spending).toBe(62)
	const ends = lines.map(line => line.points[30].projected_spending ?? 0)
	expect(Math.round(ends.reduce((sum, end) => sum + end, 0) * 100) / 100).toBe(124)
	expect(ends[1]).toBeCloseTo(41.33, 0)
	expect(ends[2]).toBeCloseTo(20.67, 0)
	expect(total.previous?.spending).toEqual(Array(30).fill(120))
	for (const line of lines) expect(line.previous).toBeUndefined()

	const scoped = (await getDashboardView({ ...october, scope: food.id })).pace
	expect(scoped.forecast.map(line => line.name)).toEqual(["Food"])
	expect(scoped.forecast[0].points[14].spending).toBe(20)
	expect(scoped.forecast[0].previous?.spending.at(-1)).toBe(40)
})

test("Spending forecast: Total's previous month counts Monthly Budgets with no spending this month and Unbudgeted", async () => {
	const travel = await budget("Travel", null)
	await spend("Hotel", -25, "2026-09-01T12:00", travel.id)
	await spend("Taxi", -25, "2026-09-01T12:00", null)

	const { pace } = await getDashboardView({ ...october, scope: "all" })
	expect(pace.forecast[0].previous?.spending.at(-1)).toBe(50)
})

test("Spending forecast: lists a planned Monthly Budget at zero and hides one with neither an amount nor spending", async () => {
	await budget("Travel", 100)
	await budget("Zero", 0)
	await budget("Hidden", null)

	const { pace } = await getDashboardView({ ...october, scope: "all" })
	expect(pace.paceMonthlyBudget?.amount).toBe(100)
	expect(pace.forecast.map(line => line.name)).toEqual(["Total", "Travel", "Zero"])
	for (const line of pace.forecast) expect(line.points[0].spending).toBe(0)
})

test("Dashboard: a retired group scope falls back to Total", async () => {
	await budget("Travel", 100)
	for (const scope of ["core", "outlier", "other"]) {
		const view = await getDashboardView({ ...october, scope })
		expect(view.scope).toBe("all")
		expect(view.scopeLabel).toBe("All budgets")
		expect(view.scopeFilters).toEqual({ monthly_budget_id: undefined })
	}
})

test("Dashboard: a Monthly Budget's quiet month still counts as a comparison month", async () => {
	const travel = await budget("Travel", 100)
	const food = await budget("Food", 100)
	await spend("Hotel", -400, "2026-09-01T12:00", travel.id)
	await spend("Lunch", -50, "2026-08-01T12:00", food.id)

	expect((await getDashboardView({ ...october, scope: "all" })).scopedComparisonCount).toBe(2)
	expect((await getDashboardView({ ...october, scope: travel.id })).scopedComparisonCount).toBe(2)
})

test("Dashboard: the Unbudgeted badge counts the month's later Records too", async () => {
	for (const day of ["01", "02", "03", "04", "20", "21"])
		await spend(`Day ${day}`, -10, `2026-10-${day}T12:00`, null)

	expect(
		(await getDashboardView({ ...october, scope: "all" })).dashboard.summary.unbudgeted_count,
	).toBe(6)
})

test("Records sheet: a month splits after today, with each side newest first", async () => {
	for (const datetime of [
		"2026-10-16T00:00",
		"2026-09-30T23:59",
		"2026-10-15T23:59",
		"2026-10-31T23:59",
		"2026-11-01T00:00",
		"2026-10-01T00:00",
		"2026-10-15T00:00",
	])
		await spend(datetime, -10, datetime, null)
	const sheet = async (month: string) => {
		const { period, records, future_records } = await getMonthlyRecords(month, 2026)
		return { period, records: titles(records), later: titles(future_records) }
	}
	const titles = (records: { title: string }[]) => records.map(r => r.title)

	expect(await sheet("October")).toEqual({
		period: { is_current: true, is_future: false, through: "2026-10-15" },
		records: ["2026-10-15T23:59", "2026-10-15T00:00", "2026-10-01T00:00"],
		later: ["2026-10-31T23:59", "2026-10-16T00:00"],
	})
	expect(await sheet("September")).toEqual({
		period: { is_current: false, is_future: false, through: null },
		records: ["2026-09-30T23:59"],
		later: [],
	})
	expect(await sheet("November")).toEqual({
		period: { is_current: false, is_future: true, through: null },
		records: [],
		later: ["2026-11-01T00:00"],
	})
	expect(await sheet("August")).toMatchObject({ records: [], later: [] })
})

test("Records sheet: a date range must be real, in order and inside the month", async () => {
	const range = (start_date: string, end_date: string) =>
		getMonthlyRecords("October", 2026, { start_date, end_date })

	expect((await range("2026-10-05", "2026-10-05")).records).toEqual([])
	for (const [start, end] of [
		["2026-10-32", "2026-10-31"],
		["2026-10-01", "2026-10-32"],
		["2026-09-30", "2026-10-05"],
		["2026-10-05", "2026-11-01"],
		["2026-10-06", "2026-10-05"],
	] as const)
		await expect(range(start, end)).rejects.toThrow("Invalid date range.")
})

test("Dashboard: a used-up Monthly Budget's remaining is rounded to cents and reads 0", async () => {
	const food = await budget("Food", 100)
	await spend("Groceries", -9.46, "2026-10-01T12:00", food.id)
	await spend("Market", -90.54, "2026-10-02T12:00", food.id)

	const view = await getDashboardView({ ...october, scope: food.id })
	// The page compares with === 0, which -0 also satisfies.
	expect(view.pace.projection.monthly_budget?.remaining === 0).toBe(true)
	expect(view.dashboard.monthlyBudgets.find(b => b.id === food.id)?.remaining === 0).toBe(true)
})

test("Dashboard: each total's drill lists exactly the Records that total counts, and both Record views read the drill", async () => {
	const general = (
		title: string,
		amount: number,
		treatment: "automatic" | "income" | "spending" | "saving_investment" | "neutral",
	) =>
		createRecord({
			title,
			amount,
			datetime: "2026-10-03T12:00",
			categoryId: GENERAL,
			treatment,
		})
	await general("Salary", 900, "income")
	await general("Refund", 20, "automatic")
	await general("Lunch", -12, "automatic")
	await general("Rent", -400, "spending")
	await general("Deposit", -200, "saving_investment")
	await general("Redeem", 250, "saving_investment")
	await general("Transfer", 50, "neutral")

	const titles = async (query: string) =>
		(await listRecords(parseRecordFilters(new URLSearchParams(query)))).map(r => r.title).sort()
	expect(await titles("effective_income=true")).toEqual(["Refund", "Salary"])
	expect(await titles("effective_spending=true")).toEqual(["Lunch", "Rent"])
	expect(await titles("effective_contributions=true")).toEqual(["Deposit"])
	expect(await titles("effective_withdrawals=true")).toEqual(["Redeem"])

	const sheet = parseMonthlyFilters(
		new URLSearchParams(
			"effective_income=true&effective_contributions=true&effective_withdrawals=true",
		),
	)
	expect(sheet).toMatchObject({
		effective_income: true,
		effective_contributions: true,
		effective_withdrawals: true,
	})
})

const overview = async () => {
	await db.categories.bulkPut([
		category("cat-pay", "Salary", "income"),
		category("cat-move", "Transport", "spending"),
		{ ...category("cat-taxi", "Taxi", "spending"), parent_category_id: "cat-move" },
	])
	await db.monthly_budgets.bulkPut([
		{ id: "mb-food", name: "Food", color: "#ff0000", display_order: 0, archived: false },
		{ id: "mb-trip", name: "Trip", color: "#00ff00", display_order: 1, archived: false },
		{ id: "mb-old", name: "Old", color: "#0000ff", display_order: 2, archived: true },
	])
	await db.monthly_budget_defaults.put({
		monthly_budget_id: "mb-food",
		effective_month: "2026-01-01",
		amount: 200,
	})
	await db.monthly_budget_amounts.put({
		monthly_budget_id: "mb-food",
		month: "2026-10-01",
		amount: 300,
	})
	await db.analytics_months.bulkPut([
		{
			month: "2026-07-01",
			coverage: "incomplete",
			covered_through: null,
			excluded_from_comparisons: false,
		},
		{
			month: "2026-06-01",
			coverage: "complete",
			covered_through: null,
			excluded_from_comparisons: true,
		},
	])
	await db.accounts.put({
		id: "acc",
		name: "Card",
		opening_balance: 0,
		closed_at: null,
		bank: "DBS",
	})
	await db.statements.bulkPut([
		{
			id: "s1",
			account_id: "acc",
			description: "Shop",
			datetime: "2026-10-04 10:00",
			amount: -9,
			index: 0,
			is_pending: 1,
		},
		{
			id: "s2",
			account_id: "acc",
			description: "Cafe",
			datetime: "2026-10-06 10:00",
			amount: -7,
			index: 1,
			is_pending: 0,
		},
	])
	const record = (
		title: string,
		amount: number,
		datetime: string,
		categoryId: string,
		monthlyBudget: string | null,
	) =>
		createRecord({
			title,
			amount,
			datetime,
			categoryId,
			monthlyBudget: monthlyBudget ? { id: monthlyBudget } : "unbudgeted",
		})
	await record("Old", -10, "2026-07-04T12:00", FOOD, "mb-food")
	await record("Lunch", -60, "2026-08-03T12:00", FOOD, "mb-food")
	await record("Pay", 1000, "2026-08-20T12:00", "cat-pay", null)
	await record("Pay", 1200, "2026-09-01T12:00", "cat-pay", null)
	await record("Dinner", -90, "2026-09-05T12:00", FOOD, "mb-food")
	await record("Cab", -30, "2026-09-10T12:00", "cat-taxi", null)
	await record("Feast", -40, "2026-09-25T12:00", FOOD, "mb-food")
	await record("Groceries", -120, "2026-10-02T12:00", FOOD, "mb-food")
	await record("Cab", -15, "2026-10-03T12:00", "cat-taxi", null)
	await record("Pay", 1100, "2026-10-05T12:00", "cat-pay", null)
	await record("Hotel", -45, "2026-10-07T12:00", FOOD, "mb-trip")
	await record("Refund", 20, "2026-10-10T12:00", FOOD, "mb-food")
	await record("Party", -50, "2026-10-25T12:00", FOOD, "mb-food")
}
const byId = <T extends { id: string }>(items: T[]) =>
	items.slice().sort((a, b) => a.id.localeCompare(b.id))

test("Overview: Pending Statements are not counted once their Account is closed, as the Statements list leaves them out", async () => {
	await overview()
	await db.accounts.update("acc", { closed_at: "2026-10-10T03:00:00.000Z" })
	const { dashboard } = await getDashboardView({ ...october, scope: "all" })
	expect(dashboard.review).toMatchObject({ pending_statements: 0, unallocated_statements: 2 })
})

test("Overview: the current month compares with the same days of each included month and averages them", async () => {
	await overview()
	const { dashboard, trend } = await getDashboardView({ ...october, scope: "all" })

	expect(dashboard.period).toEqual({
		is_current: true,
		is_future: false,
		through: "2026-10-15",
		label: "Through 15 Oct",
	})
	expect(dashboard.summary).toMatchObject({ spending: 160, income: 1100, gross_spending: 180 })
	expect(dashboard.summary.surplus_rate).toBeCloseTo((940 / 1100) * 100)
	expect(dashboard.summary.unbudgeted_count).toBe(1)
	expect(dashboard.future_records_count).toBe(1)
	expect(dashboard.review).toEqual({
		incomplete_records: 6,
		pending_statements: 1,
		unallocated_statements: 2,
	})
	const { surplus_rate, ...comparison } = dashboard.comparison
	expect(comparison).toEqual({
		count: 2,
		income: { average: 600, difference: 500 },
		spending: { average: 90, difference: 70 },
		surplus: { average: 510, difference: 430 },
	})
	expect(surplus_rate.average).toBeCloseTo(85)
	expect(surplus_rate.difference).toBeCloseTo((940 / 1100) * 100 - 85)

	expect(
		dashboard.monthlyBudgets.map(b => [b.id, b.spending, b.amount, b.remaining, b.comparison]),
	).toEqual([
		["mb-food", 100, 300, 200, 25],
		["mb-trip", 45, null, null, null],
	])
	expect(
		byId(dashboard.categories).map(c => ({
			id: c.id,
			spending: c.spending,
			outflow: c.outflow,
			refunds: c.refunds,
			records: c.records,
			share: c.share,
			comparison: c.comparison,
			baseline: c.baseline_monthly_budget_spending,
			budgets: c.monthly_budget_spending,
		})),
	).toEqual([
		{
			id: "cat-food",
			spending: 145,
			outflow: 165,
			refunds: 20,
			records: 3,
			share: (165 / 180) * 100,
			comparison: 70,
			baseline: { "mb-food": 75 },
			budgets: { "mb-food": 100, "mb-trip": 45 },
		},
		{
			id: "cat-move",
			spending: 15,
			outflow: 15,
			refunds: 0,
			records: 1,
			share: (15 / 180) * 100,
			comparison: 0,
			baseline: { unbudgeted: 15 },
			budgets: { unbudgeted: 15 },
		},
	])
	expect(trend).toEqual([
		{
			key: "2026-08",
			label: "Aug 26",
			income: 0,
			spending: 60,
			surplus: -60,
			current: false,
			partial: false,
		},
		{
			key: "2026-09",
			label: "Sep 26",
			income: 1200,
			spending: 120,
			surplus: 1080,
			current: false,
			partial: false,
		},
		{
			key: "2026-10",
			label: "Oct 26",
			income: 1100,
			spending: 160,
			surplus: 940,
			current: true,
			partial: true,
		},
	])
})

test("Overview: projects the month from today's pace plus what is scheduled, for Total and for each Monthly Budget", async () => {
	await overview()
	const { dashboard, pace, monthlyBudgetDaily } = await getDashboardView({
		...october,
		scope: "all",
	})

	const monthEnd = {
		available: true,
		daily_spending: 10.67,
		projected_spending: 380.67,
		scheduled_spending: 50,
		remaining_days: 16,
	}
	expect(dashboard.projection).toEqual({
		...monthEnd,
		monthly_budget: {
			id: "mb-food",
			name: "Food",
			remaining: 150,
			spent: 100,
			amount: 300,
			projected: 256.67,
			usage_pace: 6.67,
			amount_pace: 9.68,
			recommended_pace: 9.38,
		},
	})
	expect(pace.projection).toEqual({
		...monthEnd,
		monthly_budget: {
			id: "all",
			name: "Total",
			remaining: 90,
			spent: 160,
			amount: 300,
			projected: 380.67,
			usage_pace: 10.67,
			amount_pace: 9.68,
			recommended_pace: 5.63,
		},
	})
	expect(pace).toMatchObject({
		singleBudget: false,
		paceMonthlyBudget: { id: "all", name: "Total", amount: 300 },
		spending: 160,
		remaining: 140,
		completedMonth: null,
		highestSpendingDay: { date: "2026-10-02", spending: 120 },
	})

	const line = (id: string, days: number[]) =>
		pace.forecast
			.find(f => f.id === id)
			?.points.filter(p => days.includes(p.day))
			.map(p => [p.spending, p.projected_spending, p.scheduled_spending])
	expect(pace.forecast.map(f => [f.id, f.name, f.color])).toEqual([
		["total", "Total", "var(--foreground)"],
		["mb-food", "Food", "#ff0000"],
		["mb-trip", "Trip", "#00ff00"],
		["unbudgeted", "Unbudgeted", "#94a3b8"],
	])
	expect(pace.forecast[0].previous?.month).toBe("Sep 2026")
	expect(pace.forecast[1].previous).toBeUndefined()
	expect(line("mb-food", [3, 10, 15, 16])).toEqual([
		[120, null, 0],
		[100, null, 0],
		[100, 100, 0],
		[null, 106.67, 0],
	])
	expect(line("mb-food", [25])?.[0]?.[2]).toBe(50)
	// Each line adds a rounded daily pace, so its end may drift from the month-end projection
	// by up to a cent for each projected day.
	const drift = 0.01 * monthEnd.remaining_days
	const end = (id: string) => pace.forecast.find(f => f.id === id)?.points.at(-1)
	expect(end("mb-food")?.day).toBe(31)
	expect(
		Math.abs(
			(end("mb-food")?.projected_spending ?? 0) -
				(dashboard.projection.monthly_budget?.projected ?? Number.NaN),
		),
	).toBeLessThanOrEqual(drift)
	expect(line("mb-trip", [7, 15, 31])).toEqual([
		[45, null, 0],
		[45, 45, 0],
		[null, 93, 0],
	])
	expect(line("unbudgeted", [3, 31])).toEqual([
		[15, null, 0],
		[null, 31, 0],
	])
	const total = pace.forecast[0].points
	expect(total[6].spending).toBe(180)
	expect(total[15].projected_spending).toBeCloseTo(170.67)

	expect(
		dashboard.series
			.filter(p => [1, 5, 15, 16].includes(p.day))
			.map(p => [p.spending, p.income, p.surplus, p.average_spending, p.projected_spending]),
	).toEqual([
		[0, 0, 0, 0, null],
		[135, 1100, 965, 75, null],
		[160, 1100, 940, 90, 160],
		[null, null, null, null, 170.67],
	])
	const seriesEnd = dashboard.series.at(-1)
	expect(seriesEnd?.day).toBe(31)
	expect(
		Math.abs(
			(seriesEnd?.projected_spending ?? 0) -
				(dashboard.projection.projected_spending ?? Number.NaN),
		),
	).toBeLessThanOrEqual(drift)

	expect(monthlyBudgetDaily.monthlyBudgets.map(b => b.id)).toEqual([
		"mb-food",
		"mb-trip",
		"unbudgeted",
	])
	expect(monthlyBudgetDaily.rows).toHaveLength(31)
	expect(monthlyBudgetDaily.rows.filter(r => [2, 3, 7, 10, 16].includes(Number(r.day)))).toEqual([
		{ day: 2, "mb-food": 120, "mb-trip": 0, unbudgeted: 0 },
		{ day: 3, "mb-food": 0, "mb-trip": 0, unbudgeted: 15 },
		{ day: 7, "mb-food": 0, "mb-trip": 45, unbudgeted: 0 },
		{ day: 10, "mb-food": -20, "mb-trip": 0, unbudgeted: 0 },
		{ day: 16, "mb-food": null, "mb-trip": null, unbudgeted: null },
	])
})

test("Overview: earlier months show why each one counts or not, with their outgoing spending and running totals", async () => {
	await overview()
	const { dashboard } = await getDashboardView({ ...october, scope: "all" })

	expect(
		dashboard.comparison_history.map(m => ({
			month: m.month,
			included: m.included,
			reason: m.reason,
			current: m.current,
			categories: byId(m.categories).map(c => [
				c.id,
				c.spending,
				c.records,
				c.monthly_budget_spending,
				c.monthly_budget_records,
			]),
		})),
	).toEqual([
		{
			month: "Jun 2026",
			included: false,
			reason: "Excluded manually",
			current: false,
			categories: [],
		},
		{
			month: "Jul 2026",
			included: false,
			reason: "Marked incomplete",
			current: false,
			categories: [["cat-food", 10, 1, { "mb-food": 10 }, { "mb-food": 1 }]],
		},
		{
			month: "Aug 2026",
			included: true,
			reason: "Recorded history; coverage unconfirmed",
			current: false,
			categories: [["cat-food", 60, 1, { "mb-food": 60 }, { "mb-food": 1 }]],
		},
		{
			month: "Sep 2026",
			included: true,
			reason: "Complete",
			current: false,
			categories: [
				["cat-food", 130, 2, { "mb-food": 130 }, { "mb-food": 2 }],
				["cat-move", 30, 1, { unbudgeted: 30 }, { unbudgeted: 1 }],
			],
		},
		{
			month: "Oct 2026",
			included: true,
			reason: "Selected month",
			current: true,
			categories: [
				[
					"cat-food",
					165,
					2,
					{ "mb-food": 120, "mb-trip": 45 },
					{ "mb-food": 1, "mb-trip": 1 },
				],
				["cat-move", 15, 1, { unbudgeted: 15 }, { unbudgeted: 1 }],
			],
		},
	])

	const [august, september] = dashboard.history
	expect(dashboard.history.map(m => [m.month, m.offset])).toEqual([
		["Aug 2026", 2],
		["Sep 2026", 1],
	])
	expect(august.spending).toHaveLength(31)
	expect([august.spending[1], august.spending[2], august.spending[30]]).toEqual([0, 60, 60])
	expect([august.surplus[18], august.surplus[19]]).toEqual([-60, 940])
	expect(september.spending).toHaveLength(30)
	expect([0, 4, 9, 24, 29].map(i => [september.spending[i], september.surplus[i]])).toEqual([
		[0, 1200],
		[90, 1110],
		[120, 1080],
		[160, 1040],
		[160, 1040],
	])
})

test("Overview: a past month reads as a full month with its completed totals, here scoped to one Monthly Budget", async () => {
	await overview()
	const view = await getDashboardView({ month: "September", year: 2026, scope: "mb-food" })
	const { dashboard, pace } = view

	expect(dashboard.period).toEqual({
		is_current: false,
		is_future: false,
		through: null,
		label: "Full month",
	})
	expect(dashboard.projection.available).toBe(false)
	expect(dashboard.comparison.count).toBe(1)
	expect(dashboard.comparison.income).toEqual({ average: 1000, difference: 200 })
	expect(dashboard.comparison.spending).toEqual({ average: 60, difference: 100 })
	expect(dashboard.comparison.surplus_rate.average).toBeCloseTo(94)
	expect(dashboard.comparison.surplus_rate.difference).toBeCloseTo((1040 / 1200) * 100 - 94)
	expect(
		dashboard.monthlyBudgets.map(b => [b.id, b.spending, b.amount, b.remaining, b.comparison]),
	).toEqual([
		["mb-food", 130, 200, 70, 70],
		["mb-trip", 0, null, null, null],
	])
	expect(dashboard.review).toEqual({
		incomplete_records: 4,
		pending_statements: 0,
		unallocated_statements: 0,
	})

	expect(pace).toMatchObject({
		singleBudget: true,
		paceMonthlyBudget: { id: "mb-food", name: "Food", amount: 200 },
		spending: 130,
		remaining: 70,
		completedMonth: {
			spending: 130,
			spending_per_day: 4.33,
			amount: 200,
			amount_difference: 70,
		},
		highestSpendingDay: { date: "2026-09-05", spending: 90 },
	})
	expect(pace.projection.monthly_budget).toBeNull()
	expect(pace.forecast.map(f => f.id)).toEqual(["mb-food"])
	expect(pace.forecast[0].previous?.month).toBe("Aug 2026")
	expect(pace.forecast[0].previous?.spending.at(-1)).toBe(60)
	expect(pace.forecast[0].points[29]).toMatchObject({ spending: 130, projected_spending: null })

	expect(view).toMatchObject({
		scope: "mb-food",
		scopedBudgetIds: ["mb-food"],
		scopeLabel: "Food",
		scopeColor: "#ff0000",
		scopeFilters: { monthly_budget_id: "mb-food" },
		scopedComparisonCount: 1,
	})
	expect(view.scopedCategories.map(c => [c.id, c.spending, c.comparison])).toEqual([
		["cat-food", 130, 70],
	])
	expect(view.scopedDaily.map(d => [d.date, d.spending])).toEqual([
		["2026-09-05", 90],
		["2026-09-25", 40],
	])
	expect(view.trend.map(t => [t.key, t.spending, t.partial, t.current])).toEqual([
		["2026-07", 10, false, false],
		["2026-08", 60, false, false],
		["2026-09", 160, false, true],
	])
})

test("Overview: a future month has nothing spent yet and compares with the two full months before it", async () => {
	await overview()
	const view = await getDashboardView({ month: "November", year: 2026, scope: "all" })
	const { dashboard, pace } = view

	expect(dashboard.period.label).toBe("Future month")
	expect(dashboard.period.is_future).toBe(true)
	expect(dashboard.comparison.spending).toEqual({ average: 185, difference: -185 })
	expect(dashboard.comparison.income).toEqual({ average: 1150, difference: -1150 })
	expect(dashboard.comparison.surplus_rate.difference).toBeNull()
	expect(dashboard.monthlyBudgets.map(b => [b.id, b.amount, b.remaining, b.comparison])).toEqual([
		["mb-food", 200, 200, -140],
		["mb-trip", null, null, -22.5],
	])
	expect(byId(view.scopedCategories).map(c => [c.id, c.spending, c.comparison])).toEqual([
		["cat-food", 0, -162.5],
		["cat-move", 0, -22.5],
	])
	expect(pace).toMatchObject({
		paceMonthlyBudget: { id: "all", name: "Total", amount: 200 },
		spending: 0,
		remaining: 200,
		completedMonth: null,
		highestSpendingDay: null,
	})
	expect(pace.forecast.map(f => f.id)).toEqual(["total", "mb-food"])
	expect(pace.forecast[0].previous?.spending.at(-1)).toBe(210)
	expect(
		pace.forecast[0].points.every(p => p.spending === null && p.projected_spending === null),
	).toBe(true)
	expect(view.monthlyBudgetDaily.monthlyBudgets).toEqual([])
	expect(view.trend.map(t => [t.key, t.spending, t.partial, t.current])).toEqual([
		["2026-09", 160, false, false],
		["2026-10", 160, true, false],
	])
	expect(view.scopeLabel).toBe("All budgets")
})

test("Dashboard: refuses a month it cannot read", async () => {
	const refusal = (month: string, year: number) =>
		getDashboardView({ month, year }).then(
			() => "opened",
			(error: Error) => error.message,
		)

	expect(await refusal("Octember", 2026)).toBe("Invalid month.")
	expect(await refusal("october", 2026)).toBe("Invalid month.")
	expect(await refusal("October", 1999)).toBe("Invalid month.")
	expect(await refusal("October", 2101)).toBe("Invalid month.")
	expect(await refusal("October", 2000)).toBe("opened")
})

test("Dashboard: live queries refresh when Records, Statements, Allocations, Monthly Budgets or coverage change", async () => {
	const food = await budget("Food", 200)
	await db.accounts.put({
		id: "acc",
		name: "Card",
		opening_balance: 0,
		closed_at: null,
		bank: "DBS",
	})

	const seen: Awaited<ReturnType<typeof getDashboardView>>[] = []
	const wakes: Array<() => boolean> = []
	const waitFor = (
		predicate: (view: Awaited<ReturnType<typeof getDashboardView>>) => boolean,
		label: string,
	) =>
		new Promise<void>((resolve, reject) => {
			const check = () => {
				const latest = seen.at(-1)
				if (!latest || !predicate(latest)) return false
				clearTimeout(timer)
				resolve()
				return true
			}
			const timer = setTimeout(
				() => reject(new Error(`timed out waiting for ${label}`)),
				1000,
			)
			if (!check()) wakes.push(check)
		})
	const sub = liveQuery(() => getDashboardView({ ...october, scope: "all" })).subscribe(view => {
		seen.push(view)
		for (let i = wakes.length - 1; i >= 0; i--) {
			const wake = wakes[i]
			if (wake?.()) wakes.splice(i, 1)
		}
	})
	try {
		await waitFor(v => v.dashboard.summary.spending === 0, "initial empty view")

		const recId = await spend("Lunch", -25, "2026-10-05T12:00", food.id)
		await waitFor(
			v => v.dashboard.summary.spending === 25 && v.dashboard.review.incomplete_records === 1,
			"record creation",
		)

		await db.statements.put({
			id: "s-live",
			account_id: "acc",
			description: "Lunch",
			datetime: "2026-10-05 12:00",
			amount: -25,
			index: 0,
			is_pending: 1,
		})
		await waitFor(
			v =>
				v.dashboard.review.pending_statements === 1 &&
				v.dashboard.review.unallocated_statements === 1,
			"pending statement",
		)

		await db.allocations.put({ statement_id: "s-live", record_id: recId, amount: -25 })
		await waitFor(
			v =>
				v.dashboard.review.unallocated_statements === 0 &&
				v.dashboard.review.incomplete_records === 1,
			"allocation to pending statement",
		)

		await db.statements.update("s-live", { is_pending: 0 })
		await waitFor(
			v =>
				v.dashboard.review.pending_statements === 0 &&
				v.dashboard.review.incomplete_records === 0,
			"statement confirmed",
		)

		await upsertMonthlyBudget({
			id: food.id,
			name: "Food",
			color: "#123456",
			month: "2026-10-01",
			amount: 350,
			scope: "month",
		})
		await waitFor(
			v => v.dashboard.monthlyBudgets.find(b => b.id === food.id)?.amount === 350,
			"monthly budget override",
		)

		await db.analytics_months.put({
			month: "2026-09-01",
			coverage: "complete",
			covered_through: "2026-09-30",
			excluded_from_comparisons: true,
		})
		await waitFor(v => v.dashboard.comparison.count === 0, "analytics month exclusion")
	} finally {
		sub.unsubscribe()
	}
})
