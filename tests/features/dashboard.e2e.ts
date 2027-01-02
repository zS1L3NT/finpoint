// The Dashboard: its summary tiles, charts and cards, the scope picker, the Records sheet its
// drills open, and the Monthly Budgets card. Expected amounts are worked out by hand from the
// populated scenario (tests/fixtures/populated.json); each derivation sits beside its number.
//
// October 2026, seen on 15 October:
// - income: Monthly Salary 5,200.00 + Cashback 3.50 (an Automatic Category, positive) = 5,203.50
// - spending, net of refunds: Groceries 84.20 + 33.33 = 117.53; Dining Out 60.00 + 14.50 = 74.50;
//   Shopping 100.00 − 20.00 refunded = 80.00; Untyped 12.50 (and a 0.00 Record); MRT Fare 2.10
//   (Automatic, negative) → 286.63. Gross (refund left out): 306.63.
// - surplus 5,203.50 − 286.63 = 4,916.87; rate 4,916.87 / 5,203.50 = 94.5%
// - Daily (Groceries and Dining Out default to it): 117.53 + 74.50 = 192.03, no planned amount;
//   Recurring: 0.00 planned, nothing spent; Unbudgeted: 80.00 + 12.50 + 2.10 = 94.60
// - September 2026: Monthly Rent 1,400.00 (Housing, Recurring) and no income.
import type { Browser, Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, NOW, seed, test } from "../support/browser"
import {
	card,
	dashboardReady,
	distance,
	inkBounds,
	inkPixels,
	OVERVIEW,
	paintedAt,
	readingBox,
	readout,
	readouts,
	recordFrames,
	sheet,
	sweep,
} from "../support/dashboard"
import { setDateOnly } from "../support/date-only"
import { expectModalMotion } from "../support/modal-motion"
import { paintedGrowth } from "../support/painted"
import {
	colourDistance,
	commonestColour,
	paintedRegion,
	populatedWith,
} from "../support/record-editing"
import { activeFilters, box, openFilters, settle } from "../support/shell"

/** The value a summary or pace tile shows under its label. */
const tile = (page: Page, label: string) =>
	page
		.getByRole("main")
		.getByText(new RegExp(`^${label}`))
		.first()

/** The pathname and query of the page's address. */
const address = (page: Page) => {
	const url = new URL(page.url())
	return { path: url.pathname, query: url.searchParams }
}

/** Waits for the Records sheet a drill opened, and checks it sits over the Dashboard. */
async function expectSheetOverDashboard(
	page: Page,
	filters: Record<string, string>,
	month = "October 2026",
) {
	await expect(sheet(page)).toBeVisible()
	// The sheet opens before the address commits, so the address is waited for, not read once.
	await expect
		.poll(() => address(page).query.get("records"), "the sheet lives in the URL")
		.toBe("1")
	const { path, query } = address(page)
	expect(path, "the drill stays on the Dashboard").toBe("/")
	for (const [key, value] of Object.entries(filters))
		expect(query.get(key), `the drill carries ${key}`).toBe(value)
	// The Dashboard is still there under the sheet: its month heading never left.
	await expect(page.getByText(month, { exact: true }).first()).toBeAttached()
}

/**
 * A page in a browser with a mouse and no touch screen, at `width` × `height`, seeded with the
 * populated scenario. Hover styles apply only where the pointer can hover, so hover feedback is
 * checked here at phone and desktop widths alike, whichever project runs the test.
 */
async function mousePage(
	browser: Browser,
	width: number,
	height: number,
	colorScheme: "light" | "dark" = "dark",
) {
	// Project options carry over to new contexts, so the touch screen is switched off here.
	const context = await browser.newContext({
		viewport: { width, height },
		colorScheme,
		hasTouch: false,
		isMobile: false,
	})
	const page = await context.newPage()
	await setDateOnly(page, NOW)
	await seed(page, fixture("populated"))
	return page
}

/** Closes the Records sheet with its close button and waits for the Dashboard. */
async function closeSheet(page: Page) {
	await sheet(page).getByRole("button", { name: "Close", exact: true }).click()
	await expect(page.getByRole("dialog")).toHaveCount(0)
}

// ---------------------------------------------------------------------------------------------
// Drills and the Records sheet

