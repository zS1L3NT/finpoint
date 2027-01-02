// The Dashboard's Journal, Week and Lanes. Amounts come from the populated scenario, October 2026
// seen on Thursday 15 October, and are worked out at the top of dashboard.e2e.ts. On Monday
// 5 October the StashAway Deposit (a saving, 08:00) and FairPrice Run (84.20, Groceries, Daily,
// 18:24) sit side by side, so a spending drill lists one Record and the whole day lists two.
import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { sheet } from "../support/dashboard"

const OCTOBER = "/?month=October&year=2026"
const main = (page: Page) => page.getByRole("main")
const view = (page: Page, name: string) => page.getByRole("radio", { name, exact: true })
const region = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true })
const query = (page: Page, key: string) => new URL(page.url()).searchParams.get(key)
const sheetRecord = (page: Page, title: string) =>
	sheet(page)
		.getByRole("link", { name: `Open ${title}`, exact: true })
		.filter({ visible: true })

async function expectSheet(page: Page, filters: Record<string, string | null>) {
	await expect(sheet(page)).toBeVisible()
	await expect.poll(() => query(page, "records")).toBe("1")
	for (const [key, value] of Object.entries(filters)) expect(query(page, key), key).toBe(value)
}

async function closeSheet(page: Page) {
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
}

test("Dashboard views: it opens on Journal, and a chosen view stays through a month change, a scope and a reload", async ({
	page,
}) => {
	await page.goto(OCTOBER)
	await expect(view(page, "Journal")).toBeChecked()
	await expect(region(page, "Spending day by day")).toBeVisible()
	await expect(main(page).getByText("Total spending", { exact: true })).toHaveCount(0)

	await view(page, "Lanes").click()
	await expect(region(page, "Spending by day and Monthly Budget")).toBeVisible()
	await page.getByRole("button", { name: "Previous month", exact: true }).click()
	await expect(page.getByRole("heading", { name: "September 2026", exact: true })).toBeVisible()
	await expect(view(page, "Lanes")).toBeChecked()
	await page.getByRole("combobox", { name: "Spending scope" }).click()
	await page.getByRole("option", { name: "Recurring", exact: true }).click()
	await expect.poll(() => query(page, "scope")).toBe(IDS.monthlyBudgets.recurring)
	await page.reload()
	await expect(view(page, "Lanes")).toBeChecked()
	await expect(region(page, "Recurring")).toContainText("$1,400")

	await view(page, "Summary").click()
	await expect(main(page).getByText("Total spending", { exact: true })).toBeVisible()
	expect(query(page, "scope")).toBe(IDS.monthlyBudgets.recurring)
	await page.goBack()
	await expect(view(page, "Lanes")).toBeChecked()
})

test("Dashboard views: an address from before the views still opens its Records sheet, now over Journal", async ({
	page,
}) => {
	await page.goto(`${OCTOBER}&records=1&start_date=2026-10-05&end_date=2026-10-05`)
	await expect(sheetRecord(page, "FairPrice Run")).toBeVisible()
	await closeSheet(page)
	await expect(region(page, "Spending day by day")).toBeVisible()
	await page.goto("/records/monthly?month=October&year=2026")
	await expect(sheetRecord(page, "FairPrice Run")).toBeVisible()
})

test("Journal: each day reads its spending and Records, and a day or a week opens exactly the spending it counts", async ({
	page,
}) => {
	await page.goto(OCTOBER)
	const log = region(page, "Spending day by day")
	const fifth = log.getByRole("button", { name: "Monday 5 October, $84.20, 1 Record" })
	await expect(fifth).toContainText("FairPrice Run")
	// A refund alone takes from its day; the salary on 1 October is not spending.
	await expect(
		log.getByRole("button", { name: "Sunday 4 October, -$20.00, 1 Record" }),
	).toBeVisible()
	await expect(log.getByRole("button", { name: /^Thursday 1 October/ })).toHaveCount(0)
	await expect(region(page, "Month so far")).toContainText("$287")

	await fifth.click()
	await expectSheet(page, {
		start_date: "2026-10-05",
		end_date: "2026-10-05",
		effective_spending: "true",
	})
	await expect(sheetRecord(page, "FairPrice Run")).toBeVisible()
	await expect(sheetRecord(page, "StashAway Deposit")).toHaveCount(0)
	await closeSheet(page)

	// 5 to 11 October: 84.20 + 12.50 + 60.00 + 33.33 + 14.50 = 204.53. The $0.00 Record adds nothing.
	await log.getByRole("button", { name: "5 Oct - 11 Oct, $204.53, 5 Records" }).click()
	await expectSheet(page, { start_date: "2026-10-05", end_date: "2026-10-11" })
	await expect(sheet(page)).toContainText("5 Records")
})

