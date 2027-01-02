// The Dashboard's Journal, Week and Lanes read. Amounts on the populated scenario are worked out by
// hand in tests/features/dashboard.e2e.ts: October 2026, seen on 15 October, spends 286.63, of which
// Daily 192.03 and Unbudgeted 94.60; September spends its 1,400.00 rent on the 1st.
import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { getDashboardView } from "@/logic/dashboard"
import { getCalendarView } from "@/logic/dashboard-calendar"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

workspace("populated")

const october = { month: "October", year: 2026 }
const { daily, recurring } = IDS.monthlyBudgets

const spend = (title: string, amount: number, datetime: string, monthlyBudget?: string) =>
	createRecord({
		title,
		amount,
		datetime,
		categoryId: IDS.categories.groceries,
		treatment: "spending",
		monthlyBudget: monthlyBudget ? { id: monthlyBudget } : "unbudgeted",
	})

const dayOf = (view: Awaited<ReturnType<typeof getCalendarView>>, date: string) => {
	const day = view.days.find(day => day.date === date)
	if (!day) throw new Error(`${date} is not in the view`)
	return day
}
const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100

test("Dashboard calendar: a month's spending, plan and Monthly Budgets agree with Summary, in every scope", async () => {
	for (const scope of ["all", daily, recurring]) {
		const calendar = await getCalendarView({ ...october, scope })
		const summary = await getDashboardView({ ...october, scope })
		expect(calendar.standing.spent).toBe(summary.pace.spending)
		expect(calendar.standing.plan).toBe(summary.pace.paceMonthlyBudget?.amount ?? null)
		expect(calendar.review).toEqual(summary.dashboard.review)
		expect(calendar.summary.unbudgeted_count).toBe(summary.dashboard.summary.unbudgeted_count)
		expect(calendar.budgets.map(({ id, amount, spent }) => ({ id, amount, spent }))).toEqual(
			summary.dashboard.monthlyBudgets.map(({ id, amount, spending }) => ({
				id,
				amount,
				spent: spending,
			})),
		)
		expect(
			sum(calendar.days.filter(day => day.in_month).map(day => day.spending)),
			"the days add up to the month",
		).toBe(calendar.standing.spent)
	}
})

test("Dashboard calendar: All budgets shows what each Monthly Budget and Unbudgeted spent, and the same days of earlier months", async () => {
	const view = await getCalendarView(october)
	expect(view.scope).toBe("all")
	expect(view.period).toEqual({ is_current: true, is_future: false, today: "2026-10-15" })
	expect(view.standing).toEqual({
		plan: 0,
		spent: 286.63,
		scheduled: 0,
		left: -286.63,
		days_left: 16,
		// August is excluded from comparisons, so only September counts.
		average: { months: 1, spending: 1400 },
	})
	expect(view.budgets.map(({ name, amount, spent }) => [name, amount, spent])).toEqual([
		["Daily", null, 192.03],
		["Recurring", 0, 0],
	])
	expect(view.unbudgeted).toMatchObject({ amount: null, spent: 94.6, scheduled: 0 })
	expect(view.usual_day, "29 of September's 30 days spent nothing").toBe(0)
})

test("Dashboard calendar: a scope narrows the days to its Monthly Budget, and one that no longer exists reads All budgets", async () => {
	const view = await getCalendarView({ ...october, scope: daily })
	expect(view.scopeFilters).toEqual({ monthly_budget_id: daily })
	expect(view.days.flatMap(day => day.records.map(record => record.id)).sort()).toEqual(
		[
			IDS.records.groceries,
			IDS.records.partiallyAllocated,
			IDS.records.pendingStatement,
			IDS.records.unicode,
		].sort(),
	)
	expect(view.standing.plan).toBeNull()
	expect(view.standing.left).toBeNull()
	expect((await getCalendarView({ ...october, scope: "gone" })).scope).toBe("all")
})

test("Dashboard calendar: days cover whole weeks, and the days around the month stay out of its totals", async () => {
	await spend("Late September", -11, "2026-09-29T10:00", daily)
	await spend("Early November", -7, "2026-11-01T10:00", daily)
	const view = await getCalendarView(october)
	expect(view.days).toHaveLength(35)
	expect([view.days[0]?.date, view.days.at(-1)?.date]).toEqual(["2026-09-28", "2026-11-01"])
	expect(dayOf(view, "2026-09-29")).toMatchObject({ in_month: false, spending: 11 })
	expect(dayOf(view, "2026-11-01")).toMatchObject({ in_month: false, is_future: true })
	expect(view.standing).toMatchObject({ spent: 286.63, scheduled: 0 })
})

test("Dashboard calendar: a Record after today is scheduled, not spent, and today's is spent", async () => {
	await db.monthly_budget_amounts.put({
		monthly_budget_id: daily,
		month: "2026-10-01",
		amount: 500,
	})
	await spend("Lunch today", -10, "2026-10-15T12:30", daily)
	await spend("Concert", -60.5, "2026-10-16T20:00", daily)
	await spend("Gift", -25, "2026-10-31T09:00")
	const view = await getCalendarView(october)
	expect(view.standing).toMatchObject({
		plan: 500,
		spent: 296.63,
		scheduled: 85.5,
		left: 117.87,
	})
	expect(view.budgets[0]).toMatchObject({ spent: 202.03, scheduled: 60.5 })
	expect(view.unbudgeted).toMatchObject({ spent: 94.6, scheduled: 25 })
	// Uniqlo Basics, Returned Kettle, Kopi Run and MRT Fare, then the Gift to come.
	expect(view.summary.unbudgeted_count).toBe(5)
	expect(dayOf(view, "2026-10-15").is_future).toBe(false)
	expect(dayOf(view, "2026-10-16").is_future).toBe(true)
})