test("Dashboard drills: every drill opens the Records sheet over the Dashboard from the URL, and /records/monthly redirects there (D-016)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const main = page.getByRole("main")
	const drills: [string, () => Promise<unknown>, Record<string, string>][] = [
		[
			"summary tile",
			() =>
				main
					.getByRole("link", { name: "View Total spending Records", exact: true })
					.click(),
			{ effective_spending: "true" },
		],
		[
			"incomplete review link",
			() => main.getByRole("link", { name: "4 Incomplete Records", exact: true }).click(),
			{ is_allocated: "false" },
		],
		[
			"Category mix row",
			() => main.getByRole("link", { name: /^Groceries 2 Records/ }).click(),
			{ category_ids: IDS.categories.groceries, effective_spending: "true" },
		],
		[
			"Spending calendar day",
			() => main.getByRole("button", { name: /^5 October:/ }).click(),
			{ start_date: "2026-10-05", end_date: "2026-10-05" },
		],
		[
			"Biggest changes row",
			() => main.getByRole("link", { name: /^Housing/ }).click(),
			{ category_ids: IDS.categories.rent },
		],
		[
			"investment tile",
			() =>
				main.getByRole("link", { name: "View Contributions Records", exact: true }).click(),
			{ effective_contributions: "true" },
		],
	]
	for (const [name, drill, filters] of drills) {
		await test.step(name, async () => {
			await drill()
			await expectSheetOverDashboard(page, filters)
			await closeSheet(page)
		})
	}
	// Monthly Records is not a page: its old address opens the same sheet, filters and all.
	await page.goto(
		`/records/monthly?month=October&year=2026&category_ids=${IDS.categories.groceries}`,
	)
	await expectSheetOverDashboard(page, { category_ids: IDS.categories.groceries })
	await expect(sheet(page)).toHaveAccessibleName("Groceries")
	await expect(
		sheet(page)
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test("Records sheet: a bottom sheet on phones and a side sheet on wider screens, both over a blurred backdrop and never full screen (D-017)", async ({
	page,
}) => {
	for (const [width, height, side] of [
		[390, 844, "bottom"],
		[800, 900, "right"],
		[1440, 900, "right"],
	] as const) {
		await page.setViewportSize({ width, height })
		await page.goto(`${OVERVIEW}&records=1&effective_spending=true`)
		const records = sheet(page)
		await expect(
			records
				.getByRole("link", { name: "Open FairPrice Run", exact: true })
				.filter({ visible: true }),
		).toBeVisible()
		await settle(page)
		const rect = await box(records)
		const at = `${width}×${height}`
		// Whatever paints over the uncovered corner is the backdrop: the frame the sheet rests in.
		const backdrop = await page.evaluate(() => {
			const element = document.elementFromPoint(4, 4)
			if (!element) return null
			const { right, bottom } = element.getBoundingClientRect()
			return { right, bottom, filter: getComputedStyle(element).backdropFilter }
		})
		if (!backdrop) throw new Error(`${at}: nothing covers the page behind the sheet`)
		const right = backdrop.right
		expect(
			Math.abs(backdrop.bottom - height),
			`${at}: the backdrop covers the page`,
		).toBeLessThanOrEqual(1)
		if (side === "bottom") {
			expect(
				Math.abs(rect.y + rect.height - height),
				`${at}: rests on the bottom edge`,
			).toBeLessThanOrEqual(1)
			expect(rect.x, `${at}: spans from the left edge`).toBeLessThanOrEqual(1)
			expect(
				Math.abs(rect.x + rect.width - right),
				`${at}: to the right edge`,
			).toBeLessThanOrEqual(1)
			expect(rect.y, `${at}: leaves the top of the page showing`).toBeGreaterThan(
				height * 0.1,
			)
		} else {
			expect(
				Math.abs(rect.x + rect.width - right),
				`${at}: rests on the right edge`,
			).toBeLessThanOrEqual(1)
			expect(rect.y, `${at}: from the top`).toBeLessThanOrEqual(1)
			expect(
				Math.abs(rect.y + rect.height - height),
				`${at}: to the bottom`,
			).toBeLessThanOrEqual(1)
			expect(rect.x, `${at}: leaves the left of the page showing`).toBeGreaterThan(
				width * 0.2,
			)
		}
		expect(backdrop.filter, `${at}: the backdrop blurs the page`).toMatch(/blur\(\s*[1-9]/)
	}
})

test("Records sheet: rows show hover feedback, as every other clickable row does (D-002)", async ({
	browser,
}) => {
	// The side sheet's table rows, and the bottom sheet's stacked rows at phone width.
	for (const [width, height] of [
		[1440, 900],
		[390, 844],
	] as const) {
		const page = await mousePage(browser, width, height)
		try {
			await page.goto(`${OVERVIEW}&records=1&effective_spending=true`)
			const records = sheet(page)
			const link = records
				.getByRole("link", { name: "Open FairPrice Run", exact: true })
				.filter({ visible: true })
			await expect(link).toBeVisible()
			await settle(page)
			const linkBox = await box(link)
			// A point on the row, off its text: just left of the title, level with it.
			const point = { x: linkBox.x - 4, y: linkBox.y + linkBox.height / 2 }
			await page.mouse.move(2, 2)
			await settle(page)
			const rest = await paintedAt(page, point)
			await page.mouse.move(point.x, point.y)
			await expect
				.poll(
					async () => distance(await paintedAt(page, point), rest),
					`${width}px: the hovered row changes colour`,
				)
				.toBeGreaterThan(3)
			// Moving away restores it.
			await page.mouse.move(2, 2)
			await expect
				.poll(async () => distance(await paintedAt(page, point), rest))
				.toBeLessThanOrEqual(1)
		} finally {
			await page.context().close()
		}
	}
})

test("Records sheet: a Record saved from the sheet shows in it at once and survives a reload", async ({
	page,
}) => {
	await page.goto(`${OVERVIEW}&records=1&start_date=2026-10-05&end_date=2026-10-05`)
	const records = sheet(page)
	await records
		.getByRole("link", { name: "Open FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	await records
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await editor.getByLabel("Title", { exact: true }).fill("FairPrice Weekly Shop")
	await editor.getByLabel("Title", { exact: true }).press("Escape")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	// The Record's preview is back over the sheet with the new title; closing it shows the list.
	const preview = records.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("FairPrice Weekly Shop")
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	const renamed = records
		.getByRole("link", { name: "Open FairPrice Weekly Shop", exact: true })
		.filter({ visible: true })
	await expect(renamed).toBeVisible()
	await expect(
		records.getByRole("link", { name: "Open FairPrice Run", exact: true }),
	).toHaveCount(0)
	await page.reload()
	await expect(
		sheet(page)
			.getByRole("link", { name: "Open FairPrice Weekly Shop", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

// ---------------------------------------------------------------------------------------------
// Summary, pace and investment tiles

test("Dashboard summary tiles: income, spending and the investment tiles open the Records behind them, and there is no View records button (D-019)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const main = page.getByRole("main")
	for (const [label, filter, title, shows, hides] of [
		["Total income", "effective_income", "Income", "Monthly Salary", "FairPrice Run"],
		["Total spending", "effective_spending", "Records", "FairPrice Run", "Monthly Salary"],
		[
			"Contributions",
			"effective_contributions",
			"Contributions",
			"StashAway Deposit",
			"FairPrice Run",
		],
		["Withdrawals", "effective_withdrawals", "Withdrawals", null, "FairPrice Run"],
	] as const) {
		const tileLink = main.getByRole("link", { name: `View ${label} Records`, exact: true })
		await expect(tileLink, `the ${label} tile opens its Records`).toBeVisible()
		await tileLink.click()
		await expectSheetOverDashboard(page, { [filter]: "true" })
		const records = sheet(page)
		await expect(records).toHaveAccessibleName(title)
		if (shows)
			await expect(
				records
					.getByRole("link", { name: `Open ${shows}`, exact: true })
					.filter({ visible: true }),
			).toBeVisible()
		else await expect(records.getByText("No matching Records", { exact: true })).toBeVisible()
		await expect(records.getByRole("link", { name: `Open ${hides}`, exact: true })).toHaveCount(
			0,
		)
		await closeSheet(page)
	}
	// The tiles are the way in: no separate View records control anywhere on the Dashboard.
	await expect(page.getByRole("button", { name: /view records/i })).toHaveCount(0)
	await expect(page.getByRole("link", { name: /^view records$/i })).toHaveCount(0)
	await expect(main.getByText(/^view records$/i)).toHaveCount(0)
})

test("Dashboard summary tiles: income, spending and surplus each keep a sparkline (D-020)", async ({
	page,
}) => {
	// The sparklines show from the XL breakpoint up.
	await page.setViewportSize({ width: 1440, height: 900 })
	await page.goto(OVERVIEW)
	for (const label of ["Total income", "Total spending", "Total surplus"]) {
		const spark = page.getByRole("img", {
			name: new RegExp(`^${label}, days 1-15 of each of the last 3 months$`),
		})
		await expect(spark, label).toBeVisible()
		await settle(page)
		const rect = await box(spark)
		expect(rect.width, `${label}: a line's width`).toBeGreaterThan(40)
		// The line is painted, not an empty frame.
		expect((await inkPixels(page, rect)).length, `${label}: the line is drawn`).toBeGreaterThan(
			20,
		)
	}
})

test("Dashboard sparklines: each ends on a finite point that follows this month's value", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 })
	await page.goto(OVERVIEW)
	const spark = page.getByRole("img", { name: /^Total spending, days 1-15/ })
	await expect(spark).toBeVisible()
	await settle(page)
	/**
	 * Where the line's painted end is: the right-most painted pixels in the sparkline's box,
	 * as their centre relative to the box, with the box's size.
	 */
	const end = async () => {
		await spark.scrollIntoViewIfNeeded()
		const frame = await box(spark)
		const rows = await paintedRegion(page, frame)
		const background = commonestColour(rows)
		let right = -1
		const ys: number[] = []
		for (const [y, row] of rows.entries())
			for (const [x, pixel] of row.entries())
				if (colourDistance(pixel, background) > 40) {
					if (x > right) {
						right = x
						ys.length = 0
					}
					if (x >= right - 2) ys.push(y)
				}
		if (right < 0) return null
		return {
			x: right,
			y: ys.reduce((sum, y) => sum + y, 0) / ys.length,
			width: rows[0]?.length ?? 0,
			height: rows.length,
		}
	}
	const before = await end()
	if (!before) throw new Error("The sparkline has no end mark")
	for (const value of [before.x, before.y]) expect(Number.isFinite(value)).toBe(true)
	// The end mark sits on the line's right end, inside the frame.
	expect(before.x).toBeGreaterThan(before.width * 0.8)
	expect(before.y).toBeGreaterThanOrEqual(0)
	expect(before.y).toBeLessThanOrEqual(before.height)
	// Days 1–15 of the last three months: August 45.00 (August Top-up), September 1,400.00, and
	// October 286.63. October is below September, so its end is not the top of the line.
	expect(before.y, "October's 286.63 sits below September's 1,400.00").toBeGreaterThan(
		before.height * 0.3,
	)
	// A 2,000.00 October Record makes October the largest month, so the end rises to the top.
	await page.getByRole("link", { name: "View Total spending Records", exact: true }).click()
	const records = sheet(page)
	await records
		.getByRole("link", { name: "Open FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	await records
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	// The Record's own Amount comes first; its Allocation's follows.
	await editor.getByLabel("Amount", { exact: true }).first().fill("-2000")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(records.getByRole("dialog", { name: "Record", exact: true })).toHaveCount(0)
	await closeSheet(page)
	await expect(tile(page, "Total spending")).toBeAttached()
	await expect(page.getByRole("main").getByText("$2,202.43", { exact: true })).toBeVisible()
	await settle(page)
	await expect
		.poll(async () => (await end())?.y ?? Number.NaN, "the end mark rises to the top")
		.toBeLessThan(before.height * 0.25)
})

test("Spending forecast: the pace section keeps its tiles for the highest day, the usage pace, the projected month-end and the recommended pace (D-021)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const main = page.getByRole("main")
	// Highest day: Uniqlo Basics, 100.00 on 12 October. Gross pace: 286.63 / 15 days = 19.11 a
	// day, projected over 31 days to 592.37. The Total plan is 0.00 (Recurring's; Daily has
	// none), already 286.63 over, so the recommended pace is max((0 − 286.63) / 16, 0) = 0.00.
	const tiles = [
		["Highest-spend day", "$100.00", "12 October"],
		["Total usage pace", "$19.11 / day", "Projected $592.37"],
		["Projected month-end", "$592.37", "$19.11 daily pace"],
		["Recommended pace", "$0.00 / day", "$286.63 over after scheduled spending"],
	] as const
	for (const [label, value, detail] of tiles) {
		// The tile: the smallest element that runs from its label to its detail line. Its value
		// must be inside it, not elsewhere on the page.
		const tileBox = card(main, label, detail)
		await expect(tileBox, label).toBeVisible()
		await expect(tileBox.getByText(value, { exact: true }), `${label}: its value`).toBeVisible()
		await expect(
			tileBox.getByText(detail, { exact: true }),
			`${label}: its detail`,
		).toBeVisible()
		// Each tile holds only its own figures, not the next tile's.
		for (const [other] of tiles)
			if (other !== label)
				await expect(tileBox.getByText(other, { exact: true })).toHaveCount(0)
	}
	// The highest day's 100.00 also shows in another card (Shopping in Categories), so only a
	// lookup inside the tile tells the tile's own value apart.
	expect(await main.getByText("$100.00", { exact: true }).count()).toBeGreaterThan(1)
	// The four tiles sit together under the forecast chart.
	const chart = await box(
		main.getByRole("application", { name: "Cumulative spending by day", exact: true }),
	)
	for (const label of ["Highest-spend day", "Projected month-end", "Recommended pace"])
		expect(
			(await box(main.getByText(label, { exact: true }))).y,
			`${label}: under the chart`,
		).toBeGreaterThan(chart.y + chart.height)
})

test("Dashboard: there is no Spending by weekday chart (D-022)", async ({ page }) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	// Every staged section has mounted; none of them is about weekdays.
	await expect(
		page.getByRole("application", { name: "Spending by day", exact: true }),
	).toBeVisible()
	await expect(page.getByText(/weekday/i)).toHaveCount(0)
	await expect(page.getByRole("application", { name: /weekday/i })).toHaveCount(0)
	await expect(page.getByRole("heading", { name: /weekday/i })).toHaveCount(0)
})

// ---------------------------------------------------------------------------------------------
// Scope and Monthly Budget pickers

/** The option names of an open select, in order. */
async function optionNames(page: Page) {
	await expect(page.getByRole("option").first()).toBeVisible()
	return (await page.getByRole("option").allInnerTexts()).map(text => text.trim())
}

test("Monthly Budget pickers: the combined scope is called All budgets and leads the Dashboard scope picker and the Records filter, and Unbudgeted ends the filter (D-024)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await page.getByRole("combobox", { name: "Spending scope", exact: true }).click()
	expect(await optionNames(page), "the Dashboard scope").toEqual([
		"All budgets",
		"Daily",
		"Recurring",
	])
	// One flat list: no separator and no other name for the combined scope.
	await expect(page.getByRole("listbox").getByRole("separator")).toHaveCount(0)
	await expect(page.getByRole("option", { name: "All spending", exact: true })).toHaveCount(0)
	await page.keyboard.press("Escape")
	await expect(page.getByRole("combobox", { name: "Spending scope", exact: true })).toHaveText(
		"All budgets",
	)

	// A few budgets are pills, and none chosen is All budgets.
	await page.goto("/records")
	const pills = (await openFilters(page))
		.getByRole("group", { name: "Monthly Budget", exact: true })
		.first()
		.getByRole("radio")
	await expect(pills).toHaveText(["Daily", "Recurring", "Unbudgeted"])
	for (const pill of await pills.all()) await expect(pill).not.toBeChecked()

	// More than six are a list that All budgets leads and Unbudgeted ends.
	await seed(page, fixture("dense"))
	await page.goto("/records")
	await (await openFilters(page))
		.getByRole("combobox", { name: "Monthly Budget", exact: true })
		.click()
	expect(await optionNames(page), "the Records Monthly Budget filter").toEqual([
		"All budgets",
		"Daily",
		"Recurring",
		"Irregular",
		"Travel",
		"Dense Extra 1",
		"Dense Extra 2",
		"Dense Extra 3",
		"Unbudgeted",
	])
})

test("Dashboard scope: the picker sits beside the month navigation and scopes the month's cards", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const scope = page.getByRole("combobox", { name: "Spending scope", exact: true })
	const previous = page.getByRole("button", { name: "Previous month", exact: true })
	const [picker, navigation] = [await box(scope), await box(previous)]
	const width = page.viewportSize()?.width ?? 0
	if (width >= 640) {
		// One row: the picker ends just left of the month navigation.
		expect(
			Math.abs(picker.y + picker.height / 2 - (navigation.y + navigation.height / 2)),
		).toBeLessThanOrEqual(2)
		expect(navigation.x - (picker.x + picker.width)).toBeGreaterThanOrEqual(0)
		expect(navigation.x - (picker.x + picker.width)).toBeLessThan(24)
	} else {
		// Phones stack them: the picker directly under the navigation.
		expect(picker.y - (navigation.y + navigation.height)).toBeGreaterThanOrEqual(0)
		expect(picker.y - (navigation.y + navigation.height)).toBeLessThan(24)
	}
	const mix = page.getByRole("group", { name: "Categories in Oct 2026", exact: true })
	await expect(mix).toContainText("$306.63")
	await scope.click()
	await page.getByRole("option", { name: "Daily", exact: true }).click()
	await expect(page).toHaveURL(new RegExp(`scope=${IDS.monthlyBudgets.daily}`))
	// Daily holds Groceries and Dining Out: 117.53 + 74.50.
	await expect(mix).toContainText("$192.03")
	await expect(mix.getByRole("link", { name: /^Shopping/ })).toHaveCount(0)
	// The scope survives a month change.
	await previous.click()
	await expect(page).toHaveURL(/month=September/)
	await expect(page).toHaveURL(new RegExp(`scope=${IDS.monthlyBudgets.daily}`))
	await expect(scope).toHaveText("Daily")
})

test("Dashboard review links: the links sit under the month subtitle and open what they count", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const subtitle = await box(
		page.getByText("Through 15 Oct · SGD · Based on Record dates", { exact: true }),
	)
	const links = [
		"4 Incomplete Records",
		"1 Pending Statement",
		"6 Unallocated Statements",
		"4 Unbudgeted spending Records",
	]
	for (const name of links) {
		const link = await box(page.getByRole("link", { name, exact: true }))
		expect(link.y, `${name}: under the subtitle`).toBeGreaterThan(
			subtitle.y + subtitle.height - 1,
		)
		expect(link.y - (subtitle.y + subtitle.height), `${name}: close under it`).toBeLessThan(80)
	}
	await page.getByRole("link", { name: "4 Incomplete Records", exact: true }).click()
	await expectSheetOverDashboard(page, { is_allocated: "false" })
	await expect(sheet(page)).toHaveAccessibleName("Incomplete")
	// Incomplete Records in October: Kopi Run, Hawker Dinner (partly allocated), Pasar Malam and
	// Uniqlo Basics have no complete Allocation.
	await expect(sheet(page)).toContainText("4 Records")
	await sheet(page).getByRole("link", { name: "Open in Records" }).click()
	await expect(page.getByText("Showing 4 of 4 Records.", { exact: true })).toBeVisible()
	await expect(activeFilters(page).filter({ hasText: "Status: Incomplete" })).toBeVisible()
	await page.goto(OVERVIEW)
	await page.getByRole("link", { name: "4 Unbudgeted spending Records", exact: true }).click()
	await expectSheetOverDashboard(page, { show_unbudgeted: "true", effective_spending: "true" })
	await expect(sheet(page)).toHaveAccessibleName("Unbudgeted")
})

test("Dashboard review links: one incomplete Record reads 1 Incomplete Record and opens the Incomplete Records sheet", async ({
	page,
}) => {
	// One October Record with no Allocation, so its Statement amounts cannot tally: incomplete.
	await seed(
		page,
		fixture("empty", {
			categories: [
				{
					id: "groceries",
					name: "Groceries",
					icon: "apple",
					color: "#EF6C00",
					parent_category_id: null,
					analytics_treatment: "spending",
					default_monthly_budget_id: null,
				},
			],
			records: [
				{
					id: "kopi",
					title: "Kopi Run",
					people: [],
					location_id: null,
					to_location_id: null,
					description: "",
					datetime: "2026-10-03 08:00",
					amount: -4.2,
					category_id: "groceries",
					treatment_choice: { kind: "category" },
					monthly_budget_choice: { kind: "category" },
					revision: 1,
				},
			],
		}),
	)
	await page.goto(OVERVIEW)
	const link = page.getByRole("link", { name: "1 Incomplete Record", exact: true })
	await expect(link).toBeVisible()
	await link.click()
	await expectSheetOverDashboard(page, { is_allocated: "false" })
	await expect(sheet(page)).toHaveAccessibleName("Incomplete")
	await expect(sheet(page)).toContainText("Kopi Run")
})

// ---------------------------------------------------------------------------------------------
// Demo offer

test.describe("empty Dashboard", () => {
	test.use({ scenario: "empty" })

	test("empty Dashboard: offers demo data, and loading it fills the Dashboard and removes the offer (D-026)", async ({
		page,
	}) => {
		await page.goto(OVERVIEW)
		await expect(page.getByText("New to Finpoint?", { exact: true })).toBeVisible()
		await expect(
			page.getByRole("link", { name: "Import Statements", exact: true }),
		).toHaveAttribute("href", "/importer")
		await page.getByRole("button", { name: "Try demo data", exact: true }).click()
		await expect(page.getByText("Demo workspace loaded.", { exact: true })).toBeVisible()
		await expect(page.getByText("New to Finpoint?", { exact: true })).toHaveCount(0)
		await page.reload()
		await dashboardReady(page)
		await expect(page.getByText("New to Finpoint?", { exact: true })).toHaveCount(0)
	})

	test("empty Dashboard: no history gives zero metrics and says why each chart is empty", async ({
		page,
	}) => {
		await page.goto(OVERVIEW)
		await dashboardReady(page)
		const main = page.getByRole("main")
		for (const label of ["Total income", "Total spending", "Total balance"])
			await expect(main.getByText(label, { exact: true }), label).toBeVisible()
		await expect(main.getByText("$0.00", { exact: true }).first()).toBeVisible()
		await expect(
			main.getByText("No positive net income", { exact: true }).first(),
		).toBeVisible()
		await expect(
			main.getByText("No spending in the available months.", { exact: true }),
		).toBeVisible()
		await expect(
			main.getByText("Not enough history to compare Categories yet.", { exact: true }),
		).toBeVisible()
		await expect(main.getByText("0 spending days · $0.00", { exact: true })).toBeVisible()
		await expect(main).not.toContainText(/NaN|Infinity/)
	})
})

// ---------------------------------------------------------------------------------------------
// Monthly Budgets card

test("Monthly Budgets card: at 1440×900 the donut grows to fill its card until the budget list reaches the bottom (D-028)", async ({
	page,
}) => {
	// An October plan of 200.00 for Daily, which has spent 192.03 of it: the ring is painted
	// almost all the way round, so its painted box is the ring's diameter.
	const stores = fixture("populated").stores
	await seed(
		page,
		fixture("populated", {
			monthly_budget_amounts: (stores.monthly_budget_amounts ?? []).map(row =>
				row.month === "2026-10-01" && row.monthly_budget_id === IDS.monthlyBudgets.daily
					? { ...row, amount: 200 }
					: row,
			),
		}),
	)
	await page.setViewportSize({ width: 1440, height: 900 })
	await page.goto(OVERVIEW)
	const budgets = card(page, "Monthly Budgets", "Budgeted")
	await expect(page.getByRole("group", { name: /^Monthly Budget usage/ })).toBeVisible()
	await budgets.scrollIntoViewIfNeeded()
	await page.mouse.move(2, 2)
	await settle(page)
	const cardBox = await box(budgets)
	const description = await box(budgets.getByText(/^Segment size = planned share/))
	const newButton = await box(
		budgets.getByRole("button", { name: "Create Monthly Budget", exact: true }),
	)
	const firstRow = await box(budgets.getByRole("button", { name: "Daily", exact: true }))
	// The last line of the last budget row, Recurring's "$0.00 left".
	const lastLine = await box(budgets.getByText("$0.00 left", { exact: true }))
	const footer = await box(budgets.getByText(/^Budgeted/))
	// The budget list sits on the footer: under its last line only the line's leading, the row's
	// padding and border and the 16px gap before the footer remain (about 34px), never spare height.
	expect(
		footer.y - (lastLine.y + lastLine.height),
		"the list reaches the bottom",
	).toBeLessThanOrEqual(40)

	// The room the donut has: the card's content width (16px padding a side), and the height
	// between the header and the budget list.
	const room = {
		left: cardBox.x + 16,
		right: cardBox.x + cardBox.width - 16,
		top: Math.max(description.y + description.height, newButton.y + newButton.height),
		bottom: firstRow.y - 8,
	}
	const ring = await inkBounds(page, {
		x: room.left,
		y: room.top,
		width: room.right - room.left,
		height: room.bottom - room.top,
	})
	if (!ring) throw new Error("No donut is painted")
	const width = room.right - room.left
	const height = room.bottom - room.top
	// The ring grows until it meets the side that limits it. Its outer edge sits at 86% of the
	// donut's square (the rest is room for the thin overspend mark), so on that side it spans at
	// least 84% and leaves at most 8% at each end.
	const widthLimited = width <= height
	const limit = widthLimited ? width : height
	const diameter = widthLimited ? ring.width : ring.height
	expect(diameter / limit, "the ring grows to the side that limits it").toBeGreaterThanOrEqual(
		0.84,
	)
	expect(Math.abs(ring.width - ring.height), "the ring is round").toBeLessThanOrEqual(3)
	const ends = widthLimited
		? [ring.x - room.left, room.right - (ring.x + ring.width)]
		: [ring.y - room.top, room.bottom - (ring.y + ring.height)]
	for (const end of ends) {
		expect(end, "the ring stays inside its room").toBeGreaterThanOrEqual(0)
		expect(end / limit, "the ring reaches both ends of its limiting side").toBeLessThanOrEqual(
			0.08,
		)
	}
	// Both ends of the height it fills: inside the room, and with the spare height shared
	// evenly above and below, so the ring is not left at the top with a gap under it.
	const above = ring.y - room.top
	const below = room.bottom - (ring.y + ring.height)
	expect(above, "the ring starts below the header").toBeGreaterThanOrEqual(0)
	expect(below, "the ring ends above the list").toBeGreaterThanOrEqual(0)
	expect(
		Math.abs(above - below),
		"the ring is centred in the height it fills",
	).toBeLessThanOrEqual(4)
})

test("Monthly Budgets card: rows show their colour dot and a hover colour; hovering never selects, only a click does (D-023)", async ({
	browser,
}) => {
	for (const [width, height] of [
		[1440, 900],
		[390, 844],
	] as const) {
		const page = await mousePage(browser, width, height, "light")
		try {
			await expectBudgetRows(page, `${width}px`)
		} finally {
			await page.context().close()
		}
	}
})

async function expectBudgetRows(page: Page, at: string) {
	await page.goto(OVERVIEW)
	const centre = page.getByText("Monthly plan", { exact: true })
	await expect(centre).toBeVisible()
	await page.getByRole("button", { name: "Edit Recurring", exact: true }).scrollIntoViewIfNeeded()
	await settle(page)
	// The dots are the budgets' colours at the light theme's tone: Daily #38bdf8 shows as
	// #008dbf, Recurring #a78bfa as #8d72de.
	for (const [name, rgb] of [
		["Daily", [0, 141, 191]],
		["Recurring", [141, 114, 222]],
	] as const) {
		const row = page.getByRole("button", { name, exact: true })
		const rowBox = await box(row)
		const text = await box(row.getByText(name, { exact: true }))
		// The dot is the ink left of the name.
		const ink = await inkPixels(page, {
			x: rowBox.x,
			y: rowBox.y,
			width: text.x - rowBox.x,
			height: rowBox.height,
		})
		expect(ink.length, `${at}, ${name}: a dot is painted`).toBeGreaterThan(8)
		const closest = Math.min(...ink.map(pixel => distance(pixel, rgb)))
		expect(closest, `${at}, ${name}: the dot is the budget's colour`).toBeLessThanOrEqual(12)
	}
	const daily = page.getByRole("button", { name: "Daily", exact: true })
	const dailyBox = await box(daily)
	const editBox = await box(page.getByRole("button", { name: "Edit Daily", exact: true }))
	// A point on the row's surface, between the name and its Edit button.
	const point = { x: editBox.x - 12, y: dailyBox.y + dailyBox.height / 2 }
	await page.mouse.move(2, 2)
	await settle(page)
	const rest = await paintedAt(page, point)
	await page.mouse.move(dailyBox.x + dailyBox.width / 2, point.y)
	await expect
		.poll(
			async () => distance(await paintedAt(page, point), rest),
			`${at}: the hovered row changes colour`,
		)
		.toBeGreaterThan(3)
	// Hovering leaves the selection, the address and the donut's centre as they were.
	await page.waitForTimeout(300)
	await expect(daily).toHaveAttribute("aria-pressed", "false")
	expect(new URL(page.url()).searchParams.get("scope")).toBeNull()
	await expect(centre).toBeVisible()
	await expect(page.getByRole("combobox", { name: "Spending scope", exact: true })).toHaveText(
		"All budgets",
	)
	// A click selects.
	await daily.click()
	await expect(daily).toHaveAttribute("aria-pressed", "true")
	await expect(page).toHaveURL(new RegExp(`scope=${IDS.monthlyBudgets.daily}`))
	await expect(page.getByRole("combobox", { name: "Spending scope", exact: true })).toHaveText(
		"Daily",
	)
}

test("Monthly Budgets card: a second click clears the selection, and editing the selected budget keeps it selected", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const daily = page.getByRole("button", { name: "Daily", exact: true })
	await daily.click()
	await expect(daily).toHaveAttribute("aria-pressed", "true")
	await expect(page).toHaveURL(new RegExp(`scope=${IDS.monthlyBudgets.daily}`))
	// Editing Daily keeps it selected.
	await page.getByRole("button", { name: "Edit Daily", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Daily", exact: true })
	await editor.getByLabel("Name", { exact: true }).fill("Everyday")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	const everyday = page.getByRole("button", { name: "Everyday", exact: true })
	await expect(everyday).toHaveAttribute("aria-pressed", "true")
	await expect(page.getByRole("combobox", { name: "Spending scope", exact: true })).toHaveText(
		"Everyday",
	)
	// A second click clears it.
	await everyday.click()
	await expect(everyday).toHaveAttribute("aria-pressed", "false")
	await expect(page.getByRole("combobox", { name: "Spending scope", exact: true })).toHaveText(
		"All budgets",
	)
	// The shown scope moves the moment it is requested; the URL commits a navigation later.
	await expect(page).toHaveURL(url => new URL(url).searchParams.get("scope") === null)
})

// ---------------------------------------------------------------------------------------------
// Spending forecast

test("Spending forecast: under All budgets the combined line is named Total, first in the legend and in the reading (D-034)", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "light" })
	await page.goto(OVERVIEW)
	const forecast = card(page, "Spending forecast", "Highest-spend day")
	await forecast.getByText("Highest-spend day", { exact: true }).scrollIntoViewIfNeeded()
	await settle(page)
	const names = ["Total", "Daily", "Recurring", "Unbudgeted"]
	const entries = await Promise.all(
		names.map(name => box(forecast.getByText(name, { exact: true }))),
	)
	// Total leads the legend: on the first line, left of every other entry.
	for (const [index, entry] of entries.entries())
		if (index > 0)
			expect(
				entry.y > (entries[0]?.y ?? 0) + 2 || entry.x > (entries[0]?.x ?? 0),
				`${names[index]} follows Total`,
			).toBe(true)
	// Total's dot is the foreground colour, zinc-950 (9, 9, 11) in the light theme.
	const total = entries[0]
	if (!total) throw new Error("No Total entry")
	// The entry is a pill: its dot is the ink at its start, before the name.
	const dot = await inkPixels(page, { x: total.x, y: total.y, width: 20, height: total.height })
	expect(dot.length, "Total has a dot").toBeGreaterThan(4)
	expect(
		Math.min(...dot.map(pixel => distance(pixel, [9, 9, 11]))),
		"Total's dot is the foreground colour",
	).toBeLessThanOrEqual(16)
	// The legend is a key, not a set of buttons.
	for (const name of names)
		await expect(forecast.getByRole("button", { name, exact: true })).toHaveCount(0)
	// The plan's reference line takes the same name.
	await expect(forecast.getByText("Total budget", { exact: true })).toBeVisible()
	// The reading for 5 October names the combined line Total: Daily 84.20 that day, and
	// Unbudgeted −17.90 so far (Shopping's 20.00 refund less MRT Fare's 2.10) make 66.30.
	const chart = page.getByRole("application", { name: "Cumulative spending by day", exact: true })
	await sweep(chart, "Home", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight")
	const reading = readout(page, "October 5")
	await expect(reading.getByText("Total", { exact: true })).toHaveCount(1)
	await expect(reading).toContainText("$66.30")
})

test("Spending forecast: the forecast rises by scheduled future payments, and the legend names them Scheduled (D-033)", async ({
	page,
}) => {
	const chart = page.getByRole("application", { name: "Cumulative spending by day", exact: true })
	const forecast = card(page, "Spending forecast", "Highest-spend day")
	const legend = forecast.getByText(/^Scheduled( Records?)?$/)
	/** The Total the forecast reads on 19, 20 and 31 October, in cents. */
	const totals = async () => {
		const read = async (day: number) => {
			const reading = readout(page, `October ${day}`)
			await expect(reading).toContainText(/Total\s*-?\$[\d,]+\.\d\d/)
			const match = (await reading.innerText()).match(/Total\s*(-?)\$([\d,]+\.\d\d)/)
			if (!match) throw new Error(`No Total on October ${day}`)
			return (match[1] ? -1 : 1) * Math.round(Number(match[2]?.replaceAll(",", "")) * 100)
		}
		await sweep(chart, "Home", ...Array.from({ length: 18 }, () => "ArrowRight"))
		const nineteenth = await read(19)
		await sweep(chart, "ArrowRight")
		const twentieth = await read(20)
		await sweep(chart, "End")
		return { nineteenth, twentieth, last: await read(31) }
	}

	// With nothing scheduled, the forecast runs on at the month's pace, and there is no
	// Scheduled entry.
	await page.goto(OVERVIEW)
	const before = await totals()
	await expect(legend).toHaveCount(0)

	// The same month with one Groceries (Daily) payment of 48.00 scheduled for 20 October.
	await seed(
		page,
		populatedWith({
			records: [
				{
					id: "t17-r-scheduled",
					title: "Insurance Premium",
					people: [],
					location_id: null,
					to_location_id: null,
					description: null,
					datetime: "2026-10-20 09:00",
					amount: -48,
					category_id: IDS.categories.groceries,
					treatment_choice: { kind: "category" },
					monthly_budget_choice: { kind: "category" },
					revision: 1,
				},
			],
		}),
	)
	await page.goto(OVERVIEW)
	// What has happened so far is unchanged: Total spending is still 286.63.
	await expect(tile(page, "Total spending")).toBeVisible()
	await expect(page.getByRole("main").getByText("$286.63", { exact: true }).first()).toBeVisible()
	const after = await totals()
	// The forecast is the same until the payment's day, then 48.00 higher on that day and at
	// month-end, each to within a cent.
	expect(
		Math.abs(after.nineteenth - before.nineteenth),
		"no change before the payment",
	).toBeLessThanOrEqual(1)
	expect(
		Math.abs(after.twentieth - before.twentieth - 4800),
		"48.00 more on its day",
	).toBeLessThanOrEqual(1)
	expect(
		Math.abs(after.last - before.last - 4800),
		"48.00 more at month-end",
	).toBeLessThanOrEqual(1)
	// The payment's day names it, and the legend has a Scheduled entry.
	await sweep(chart, "Home", ...Array.from({ length: 19 }, () => "ArrowRight"))
	await expect(readout(page, "October 20")).toContainText(/Scheduled that day\s*\$48\.00/)
	await expect(legend).toBeVisible()
})

test("Spending forecast: scope options are All budgets, Daily and Recurring, and a scope names its own budget line", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await page.getByRole("combobox", { name: "Spending scope", exact: true }).click()
	await page.getByRole("option", { name: "Recurring", exact: true }).click()
	const forecast = card(page, "Spending forecast", "Highest-spend day")
	await expect(forecast.getByText("Recurring budget", { exact: true })).toBeVisible()
	await expect(forecast.getByText("Total", { exact: true })).toHaveCount(0)
})

// ---------------------------------------------------------------------------------------------
// Spending calendar

test("Spending calendar: clicking a day opens its Records at once, and the day is not left highlighted (D-035)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const day = page.getByRole("button", { name: /^5 October:/ })
	await day.scrollIntoViewIfNeeded()
	await page.mouse.move(2, 2)
	await settle(page)
	const dayBox = await box(day)
	const around = {
		x: dayBox.x - 6,
		y: dayBox.y - 6,
		width: dayBox.width + 12,
		height: dayBox.height + 12,
	}
	const before = await paintedRegion(page, around)
	// One click opens the day's Records: no selection step and no View Records button between.
	await day.click()
	await expectSheetOverDashboard(page, { start_date: "2026-10-05", end_date: "2026-10-05" })
	await expect(sheet(page)).toContainText("Monday, 5 October 2026")
	await expect(
		sheet(page)
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
	await closeSheet(page)
	await expect(page.getByRole("button", { name: /view records/i })).toHaveCount(0)
	await expect(page.getByRole("link", { name: /^view records$/i })).toHaveCount(0)
	// Afterwards no day is marked, and the clicked day paints as it did before the click.
	const main = page.getByRole("main")
	await expect(main.locator('[aria-pressed="true"]').filter({ hasText: /^5/ })).toHaveCount(0)
	await expect(main.locator('[aria-selected="true"]').filter({ hasText: /^5/ })).toHaveCount(0)
	await expect(main.locator('[aria-current="true"]').filter({ hasText: /^5/ })).toHaveCount(0)
	await page.mouse.move(2, 2)
	await settle(page)
	await expect
		.poll(async () => {
			const after = await paintedRegion(page, around)
			let changed = 0
			for (const [y, row] of after.entries())
				for (const [x, pixel] of row.entries())
					if (distance(pixel, before[y]?.[x] ?? [0, 0, 0]) > 24) changed++
			return changed
		}, "the day paints as before")
		.toBeLessThanOrEqual(4)
})

test("Spending calendar: each month shows exactly its own dates, later days are disabled, and a day drills into its Records", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const days = page.getByRole("main").getByRole("button", { name: /^\d{1,2} October: / })
	await expect(days).toHaveCount(31)
	await expect(
		page.getByRole("button", { name: "5 October: $84.20 spent across 2 Records", exact: true }),
	).toBeVisible()
	// The 4th has only Shopping's refund: nothing spent.
	await expect(page.getByRole("button", { name: /^4 October: \$0\.00 spent/ })).toBeVisible()
	await expect(
		page.getByRole("button", { name: "15 October: $0.00 spent", exact: true }),
	).toBeEnabled()
	for (const day of [16, 31])
		await expect(
			page.getByRole("button", { name: `${day} October: upcoming`, exact: true }),
		).toBeDisabled()
	for (const [month, year, length, number] of [
		["February", 2024, 29, "02"],
		["February", 2025, 28, "02"],
		["April", 2026, 30, "04"],
	] as const) {
		await page.goto(`/?month=${month}&year=${year}`)
		await dashboardReady(page)
		const calendar = page
			.getByRole("main")
			.getByRole("button", { name: new RegExp(`^\\d{1,2} ${month}: `) })
		await expect(calendar, `${month} ${year}`).toHaveCount(length)
		await page
			.getByRole("button", { name: `${length} ${month}: $0.00 spent`, exact: true })
			.click()
		const date = `${year}-${number}-${length}`
		await expectSheetOverDashboard(
			page,
			{ start_date: date, end_date: date },
			`${month} ${year}`,
		)
		await expect(sheet(page).getByText("No matching Records", { exact: true })).toBeVisible()
	}
})

