// The MCP server's Dashboard tools, used by a real client over HTTP: every figure is the one the app's own
// Dashboard shows for the same workspace, and the answer says what a month under way, over or to come counts.
import { expect, setSystemTime, test } from "bun:test"
import { DateTime } from "luxon"
import { exportData } from "@/data/export-import"
import { formatCurrency } from "@/lib/currencies"
import { netWithdrawals } from "@/logic/analytics"
import {
	categoryTrend,
	getDashboardView,
	monthlyBudgetTotals,
	unbudgetedSpending,
} from "@/logic/dashboard"
import { fixture, IDS } from "../fixtures"
import { seed, workspace } from "../support/database"
import { driveUser } from "../support/drive-server"
import { mcpEndpoint } from "../support/mcp"
import { plannedMonth } from "../support/planned-month"

type Shown = Record<string, any>

const { daily, recurring, travelArchived } = IDS.monthlyBudgets

workspace("empty")
const mcp = mcpEndpoint()

const inApp = (month: string, scope?: string) => {
	const date = DateTime.fromISO(`${month}-01`)
	return getDashboardView({ month: date.toFormat("MMMM"), year: date.year, scope })
}

/** A figure as the Dashboard's money text rounds it. */
const money = (value: number | null) =>
	value === null ? null : Number(formatCurrency(value).replace(/[^\d.-]/g, "")) + 0
const percent = (value: number | null) => (value === null ? null : Number(value.toFixed(1)) + 0)

type Projection = Awaited<ReturnType<typeof inApp>>["pace"]["projection"]
const forecast = ({ monthly_budget, ...projection }: Projection) =>
	projection.available
		? {
				spending_per_day_so_far: projection.daily_spending,
				days_left: projection.remaining_days,
				scheduled_spending: projection.scheduled_spending,
				forecast_month_end_spending: projection.projected_spending,
				...(monthly_budget && {
					amount_left_after_scheduled: monthly_budget.remaining,
					spending_per_day_to_stay_within_amount: monthly_budget.recommended_pace,
				}),
			}
		: null

test("MCP Dashboard: a month's figures are the ones the app shows, for every month and Monthly Budget", async () => {
	for (const data of [plannedMonth(), fixture("dense"), fixture("empty")]) {
		await seed(data)
		const { call } = await mcp.connect("token", driveUser(JSON.stringify(await exportData())))
		const budgets = data.stores.monthly_budgets?.map(row => String(row.id)) ?? []
		for (const month of ["2026-08", "2026-09", "2026-10"])
			for (const scope of [undefined, ...budgets.slice(0, 4)]) {
				const { data: answer } = await call("get_month", {
					month,
					monthly_budget_id: scope,
				})
				const view = await inApp(month, scope)
				const { summary, comparison, review, period } = view.dashboard
				expect(answer).toMatchObject({
					month,
					currency: "SGD",
					status: period.is_current ? "under_way" : "over",
					through: period.through,
					later_dated_records: view.dashboard.future_records_count,
				})
				expect(answer.totals).toEqual({
					income: summary.income,
					spending: summary.spending,
					gross_spending: summary.gross_spending,
					refunds: summary.refunds,
					surplus: money(summary.surplus),
					surplus_percent_of_income: percent(summary.surplus_rate),
					contributions: summary.contributions,
					withdrawals: summary.withdrawals,
					net_withdrawals: netWithdrawals(summary).net,
				})
				const compared = (field: "income" | "spending" | "surplus") => ({
					average: money(comparison[field].average),
					difference: money(comparison[field].difference),
				})
				expect(answer.compared_with_average).toEqual({
					months_averaged: comparison.count,
					income: compared("income"),
					spending: compared("spending"),
					surplus: compared("surplus"),
					surplus_percent_of_income: {
						average: percent(comparison.surplus_rate.average),
						difference: percent(comparison.surplus_rate.difference),
					},
				})
				const earlier = new Map(
					answer.earlier_months.map((row: Shown) => [row.month, row] as const),
				)
				for (const { key, income, spending, surplus, current } of view.trend)
					if (!current)
						expect(earlier.get(key)).toMatchObject({
							income,
							spending,
							surplus: money(surplus),
						})
				expect(answer.to_review).toEqual({
					...review,
					unbudgeted_spending_records: summary.unbudgeted_count,
				})

				const { pace } = view
				expect(answer.spending_plan).toEqual({
					amount: pace.paceMonthlyBudget?.amount ?? null,
					spending: pace.spending,
					amount_left: pace.remaining,
					highest_spending_day: pace.highestSpendingDay,
					spending_per_day: pace.completedMonth?.spending_per_day ?? null,
					forecast: forecast(pace.projection),
				})
				expect(answer.spending_by_category).toEqual(
					view.scopedCategories.map(category => ({
						id: category.id,
						name: category.name,
						spending: category.spending,
						gross_spending: category.outflow,
						refunds: category.refunds,
						records: category.records,
						percent_of_gross_spending: percent(category.share),
						spending_difference_from_average: money(category.comparison),
					})),
				)
				const rows = view.dashboard.monthlyBudgets
				expect(answer.monthly_budgets).toEqual(
					await Promise.all(
						rows.map(async ({ id, name, archived, amount, ...budget }) => ({
							id,
							name,
							archived,
							amount,
							spending: budget.spending,
							amount_left: budget.remaining,
							spending_difference_from_average: money(budget.comparison),
							forecast: forecast((await inApp(month, id)).pace.projection),
						})),
					),
				)
				const totals = monthlyBudgetTotals(rows)
				expect(answer.monthly_budget_totals).toEqual({
					amount: money(totals.planned),
					spending: money(totals.spending),
					spending_without_an_amount: money(totals.withoutAmount),
					spending_over_amounts: money(totals.overspend),
					unbudgeted_spending: money(unbudgetedSpending(view.dashboard.categories)),
				})

				const trend = await call("get_category_trend", { month, monthly_budget_id: scope })
				expect([trend.data.currency, trend.data.through]).toEqual(["SGD", period.through])
				expect(trend.data.months).toEqual(
					categoryTrend(view.dashboard.comparison_history, view.scopedBudgetIds).map(
						({ month, included, reason, total, categories }) => ({
							month: DateTime.fromFormat(month, "MMM yyyy").toFormat("yyyy-MM"),
							left_out_because: included ? null : reason,
							gross_spending: included ? money(total) : null,
							categories: included
								? categories
										.sort((a, b) => b.spending - a.spending)
										.map(({ id, name, spending, records }) => ({
											id,
											name,
											gross_spending: spending,
											records,
										}))
								: [],
						}),
					),
				)
			}
	}
})