test("Journal: a Monthly Budget scopes the days, and Unbudgeted opens its Records", async ({
	page,
}) => {
	await page.goto(OCTOBER)
	const figures = region(page, "Month so far")
	await figures.getByRole("button", { name: /^Unbudgeted/ }).click()
	await expectSheet(page, { show_unbudgeted: "true", effective_spending: "true" })
	await expect(sheetRecord(page, "Uniqlo Basics")).toBeVisible()
	await closeSheet(page)

	const log = region(page, "Spending day by day")
	const uniqlo = log.getByRole("button", { name: /^Monday 12 October/ })
	await expect(uniqlo).toBeVisible()
	await figures.getByRole("button", { name: /^Daily/ }).click()
	await expect(uniqlo).toHaveCount(0)
	await expect(figures).toContainText("$192")
	await log.getByRole("button", { name: /^Monday 5 October/ }).click()
	await expectSheet(page, { monthly_budget_id: IDS.monthlyBudgets.daily })
	await closeSheet(page)
	await figures.getByRole("button", { name: /^Daily/, pressed: true }).click()
	await expect(uniqlo).toBeVisible()
	expect(query(page, "scope")).toBeNull()
})

test("Journal: the year lists its months, and one of them opens", async ({ page }) => {
	await page.goto(OCTOBER)
	const year = region(page, "Spending by month")
	await expect(year.getByRole("button", { name: "October 2026, $286.63" })).toHaveAttribute(
		"aria-current",
		"true",
	)
	await year.getByRole("button", { name: "September 2026, $1,400.00" }).click()
	await expect(page.getByRole("heading", { name: "September 2026", exact: true })).toBeVisible()
	await expect(
		region(page, "Spending day by day").getByRole("button", {
			name: "Tuesday 1 September, $1,400.00, 1 Record",
		}),
	).toBeVisible()
})

test("Journal: future Records are Scheduled and stay out of the month's spending", async ({
	page,
}) => {
	const base = fixture("populated").stores.records ?? []
	const concert = {
		...base.find(({ id }) => id === IDS.records.groceries),
		id: "r-concert",
		title: "Concert",
		amount: -60.5,
		datetime: "2026-10-23 20:00",
	}
	await seed(page, fixture("populated", { records: [...base, concert] }))
	await page.goto(OCTOBER)
	const log = region(page, "Spending day by day")
	await expect(log.getByRole("button", { name: "Scheduled, $60.50, 1 Record" })).toBeVisible()
	await expect(region(page, "Month so far")).toContainText("$287")
	await expect(region(page, "Month so far")).toContainText("with $61 scheduled")
	await log.getByRole("button", { name: "Friday 23 October, $60.50, 1 Record" }).click()
	await expect(sheetRecord(page, "Concert")).toBeVisible()
})

test.describe("empty Dashboard views", () => {
	test.use({ scenario: "empty" })

	test("Journal: an empty workspace offers demo data and fills in once it loads", async ({
		page,
	}) => {
		await page.goto(OCTOBER)
		await expect(region(page, "Month so far")).toContainText("$0")
		await page.getByRole("button", { name: "Try demo data", exact: true }).click()
		await expect(page.getByRole("button", { name: "Try demo data", exact: true })).toHaveCount(
			0,
		)
		await expect(region(page, "Month so far")).not.toContainText("Spent by 15 October$0")
	})
})

test("Week: Records sit under the time of day they happened, a date-only one under No time, and one opens its preview", async ({
	page,
}) => {
	const base = fixture("populated").stores.records ?? []
	const bill = {
		...base.find(({ id }) => id === IDS.records.groceries),
		id: "r-bill",
		title: "Date-only Bill",
		amount: -9,
		datetime: "2026-10-05 00:00",
	}
	await seed(page, fixture("populated", { records: [...base, bill] }))
	await page.goto(`${OCTOBER}&view=week&day=2026-10-05`)
	const open = (band: string, title: string) =>
		region(page, band).getByRole("link", { name: `Open ${title}`, exact: true })
	await expect(open("No time", "Date-only Bill")).toBeVisible()
	await expect(open("Morning", "StashAway Deposit")).toBeVisible()
	await expect(open("Evening", "FairPrice Run")).toContainText("6:24 PM")
	await open("Evening", "FairPrice Run").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("FairPrice Run")
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expect(view(page, "Week")).toBeChecked()
})