test("Spending calendar: its footer total equals Total spending, refunds included", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	// Seven days with net spending; the refund on the 4th is netted into the total.
	await expect(page.getByText("7 spending days · $286.63", { exact: true })).toBeVisible()
	await expect(page.getByRole("main").getByText("$286.63", { exact: true }).first()).toBeVisible()
})

// ---------------------------------------------------------------------------------------------
// Category trend

test("Category trend: hovering a month never changes the selected month; only a click does (D-037)", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const chart = page.getByRole("application", { name: "Category trend", exact: true })
	await chart.scrollIntoViewIfNeeded()
	const list = page.getByRole("group", { name: /^Categories in / })
	await expect(list).toHaveAccessibleName("Categories in Oct 2026")
	const september = await box(chart.getByText("Sep 2026", { exact: true }))
	const chartBox = await box(chart)
	const over = { x: september.x + september.width / 2, y: chartBox.y + chartBox.height * 0.4 }
	// Hovering September reads it but leaves October selected.
	await page.mouse.move(over.x, over.y)
	await expect(readout(page, "Sep 2026")).toBeAttached()
	await page.waitForTimeout(300)
	await expect(list).toHaveAccessibleName("Categories in Oct 2026")
	// A click selects September; hovering elsewhere then keeps it.
	await page.mouse.click(over.x, over.y)
	await expect(list).toHaveAccessibleName("Categories in Sep 2026")
	const october = await box(chart.getByText("Oct 2026", { exact: true }))
	await page.mouse.move(october.x + october.width / 2, over.y)
	await expect(readout(page, /Oct 2026/)).toBeAttached()
	await page.waitForTimeout(300)
	await expect(list).toHaveAccessibleName("Categories in Sep 2026")
})