test("Dashboard calendar: a refund takes from its day, and income, savings and transfers count as no spending", async () => {
	const view = await getCalendarView(october)
	expect(dayOf(view, "2026-10-04").spending).toBe(-20)
	expect(dayOf(view, "2026-10-01")).toMatchObject({ spending: 0 })
	expect(dayOf(view, "2026-10-01").records.map(({ title }) => title)).toEqual(["Monthly Salary"])
	expect(dayOf(view, "2026-10-07").spending, "Transfer to Vault").toBe(0)
	// The StashAway Deposit is a saving; only the groceries were spent, later that day.
	const fifth = dayOf(view, "2026-10-05")
	expect(fifth.spending).toBe(84.2)
	expect(fifth.records.map(({ title }) => title)).toEqual(["StashAway Deposit", "FairPrice Run"])
})

test("Dashboard calendar: a Record's time puts it in one band, and a date-only Record in none", async () => {
	for (const [time, title] of [
		["00:00", "none"],
		["00:01", "night"],
		["05:59", "night"],
		["06:00", "morning"],
		["11:59", "morning"],
		["12:00", "midday"],
		["16:59", "midday"],
		["17:00", "evening"],
		["20:59", "evening"],
		["21:00", "night"],
	])
		await spend(`${title} ${time}`, -1, `2026-10-14T${time}`, daily)
	const { records } = dayOf(await getCalendarView(october), "2026-10-14")
	expect(records).toHaveLength(10)
	for (const record of records)
		expect(record.band ?? "none", record.title).toBe(record.title.split(" ")[0])
})

test("Dashboard calendar: a Subcategory's Record counts under its parent Category", async () => {
	await createRecord({
		title: "Gelato",
		amount: -6,
		datetime: "2026-10-13T15:00",
		categoryId: "t1-cat-dessert",
	})
	const [gelato] = dayOf(await getCalendarView(october), "2026-10-13").records
	expect(gelato?.group).toEqual({ id: "t1-cat-dining", name: "Dining Out" })
})

test("Dashboard calendar: the year lists each month's days, split after today", async () => {
	await spend("New Year", -8, "2026-01-01T10:00", daily)
	await spend("Christmas", -90, "2026-12-25T10:00")
	const { months } = await getCalendarView(october)
	expect(months.map(({ spent, scheduled }) => [spent.length, scheduled.length])).toEqual([
		[31, 0],
		[28, 0],
		[31, 0],
		[30, 0],
		[31, 0],
		[30, 0],
		[31, 0],
		[31, 0],
		[30, 0],
		[15, 16],
		[0, 30],
		[0, 31],
	])
	expect(months[0]?.spent[0]).toBe(8)
	expect(sum(months[8]?.spent ?? [])).toBe(1400)
	expect(sum(months[9]?.spent ?? [])).toBe(286.63)
	expect(months[11]?.scheduled[24]).toBe(90)
	const scoped = await getCalendarView({ ...october, scope: daily })
	expect(sum(scoped.months.flatMap(({ scheduled }) => scheduled))).toBe(0)
	expect(sum(scoped.months[9]?.spent ?? [])).toBe(192.03)
})

test("Dashboard calendar: the usual day is the median of the earlier months' days so far", async () => {
	for (let day = 1; day <= 30; day++)
		await spend(`Day ${day}`, -day, `2026-09-${String(day).padStart(2, "0")}T10:00`, daily)
	expect((await getCalendarView({ ...october, scope: daily })).usual_day).toBe(16)
	// From November, October counts only up to today: 11 of its 15 days spent nothing, then come
	// September's 1 to 30, so the 23rd of the 45 days is 12.
	const november = await getCalendarView({ month: "November", year: 2026, scope: daily })
	expect(november.standing).toMatchObject({ spent: 0, days_left: 0 })
	expect(november.usual_day).toBe(12)
})

test("Dashboard calendar: a month with no Unbudgeted spending has no Unbudgeted line", async () => {
	expect((await getCalendarView({ month: "September", year: 2026 })).unbudgeted).toBeNull()
})

test("Dashboard calendar: an archived Monthly Budget shows while the month holds its Records, scheduled ones too", async () => {
	const names = async () => (await getCalendarView(october)).budgets.map(({ name }) => name)
	expect(await names()).toEqual(["Daily", "Recurring"])
	const row = await db.records.get(IDS.records.groceries)
	if (!row) throw new Error("FairPrice Run is missing")
	// Written straight to storage: an archived Monthly Budget takes no new Record through the app.
	await db.records.put({
		...row,
		id: "r-flight",
		datetime: "2026-10-28 09:00",
		monthly_budget_choice: { kind: "explicit", id: "t1-mb-travel" },
	})
	expect(await names()).toEqual(["Daily", "Recurring", "Travel"])
})

test("Dashboard calendar: two earlier months are averaged", async () => {
	await db.analytics_months.update("2026-08-01", { excluded_from_comparisons: false })
	// September's 1,400.00 and August's 45.00, which both fall on or before the 15th.
	expect((await getCalendarView(october)).standing.average).toEqual({
		months: 2,
		spending: 722.5,
	})
})