test("MCP Dashboard: this month, worked out by hand, with what its figures leave out", async () => {
	await seed(plannedMonth())
	const { call } = await mcp.connect()
	const { data } = await call("get_month")
	expect(data).toMatchObject({
		month: "2026-10",
		status: "under_way",
		through: "2026-10-15",
		later_dated_records: 2,
		totals: {
			income: 5203.5,
			spending: 316.63,
			gross_spending: 336.63,
			refunds: 20,
			surplus: 4886.87,
			contributions: 500,
			withdrawals: 50,
			net_withdrawals: -450,
		},
		compared_with_average: {
			months_averaged: 1,
			spending: { average: 1460, difference: -1143.37 },
		},
		earlier_months: [
			{ month: "2026-08", left_out_because: "Excluded manually", spending: 45 },
			{ month: "2026-09", left_out_because: null, spending: 1460 },
		],
		monthly_budget_totals: { amount: 620, spending: 222.03, unbudgeted_spending: 94.6 },
		// All spending against the one amount of October, Daily's.
		spending_plan: {
			amount: 620,
			spending: 316.63,
			amount_left: 303.37,
			highest_spending_day: { date: "2026-10-12", spending: 100 },
			forecast: { forecast_month_end_spending: 704.37, amount_left_after_scheduled: 253.37 },
		},
	})
	const budgets = new Map(data.monthly_budgets.map((row: Shown) => [row.id, row]))
	expect(budgets.get(daily)).toMatchObject({
		amount: 620,
		spending: 192.03,
		amount_left: 427.97,
		// September's 60 up to the 15th.
		spending_difference_from_average: 132.03,
		forecast: {
			spending_per_day_so_far: 12.8,
			days_left: 16,
			scheduled_spending: 50,
			forecast_month_end_spending: 446.86,
			amount_left_after_scheduled: 377.97,
			spending_per_day_to_stay_within_amount: 23.62,
		},
	})
	expect(budgets.get(travelArchived)).toMatchObject({ archived: true, amount: null })
	expect(budgets.get(recurring)).toMatchObject({ amount: 0, amount_left: 0 })

	const notes = data.how_to_read.join("\n")
	expect(notes).toContain("counts Records up to 2026-10-15")
	expect(notes).toContain("neutral are in no total")
	expect(notes).toContain("spending_plan sets all spending")
	expect(notes).toContain("left_out_because is in no average")
})

test("MCP Dashboard: a month over counts in full, and one Monthly Budget narrows only what is said to be", async () => {
	await seed(plannedMonth())
	const { call } = await mcp.connect()
	const all = (await call("get_month", { month: "2026-09" })).data
	const one = (await call("get_month", { month: "2026-09", monthly_budget_id: daily })).data
	expect([all.status, all.through, all.totals.spending]).toEqual(["over", null, 1481])
	const { spending_plan, spending_by_category, how_to_read, sync, ...rest } = one
	expect(all).toMatchObject(rest)
	expect(sync).toEqual(all.sync)
	expect(spending_plan).toEqual({
		amount: 1000,
		spending: 81,
		amount_left: 919,
		highest_spending_day: { date: "2026-09-10", spending: 60 },
		spending_per_day: 2.7,
		forecast: null,
	})
	expect(spending_by_category.map((row: Shown) => row.name)).toEqual(["Groceries"])
	expect(all.spending_by_category.map((row: Shown) => row.name)).toEqual(["Housing", "Groceries"])
	expect(how_to_read.join("\n")).toContain("are for the chosen Monthly Budget only")
	expect(how_to_read[0]).toStartWith("This month is over.")
	expect(all.how_to_read).not.toEqual(how_to_read)

	// With every month before it averaged, nothing is said about months left out.
	const backup = await exportData()
	backup.tables.analytics_months = ["2026-08-01", "2026-09-01"].map(month => ({
		month,
		coverage: "complete",
		covered_through: null,
		excluded_from_comparisons: false,
	}))
	const whole = await mcp.connect("whole", driveUser(JSON.stringify(backup)))
	const { data } = await whole.call("get_month", { month: "2026-10" })
	expect(data.compared_with_average.months_averaged).toBe(2)
	// (45 + 1,460) / 2
	expect(data.compared_with_average.spending.average).toBe(752.5)
	expect(data.how_to_read).toHaveLength(3)
})