test("Category trend: one shared list follows the selected month, ignores a mere reading, and keeps its links on that month", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const chart = page.getByRole("application", { name: "Category trend", exact: true })
	const list = page.getByRole("group", { name: /^Categories in / })
	await expect(list).toHaveAccessibleName("Categories in Oct 2026")
	// One list: the month's categories are not repeated inside the trend chart.
	await expect(page.getByRole("group", { name: /^Categories in / })).toHaveCount(1)
	await expect(list).toContainText("$20.00 refunded")
	// Reading the first month by keyboard leaves the list on October.
	await sweep(chart, "Home")
	await expect(readout(page, "Jun 2026")).toBeAttached()
	await expect(list).toHaveAccessibleName("Categories in Oct 2026")
	// Enter selects the month being read: September holds Monthly Rent's 1,400.00.
	await chart.press("ArrowRight")
	await chart.press("ArrowRight")
	await chart.press("ArrowRight")
	await expect(readout(page, "Sep 2026")).toBeAttached()
	await chart.press("Enter")
	await expect(list).toHaveAccessibleName("Categories in Sep 2026")
	await expect(list).toContainText("$1,400.00")
	const housing = list.getByRole("link", { name: /^Housing/ })
	await expect(housing).toHaveAttribute("href", /start_date=2026-09-01&end_date=2026-09-30/)
	// Its links open that month's Records.
	await housing.click()
	await expectSheetOverDashboard(page, {
		category_ids: IDS.categories.rent,
		start_date: "2026-09-01",
		end_date: "2026-09-30",
	})
	await expect(
		sheet(page)
			.getByRole("link", { name: "Open Monthly Rent", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
	await closeSheet(page)
	// End and Enter come back to October.
	await sweep(chart, "End", "Enter")
	await expect(list).toHaveAccessibleName("Categories in Oct 2026")
})

test("Category trend: list rows highlight with a background on hover, never an underline, for any month", async ({
	browser,
}) => {
	const page = await mousePage(browser, 1440, 900)
	try {
		await page.goto(OVERVIEW)
		const list = page.getByRole("group", { name: /^Categories in / })
		const chart = page.getByRole("application", { name: "Category trend", exact: true })
		for (const [month, name] of [
			["Oct 2026", "Groceries"],
			["Sep 2026", "Housing"],
		] as const) {
			if (month === "Sep 2026") {
				await sweep(chart, "End", "ArrowLeft", "Enter")
				await expect(list).toHaveAccessibleName(`Categories in ${month}`)
			}
			const row = list.getByRole("link", { name: new RegExp(`^${name}`) })
			await row.scrollIntoViewIfNeeded()
			const rowBox = await box(row)
			const label = row.getByText(name, { exact: true })
			// A point on the row's surface, right of its name.
			const point = { x: rowBox.x + rowBox.width * 0.6, y: rowBox.y + 4 }
			await page.mouse.move(2, 2)
			await settle(page)
			const rest = await paintedAt(page, point)
			await page.mouse.move(point.x, point.y)
			await expect
				.poll(
					async () => distance(await paintedAt(page, point), rest),
					`${month}: the row's background changes`,
				)
				.toBeGreaterThan(3)
			await expect
				.poll(
					() => label.evaluate(element => getComputedStyle(element).textDecorationLine),
					`${month}: no underline`,
				)
				.toBe("none")
			await expect
				.poll(() => row.evaluate(element => getComputedStyle(element).textDecorationLine))
				.toBe("none")
		}
	} finally {
		await page.context().close()
	}
})

test("Category trend: reading a month keeps every bar painted, and the forecast fills its card at XL widths", async ({
	page,
}) => {
	for (const width of [1440, 1920, 2560]) {
		await page.setViewportSize({ width, height: 1080 })
		await page.goto(OVERVIEW)
		const forecast = card(page, "Spending forecast", "Recommended pace")
		await expect(forecast).toBeVisible()
		await settle(page)
		// The pace tiles, the card's last content, end at the card's bottom padding: the chart
		// above them takes the card's spare height.
		const cardBox = await box(forecast)
		// The Recommended pace tile's last line: Daily has no plan, so 286.63 is over.
		const last = await box(
			forecast.getByText("$286.63 over after scheduled spending", { exact: true }),
		)
		expect(
			cardBox.y + cardBox.height - (last.y + last.height),
			`${width}px: the forecast fills its card`,
		).toBeLessThan(48)
		expect(cardBox.y + cardBox.height - (last.y + last.height)).toBeGreaterThan(0)
	}
	const chart = page.getByRole("application", { name: "Category trend", exact: true })
	await chart.scrollIntoViewIfNeeded()
	await settle(page)
	const area = await box(chart)
	// The September bar: the column above its month label.
	const label = await box(chart.getByText("Sep 2026", { exact: true }))
	const column = { x: label.x, y: area.y, width: label.width, height: label.y - area.y - 4 }
	const before = (await inkPixels(page, column)).length
	expect(before, "September has a bar").toBeGreaterThan(50)
	// Reading October dims September but keeps it painted.
	await sweep(chart, "End")
	await expect(readout(page, /^Oct 2026\s*Total/)).toBeAttached()
	await settle(page)
	const reading = await readingBox(readout(page, /^Oct 2026\s*Total/))
	const overlap = reading.x < column.x + column.width && reading.x + reading.width > column.x
	if (!overlap)
		expect(
			(await inkPixels(page, column)).length,
			"September's bar stays painted",
		).toBeGreaterThan(before * 0.5)
	await expect(page.getByText(/weekday/i)).toHaveCount(0)
})

test.describe("dense Dashboard", () => {
	test.use({ scenario: "dense" })

	test("dense Dashboard: every card shows finite values and fits the screen, and a long Category name truncates beside a whole amount", async ({
		page,
	}) => {
		const name = `Dense ${"早餐 café ☕ ".repeat(12).trim()}`
		const dense = fixture("dense")
		const categories = (dense.stores.categories ?? []).map(category =>
			category.id === "t1-d-cat-01" ? { ...category, name } : category,
		)
		await seed(page, fixture("dense", { categories }))
		await page.goto(OVERVIEW)
		await dashboardReady(page)
		const main = page.getByRole("main")
		await expect(main).not.toContainText(/NaN|Infinity/)
		// Nothing spills sideways: the page never scrolls horizontally, and every chart fits.
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
		).toBeLessThanOrEqual(0)
		const width = await page.evaluate(() => document.documentElement.clientWidth)
		for (const chart of await main.getByRole("application").all()) {
			const rect = await box(chart)
			expect(rect.x).toBeGreaterThanOrEqual(0)
			expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1)
		}
		// Dense has unplanned and zero-planned budgets: never a NaN or Infinity percentage.
		await expect(main.getByText(/used · no plan$/).first()).toBeVisible()
		const row = page
			.getByRole("group", { name: /^Categories in / })
			.getByRole("link", { name: /^Dense 早餐/ })
		await row.scrollIntoViewIfNeeded()
		await expect(row).toBeVisible()
		const fit = await row.evaluate((link, name) => {
			const walker = document.createTreeWalker(link, NodeFilter.SHOW_ELEMENT)
			let label: Element | null = null
			for (let node = walker.nextNode(); node; node = walker.nextNode())
				if ((node as Element).textContent === name) label = node as Element
			if (!label) return null
			const style = getComputedStyle(label)
			return {
				ellipsis: style.textOverflow === "ellipsis",
				cut: label.scrollWidth > label.clientWidth,
				rowFits: link.scrollWidth - link.clientWidth <= 1,
			}
		}, name)
		expect(fit, "the name is cut with an ellipsis inside a row that fits").toMatchObject({
			ellipsis: true,
			cut: true,
			rowFits: true,
		})
		// The amount beside it shows whole: a dollar figure, inside the row.
		const amount = row.getByText(/^\$[\d,]+\.\d\d$/).first()
		const [rowBox, amountBox] = [await box(row), await box(amount)]
		expect(amountBox.x + amountBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1)
		expect(await amount.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(
			true,
		)
	})
})

// ---------------------------------------------------------------------------------------------
// Overview figures

test("Dashboard overview: summary, Monthly Budgets, Category mix and Biggest changes reconcile, and a month change updates them", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const main = page.getByRole("main")
	const value = (label: string) => main.getByText(label, { exact: true }).first()
	for (const figure of ["$5,203.50", "$286.63", "$4,916.87", "94.5%"])
		await expect(value(figure), figure).toBeVisible()
	// A tile's label shares its line with its change chip, so match the label's start.
	for (const label of [
		/^Total income/,
		/^Total spending/,
		/^Total surplus(?! rate)/,
		/^Total surplus rate/,
	])
		await expect(main.getByText(label).first(), label.source).toBeVisible()
	// Monthly Budgets: Daily 192.03 used with no plan; Recurring 0.00 of 0.00; Unbudgeted 94.60.
	await expect(main.getByText("$192.03 used · no plan", { exact: true })).toBeVisible()
	await expect(main.getByText("$0.00 of $0.00", { exact: true })).toBeVisible()
	await expect(card(page, "Monthly Budgets", /Unbudgeted\s*\$94\.60/)).toBeVisible()
	// Category mix: gross 306.63; Shopping 100.00 gross with its refund netted to 80.00; income,
	// transfers and savings are not spending.
	const mix = page.getByRole("group", { name: "Categories in Oct 2026", exact: true })
	await expect(mix).toContainText("$306.63")
	await expect(mix.getByRole("link", { name: /^Shopping/ })).toContainText(
		"$20.00 refunded · $80.00 net",
	)
	await expect(mix.getByRole("link", { name: /^Shopping/ })).toContainText("$100.00")
	await expect(mix.getByRole("link", { name: /^(Income|Transfer|Savings)/ })).toHaveCount(0)
	// Housing: nothing this month against September's 1,400.00.
	const housing = main.getByRole("link", { name: /^Housing/ })
	await expect(housing).toContainText("vs $1,400.00 average")
	await expect(housing).toContainText("▼ $1,400.00")
	await expect(main.getByText(/^Compared against the 1-month average/)).toBeVisible()
	// September: 1,400.00 of rent and no income is a 1,400.00 shortfall with no rate.
	await page.getByRole("button", { name: "Previous month", exact: true }).click()
	await expect(page.getByRole("heading", { name: "September 2026", exact: true })).toBeVisible()
	await expect(main.getByText(/^Total shortfall/).first()).toBeVisible()
	await expect(value("$1,400.00")).toBeVisible()
	await expect(main.getByText("No positive net income", { exact: true }).first()).toBeVisible()
	await page.getByRole("button", { name: "Next month", exact: true }).click()
	await expect(value("$286.63")).toBeVisible()
})

