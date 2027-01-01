// The Dashboard read runs twice here: by the app on IndexedDB, and by core on every row of the exported
// backup, wherever the server's clock and time zone are. They share the code, so some answers are also
// worked out by hand.
import { afterEach, expect, setSystemTime, test } from "bun:test"
import { DateTime } from "luxon"
import { grossSpending, netWithdrawals, spendingShare } from "@/core/analytics"
import type { Currency } from "@/core/currencies"
import {
	categoryTrend,
	dashboardView,
	monthlyBudgetTotals,
	monthReport,
	unbudgetedSpending,
} from "@/core/dashboard"
import { setBaseCurrency } from "@/lib/currencies"
import { getDashboardView } from "@/logic/dashboard"
import { getSettings, updateSettings } from "@/logic/settings"
import { type Fixture, fixture, IDS } from "../fixtures"
import { backupRows, bothRead, type Workspace } from "../support/core-parity"
import { seed, workspace } from "../support/database"
import { plannedMonth } from "../support/planned-month"

/** One with daylight saving, the furthest ahead of UTC, one far behind it, and Vercel's. */
const ZONES = ["America/New_York", "Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]
const OWN_ZONE = process.env.TZ

const { daily, recurring, travelArchived } = IDS.monthlyBudgets

workspace("empty")
afterEach(() => {
	setBaseCurrency("SGD")
	process.env.TZ = OWN_ZONE ?? "UTC"
})

/** Reads a month both ways on the user's `today`, then in core on servers elsewhere. */
async function read(
	core: Workspace,
	month: string,
	today: string,
	scope?: string,
	base: Currency = "SGD",
) {
	const date = DateTime.fromISO(`${month}-01`)
	setSystemTime(DateTime.fromISO(`${today}T23:59:30`).toJSDate())
	const input = { month: `${month}-01`, scope }
	const inCore = () => dashboardView(core, input, today, base)
	const answer = await bothRead(
		() => getDashboardView({ month: date.toFormat("MMMM"), year: date.year, scope }),
		inCore,
	)
	const expected = JSON.stringify(answer)
	for (const zone of ZONES) {
		process.env.TZ = zone
		setSystemTime(new Date("2031-06-30T12:00:00Z"))
		expect([zone, JSON.stringify(inCore()) === expected]).toEqual([zone, true])
	}
	process.env.TZ = OWN_ZONE ?? "UTC"
	return answer
}

/** Reads each `today`'s months in every scope, and checks which are under way or to come. */
async function readAll(data: Fixture, todays: Record<string, string[]>) {
	await seed(data)
	const core = await backupRows()
	const scopes = [undefined, "gone", ...core.monthly_budgets.slice(0, 3).map(b => b.id)]
	for (const [today, months] of Object.entries(todays))
		for (const month of months)
			for (const chosen of scopes) {
				const { dashboard, scope } = await read(core, month, today, chosen)
				const { is_current, is_future } = dashboard.period
				const order = month.localeCompare(today.slice(0, 7))
				expect([is_current, is_future]).toEqual([order === 0, order > 0])
				expect(scope).toBe(chosen && chosen !== "gone" ? chosen : "all")
			}
}

test("Core Dashboard: past, current and future months in every scope are the same in both, on servers in any time zone", () =>
	readAll(plannedMonth(), {
		"2026-10-15": ["2026-08", "2026-09", "2026-10", "2026-11", "2027-02"],
	}))

test("Core Dashboard: on the first and last days of a month, every scope is the same in both, on servers in any time zone", () =>
	readAll(plannedMonth(), {
		"2026-10-01": ["2026-09", "2026-10"],
		"2026-10-31": ["2026-10", "2026-11"],
		"2026-11-01": ["2026-10", "2026-11"],
	}))

test("Core Dashboard: a large workspace and an empty one are the same in both, on servers in any time zone", async () => {
	await readAll(fixture("dense"), { "2026-10-31": ["2026-09", "2026-10", "2026-11"] })
	await readAll(fixture("empty"), { "2026-10-15": ["2026-10"] })
})

test("Core Dashboard: another base currency gives the same answer in both", async () => {
	await seed(plannedMonth())
	await updateSettings({ ...(await getSettings()), base_currency: "KRW" })
	setBaseCurrency("KRW")
	const core = await backupRows()
	for (const scope of ["all", daily]) {
		const { dashboard } = await read(core, "2026-10", "2026-10-15", scope, "KRW")
		expect(dashboard.summary.spending).toBe(316.63)
	}
})

test("Core Dashboard: a day the server's time zone never had still counts", async () => {
	const { categories = [], monthly_budgets = [], records = [] } = plannedMonth().stores
	await seed(
		fixture("empty", {
			categories,
			monthly_budgets,
			records: records
				.filter(row => row.id === "p-later" || row.id === "p-last-minute")
				.map((row, i) => ({ ...row, datetime: `2011-12-${30 + i} 12:00` })),
		}),
	)
	const core = await backupRows()
	// Samoa went from 29 to 31 December 2011.
	for (const zone of ["Asia/Singapore", "Pacific/Apia"]) {
		process.env.TZ = zone
		const input = { month: "2011-12-01" }
		const { dashboard, pace } = dashboardView(core, input, "2011-12-30", "SGD")
		expect([zone, dashboard.period.through, dashboard.summary.spending]).toEqual([
			zone,
			"2011-12-30",
			40,
		])
		expect([dashboard.future_records_count, pace.projection.remaining_days]).toEqual([1, 1])
	}
})

test("Core Dashboard: a month under way, worked out by hand", async () => {
	await seed(plannedMonth())
	const core = await backupRows()
	const { dashboard, pace } = await read(core, "2026-10", "2026-10-15")
	expect(dashboard.summary).toMatchObject({
		income: 5203.5,
		// 84.20 + 60 + 14.50 + 12.50 + 33.33 + 100 + 2.10 + 30, less a refund of 20.
		spending: 316.63,
		gross_spending: 336.63,
		contributions: 500,
		withdrawals: 50,
	})
	// August is excluded, and September is counted up to the 15th: 1,400 + 60.
	expect(dashboard.comparison.count).toBe(1)
	expect(dashboard.comparison.spending.average).toBe(1460)
	expect(pace.projection).toMatchObject({
		daily_spending: 21.11,
		scheduled_spending: 50,
		remaining_days: 16,
		// 316.63 + 50 + 16 days of 316.63 / 15.
		projected_spending: 704.37,
	})

	const over = await read(core, "2026-10", "2026-11-01")
	expect(over.dashboard.summary.spending).toBe(366.63)
	expect(over.dashboard.comparison.spending.average).toBe(1481)
	const future = await read(core, "2026-11", "2026-10-31")
	expect(future.dashboard.period).toMatchObject({ is_future: true, through: null })
	expect(future.dashboard.monthlyBudgets.map(b => [b.id, b.amount, b.spending])).toEqual([
		[daily, 950, 0],
		[recurring, 1800, 0],
	])
})

test("Core Dashboard: a month's report is the view, with each Monthly Budget's forecast as when it is selected", async () => {
	await seed(plannedMonth())
	const core = await backupRows()
	for (const [month, today] of [
		["2026-10", "2026-10-15"],
		["2026-09", "2026-10-15"],
		["2026-11", "2026-10-31"],
	] as const) {
		const input = { month: `${month}-01`, scope: daily }
		const { compared, monthlyBudgets, ...view } = monthReport(core, input, today, "SGD")
		expect(view).toEqual(await read(core, month, today, daily))
		for (const { projection, ...budget } of monthlyBudgets) {
			const selected = await read(core, month, today, budget.id)
			expect(projection).toEqual(selected.pace.projection)
			expect(view.dashboard.monthlyBudgets).toContainEqual(budget)
		}
		expect(compared.filter(m => m.included).length).toBe(view.dashboard.comparison.count)
	}
	const { compared, monthlyBudgets } = monthReport(
		core,
		{ month: "2026-10-01" },
		"2026-10-15",
		"SGD",
	)
	expect(compared.map(m => [m.start, m.included, m.reason, m.summary.spending])).toEqual([
		["2026-09-01", true, "Complete", 1460],
		["2026-08-01", false, "Excluded manually", 45],
	])
	expect(monthlyBudgets.map(b => [b.id, b.projection.projected_spending])).toEqual([
		// 192.03 + 50 + 16 days of 192.03 / 15.
		[daily, 446.86],
		[recurring, 0],
		[travelArchived, 62],
	])
})

test("Core Dashboard: the figures its cards add up are worked out by hand", async () => {
	await seed(plannedMonth())
	const { dashboard, scopedCategories } = await read(
		await backupRows(),
		"2026-10",
		"2026-10-15",
		daily,
	)
	expect(monthlyBudgetTotals(dashboard.monthlyBudgets)).toEqual({
		planned: 620,
		spending: 222.03,
		withoutAmount: 30,
		overspend: 0,
	})
	expect(
		monthlyBudgetTotals([
			{ spending: 30, amount: 10 },
			{ spending: 5, amount: 10 },
			{ spending: 7, amount: null },
			{ spending: 4, amount: 0 },
			{ spending: 0, amount: -3 },
		]),
	).toEqual({ planned: 20, spending: 46, withoutAmount: 7, overspend: 27 })
	expect(unbudgetedSpending(dashboard.categories)).toBeCloseTo(94.6)
	expect(netWithdrawals(dashboard.summary)).toEqual({ net: -450, rate: (-450 / 5203.5) * 100 })
	expect(netWithdrawals({ income: 0, contributions: 1, withdrawals: 3.5 })).toEqual({
		net: 2.5,
		rate: null,
	})
	// Daily's own Records in Groceries and Dining Out.
	expect(grossSpending(scopedCategories)).toBeCloseTo(192.03)
	expect([spendingShare(5, 20), spendingShare(0, 0)]).toEqual([25, null])
})

test("Core Dashboard: the Category trend adds up each month's gross spending in the scope, and none of a month left out", async () => {
	await seed(plannedMonth())
	const { dashboard, scopedBudgetIds } = await read(
		await backupRows(),
		"2026-10",
		"2026-10-15",
		daily,
	)
	const shown = (ids: string[] | null) =>
		categoryTrend(dashboard.comparison_history, ids)
			.slice(2)
			.map(({ month, included, total, categories }) => [
				month,
				included,
				Math.round(total * 100) / 100,
				categories.map(c => [c.id, c.spending, c.records]).sort(),
			])
	const { groceries, dining, rent, automatic, nullTreatment } = IDS.categories
	// Earlier months count in full, so all 81 of September's Groceries.
	expect(shown(scopedBudgetIds)).toEqual([
		["Aug 2026", false, 0, [[groceries, 45, 1]]],
		["Sep 2026", true, 81, [[groceries, 81, 2]]],
		[
			"Oct 2026",
			true,
			192.03,
			[
				[dining, 74.5, 2],
				[groceries, 117.53, 2],
			],
		],
	])
	expect(shown(null).at(-2)).toEqual([
		"Sep 2026",
		true,
		1481,
		[
			[groceries, 81, 2],
			[rent, 1400, 1],
		],
	])
	expect(shown(null).at(-1)).toEqual([
		"Oct 2026",
		true,
		336.63,
		[
			[automatic, 2.1, 1],
			[dining, 104.5, 3],
			[groceries, 117.53, 2],
			[nullTreatment, 12.5, 1],
			["t1-cat-shopping", 100, 1],
		],
	])
})