test("Week: a day opens every one of its Records, not only its spending", async ({ page }) => {
	await page.goto(`${OCTOBER}&view=week&day=2026-10-05`)
	await region(page, "Week by time of day")
		.getByRole("button", { name: /^Monday 5 October.*2 Records$/ })
		.click()
	await expectSheet(page, {
		start_date: "2026-10-05",
		end_date: "2026-10-05",
		effective_spending: null,
	})
	await expect(sheetRecord(page, "FairPrice Run")).toBeVisible()
	await expect(sheetRecord(page, "StashAway Deposit")).toBeVisible()
})

test("Week: it opens on this week, turns week by week, and passes into the month before", async ({
	page,
}) => {
	await page.goto(`${OCTOBER}&view=week`)
	const title = region(page, "Week by time of day").getByRole("heading", { level: 3 })
	const previous = page.getByRole("button", { name: "Previous week", exact: true })
	await expect(title).toHaveText("12 Oct - 18 Oct")
	await previous.click()
	await expect(title).toHaveText("5 Oct - 11 Oct")
	await previous.click()
	await expect(title).toHaveText("28 Sep - 4 Oct")
	await expect(page.getByRole("heading", { name: "October 2026", exact: true })).toBeVisible()
	await previous.click()
	await expect(title).toHaveText("21 Sep - 27 Sep")
	await expect(page.getByRole("heading", { name: "September 2026", exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Next week", exact: true }).click()
	await page.getByRole("button", { name: "Next week", exact: true }).click()
	await expect(title).toHaveText("5 Oct - 11 Oct")
	await expect(page.getByRole("heading", { name: "October 2026", exact: true })).toBeVisible()
	// A week of the month opens from the strip above too.
	await page.getByRole("button", { name: /^26 Oct - 1 Nov/ }).click()
	await expect(title).toHaveText("26 Oct - 1 Nov")
})

test("Lanes: a Monthly Budget's day opens its Records, and its Categories open beneath it", async ({
	page,
}) => {
	await page.goto(`${OCTOBER}&view=lanes&day=2026-10-05`)
	const daily = region(page, "Daily")
	await expect(
		region(page, "All spending").getByRole("button", {
			name: "Monday 5 October, All spending, $84.20",
		}),
	).toBeVisible()
	await daily.getByRole("button", { name: "Monday 5 October, Daily, $84.20" }).click()
	await expectSheet(page, {
		start_date: "2026-10-05",
		monthly_budget_id: IDS.monthlyBudgets.daily,
		effective_spending: "true",
	})
	await expect(sheetRecord(page, "FairPrice Run")).toBeVisible()
	await closeSheet(page)

	const dining = daily.getByRole("button", { name: "Friday 9 October, Dining Out, $60.00" })
	await expect(dining).toHaveCount(0)
	await daily.getByRole("button", { name: "Daily", exact: true }).click()
	await dining.click()
	await expectSheet(page, {
		start_date: "2026-10-09",
		category_ids: "t1-cat-dining",
		monthly_budget_id: IDS.monthlyBudgets.daily,
	})
	await expect(sheetRecord(page, "Hawker Dinner")).toBeVisible()
})

test("Lanes: Unbudgeted spending has its own lane, and its days open only those Records", async ({
	page,
}) => {
	await page.goto(`${OCTOBER}&view=lanes&day=2026-10-12`)
	await region(page, "Unbudgeted")
		.getByRole("button", { name: "Monday 12 October, Unbudgeted, $100.00" })
		.click()
	await expectSheet(page, { show_unbudgeted: "true", start_date: "2026-10-12" })
	await expect(sheetRecord(page, "Uniqlo Basics")).toBeVisible()
})

test.describe("dense Dashboard views", () => {
	test.use({ scenario: "dense" })

	test("Dashboard views: every view fits the screen from a phone to a desktop", async ({
		page,
	}) => {
		test.setTimeout(90_000)
		for (const width of [390, 768, 1024, 1280, 1920]) {
			await page.setViewportSize({ width, height: 900 })
			for (const [name, shown] of [
				["journal", "Spending day by day"],
				["week", "Week by time of day"],
				["lanes", "Spending by day and Monthly Budget"],
			] as const) {
				await page.goto(`${OCTOBER}&view=${name}`)
				await expect(region(page, shown)).toBeVisible()
				expect(
					await page.evaluate(
						() =>
							document.documentElement.scrollWidth -
							document.documentElement.clientWidth,
					),
					`${name} at ${width}px`,
				).toBeLessThanOrEqual(0)
				if (name !== "week") continue
				// A Record's card stays inside its own day, however long its title.
				for (const card of await region(page, shown)
					.getByRole("link", { name: /^Open (?!in )/ })
					.all()) {
					const spill = await card.evaluate(
						element => element.scrollWidth - element.clientWidth,
					)
					expect(spill, `a card at ${width}px`).toBeLessThanOrEqual(1)
				}
			}
		}
	})
})