test("Dashboard drills: the Category mix carries its Treatment and Category, and Biggest changes opens the Category's Records", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await page
		.getByRole("group", { name: "Categories in Oct 2026", exact: true })
		.getByRole("link", { name: /^Groceries/ })
		.click()
	await expectSheetOverDashboard(page, {
		category_ids: IDS.categories.groceries,
		effective_spending: "true",
		start_date: "2026-10-01",
		end_date: "2026-10-31",
	})
	const records = sheet(page)
	await expect(records).toHaveAccessibleName("Groceries")
	// Groceries in October: FairPrice Run and the Kōpi gathering.
	await expect(records).toContainText("October 2026 · 2 Records")
	await expect(
		records
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
	await expect(
		records.getByRole("link", { name: "Open Monthly Salary", exact: true }),
	).toHaveCount(0)
	await closeSheet(page)
	await page
		.getByRole("main")
		.getByRole("link", { name: /^Housing/ })
		.click()
	await expectSheetOverDashboard(page, { category_ids: IDS.categories.rent })
	await expect(sheet(page)).toHaveAccessibleName("Housing")
	// No Housing Records in October.
	await expect(sheet(page).getByText("No matching Records", { exact: true })).toBeVisible()
})

test("Dashboard charts: keyboard readings show exact amounts inside the screen, and the calendar and movers drill by keyboard", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const width = await page.evaluate(() => document.documentElement.clientWidth)
	// Day 5 of each daily chart. Spending by day: the 4th nets to −20.00 (the refund), the 5th is
	// 84.20. The forecast's Total by the 5th is 66.30 (see its D-034 test). Surplus by the 5th:
	// 5,203.50 income less 2.10 + (−20.00) + 84.20 = 5,137.20.
	for (const [name, day4, day5] of [
		["Spending by day", "-$20.00", "$84.20"],
		["Cumulative spending by day", null, "$66.30"],
		["Surplus / shortfall by day", null, "$5,137.20"],
	] as const) {
		const chart = page.getByRole("application", { name, exact: true })
		await sweep(chart, "Home", "ArrowRight", "ArrowRight", "ArrowRight")
		if (day4) await expect(readout(page, "October 4"), `${name}: 4 October`).toContainText(day4)
		await chart.press("ArrowRight")
		const reading = readout(page, "October 5")
		await expect(reading, `${name}: 5 October`).toContainText(day5)
		await expect(reading).not.toContainText(/NaN|Infinity/)
		const rect = await readingBox(reading)
		expect(rect.x, `${name}: inside the left edge`).toBeGreaterThanOrEqual(0)
		expect(rect.x + rect.width, `${name}: inside the right edge`).toBeLessThanOrEqual(width)
		await chart.press("Escape")
	}
	const trend = page.getByRole("application", { name: "Category trend", exact: true })
	await sweep(trend, "End")
	await expect(readout(page, /^Oct 2026\s*Total/)).toContainText("Total $306.63")
	// The calendar and the movers open their Records from the keyboard.
	const day = page.getByRole("button", { name: /^5 October:/ })
	await day.focus()
	await page.keyboard.press("Enter")
	await expectSheetOverDashboard(page, { start_date: "2026-10-05", end_date: "2026-10-05" })
	await closeSheet(page)
	const mover = page.getByRole("main").getByRole("link", { name: /^Housing/ })
	await mover.focus()
	await page.keyboard.press("Enter")
	await expectSheetOverDashboard(page, { category_ids: IDS.categories.rent })
})