test("MCP Dashboard: a month that has not started has its plan and no spending, average or forecast", async () => {
	await seed(plannedMonth())
	const { call } = await mcp.connect()
	const { data } = await call("get_month", { month: "2026-11" })
	expect(data).toEqual({
		month: "2026-11",
		currency: "SGD",
		status: "not_started",
		through: null,
		later_dated_records: 0,
		monthly_budgets: [
			[daily, "Daily", 950],
			[recurring, "Recurring", 1800],
		].map(([id, name, amount]) => ({
			id,
			name,
			archived: false,
			amount,
			spending: 0,
			amount_left: amount,
			spending_difference_from_average: null,
			forecast: null,
		})),
		monthly_budget_totals: {
			amount: 2750,
			spending: 0,
			spending_without_an_amount: 0,
			spending_over_amounts: 0,
			unbudgeted_spending: 0,
		},
		how_to_read: [
			"This month has not started, so nothing is spent or compared yet: the amounts are its plan.",
		],
		sync: data.sync,
		note: data.note,
	})
	expect(await call("get_category_trend", { month: "2026-11" })).toMatchObject({
		isError: true,
		text: "month: This month has not started, so it has no trend yet.",
	})
})

test("MCP Dashboard: the month under way is the user's own, wherever the server is, and money is in their base currency", async () => {
	await seed(plannedMonth())
	const backup = await exportData()
	backup.settings = { ...backup.settings, base_currency: "KRW" }
	const text = JSON.stringify(backup)
	const zone = process.env.TZ
	try {
		for (const server of ["America/New_York", "Pacific/Kiritimati", "UTC"]) {
			process.env.TZ = server
			// 31 October 20:00 in London is already November in Auckland.
			setSystemTime(new Date("2026-10-31T20:00:00Z"))
			const london = await mcp.connect("london", driveUser(text, "Europe/London"))
			const auckland = await mcp.connect("auckland", driveUser(text, "Pacific/Auckland"))
			expect((await london.call("get_month")).data).toMatchObject({
				month: "2026-10",
				currency: "KRW",
				status: "under_way",
				through: "2026-10-31",
				totals: { spending: 366.63 },
				spending_plan: { forecast: { days_left: 0 } },
			})
			expect((await auckland.call("get_month")).data).toMatchObject({
				month: "2026-11",
				status: "under_way",
				through: "2026-11-01",
				totals: { spending: 0 },
			})
			const over = (await auckland.call("get_month", { month: "2026-10" })).data
			expect([over.status, over.totals.spending]).toEqual(["over", 366.63])
			const trend = (await auckland.call("get_category_trend")).data
			expect(trend.months.map((row: Shown) => row.month)).toEqual([
				"2026-07",
				"2026-08",
				"2026-09",
				"2026-10",
				"2026-11",
			])
		}
	} finally {
		process.env.TZ = zone ?? "UTC"
	}
})

test("MCP Dashboard: an average that ends in half a cent rounds as the app's text does", async () => {
	const data = plannedMonth()
	const august = data.stores.records?.find(row => row.id === IDS.records.excludedMonth)
	if (august) august.amount = -45.01
	for (const month of data.stores.analytics_months ?? []) month.excluded_from_comparisons = false
	await seed(data)
	const { call } = await mcp.connect()
	const { spending } = (await call("get_month")).data.compared_with_average
	const { comparison } = (await inApp("2026-10")).dashboard
	expect(comparison.spending.average).toBe(752.505)
	expect([formatCurrency(752.505), spending.average]).toEqual(["$752.51", 752.51])
	expect(formatCurrency(Math.abs(comparison.spending.difference ?? 0))).toBe(
		formatCurrency(Math.abs(spending.difference)),
	)
})

test("MCP Dashboard: a month out of range and a Monthly Budget that does not exist are refused", async () => {
	await seed(plannedMonth())
	const { call } = await mcp.connect()
	for (const tool of ["get_month", "get_category_trend"]) {
		for (const month of ["1999-12", "2101-01"])
			expect((await call(tool, { month })).text).toBe(
				"month: Choose a month from 2000 to 2100.",
			)
		expect((await call(tool, { month: "2000-01" })).isError).toBe(false)
		expect((await call(tool, { monthly_budget_id: "gone" })).text).toBe(
			"No Monthly Budget has this id. It may have been deleted.",
		)
	}
	expect((await call("get_month", { month: "2100-12" })).data.status).toBe("not_started")
})