test("Biggest changes: saving a Record updates its Category's amount at once", async ({ page }) => {
	// September Groceries and Dining Out Records give October's Categories an average to move from.
	const populated = fixture("populated")
	const template = (populated.stores.records ?? []).find(row => row.id === IDS.records.groceries)
	await seed(
		page,
		fixture("populated", {
			records: [
				...(populated.stores.records ?? []),
				{
					...template,
					id: "t17-sep-groceries",
					title: "September Groceries",
					datetime: "2026-09-15 18:00",
					amount: -50,
				},
				{
					...template,
					id: "t17-sep-dining",
					title: "September Dinner",
					datetime: "2026-09-16 19:30",
					amount: -30,
					category_id: IDS.categories.dining,
				},
			],
		}),
	)
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const groceries = page.getByRole("main").getByRole("link", { name: /^Groceries .* average/ })
	// October Groceries: 84.20 + 33.33.
	await expect(groceries).toContainText("$117.53")
	await groceries.click()
	const records = sheet(page)
	await records
		.getByRole("link", { name: "Open FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	await records
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await editor.getByLabel("Amount", { exact: true }).first().fill("-142.75")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	const preview = records.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("-$142.75")
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await closeSheet(page)
	// 142.75 + 33.33, without a reload.
	await expect(groceries).toContainText("$176.08")
	await expect(groceries).toHaveAttribute(
		"href",
		new RegExp(`category_ids=${IDS.categories.groceries}`),
	)
})

test("Monthly Budgets card: a zero plan and no plan stay distinct and never show an invalid percentage", async ({
	page,
}) => {
	await page.goto(OVERVIEW)
	const main = page.getByRole("main")
	await expect(main.getByText("$192.03 used · no plan", { exact: true })).toBeVisible()
	// Selecting Daily shows no planned amount, not 0.00.
	await page.getByRole("button", { name: "Daily", exact: true }).click()
	await expect(main.getByLabel("No planned amount", { exact: true })).toBeVisible()
	// Selecting Recurring shows its zero plan as 0.00 planned.
	await page.getByRole("button", { name: "Recurring", exact: true }).click()
	await expect(main.getByLabel("$0.00 planned", { exact: true })).toBeVisible()
	await expect(
		main.getByText("No spending or refunds recorded in this scope.", { exact: true }),
	).toBeVisible()
	await expect(main).not.toContainText(/NaN|Infinity/)
	// Dense has more of both: still no invalid figure anywhere.
	await seed(page, fixture("dense"))
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	await expect(main.getByText(/used · no plan$/).first()).toBeVisible()
	await expect(main).not.toContainText(/NaN|Infinity/)
})

test("Dashboard: a net refund keeps its numbers' meaning beside a long Category name", async ({
	page,
}) => {
	const name = `Groceries ${"早餐 café ☕ ".repeat(20).trim()}`
	const populated = fixture("populated")
	await seed(
		page,
		fixture("populated", {
			records: (populated.stores.records ?? []).map(row =>
				row.id === "t1-r-refund" ? { ...row, amount: 400 } : row,
			),
			categories: (populated.stores.categories ?? []).map(row =>
				row.id === IDS.categories.groceries ? { ...row, name } : row,
			),
		}),
	)
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	const main = page.getByRole("main")
	// A 400.00 refund: spending 286.63 − 380.00 more refund = −93.37, a net refund; the surplus
	// becomes 5,203.50 + 93.37 = 5,296.87.
	await expect(main.getByText(/^Total net refund/).first()).toBeVisible()
	await expect(main.getByText("$93.37", { exact: true }).first()).toBeVisible()
	await expect(main.getByText("$5,296.87", { exact: true }).first()).toBeVisible()
	const mix = page.getByRole("group", { name: "Categories in Oct 2026", exact: true })
	await expect(mix.getByRole("link", { name: /^Shopping/ })).toContainText(
		"$400.00 refunded · -$300.00 net",
	)
	await expect(mix.getByRole("link", { name: /^Groceries 早餐/ })).toContainText(name)
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
		),
	).toBeLessThanOrEqual(0)
	// The refund day spends nothing.
	await expect(page.getByRole("button", { name: /^4 October: \$0\.00 spent/ })).toBeVisible()
	await mix.getByRole("link", { name: /^Groceries 早餐/ }).click()
	await expect(
		sheet(page)
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test.describe("dense Dashboard on 1 November", () => {
	test.use({ scenario: "dense" })

	test("Category cards: the month's list caps at five rows, and at XL widths it stays as tall as Category trend when expanded or read", async ({
		page,
	}) => {
		await setDateOnly(page, new Date("2026-11-01T12:00:00+08:00"))
		await page.setViewportSize({ width: 1920, height: 1080 })
		await page.goto(OVERVIEW)
		const list = page.getByRole("group", { name: /^Categories in / })
		await expect(list.getByRole("link")).toHaveCount(5)
		const more = page.getByRole("button", { name: /more Categories$/ })
		await expect(more).toHaveAttribute("aria-expanded", "false")
		const mix = card(page, "Categories this month", "more Categories")
		// The trend card ends with its month labels; its header alone stops at its description.
		const trend = card(page, "Category trend", "Oct 2026")
		const sameHeight = async () => {
			const [left, right] = [await box(mix), await box(trend)]
			return Math.abs(left.height - right.height)
		}
		await expect.poll(sameHeight).toBeLessThan(2)
		await more.click()
		expect(await list.getByRole("link").count()).toBeGreaterThan(5)
		const fewer = page.getByRole("button", { name: "Show fewer Categories", exact: true })
		await expect(fewer).toHaveAttribute("aria-expanded", "true")
		await fewer.click()
		await expect(list.getByRole("link")).toHaveCount(5)
		await expect.poll(sameHeight).toBeLessThan(2)
		// Reading and selecting other months keeps the row's height.
		const chart = page.getByRole("application", { name: "Category trend", exact: true })
		const height = (await box(trend)).height
		for (const key of ["Home", "ArrowRight", "ArrowRight", "ArrowRight", "End"]) {
			await sweep(chart, key, "Enter")
			await expect
				.poll(async () => Math.round((await box(trend)).height))
				.toBe(Math.round(height))
		}
	})
})

// ---------------------------------------------------------------------------------------------
// Touch

test("Spending forecast: on a touch screen a hold reads and follows the finger, lifting or cancelling clears it, and a tap opens the day's Records (D-036)", async ({
	browser,
}) => {
	// A phone with only a touch screen, whichever project runs: nothing here may need hover.
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true,
	})
	const page = await context.newPage()
	try {
		await setDateOnly(page, NOW)
		await seed(page, fixture("populated"))
		await page.goto(OVERVIEW)
		const chart = page.getByRole("application", {
			name: "Cumulative spending by day",
			exact: true,
		})
		await chart.scrollIntoViewIfNeeded()
		const area = await box(chart)
		const at = { x: area.x + area.width * 0.3, y: area.y + area.height / 2 }
		const reading = readouts(page).filter({ hasText: /^October \d+/ })
		const touch = await context.newCDPSession(page)
		const send = (
			type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
			points: { x: number; y: number }[],
		) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points })
		const url = page.url()
		/**
		 * The reading as a person sees it: its date and every amount are painted (the opacity of
		 * the element holding each, times every ancestor's, above zero) and wholly visible: on
		 * screen and not cut off by any ancestor that clips. Returns the day it names.
		 */
		const seen = async (what: string) => {
			await expect(reading, what).toHaveCount(1)
			await expect
				.poll(
					() =>
						reading.evaluate(region => {
							// Each text a person reads: the date and every amount, found by their
							// content. The element holding each must be painted, on screen, and inside
							// every ancestor that clips what overflows it.
							const painted = (element: Element) => {
								const rect = element.getBoundingClientRect()
								const inside = (
									outer:
										| DOMRect
										| {
												left: number
												top: number
												right: number
												bottom: number
										  },
								) =>
									rect.left >= outer.left - 1 &&
									rect.top >= outer.top - 1 &&
									rect.right <= outer.right + 1 &&
									rect.bottom <= outer.bottom + 1
								let opacity = 1
								for (
									let node: Element | null = element;
									node;
									node = node.parentElement
								) {
									const style = getComputedStyle(node)
									opacity *= Number(style.opacity)
									const clips = [style.overflowX, style.overflowY].some(
										value => value !== "visible",
									)
									if (
										node !== element &&
										clips &&
										!inside(node.getBoundingClientRect())
									)
										return false
								}
								return (
									opacity > 0 &&
									rect.width >= 1 &&
									rect.height >= 1 &&
									inside({
										left: 0,
										top: 0,
										right: innerWidth,
										bottom: innerHeight,
									})
								)
							}
							const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT)
							let date = 0
							let amounts = 0
							for (let node = walker.nextNode(); node; node = walker.nextNode()) {
								const text = node.textContent?.trim() ?? ""
								const holder = node.parentElement
								if (!holder) continue
								if (/^October \d+$/.test(text)) {
									if (!painted(holder)) return `the date "${text}" is not painted`
									date++
								} else if (/\$[\d,]+\.\d\d/.test(text)) {
									if (!painted(holder))
										return `the amount "${text}" is not painted`
									amounts++
								}
							}
							if (!date) return "no date"
							if (!amounts) return "no amount"
							return "painted"
						}),
					{ message: `${what}: the reading is painted on screen` },
				)
				.toBe("painted")
			const text = (await reading.innerText()).replace(/\s+/g, " ")
			expect(text, `${what}: an amount is read`).toMatch(/\$[\d,]+\.\d\d/)
			return Number(text.match(/^October (\d+)/)?.[1])
		}
		// Hold: the reading shows after the hold and follows the finger to a later day.
		await send("touchStart", [at])
		const held = await seen("after the hold")
		expect(held).toBeGreaterThan(0)
		await send("touchMove", [{ x: at.x + area.width * 0.3, y: at.y }])
		await expect
			.poll(async () => Number((await reading.innerText()).match(/^October (\d+)/)?.[1]))
			.toBeGreaterThan(held)
		expect(await seen("after the scrub"), "the reading follows the finger").toBeGreaterThan(
			held,
		)
		// Lifting ends the reading and stays on the page.
		await send("touchEnd", [])
		await expect(reading).toHaveCount(0)
		await page.waitForTimeout(400)
		expect(page.url()).toBe(url)
		// A cancelled hold clears it too.
		await send("touchStart", [at])
		await expect(reading).toHaveCount(1)
		await send("touchCancel", [])
		await expect(reading).toHaveCount(0)
		expect(page.url()).toBe(url)
		// A quick tap opens that day's Records.
		await send("touchStart", [at])
		await send("touchEnd", [])
		await expect(page).toHaveURL(/records=1.*start_date=2026-10-\d{2}/)
		await expect(sheet(page)).toBeVisible()
	} finally {
		await context.close()
	}
})

// ---------------------------------------------------------------------------------------------
// Motion

test("Records sheet: opens and closes with motion, by Escape and by its close button, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/sheets/records-sheet.tsx" },
}, async ({ page }) => {
	await page.goto(OVERVIEW)
	const tile = page.getByRole("link", { name: "View Total spending Records", exact: true })
	await expect(tile).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => tile.click(),
		close: () => page.keyboard.press("Escape"),
	})
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => tile.click(),
		close: () => sheet(page).getByRole("button", { name: "Close", exact: true }).click(),
	})
})

test("Monthly Budget editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/monthly-budget.tsx" },
}, async ({ page }) => {
	await page.goto(OVERVIEW)
	const edit = page.getByRole("button", { name: "Edit Daily", exact: true })
	await expect(edit).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog"), {
		open: () => edit.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Monthly overview header: the month heading stays put and fully painted while the Records sheet opens and closes", {
	tag: "@motion",
}, async ({ page }) => {
	await page.goto(OVERVIEW)
	const heading = page.getByRole("heading", { name: "October 2026", exact: true })
	await expect(heading).toBeVisible()
	await settle(page)
	const frames = await recordFrames(page, heading, async () => {
		await page.getByRole("link", { name: "View Total spending Records", exact: true }).click()
		await expect(sheet(page)).toBeVisible()
		await settle(page)
		await closeSheet(page)
	})
	expect(frames.length).toBeGreaterThan(10)
	const first = frames[0]
	for (const frame of frames) {
		expect(frame.opacity, "the heading never fades").toBeGreaterThan(0.99)
		expect(
			Math.abs(frame.x - (first?.x ?? 0)) + Math.abs(frame.y - (first?.y ?? 0)),
			"the heading never moves",
		).toBeLessThan(0.5)
	}
})

test("Monthly Budgets donut: focusing a segment dims the others through in-between frames to 0.4", {
	tag: "@motion",
}, async ({ page }) => {
	// October plans for both budgets, so the donut has two segments.
	const populated = fixture("populated")
	await seed(
		page,
		fixture("populated", {
			monthly_budget_amounts: (populated.stores.monthly_budget_amounts ?? []).map(row =>
				row.month === "2026-10-01"
					? {
							...row,
							amount: row.monthly_budget_id === IDS.monthlyBudgets.daily ? 300 : 200,
						}
					: row,
			),
		}),
	)
	await page.goto(OVERVIEW)
	const daily = page.getByRole("button", { name: /^Daily: / })
	const recurring = page.getByRole("button", { name: /^Recurring: / })
	await expect(recurring).toBeAttached()
	await settle(page)
	const frames = await recordFrames(page, recurring, () => daily.focus(), 500)
	const opacities = frames.map(frame => frame.opacity)
	expect(opacities[0], "Recurring starts fully painted").toBeGreaterThan(0.99)
	expect(Math.abs((opacities.at(-1) ?? 0) - 0.4), "Recurring settles at 0.4").toBeLessThan(0.02)
	expect(
		opacities.filter(value => value < 0.98 && value > 0.42).length,
		"it dims through frames",
	).toBeGreaterThan(1)
	// The focused segment itself stays fully painted.
	expect(
		await daily.evaluate(element => {
			let opacity = 1
			for (let node: Element | null = element; node; node = node.parentElement)
				opacity *= Number(getComputedStyle(node).opacity)
			return opacity
		}),
	).toBeGreaterThan(0.99)
})

test("Spending calendar: a month change fades each day's heat colour in place", {
	tag: "@motion",
}, async ({ page }) => {
	await page.goto(OVERVIEW)
	await dashboardReady(page)
	// The 1st: nothing spent in October; in September, Monthly Rent's 1,400.00, the top shade.
	const first = page.getByRole("button", { name: /^1 October:/ })
	await first.scrollIntoViewIfNeeded()
	await settle(page)
	const frames = await recordFrames(
		page,
		first,
		() => page.getByRole("button", { name: "Previous month", exact: true }).click(),
		800,
	)
	await expect(page.getByRole("button", { name: /^1 September: \$1,400\.00/ })).toBeVisible()
	const colours = new Set(frames.map(frame => frame.background))
	expect(colours.size, "the colour passes through in-between shades").toBeGreaterThan(3)
	// The same cell carries the 1st across the month change, so its colour fades rather than
	// a new cell popping in: every frame reads from one connected element of one size.
	expect(
		frames.every(
			frame => frame.width > 0 && Math.abs(frame.width - (frames[0]?.width ?? 0)) < 0.5,
		),
		"the day stays one cell",
	).toBe(true)
	expect(
		frames.some(frame => frame.background === "" || frame.background === "rgba(0, 0, 0, 0)"),
		"the cell is never replaced",
	).toBe(false)
})

test("Dashboard sparklines: the line draws in and its end point appears, and a changed value swaps through frames", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 })
	// Open the Dashboard from another page, so the sparkline mounts in the document the sampler
	// is watching, and read the ink it paints, frame by frame, from its first mark.
	await page.goto("/records")
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
	const spark = page.getByRole("img", { name: /^Total spending, / })
	const drawn = (
		await paintedGrowth(
			page,
			spark,
			() =>
				page
					.getByRole("link", { name: "Dashboard", exact: true })
					.filter({ visible: true })
					.click(),
			1500,
		)
	).filter(frame => !Number.isNaN(frame.extent))
	expect(drawn.length, "enough painted frames to read the line").toBeGreaterThan(8)
	// Where the sparkline comes to rest: the median of its last frames.
	const full =
		drawn
			.slice(-5)
			.map(frame => frame.extent)
			.sort((a, b) => a - b)[2] ?? 0
	expect(full, "the line ends drawn across the sparkline").toBeGreaterThan(0.9)
	// Ink is read against the sparkline's painted opacity, so the page fading in around it is not
	// taken for the line drawing.
	const ink = drawn
		.filter(frame => frame.extent > 0 && frame.opacity >= 1 / 3)
		.map(frame => frame.extent)
	expect(
		ink.some(extent => extent <= full * 0.85),
		`the line draws in through partial frames (${ink.map(extent => extent.toFixed(2)).join(" ")})`,
	).toBe(true)
	let reached = -1
	for (const extent of ink) {
		expect(extent, "the line only grows").toBeGreaterThanOrEqual(reached - 0.05)
		reached = Math.max(reached, extent)
	}
	// The line's round cap stops at about 0.98 of the sparkline's width; only the end point's dot
	// is inked beyond it.
	expect(drawn.at(-1)?.extent, "the end point shows beyond the line").toBeGreaterThanOrEqual(
		0.985,
	)
	// A month change swaps the Total spending figure through frames.
	const value = page.getByRole("main").getByText("$286.63", { exact: true }).first()
	await settle(page)
	const frames = await recordFrames(
		page,
		value,
		() => page.getByRole("button", { name: "Previous month", exact: true }).click(),
		600,
	)
	expect(
		frames.some(frame => frame.opacity > 0.05 && frame.opacity < 0.95),
		"the old figure fades out",
	).toBe(true)
	await expect(
		page.getByRole("main").getByText("$1,400.00", { exact: true }).first(),
	).toBeVisible()
})

async function openExpectedPayments(page: Page) {
	const data = fixture("populated")
	const dinner = data.stores.records?.find(row => row.id === IDS.records.partiallyAllocated)
	const rent = data.stores.records?.find(row => row.id === IDS.records.priorMonth)
	if (!dinner || !rent) throw new Error("Missing dinner or rent")
	dinner.expected_payments = [{ id: "dinner", person: "Aaron", amount: -35 }]
	rent.expected_payments = [{ id: "rent", person: "Chloe", amount: 120 }]
	rent.amount = Number(rent.amount) + 120
	await seed(page, data)
	await page.goto(OVERVIEW)
}

test("Expected Payments sheet: opens and closes with motion and respects reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/sheets/expected-payments-sheet.tsx" },
}, async ({ page }) => {
	await openExpectedPayments(page)
	const person = page.getByRole("button", { name: /Aaron/ })
	await person.scrollIntoViewIfNeeded()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Aaron" }), {
		open: () => person.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Expected Payments: the Dashboard spans months and a Budget shows only its own People", async ({
	page,
}) => {
	await openExpectedPayments(page)
	await expect(
		page.getByRole("link", { name: "3 Incomplete Records", exact: true }),
	).toBeVisible()
	await expect(page.getByRole("button", { name: /Expected Payments/ })).toHaveCount(0)
	await expect(page.getByRole("button", { name: /Chloe/ })).toContainText("+$120.00")
	await expect(page.getByRole("button", { name: /Chloe/ })).toContainText("1 payment")
	await expect(page.getByRole("button", { name: /Aaron/ })).toContainText("-$35.00")
	await expect(page.getByRole("button", { name: /Aaron/ })).toContainText("1 payment")
	await expect(page.getByText("All months", { exact: true })).toBeVisible()
	await page.goto(`/budgets/${IDS.budgets.automatic}`)
	await expect(page.getByRole("button", { name: /Aaron/ })).toBeVisible()
	await expect(page.getByRole("button", { name: /Chloe/ })).toHaveCount(0)
})

test("Expected Payments: a smaller outgoing Statement leaves the rest outstanding", async ({
	page,
}) => {
	await openExpectedPayments(page)
	await page.getByRole("button", { name: /Aaron/ }).click()
	const person = page.getByRole("dialog", { name: "Aaron" })
	await person.getByText("Hawker Dinner", { exact: true }).click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(preview).toBeHidden()
	const checkbox = person.getByRole("checkbox", { name: "Select Hawker Dinner" })
	await expect(checkbox).not.toBeChecked()
	await checkbox.click()
	await expect(checkbox).toBeChecked()
	await expect(preview).toBeHidden()
	await person.getByRole("button", { name: "Settle with Statement" }).click()
	await page.getByRole("button", { name: /GRAB RIDE 7712/ }).click()
	await person.getByRole("button", { name: /Open GRAB RIDE 7712/ }).click()
	const statementPreview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(statementPreview).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(statementPreview).toBeHidden()
	await person.getByRole("button", { name: "Settle", exact: true }).click()
	await expect(person).toHaveAccessibleDescription(/You owe \$17\.00/)
	await page.reload()
	await expect(person).toHaveAccessibleDescription(/You owe \$17\.00/)
})
