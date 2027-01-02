// The lists: Records, Statements and the directory pages. Rows, filters, search, paging and
// how rows enter, change and settle.
import type { Locator, Page, PlaywrightWorkerArgs } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, NOW, seed, test } from "../support/browser"
import { setDateOnly } from "../support/date-only"
import { expectVisibleRowCascade } from "../support/motion"
import {
	asRowSamples,
	expectPaintedStill,
	type PaintedSample,
	paintedRows,
	restsThroughout,
} from "../support/painted"
import { pickOption } from "../support/record-editing"
import {
	activeFilters,
	box,
	closeFilters,
	inRow,
	openFilters,
	openRecord,
	pageHeading,
	settle,
} from "../support/shell"

const RECORD_SEARCH = "Search title, People, Location, description..."
const STATEMENT_SEARCH = "Search descriptions..."

test("list rows: clicking a row's amount, not its title, opens it (D-001)", async ({ page }) => {
	const amount = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true })

	await test.step("Records open their preview", async () => {
		await page.goto("/records")
		await amount("-$84.20").click()
		await expect(page.getByRole("dialog", { name: "Record" })).toContainText("FairPrice Run")
	})
	await test.step("Statements open their preview", async () => {
		await page.goto("/statements")
		await amount("-$52.40").click()
		await expect(page.getByRole("dialog", { name: "Statement" })).toContainText("SHENG SIONG")
	})
	await test.step("Budgets open their page", async () => {
		await page.goto("/budgets")
		await amount("of $900.00").click()
		await expect(page).toHaveURL(`/budgets/${IDS.budgets.automatic}`)
	})
	await test.step("Accounts open their page", async () => {
		await page.goto("/accounts")
		await amount("$4,787.80").click()
		await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	})
})

/** How light an element's border paints, 0 to 255, weighed by alpha. */
const borderLight = (control: Locator) =>
	control.evaluate(element => {
		const canvas = document.createElement("canvas")
		canvas.width = canvas.height = 1
		const context = canvas.getContext("2d")
		if (!context) throw new Error("Canvas is required to read a colour")
		context.fillStyle = getComputedStyle(element).borderTopColor
		context.fillRect(0, 0, 1, 1)
		// In dark mode an idle border is a faint white over a dark page.
		const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data
		return ((r + g + b) / 3) * (a / 255)
	})

test("list filters: a sidebar docks open on the right of a wide list, slides over from the right on a laptop and rises from the bottom on a phone, its controls fill it and an active one has a light border (D-004)", async ({
	page,
}) => {
	const button = page.getByRole("button", { name: /^Filters/ })
	const docked = page.getByRole("complementary", { name: "Filters", exact: true })
	const sheet = page.getByRole("dialog", { name: "Filters", exact: true })
	for (const url of ["/records", "/statements", "/allocator"]) {
		await page.setViewportSize({ width: 1600, height: 1000 })
		await page.goto(url)
		await expect(docked, url).toBeVisible()
		await expect(sheet).toHaveCount(0)
		const rail = await box(docked)
		const list = await box(page.getByText(/^Showing \d+ of \d+/))
		expect(rail.width, `${url}: 17rem wide`).toBe(272)
		expect(rail.x, `${url}: right of the list`).toBeGreaterThan(list.x + list.width)
		const widths = await docked
			.getByRole("button", { name: /^Any (?!$)/ })
			.or(docked.getByRole("combobox"))
			.evaluateAll(elements =>
				elements.map(element => Math.round(element.getBoundingClientRect().width)),
			)
		// Date and amount at least; 17rem less 1rem of padding and a border on each side.
		expect(widths.length, url).toBeGreaterThanOrEqual(2)
		expect(new Set(widths), url).toEqual(new Set([238]))

		await page.setViewportSize({ width: 1280, height: 900 })
		await expect(docked, `${url}: no room to dock`).toHaveCount(0)
		await expect(sheet, `${url}: closed until asked for`).toHaveCount(0)
		await button.click()
		await settle(page)
		const side = await box(sheet)
		expect([side.width, side.y, side.height], `${url}: a side sheet`).toEqual([320, 0, 900])
		expect(side.x, url).toBeGreaterThan(900)
		await closeFilters(page)

		await page.setViewportSize({ width: 390, height: 844 })
		await button.click()
		await settle(page)
		const bottom = await box(sheet)
		expect(bottom.x, `${url}: a bottom sheet`).toBe(0)
		expect(Math.round(bottom.y + bottom.height), url).toBe(844)
		expect(bottom.height, `${url}: at most 85% of the screen`).toBeLessThanOrEqual(844 * 0.85)
	}

	// The list names are longer than the control, so the value ends in an ellipsis inside it.
	await page.setViewportSize({ width: 1600, height: 1000 })
	await page.goto(
		"/records?start_date=2024-12-31&end_date=2026-10-31&min_amount=-12345678&max_amount=12345678",
	)
	const amount = docked.getByRole("button", { name: /^Paid ≤/ })
	const fit = await amount.evaluate(control => {
		const edge = control.getBoundingClientRect().right
		const walker = document.createTreeWalker(control, NodeFilter.SHOW_ELEMENT)
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const element = node as HTMLElement
			if (getComputedStyle(element).textOverflow === "ellipsis")
				return {
					overflows: element.scrollWidth > element.clientWidth,
					clippedInside: element.getBoundingClientRect().right <= edge,
				}
		}
		return null
	})
	expect(fit, "the long amount is clipped with an ellipsis inside its control").toEqual({
		overflows: true,
		clippedInside: true,
	})
	expect(
		await borderLight(docked.getByRole("button", { name: "Any Category", exact: true })),
		"an idle filter",
	).toBeLessThan(120)
	expect(await borderLight(amount), "the active filter").toBeGreaterThan(200)
	expect(await borderLight(button), "the Filters button").toBeGreaterThan(200)
})

test("list filters: each active filter is one chip and one of the Filters count, and resets on its own", async ({
	page,
}) => {
	const button = page.getByRole("button", { name: /^Filters/ })
	for (const [url, name, chip] of [
		["/records?is_allocated=false", "status", "Status: Incomplete"],
		["/records?is_allocated=1", "status", "Status: Complete"],
		["/records?show_unbudgeted=1", "Monthly Budget", "Monthly Budget: Unbudgeted"],
		["/records?treatment=automatic", "Treatment", "Treatment: Automatic"],
		["/records?effective_income=1", "Counted as", "Counted as: Income"],
		["/records?start_date=2026-10-01&end_date=2026-10-31", "date", "Date: 1-31 Oct 2026"],
		["/records?start_date=2026-10-01", "date", "Date: From 1 Oct 2026"],
		["/records?end_date=2026-10-31", "date", "Date: Until 31 Oct 2026"],
		["/records?max_amount=-100", "amount", "Amount: Paid ≥ $100.00"],
		[`/statements?account_id=${IDS.accounts.dbs}`, "Account", "Account: Everyday Savings"],
		["/statements?is_pending=true", "status", "Status: Pending"],
		["/statements?is_unallocated=true", "Allocation", "Allocation: Unallocated"],
		["/allocator?min_amount=100", "amount", "Amount: Received ≥ $100.00"],
	] as const) {
		await page.goto(url)
		await expect(activeFilters(page), url).toHaveText([chip])
		await expect(button).toHaveAccessibleName("Filters 1")
		await page.getByRole("button", { name: `Reset ${name} filter`, exact: true }).click()
		await expect(activeFilters(page), url).toHaveCount(0)
		await expect(button).toHaveAccessibleName("Filters")
		await expect(page).toHaveURL(new URL(url, page.url()).pathname)
		// The chip that held the focus is gone, and the focus is not lost with it.
		await expect(button).toBeFocused()
	}

	await page.goto("/records?min_amount=-100&is_allocated=false&show_unbudgeted=1&query=o")
	await expect(activeFilters(page)).toHaveCount(3)
	// The search shows in its own box and is not counted.
	await expect(button).toHaveAccessibleName("Filters 3")
	await page.getByRole("button", { name: "Reset status filter", exact: true }).click()
	await expect(activeFilters(page)).toHaveCount(2)
	await expect(
		page.getByRole("button", { name: "Reset Monthly Budget filter", exact: true }),
	).toBeFocused()
	await page.getByRole("button", { name: "Clear", exact: true }).click()
	await expect(page).toHaveURL("/records")
	await expect(activeFilters(page)).toHaveCount(0)
	await expect(button).toBeFocused()
	await expect(page.getByPlaceholder(RECORD_SEARCH)).toHaveValue("")
})

test("list filters: changing, resetting and clearing in the panel moves the URL, keeps the focus and never reloads the page", async ({
	page,
}) => {
	await page.goto("/records")
	await page.evaluate(() => Reflect.set(window, "__sameDocument", true))
	const panel = await openFilters(page)
	const clear = panel.getByRole("button", { name: "Clear", exact: true })
	const pill = (name: string) => panel.getByRole("radio", { name, exact: true })
	await expect(clear).toBeDisabled()

	await pill("Mismatch").click()
	await expect(page).toHaveURL("/records?status=mismatch")
	await expect(pill("Mismatch")).toBeChecked()
	// An active pill clears itself.
	await pill("Mismatch").click()
	await expect(page).toHaveURL("/records")
	await expect(pill("Mismatch")).not.toBeChecked()

	// By keyboard: the arrows move along the pills and Space sets one.
	await pill("Complete").focus()
	await page.keyboard.press("ArrowRight")
	await expect(pill("Mismatch")).toBeFocused()
	await page.keyboard.press("ArrowRight")
	await expect(pill("Pending")).toBeFocused()
	await page.keyboard.press("Space")
	await expect(page).toHaveURL("/records?status=pending")
	await expect(pill("Pending")).toBeFocused()

	await pill("Transfer / excluded").click()
	await pill("This month").click()
	await expect(page).toHaveURL(/start_date=2026-10-01&end_date=2026-10-31/)
	await expect(panel.getByRole("button", { name: "1-31 Oct 2026", exact: true })).toBeVisible()
	await pill("Last 30d").click()
	await expect(page).toHaveURL(/start_date=2026-09-16&end_date=2026-10-15/)
	await expect(panel).toContainText("Filters3")

	const reset = panel.getByRole("button", { name: "Reset Treatment filter", exact: true })
	await reset.focus()
	await page.keyboard.press("Enter")
	await expect(reset).toHaveCount(0)
	await expect(page).not.toHaveURL(/treatment=/)
	await expect(pill("Income")).toBeFocused()

	await clear.focus()
	await page.keyboard.press("Enter")
	await expect(page).toHaveURL("/records")
	await expect(clear).toBeDisabled()
	await expect(clear).toBeFocused()
	expect(await page.evaluate(() => Reflect.has(window, "__sameDocument"))).toBe(true)

	await page.goBack()
	await expect(page).toHaveURL(/status=pending/)
	await expect(pill("Pending")).toBeChecked()
})

test("list filters: a pill that only a link sets goes once it is cleared, and the focus moves on", async ({
	page,
}) => {
	await page.goto("/records?is_allocated=false")
	const panel = await openFilters(page)
	const incomplete = panel.getByRole("radio", { name: "Incomplete", exact: true })
	await expect(incomplete).toBeChecked()
	await incomplete.press("Space")
	await expect(incomplete).toHaveCount(0)
	await expect(page).toHaveURL("/records")
	await expect(panel.getByRole("radio", { name: "Complete", exact: true })).toBeFocused()
})

test("Statement filters: Account, status and Allocation each narrow the list from the panel", async ({
	page,
}) => {
	await page.goto("/statements?per_page=100")
	const panel = await openFilters(page)
	const choose = (group: string, name: string) =>
		panel
			.getByRole("group", { name: group, exact: true })
			.getByRole("radio", { name, exact: true })
			.click()
	await choose("Status", "Pending")
	await expect(page).toHaveURL(/is_pending=true/)
	await choose("Status", "Confirmed")
	await expect(page).toHaveURL(/is_pending=false/)
	await choose("Allocation", "Unallocated")
	await expect(page).toHaveURL(/is_unallocated=true/)
	await choose("Status", "Any")
	await expect(page).not.toHaveURL(/is_pending=/)
	await panel.getByRole("combobox", { name: "Account", exact: true }).click()
	await pickOption(page.getByRole("option", { name: "Everyday Savings", exact: true }))
	await expect(page).toHaveURL(new RegExp(`account_id=${IDS.accounts.dbs}`))
	await expect(panel).toBeVisible()
	await closeFilters(page)
	await expect(activeFilters(page)).toHaveText([
		"Account: Everyday Savings",
		"Allocation: Unallocated",
	])
})

test("filter sheet: Escape closes an open picker first, then the sheet, and returns the focus to Filters", async ({
	page,
}) => {
	await page.goto("/records")
	const panel = await openFilters(page)
	const category = panel.getByRole("button", { name: "Any Category", exact: true })
	await category.click()
	await expect(page.getByPlaceholder("Search Categories...")).toBeFocused()
	await page.keyboard.press("Escape")
	await expect(page.getByPlaceholder("Search Categories...")).toHaveCount(0)
	await expect(panel).toBeVisible()
	await expect(category).toBeFocused()
	await page.keyboard.press("Escape")
	await expect(panel).toHaveCount(0)
	await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeFocused()
})

test("filter sheet: on a phone the amount form opens inside it, never as a second sheet", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto("/records")
	const panel = await openFilters(page)
	const trigger = panel.getByRole("button", { name: "Any amount", exact: true })
	await trigger.click()
	await expect(panel.getByRole("button", { name: "Apply", exact: true })).toBeInViewport()
	await expect(page.getByRole("dialog")).toHaveCount(1)
	await panel.getByLabel("Value", { exact: true }).fill("80")
	await panel.getByRole("button", { name: "Apply", exact: true }).click()
	await expect(page).toHaveURL(/max_amount=-80/)
	await expect(panel.getByLabel("Value", { exact: true })).toHaveCount(0)
	await expect(panel.getByRole("button", { name: "Paid ≥ $80.00", exact: true })).toBeFocused()
})

test("docked filters: the sidebar collapses to chips above the list, stays collapsed after a reload and opens again", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1600, height: 1000 })
	await page.goto("/records?status=mismatch")
	const docked = page.getByRole("complementary", { name: "Filters", exact: true })
	const button = page.getByRole("button", { name: "Filters 1", exact: true })
	await expect(docked).toBeVisible()
	await expect(activeFilters(page), "the sidebar already names them").toHaveCount(0)
	await closeFilters(page)
	await expect(button).toBeFocused()
	await expect(activeFilters(page)).toHaveText(["Status: Mismatch"])
	await expect(page).toHaveURL("/records?status=mismatch")

	await page.goto("/statements")
	await expect(page.getByText(/^Showing \d+ of \d+ Statements\.$/)).toBeVisible()
	await expect(docked, "collapsed on every list").toHaveCount(0)
	await page.goto("/records?status=mismatch")
	await button.click()
	await expect(docked).toBeVisible()
	await expect(activeFilters(page)).toHaveCount(0)
	await page.reload()
	await expect(docked).toBeVisible()
})

test("Records status filter: Mismatch and Pending list their own Records, and a Record with both is under either", async ({
	page,
}) => {
	const data = fixture("populated")
	const pendingRecord = data.stores.records?.find(r => r.id === IDS.records.pendingStatement)
	if (!pendingRecord) throw new Error("The populated fixture lacks its Pending Record")
	const { amount, title } = pendingRecord as { amount: number; title: string }
	data.stores.records?.push({
		...pendingRecord,
		id: "both",
		title: "Both Statuses",
		amount: amount * 2,
		expected_payments: [{ id: "share", person: "Aaron", amount: 1 }],
	})
	data.stores.allocations?.push({
		statement_id: IDS.statements.pending,
		record_id: "both",
		amount,
	})
	await seed(page, data)
	await page.goto("/records?per_page=100")
	const choose = async (status: string) => {
		const panel = await openFilters(page)
		await panel.getByRole("radio", { name: status, exact: true }).click()
		await closeFilters(page)
		await expect(activeFilters(page)).toHaveText([`Status: ${status}`])
	}
	const pending = page
		.getByTitle("Awaiting confirmation of a Pending Statement")
		.filter({ visible: true })
	const mismatch = page.getByTitle(/ of .* allocated( or expected)?$/).filter({ visible: true })

	const panel = await openFilters(page)
	await expect(
		panel.getByRole("group", { name: "Status", exact: true }).first().getByRole("radio"),
	).toHaveText(["Complete", "Mismatch", "Pending", "Expected"])
	await closeFilters(page)
	await choose("Mismatch")
	await expect(page).toHaveURL(/[?&]status=mismatch/)
	await expect(openRecord(page, "Hawker Dinner")).toBeVisible()
	await expect(openRecord(page, "Both Statuses")).toBeVisible()
	await expect(openRecord(page, title)).toHaveCount(0)

	await choose("Pending")
	await expect(page).toHaveURL(/[?&]status=pending/)
	await expect(openRecord(page, title)).toBeVisible()
	await expect(openRecord(page, "Both Statuses")).toBeVisible()
	await expect(openRecord(page, "Hawker Dinner")).toHaveCount(0)
	await expect(pending).toHaveText(["Pending", "Pending"])
	await expect(mismatch).toHaveText(["Mismatch"])

	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme })
		// Read together: badges fade between themes, so two reads would differ mid-fade.
		const [orange, yellow] = await mismatch.evaluate(
			(element, other) =>
				[element, other].map(badge => badge && getComputedStyle(badge).color),
			await pending.first().elementHandle(),
		)
		expect(yellow, colorScheme).not.toBe(orange)
	}

	await choose("Expected")
	await expect(page).toHaveURL(/[?&]status=expected/)
	await expect(openRecord(page, "Both Statuses")).toBeVisible()
	await expect(openRecord(page, title)).toHaveCount(0)
	await expect
		.poll(async () => (await inRow(page, openRecord(page, "Both Statuses"), "Expected")).length)
		.toBe(1)
	await expect(pending).toHaveText("Pending")
	await expect(mismatch).toHaveText("Mismatch")

	await choose("Complete")
	await expect(page).toHaveURL(/[?&]is_allocated=true/)
	await expect(page).not.toHaveURL(/[?&]status=/)
	await expect(openRecord(page, "Both Statuses")).toHaveCount(0)
})

test("Records table: rows keep zero and negative amounts and show a Mismatch with its allocated amount", async ({
	page,
}) => {
	await page.goto("/records?per_page=100")
	for (const [title, amount] of [
		["Rounding Adjustment", "$0.00"],
		["Hawker Dinner", "-$60.00"],
		["FairPrice Run", "-$84.20"],
		["Returned Kettle", "$20.00"],
	] as const)
		await expect
			.poll(async () => (await inRow(page, openRecord(page, title), amount)).length, title)
			.toBe(1)
	// Hawker Dinner's -$60.00 has only -$25.00 of Statements allocated to it.
	const mismatch = page.getByTitle("-$25.00 of -$60.00 allocated").filter({ visible: true })
	await expect(mismatch).toHaveText("Mismatch")
	await expect
		.poll(async () => (await inRow(page, openRecord(page, "Hawker Dinner"), "Mismatch")).length)
		.toBe(1)
	expect(await inRow(page, openRecord(page, "FairPrice Run"), "Mismatch")).toEqual([])
})

test("list amounts: money out paints red, money in paints green and zero neither, in light and dark (D-040)", async ({
	page,
}) => {
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme })
		await page.goto("/records?per_page=100")
		for (const [title, amount, hue] of [
			["FairPrice Run", "-$84.20", "red"],
			["Hawker Dinner", "-$60.00", "red"],
			["Returned Kettle", "$20.00", "green"],
			["Rounding Adjustment", "$0.00", "neutral"],
		] as const) {
			// Centred, so a row the page leaves on the viewport's last pixel row is not read there.
			await openRecord(page, title).evaluate(row => row.scrollIntoView({ block: "center" }))
			await expect
				.poll(
					async () => (await inRow(page, openRecord(page, title), amount)).length,
					title,
				)
				.toBe(1)
			const [at] = await inRow(page, openRecord(page, title), amount)
			if (!at) throw new Error(`${title}: no amount`)
			// The amount's colour and the background behind it, read through a canvas.
			const [[r, g, b], ground] = await page.evaluate(
				({ x, y }) => {
					const element = document.elementFromPoint(x, y)
					if (!element) throw new Error("Nothing painted at the amount")
					const canvas = document.createElement("canvas")
					canvas.width = canvas.height = 1
					const context = canvas.getContext("2d", { willReadFrequently: true })
					if (!context) throw new Error("Canvas is required to read a colour")
					const read = (colour: string) => {
						context.clearRect(0, 0, 1, 1)
						context.fillStyle = colour
						context.fillRect(0, 0, 1, 1)
						return [...context.getImageData(0, 0, 1, 1).data]
					}
					let behind: Element | null = element
					while (behind && (read(getComputedStyle(behind).backgroundColor)[3] ?? 0) < 230)
						behind = behind.parentElement
					const [br = 0, bg = 0, bb = 0] = behind
						? read(getComputedStyle(behind).backgroundColor)
						: [255, 255, 255]
					return [read(getComputedStyle(element).color), (br + bg + bb) / 3] as const
				},
				{ x: at.x + at.width / 2, y: at.y + at.height / 2 },
			)
			if (colorScheme === "dark") expect(ground, "a dark page").toBeLessThan(80)
			else expect(ground, "a light page").toBeGreaterThan(180)
			const painted =
				r !== undefined && g !== undefined && b !== undefined
					? r > g + 50 && r > b + 30
						? "red"
						: g > r + 30 && g > b
							? "green"
							: Math.max(r, g, b) - Math.min(r, g, b) < 40
								? "neutral"
								: `rgb(${r}, ${g}, ${b})`
					: "unread"
			expect(painted, `${colorScheme}: ${title} ${amount}`).toBe(hue)
		}
	}
})

test("list pagination: search stays in the URL, paging moves the URL, a new search resets the page, a reload restores it and an out-of-range page clamps", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	for (const [route, noun, search] of [
		["/records", "Record", RECORD_SEARCH],
		["/statements", "Statement", STATEMENT_SEARCH],
	] as const) {
		await page.goto(`${route}?per_page=10`)
		await expect(page.getByText(new RegExp(`^Showing 10 of \\d+ ${noun}s\\.$`))).toBeVisible()
		await expect(page.getByRole("link", { name: "Go to previous page" })).toHaveAttribute(
			"aria-disabled",
			"true",
		)
		const firstRow = page
			.getByRole("link", { name: /Dense Record/ })
			.filter({ visible: true })
			.first()
		const before = await firstRow.textContent()
		await page.getByRole("link", { name: "Go to next page" }).click()
		await expect(page).toHaveURL(/[?&]page=2/)
		await expect(firstRow).not.toHaveText(before ?? "")
		await page.getByPlaceholder(search).fill("Dense Record 1")
		await expect(page).toHaveURL(/query=Dense(\+|%20)Record(\+|%20)1/)
		await expect(page).not.toHaveURL(/[?&]page=2/)
		await page.reload()
		await expect(page.getByPlaceholder(search)).toHaveValue("Dense Record 1")
		await expect(page).toHaveURL(/query=Dense(\+|%20)Record(\+|%20)1/)
	}
	// 60 Records at 10 a page make 6 pages; page 999 shows the sixth.
	await page.goto("/records?per_page=10&page=999")
	await expect(page.getByText("Showing 10 of 60 Records.", { exact: true })).toBeVisible()
	await expect(page.locator('[aria-current="page"]')).toHaveText("6")
	await expect(page.getByRole("link", { name: "Go to next page" })).toHaveAttribute(
		"aria-disabled",
		"true",
	)
	await page.getByRole("link", { name: "Go to previous page" }).click()
	await expect(page).toHaveURL(/page=5/)
})

test("Records table: the Category filter narrows Records and survives a reload", async ({
	page,
}) => {
	await page.goto("/records")
	const panel = await openFilters(page)
	await panel.getByRole("button", { name: "Any Category", exact: true }).click()
	await page.getByPlaceholder("Search Categories...").fill("Groceries")
	await page.getByRole("option", { name: "Groceries", exact: true }).click()
	await page.keyboard.press("Escape")
	await expect(page).toHaveURL(new RegExp(`category_ids=${IDS.categories.groceries}`))
	await expect(panel.getByRole("button", { name: "1 Category", exact: true })).toBeVisible()
	await closeFilters(page)
	await expect(openRecord(page, "FairPrice Run")).toBeVisible()
	await expect(openRecord(page, "Monthly Salary")).toHaveCount(0)
	await page.reload()
	await expect(activeFilters(page)).toHaveText(["Category: Groceries"])
	await expect(openRecord(page, "FairPrice Run")).toBeVisible()
	await expect(openRecord(page, "Monthly Salary")).toHaveCount(0)
})

test("Category filter: opening it by click or by keyboard leaves the page where it was scrolled", async ({
	page,
	isMobile,
}) => {
	await seed(page, fixture("dense"))
	// Docked beside the list on a wide screen; in the sheet on a phone.
	if (!isMobile) await page.setViewportSize({ width: 1600, height: 900 })
	await page.goto("/records")
	const trigger = page.getByRole("button", { name: "Any Category", exact: true })
	const first = page.getByRole("option").first()
	await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible()
	const scrollY = () => page.evaluate(() => window.scrollY)
	// Scrolled down so the top of the page is out of view.
	await page.evaluate(() => window.scrollTo(0, 120))
	await expect.poll(scrollY).toBe(120)
	await openFilters(page)
	await expect(trigger).toBeInViewport()
	const scrolled = await scrollY()
	expect(scrolled, "opening the filters").toBe(120)

	await trigger.click()
	await expect(first).toBeVisible()
	await settle(page)
	expect(await scrollY(), "opened by click").toBe(scrolled)
	await page.keyboard.press("Escape")
	await expect(first).toHaveCount(0)

	await trigger.focus()
	await page.keyboard.press("Enter")
	await expect(first).toBeVisible()
	await settle(page)
	expect(await scrollY(), "opened by keyboard").toBe(scrolled)
})

test("Records table: zero and signed amount filters apply, a day subtotals positive and negative Records, and Paid exactly zero works from the filter", async ({
	page,
}) => {
	await page.goto("/records?min_amount=0&max_amount=0")
	await expect(openRecord(page, "Rounding Adjustment")).toBeVisible()
	await expect(page.getByText("Showing 1 of 1 Record.", { exact: true })).toBeVisible()
	// Between -100 and -80: FairPrice Run (-84.20) and Uniqlo Basics (-100), not the +20 refund.
	await page.goto("/records?min_amount=-100&max_amount=-80")
	await expect(openRecord(page, "FairPrice Run")).toBeVisible()
	await expect(openRecord(page, "Uniqlo Basics")).toBeVisible()
	await expect(page.getByText("Showing 2 of 2 Records.", { exact: true })).toBeVisible()
	await page.goto("/records?min_amount=20&max_amount=20")
	await expect(openRecord(page, "Returned Kettle")).toBeVisible()
	await expect(page.getByText("Showing 1 of 1 Record.", { exact: true })).toBeVisible()
	// 3 October holds MRT Fare (-2.10) and Cashback (+3.50): a subtotal of $1.40.
	await page.goto("/records?start_date=2026-10-03&end_date=2026-10-03")
	await expect(
		page.getByText("2 Records", { exact: true }).filter({ visible: true }),
	).toBeVisible()
	await expect(page.getByText("$1.40", { exact: true }).filter({ visible: true })).toBeVisible()
	await page.goto("/records")
	const panel = await openFilters(page)
	await panel.getByRole("button", { name: "Any amount", exact: true }).click()
	await page.getByRole("radio", { name: "Paid", exact: true }).click()
	await page.getByRole("radio", { name: "Exactly", exact: true }).click()
	await page.getByLabel("Value", { exact: true }).fill("0")
	await page.getByRole("button", { name: "Apply", exact: true }).click()
	await expect(page).toHaveURL(/min_amount=0/)
	await expect(page).toHaveURL(/max_amount=0/)
	await closeFilters(page)
	await expect(page.getByText("Showing 1 of 1 Record.", { exact: true })).toBeVisible()
	await expect(openRecord(page, "Rounding Adjustment")).toBeVisible()
})

test("Monthly Budget filter: the active budgets are pills with Unbudgeted last, and none chosen means All budgets", async ({
	page,
}) => {
	await page.goto("/records")
	const panel = await openFilters(page)
	const pills = panel
		.getByRole("group", { name: "Monthly Budget", exact: true })
		.first()
		.getByRole("radio")
	// Travel is archived, so only Daily and Recurring are offered.
	await expect(pills).toHaveText(["Daily", "Recurring", "Unbudgeted"])
	await pills.filter({ hasText: "Unbudgeted" }).click()
	await expect(page).toHaveURL(/show_unbudgeted=1/)
	await pills.filter({ hasText: "Daily" }).click()
	await expect(page).toHaveURL(`/records?monthly_budget_id=${IDS.monthlyBudgets.daily}`)
	await pills.filter({ hasText: "Daily" }).click()
	await expect(page).toHaveURL("/records")
})

test("rows per page: Settings sets the default for every list, and per_page still overrides it", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	await page.goto("/records")
	await expect(page.getByText("Showing 25 of 60 Records.", { exact: true })).toBeVisible()
	await page.goto("/settings")
	const input = page.getByLabel("Default rows per page")
	const save = page.getByRole("button", { name: "Save rows per page" })
	await page.getByRole("radio", { name: "50" }).click()
	await save.click()
	await expect(save).toBeDisabled()
	await page.goto("/records")
	await expect(page.getByText("Showing 50 of 60 Records.", { exact: true })).toBeVisible()
	await page.goto("/settings")
	await input.fill("7")
	await save.click()
	await expect(save).toBeDisabled()
	await page.goto("/statements")
	await expect(page.getByText(/^Showing 7 of \d+ Statements\.$/)).toBeVisible()
	await page.goto("/records?per_page=100")
	await expect(page.getByText("Showing 60 of 60 Records.", { exact: true })).toBeVisible()
})

test("Records search: fast typing keeps every keystroke, and one Back undoes the search even after an erased keystroke", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	await page.goto("/records")
	const search = page.getByPlaceholder(RECORD_SEARCH)
	await expect(page.getByText("Showing 25 of 60 Records.", { exact: true })).toBeVisible()
	// Every keystroke lands before the router commits any of them.
	await search.evaluate((input: HTMLInputElement, text: string) => {
		const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
		let typed = ""
		for (const char of text) {
			typed += char
			set?.call(input, typed)
			input.dispatchEvent(new Event("input", { bubbles: true }))
		}
	}, "Dense Record 12")
	await expect(page).toHaveURL(/query=Dense(\+|%20)Record(\+|%20)12$/)
	await expect(page.getByText("Showing 1 of 1 Record.", { exact: true })).toBeVisible()
	await expect(search).toHaveValue("Dense Record 12")
	await page.goBack()
	await expect(page).not.toHaveURL(/query=/)
	await expect(search).toHaveValue("")
	await expect(page.getByText("Showing 25 of 60 Records.", { exact: true })).toBeVisible()

	await page.goto("/records?query=Dense&status=mismatch")
	await expect(search).toHaveValue("Dense")
	await page.getByRole("button", { name: "Clear", exact: true }).click()
	await expect(page).not.toHaveURL(/query=/)
	// Type and erase in one task: the router never commits the typing, so a stale entry for
	// it must not swallow the next Back.
	await search.evaluate((input: HTMLInputElement) => {
		const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
		for (const value of ["Dense", ""]) {
			set?.call(input, value)
			input.dispatchEvent(new Event("input", { bubbles: true }))
		}
	})
	await expect(search).toHaveValue("")
	await page.goBack()
	await expect(page).toHaveURL(/query=Dense&status=mismatch$/)
	await expect(search).toHaveValue("Dense")
})

test("Categories page: search lives in the URL, survives a reload and one Back clears it", async ({
	page,
}) => {
	await page.goto("/categories")
	const search = page.getByRole("searchbox", { name: "Search Categories", exact: true })
	await search.fill("Groceries")
	await expect(page).toHaveURL(/query=Groceries/)
	await page.reload()
	await expect(search).toHaveValue("Groceries")
	await expect(page.getByRole("button", { name: "Edit Groceries", exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Edit Housing", exact: true })).toHaveCount(0)
	await page.goBack()
	await expect(page).not.toHaveURL(/query=/)
	await expect(search).toHaveValue("")
})

test("directory pages: search narrows Accounts, Categories and Budgets, and clearing it restores them", async ({
	page,
}) => {
	for (const [route, kept, dropped, noun] of [
		["/accounts", "Everyday Savings", "One Card", "accounts"],
		["/categories", "Groceries", "Housing", "categories"],
		["/budgets", "October Buffer", "October Daily", "budgets"],
	] as const) {
		await page.goto(route)
		const search = page.getByRole("main").getByRole("searchbox")
		await search.fill(kept)
		await expect(page.getByRole("main").getByText(kept, { exact: true }).first()).toBeVisible()
		await expect(page.getByRole("main").getByText(dropped, { exact: true })).toHaveCount(0)
		await search.fill("no-such-item")
		await expect(
			page.getByText(new RegExp(`No ${noun} match your search\\.`, "i")),
		).toBeVisible()
		await search.fill("")
		await expect(
			page.getByRole("main").getByText(dropped, { exact: true }).first(),
		).toBeVisible()
	}
})

// Locations under Malaysia, beside the populated scenario's Singapore ones.
function locationFixture() {
	const base = fixture("populated")
	const record = (
		id: string,
		title: string,
		location_id: string,
		to_location_id: string | null,
	) => ({
		id,
		title,
		people: [],
		location_id,
		to_location_id,
		description: null,
		datetime: "2026-10-14 15:00",
		amount: -20,
		category_id: IDS.categories.dining,
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	})
	return fixture("populated", {
		locations: [
			...(base.stores.locations ?? []),
			{ id: "l-my", name: "Malaysia", type: "country", parent_id: null },
			{ id: "l-jb", name: "Johor Bahru", type: "city", parent_id: "l-my" },
			{ id: "l-mall", name: "Paradigm Mall", type: "area", parent_id: "l-jb" },
			{ id: "l-camp5", name: "Camp5", type: "place", parent_id: "l-mall" },
			{ id: "l-timah", name: "Bukit Timah", type: "area", parent_id: "t1-l-sg-city" },
			{ id: "l-home", name: "Home", type: "place", parent_id: "l-timah" },
		],
		records: [
			...(base.stores.records ?? []),
			record("r-climb", "Camp5 Climb", "l-camp5", null),
			record("r-taxi", "Grab to Mall", "l-home", "l-mall"),
		],
	})
}

test("Locations: rows keep the Place and Area, the preview reads plainly, and the filter narrows to a Location", async ({
	page,
}) => {
	await seed(page, locationFixture())
	await page.goto("/records")
	const main = page.getByRole("main")
	await expect(main).toContainText("@ Camp5, Paradigm Mall")
	await expect(main).toContainText("@ Home, Bukit Timah → Paradigm Mall")
	await expect(main).not.toContainText("Johor Bahru")
	await expect(
		main
			.getByTitle("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
			.filter({ visible: true })
			.first(),
	).toBeVisible()
	await openRecord(page, "Camp5 Climb").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toContainText("Camp5, Paradigm Mall")
	await expect(preview).toContainText("Johor Bahru, Malaysia")
	await expect(preview.getByRole("link", { name: /Camp5|Johor/ })).toHaveCount(0)
	await page.keyboard.press("Escape")
	const filters = await openFilters(page)
	await filters.getByRole("button", { name: "Any Location", exact: true }).click()
	await page.getByPlaceholder("Search Locations...").fill("Paradigm")
	await page.getByRole("option").filter({ hasText: "Paradigm Mall" }).click()
	await expect(page).toHaveURL(/location=l-mall/)
	await closeFilters(page)
	// The climb is inside the mall and the taxi goes to it.
	await expect(openRecord(page, "Camp5 Climb")).toBeVisible()
	await expect(openRecord(page, "Grab to Mall")).toBeVisible()
	await expect(openRecord(page, "FairPrice Run")).toHaveCount(0)
})

test("Location filter: searching a City keeps the tree, with the City under its Country and its Places nested under it (D-072)", async ({
	page,
}) => {
	await seed(page, locationFixture())
	await page.goto("/records")
	const filters = await openFilters(page)
	await filters.getByRole("button", { name: "Any Location", exact: true }).click()
	const search = page.getByPlaceholder("Search Locations...")
	const option = (name: string) => page.getByRole("option").filter({ hasText: name })
	const left = async (name: string) => {
		const label = option(name).getByText(name, { exact: true })
		return (await box(label)).x
	}
	await search.fill("Johor Bahru")
	for (const name of ["Malaysia", "Johor Bahru", "Paradigm Mall", "Camp5"])
		await expect(option(name)).toBeVisible()
	await expect(option("Singapore")).toHaveCount(0)
	await expect(option("Bedok")).toHaveCount(0)
	const [country, city, area, place] = [
		await left("Malaysia"),
		await left("Johor Bahru"),
		await left("Paradigm Mall"),
		await left("Camp5"),
	]
	expect(city, "the City sits inside its Country").toBeGreaterThan(country)
	expect(area, "the Area sits inside the City").toBeGreaterThan(city)
	expect(place, "the Place sits inside the Area").toBeGreaterThan(area)
	// The same tree when the match is a Country.
	await search.fill("Singapore")
	for (const name of ["Bukit Timah", "Home", "Bedok"]) await expect(option(name)).toBeVisible()
	await expect(option("Malaysia")).toHaveCount(0)
})

test("Allocate: a day header totals what is left to allocate and says it covers the page", async ({
	page,
}) => {
	const base = fixture("populated")
	// A -$60.00 Statement with -$25.00 allocated leaves -$35.00 to allocate.
	await seed(
		page,
		fixture("populated", {
			statements: [
				...(base.stores.statements ?? []),
				{
					id: "s-part",
					account_id: IDS.accounts.dbs,
					datetime: "2026-10-14 12:00",
					description: "Partly allocated groceries",
					amount: -60,
					index: 1,
					is_pending: 0,
				},
			],
			allocations: [
				...(base.stores.allocations ?? []),
				{ statement_id: "s-part", record_id: IDS.records.groceries, amount: -25 },
			],
		}),
	)
	await page.goto("/allocator?start_date=2026-10-14&end_date=2026-10-14")
	const total = page.getByTitle("Left to allocate on this page").filter({ visible: true })
	await expect(total).toHaveText("-$35.00")
	await expect(
		page.getByText("To allocate", { exact: true }).filter({ visible: true }),
	).toHaveCount(1)
})

// ---------------------------------------------------------------------------------------------
// Row motion. A tall viewport shows more than twelve rows. The recordings follow what a person
// sees (each row's painted opacity and offset), not the element the app animates; see
// paintedRows. A row is a table row that holds a link: a Record or a Statement. Day headers
// hold no link.

const rows = (page: Page) =>
	page
		.getByRole("main")
		.getByRole("row")
		.filter({ has: page.getByRole("link") })

async function tall(page: Page) {
	await seed(page, fixture("dense"))
	await page.setViewportSize({ width: 1920, height: 1440 })
}

/** When a recording first shows visible progress. */
const arrival = (sample: PaintedSample) =>
	sample.frames.find(frame => frame.opacity > 0.05)?.time ?? Number.NaN

test("dense lists: Records, Statements and Allocate rows enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	test.setTimeout(180_000)
	await tall(page)
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		// Dense has 60 Records and 63 Statements; a tall screen shows more than twelve of each.
		// Allocate lists only the few unallocated Statements.
		for (const [name, minimum] of [
			["Records", 13],
			["Statements", 13],
			["Workflows", 2],
		] as const) {
			await page.goto("/accounts")
			await expect(pageHeading(page)).toBeVisible()
			const samples = await paintedRows(page, rows(page), () =>
				page.getByRole("link", { name, exact: true }).first().click(),
			)
			if (reducedMotion === "reduce") expectPaintedStill(samples, 2)
			else expectVisibleRowCascade(asRowSamples(samples), minimum)
		}
	}
})

test("dense lists: the Records sheet's rows enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	test.setTimeout(180_000)
	await tall(page)
	// Each row of the sheet is the link that opens its Record; the footer's link is not a row.
	const sheetRows = page
		.getByRole("dialog", { name: "Records", exact: true })
		.getByRole("link", { name: /^Open (?!in Records$)/ })
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		// September is past, so no row sits in the sheet's dimmed "Later this month" section.
		await page.goto("/?month=September&year=2026")
		await expect(pageHeading(page)).toBeVisible()
		const samples = await paintedRows(page, sheetRows, () =>
			page
				.getByRole("main")
				.getByRole("link", { name: "View Total spending Records", exact: true })
				.click(),
		)
		// Every row the sheet shows enters. Dense has too few spending Records in September to pass
		// twelve; the rows' delays do not depend on how many there are, which the lists above prove.
		const shown = await sheetRows.filter({ visible: true }).count()
		expect(shown, "the sheet shows the month's spending Records").toBeGreaterThanOrEqual(5)
		expect(samples, "every row on screen is recorded").toHaveLength(shown)
		if (reducedMotion === "reduce") expectPaintedStill(samples, shown)
		else expectVisibleRowCascade(asRowSamples(samples), shown)
	}
})

test("dense lists: the Records sheet's future-dated Records enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	test.setTimeout(180_000)
	await tall(page)
	// With today in September, every October Record is future-dated: the sheet lists them in
	// their own section, which the app dims to 80%.
	await setDateOnly(page, new Date("2026-09-15T12:00:00+08:00"))
	const sheet = page.getByRole("dialog", { name: "Records", exact: true })
	const sheetRows = sheet.getByRole("link", { name: /^Open (?!in Records$)/ })
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/?month=October&year=2026")
		await expect(pageHeading(page)).toBeVisible()
		const samples = await paintedRows(page, sheetRows, () =>
			page
				.getByRole("main")
				.getByRole("link", { name: /^Review \d+ future-dated Records?$/ })
				.click(),
		)
		await expect(sheet.getByRole("heading", { name: "Future-dated Records" })).toBeVisible()
		// October holds more future-dated Records than the sheet shows at once; those on screen
		// are recorded, and a tall screen shows more than twelve of them.
		expect(samples.length, "more than twelve rows on screen").toBeGreaterThan(12)
		// The section's dimming is on purpose and the rows rest at it; read each row against that.
		// The last frame can land just before a slow runner finishes the entrance (0.795 in CI), so
		// it is read to within 0.05: still far from an undimmed row at 1.
		for (const sample of samples)
			expect(sample.frames.at(-1)?.opacity, `${sample.text}: dimmed to 80%`).toBeCloseTo(
				0.8,
				1,
			)
		const undimmed = samples.map(sample => ({
			...sample,
			frames: sample.frames.map(frame => ({
				...frame,
				opacity: Math.min(1, frame.opacity / 0.8),
			})),
		}))
		if (reducedMotion === "reduce") expectPaintedStill(undimmed, 13)
		else expectVisibleRowCascade(asRowSamples(undimmed), 13)
	}
})

test("Replace pending queue: dense queue rows enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	await tall(page)
	// Each queue row is the button that picks a Pending Statement.
	const queue = page
		.getByRole("region", { name: "Pending Statements", exact: true })
		.getByRole("button", { name: /^Dense pending \d+ / })
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/allocator")
		await expect(pageHeading(page)).toBeVisible()
		const samples = await paintedRows(page, queue, () =>
			page
				.getByRole("navigation", { name: "Workflow views" })
				.getByRole("link", { name: "Replace Pending", exact: true })
				.click(),
		)
		// Every queue row on screen enters, not only some of them.
		const shown = await queue.filter({ visible: true }).count()
		expect(shown, "several queue rows show").toBeGreaterThanOrEqual(2)
		expect(samples, "every queue row on screen is recorded").toHaveLength(shown)
		if (reducedMotion === "reduce") expectPaintedStill(samples, shown)
		else expectVisibleRowCascade(asRowSamples(samples), shown)
	}
})

test("Records table: day headers enter with their grouped Records", { tag: "@motion" }, async ({
	page,
}) => {
	await tall(page)
	await page.goto("/accounts")
	await expect(pageHeading(page)).toBeVisible()
	// Each day header's "N Records" count, recorded with the rows.
	const days = page.getByRole("main").getByText(/^\d+ records?$/i)
	const samples = await paintedRows(page, rows(page).or(days), () =>
		page.getByRole("link", { name: "Records", exact: true }).first().click(),
	)
	const isDay = (sample: PaintedSample) => /^\d+ records?$/i.test(sample.text)
	const headers = samples.filter(isDay)
	expect(headers.length, "several day headers on screen").toBeGreaterThanOrEqual(2)
	// Headers enter as a cascade of their own...
	expectVisibleRowCascade(asRowSamples(headers), 2)
	// ...in step with their Records: each header enters no later than the Records under it,
	// and they enter no later than the next header.
	for (const header of headers) {
		const index = samples.indexOf(header)
		const next = samples.slice(index + 1).findIndex(isDay)
		const group = samples.slice(index + 1, next === -1 ? undefined : index + 1 + next)
		// The last header on screen may have its Records below the fold.
		if (next === -1 && group.length === 0) continue
		expect(group.length, `${header.text}: has Records`).toBeGreaterThan(0)
		for (const record of group)
			expect(
				arrival(record) - arrival(header),
				`${record.text} enters after ${header.text}`,
			).toBeGreaterThanOrEqual(0)
		const following = next === -1 ? undefined : samples[index + 1 + next]
		if (following)
			for (const record of group)
				expect(
					arrival(following) - arrival(record),
					`${following.text} enters after ${record.text}`,
				).toBeGreaterThanOrEqual(0)
	}
})

test("list refilter: changed results enter with the row entrance, including from no results", {
	tag: "@motion",
}, async ({ page }) => {
	test.setTimeout(120_000)
	await tall(page)
	for (const [route, search] of [
		["/records", RECORD_SEARCH],
		["/statements", STATEMENT_SEARCH],
	] as const) {
		await page.goto(`${route}?query=Dense+Record+1&per_page=100`)
		await expect(
			page
				.getByRole("link", { name: /Dense Record 1/ })
				.filter({ visible: true })
				.first(),
		).toBeVisible()
		await settle(page)
		const changed = await paintedRows(
			page,
			rows(page),
			() => page.getByPlaceholder(search).fill("Dense Record 2"),
			{ fresh: true },
		)
		expectVisibleRowCascade(asRowSamples(changed), 2)
		await page.goto(`${route}?query=no-such-result&per_page=100`)
		await expect(
			page.getByText(/^No (Records|Statements) found\.$/).filter({ visible: true }),
		).toBeVisible()
		const fromNothing = await paintedRows(page, rows(page), () =>
			page.getByPlaceholder(search).fill(""),
		)
		expectVisibleRowCascade(asRowSamples(fromNothing), 2)
	}
})

test("list paging: a new page fades in without restarting the rise", { tag: "@motion" }, async ({
	page,
}) => {
	await tall(page)
	for (const route of ["/records", "/statements"]) {
		await page.goto(`${route}?per_page=5`)
		await expect(page.getByText(/^Showing 5 of \d+ (Records|Statements)\.$/)).toBeVisible()
		await settle(page)
		const samples = await paintedRows(
			page,
			rows(page),
			() => page.getByRole("link", { name: "Go to next page" }).click(),
			{ fresh: true },
		)
		expect(samples).toHaveLength(5)
		for (const sample of samples) {
			expect(sample.frames[0]?.opacity, "the new page fades in").toBeLessThan(0.95)
			expect(sample.frames.at(-1)?.opacity).toBeGreaterThan(0.99)
			expect(restsThroughout(sample), "rows do not rise again").toBe(true)
		}
	}
})

test("list refilter: rows narrowed mid-rise settle back in line", { tag: "@motion" }, async ({
	page,
}) => {
	await tall(page)
	const url = "/records?query=Dense+Record+1&per_page=100"
	// Where the rows rest when nothing interrupts them.
	await page.goto(url)
	await expect(openRecord(page, "Dense Record 1")).toBeVisible()
	await settle(page)
	const resting = await restingBoxes(page)
	expect(resting.length).toBeGreaterThanOrEqual(2)

	await page.goto("/records?query=no-such-result&per_page=100")
	await expect(page.getByText("No Records found.").filter({ visible: true })).toBeVisible()
	const search = page.getByPlaceholder(RECORD_SEARCH)
	// Clear the search, and narrow it again on the first frame something is still rising.
	await search.fill("")
	await search.evaluate((input: HTMLInputElement) => {
		const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
		return new Promise<void>(resolve => {
			// Rising: a Record link's painted position moves between two frames.
			let last = new Map<string, number>()
			const rising = () => {
				const now = new Map<string, number>()
				let moved = false
				for (const link of document.querySelectorAll('[aria-label^="Open "]')) {
					if (!(link instanceof HTMLAnchorElement)) continue
					const name = link.getAttribute("aria-label") ?? ""
					const y = link.getBoundingClientRect().y
					const before = last.get(name)
					if (before !== undefined && Math.abs(before - y) > 0.5) moved = true
					now.set(name, y)
				}
				last = now
				return moved
			}
			const tick = () => {
				if (!rising()) {
					requestAnimationFrame(tick)
					return
				}
				set?.call(input, "Dense Record 1")
				input.dispatchEvent(new Event("input", { bubbles: true }))
				resolve()
			}
			requestAnimationFrame(tick)
		})
	})
	await expect(page).toHaveURL(/query=Dense(\+|%20)Record(\+|%20)1/)
	await settle(page)
	expect(await restingBoxes(page), "every row rests where it would uninterrupted").toEqual(
		resting,
	)
})

test("search shortcut: Cmd+F and Ctrl+F focus and select the open sheet or page search box, and leave pages without one to browser find (D-105)", async ({
	page,
}) => {
	const pressFind = async (shortcut: "Control+f" | "Meta+f") => {
		await page.evaluate(() => {
			Reflect.set(window, "__findPrevented", null)
			const onKey = (event: KeyboardEvent) => {
				if (event.key.toLowerCase() === "f" && (event.metaKey || event.ctrlKey)) {
					Reflect.set(window, "__findPrevented", event.defaultPrevented)
					window.removeEventListener("keydown", onKey)
				}
			}
			window.addEventListener("keydown", onKey)
		})
		await page.keyboard.press(shortcut)
		return page.evaluate(() => Reflect.get(window, "__findPrevented") as boolean | null)
	}

	const selectedText = (locator: ReturnType<Page["getByRole"]>) =>
		locator.evaluate(element => {
			const input = element as HTMLInputElement
			return input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0)
		})

	await test.step("focuses and selects the page search box on Records", async () => {
		await page.goto("/records")
		const search = page.getByPlaceholder(RECORD_SEARCH)
		await expect(search).toBeVisible()
		await search.fill("Fair")
		await page.getByRole("button", { name: "Create Record", exact: true }).focus()
		expect(await pressFind("Control+f")).toBe(true)
		await expect(search).toBeFocused()
		expect(await selectedText(search)).toBe("Fair")

		await page.getByRole("button", { name: "Create Record", exact: true }).focus()
		expect(await pressFind("Meta+f")).toBe(true)
		await expect(search).toBeFocused()
		expect(await selectedText(search)).toBe("Fair")
	})

	await test.step("focuses the open sheet search box over a page that also has one", async () => {
		await page.goto("/allocator")
		await page
			.getByRole("main")
			.getByRole("checkbox", { name: /^Select Statement / })
			.filter({ visible: true })
			.first()
			.click()
		await page
			.getByRole("button", { name: "Allocate to Incomplete Record", exact: true })
			.click()
		const sheet = page.getByRole("dialog", {
			name: "Allocate to Incomplete Record",
			exact: true,
		})
		const sheetSearch = sheet.getByRole("searchbox", { name: "Search Records", exact: true })
		await expect(sheetSearch).toBeVisible()
		await sheetSearch.fill("Grocer")
		await sheet.getByRole("button", { name: "Close", exact: true }).focus()
		expect(await pressFind("Meta+f")).toBe(true)
		await expect(sheetSearch).toBeFocused()
		expect(await selectedText(sheetSearch)).toBe("Grocer")
	})

	await test.step("focuses the open sheet search box on Budget detail, then lets browser find run once closed", async () => {
		await page.goto(`/budgets/${IDS.budgets.manual}`)
		await page.getByRole("button", { name: "Attach Records", exact: true }).click()
		const sheet = page.getByRole("dialog", { name: "Attach Records to Budget", exact: true })
		const sheetSearch = sheet.getByRole("searchbox", { name: "Search Records", exact: true })
		await expect(sheetSearch).toBeVisible()
		await sheetSearch.fill("Hawker")
		await sheet.getByRole("button", { name: "Close", exact: true }).focus()
		expect(await pressFind("Control+f")).toBe(true)
		await expect(sheetSearch).toBeFocused()
		expect(await selectedText(sheetSearch)).toBe("Hawker")

		await sheet.getByRole("button", { name: "Close", exact: true }).click()
		await expect(sheet).toHaveCount(0)
		expect(await pressFind("Control+f")).toBe(false)
	})

	await test.step("focuses Fix Duplicates search box and leaves Dashboard without one to browser find", async () => {
		await page.goto("/allocator/duplicates")
		const dupSearch = page.getByRole("textbox", {
			name: "Search Statement descriptions",
			exact: true,
		})
		await expect(dupSearch).toBeVisible()
		await dupSearch.fill("DONKI")
		await page.getByRole("radio", { name: "Suggested", exact: true }).focus()
		expect(await pressFind("Control+f")).toBe(true)
		await expect(dupSearch).toBeFocused()
		expect(await selectedText(dupSearch)).toBe("DONKI")

		await page.goto("/")
		await expect(pageHeading(page)).toBeVisible()
		expect(await pressFind("Control+f")).toBe(false)
		expect(await pressFind("Meta+f")).toBe(false)
	})
})

test("virtualised Records sheet: mounts only rows near the viewport, keeps accessible counts, and opens scrolled rows", async ({
	page,
}) => {
	const base = fixture("populated")
	const many = Array.from({ length: 120 }, (_, i) => {
		const n = i + 1
		const day = String((i % 15) + 1).padStart(2, "0")
		const hour = String(8 + (i % 12)).padStart(2, "0")
		const minute = String(i % 60).padStart(2, "0")
		return {
			id: `virt-r-${String(n).padStart(3, "0")}`,
			title: `Virt Record ${String(n).padStart(3, "0")}`,
			amount: -12.5,
			datetime: `2026-10-${day} ${hour}:${minute}`,
			category_id: IDS.categories.groceries,
			description: "",
			people: [],
			location_id: null,
			to_location_id: null,
			treatment_choice: { kind: "category" },
			monthly_budget_choice: { kind: "category" },
			revision: 1,
		}
	})
	await seed(page, {
		...base,
		stores: { ...base.stores, records: many, allocations: [], budget_records: [] },
	})
	await page.goto("/?month=October&year=2026&records=1")
	const sheet = page.getByRole("dialog", { name: "Records", exact: true })
	await expect(sheet).toContainText("120 Records")
	const links = sheet.getByRole("link", { name: /^Open Virt Record / })
	await expect(links.first()).toBeVisible()

	const mounted = await links.count()
	expect(mounted).toBeGreaterThan(5)
	expect(mounted).toBeLessThan(60)

	// 120 Records across 15 days = 135 listitems (15 day headers + 120 rows).
	const items = sheet.getByRole("listitem")
	await expect(items.first()).toHaveAttribute("aria-setsize", "135")
	await expect(items.first()).toHaveAttribute("aria-posinset", "1")

	// Scroll to the bottom of the sheet and open the oldest Record.
	await sheet.getByRole("list").evaluate(el => {
		let scroller: HTMLElement | null = el.parentElement
		while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
			scroller = scroller.parentElement
		}
		if (scroller) scroller.scrollTop = scroller.scrollHeight
	})
	const oldest = sheet.getByRole("link", { name: "Open Virt Record 001", exact: true })
	await expect(oldest).toBeVisible()
	await oldest.click()
	await expect(page.getByRole("dialog", { name: "Record", exact: true })).toContainText(
		"Virt Record 001",
	)
})

/** Attaches 120 Records over 15 days to the manual Budget, enough to virtualise its table. */
async function seedLongBudget(page: Page) {
	const base = fixture("populated")
	const many = Array.from({ length: 120 }, (_, i) => {
		const n = i + 1
		const day = String((i % 15) + 1).padStart(2, "0")
		const hour = String(8 + (i % 12)).padStart(2, "0")
		const minute = String(i % 60).padStart(2, "0")
		return {
			id: `bvirt-r-${String(n).padStart(3, "0")}`,
			title: `Budget Virt ${String(n).padStart(3, "0")}`,
			amount: -10,
			datetime: `2026-10-${day} ${hour}:${minute}`,
			category_id: IDS.categories.groceries,
			description: "",
			people: [],
			location_id: null,
			to_location_id: null,
			treatment_choice: { kind: "category" },
			monthly_budget_choice: { kind: "category" },
			revision: 1,
		}
	})
	await seed(page, {
		...base,
		stores: {
			...base.stores,
			records: many,
			allocations: [],
			budget_records: many.map(r => ({ budget_id: IDS.budgets.manual, record_id: r.id })),
		},
	})
}

test("virtualised Budget detail and Budget Records sheet: mounts only rows near the viewport, keeps accessible counts and selection across off-screen rows", async ({
	page,
	isMobile,
}) => {
	await seedLongBudget(page)
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	const main = page.getByRole("main")
	const links = main.getByRole("link", { name: /^Open Budget Virt / })
	await expect(links.first()).toBeVisible()

	const mounted = await links.count()
	expect(mounted).toBeGreaterThan(5)
	expect(mounted).toBeLessThan(60)

	// 120 Records across 15 days = 135 items (+ 1 header row in desktop table mode).
	if (isMobile) {
		await expect(main.getByRole("listitem").first()).toHaveAttribute("aria-setsize", "135")
	} else {
		await expect(main.getByRole("table")).toHaveAttribute("aria-rowcount", "136")
	}

	// Select all covers all 120 attached Records, including off-screen rows.
	await main
		.getByRole("checkbox", { name: "Select all attached Records", exact: true })
		.filter({ visible: true })
		.click()
	await expect(page.getByText("120 selected · -$1,200.00", { exact: true })).toBeVisible()

	// Scroll to the bottom of the page: the oldest row mounts already checked.
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
	const oldestBox = main.getByRole("checkbox", { name: "Select Budget Virt 001", exact: true })
	await expect(oldestBox).toBeVisible()
	await expect(oldestBox).toBeChecked()

	// Budget Records sheet (category drill) also virtualises its 120 rows.
	await page.evaluate(() => window.scrollTo(0, 0))
	await main.getByRole("link", { name: /^Groceries / }).click()
	const sheet = page.getByRole("dialog", { name: "Groceries", exact: true })
	const sheetLinks = sheet.getByRole("link", { name: /^Open Budget Virt / })
	await expect(sheetLinks.first()).toBeVisible()
	expect(await sheetLinks.count()).toBeLessThan(60)
	await expect(sheet.getByRole("listitem").first()).toHaveAttribute("aria-setsize", "135")
	await sheet.getByRole("list").evaluate(el => {
		let scroller: HTMLElement | null = el.parentElement
		while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
			scroller = scroller.parentElement
		}
		if (scroller) scroller.scrollTop = scroller.scrollHeight
	})
	await expect(
		sheet.getByRole("link", { name: "Open Budget Virt 001", exact: true }),
	).toBeVisible()
})

/** A page in WebKit, at the project's size, for faults Chromium does not show. */
async function openWebKit({ webkit }: PlaywrightWorkerArgs["playwright"]) {
	const browser = await webkit.launch()
	const { baseURL, colorScheme, locale, timezoneId, viewport, isMobile, hasTouch } =
		test.info().project.use
	const context = await browser.newContext({
		baseURL,
		colorScheme,
		locale,
		timezoneId,
		viewport,
		isMobile,
		hasTouch,
	})
	const page = await context.newPage()
	await setDateOnly(page, NOW)
	return page
}

async function openLongBudgetInWebKit(playwright: PlaywrightWorkerArgs["playwright"]) {
	const page = await openWebKit(playwright)
	await seedLongBudget(page)
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	const newest = page.getByRole("main").getByRole("link", { name: "Open Budget Virt 120" })
	await expect(newest).toBeVisible()
	await settle(page)
	return page
}

/** Runs in the browser: scrolls what holds `list` to its end in steps, listing each step back up. */
async function scrollDown(list: Element) {
	let scroller = list.parentElement ?? list
	while (scroller.parentElement && scroller.scrollHeight <= scroller.clientHeight)
		scroller = scroller.parentElement
	const jumps: string[] = []
	for (let step = 0; step < 60; step++) {
		const from = scroller.scrollTop
		scroller.scrollBy(0, 300)
		for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
		if (scroller.scrollTop < from - 20) jumps.push(`${from} to ${scroller.scrollTop}`)
	}
	return jumps
}

test("virtualised Budget detail: in WebKit, scrolling down never jumps back up and reaches the oldest Record", async ({
	playwright,
	isMobile,
}) => {
	const page = await openLongBudgetInWebKit(playwright)
	const main = page.getByRole("main")
	const oldest = page.getByRole("link", { name: "Open Budget Virt 001", exact: true })
	const list = isMobile ? main.getByRole("list").first() : main.getByRole("table")

	expect(await list.evaluate(scrollDown)).toEqual([])
	await expect(oldest).toBeInViewport()

	await page.reload()
	await expect(main.getByRole("link", { name: "Open Budget Virt 120" })).toBeVisible()
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
	await expect(oldest).toBeInViewport()

	await page.context().browser()?.close()
})

test("virtualised Budget Records sheet: in WebKit, scrolling down never jumps back up and reaches the oldest Record", async ({
	playwright,
}) => {
	const page = await openLongBudgetInWebKit(playwright)
	await page
		.getByRole("main")
		.getByRole("link", { name: /^Groceries / })
		.click()
	const sheet = page.getByRole("dialog", { name: "Groceries", exact: true })
	await expect(sheet.getByRole("link", { name: "Open Budget Virt 120" })).toBeVisible()
	await settle(page)
	expect(await sheet.getByRole("list").evaluate(scrollDown)).toEqual([])
	await expect(
		sheet.getByRole("link", { name: "Open Budget Virt 001", exact: true }),
	).toBeInViewport()
	await page.context().browser()?.close()
})

test("virtualised Budget detail: in WebKit, dragging the scrollbar leaves the page where it was dragged", async ({
	playwright,
}) => {
	const page = await openLongBudgetInWebKit(playwright)
	const missed = await page.evaluate(async () => {
		const scroller = document.documentElement
		const strays: string[] = []
		for (let step = 0; step <= 60; step++) {
			const part = step <= 30 ? step / 30 : 2 - step / 30
			const to = Math.round((scroller.scrollHeight - scroller.clientHeight) * part)
			scroller.scrollTop = to
			for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
			const end = scroller.scrollHeight - scroller.clientHeight
			if (Math.abs(scroller.scrollTop - Math.min(to, end)) > 20)
				strays.push(`${to} went to ${scroller.scrollTop}`)
		}
		return strays
	})
	expect(missed).toEqual([])
	await page.context().browser()?.close()
})

test("virtualised Budget detail: in WebKit, the End key reaches the oldest Record", async ({
	playwright,
}) => {
	const page = await openLongBudgetInWebKit(playwright)
	await page.keyboard.press("End")
	await expect(
		page.getByRole("link", { name: "Open Budget Virt 001", exact: true }),
	).toBeInViewport()
	await page.context().browser()?.close()
})

test("virtualised Budget detail: a printed Budget holds every Record, in the layout its paper has room for, and the page keeps its place and focus", async ({
	page,
}) => {
	await seedLongBudget(page)
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	const main = page.getByRole("main")
	const links = main.getByRole("link", { name: /^Open Budget Virt / })
	await expect(links.first()).toBeVisible()
	await settle(page)
	expect(await links.count()).toBeLessThan(60)
	await page.evaluate(() => window.scrollTo(0, 1500))
	await settle(page)
	const row = links.filter({ visible: true }).nth(12)
	const name = (await row.getAttribute("aria-label")) ?? ""
	await row.focus()
	const place = await page.evaluate(() => window.scrollY)
	await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")))
	// Read at once: the browser takes its picture right after the event, before any fade ends.
	const painted = await links.evaluateAll(
		rows =>
			rows.filter(row => {
				for (let at: Element | null = row; at; at = at.parentElement)
					if (Number(getComputedStyle(at).opacity) < 1) return false
				return true
			}).length,
	)
	expect(painted).toBe(120)
	await page.evaluate(() => window.dispatchEvent(new Event("afterprint")))
	await expect.poll(() => links.count()).toBeLessThan(60)

	await page.pdf({ format: "A4" })
	await expect(main.getByRole("link", { name, exact: true })).toBeFocused()
	const moved = await page.evaluate(was => Math.abs(window.scrollY - was), place)
	expect(moved).toBeLessThan(60)

	await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")))
	for (const [width, isTable] of [
		[794, false],
		[1587, true],
	] as const) {
		await page.setViewportSize({ width, height: 1123 })
		await expect(main.getByRole("columnheader", { name: "Time" })).toHaveCount(isTable ? 1 : 0)
		await expect(links).toHaveCount(120)
	}
})

test("Account Statements: Back, through a search made on the next page, returns to where the first page was scrolled", async ({
	page,
}) => {
	// The second page is short, so a first page that arrives late cannot hold the old position.
	const statements = (fixture("dense").stores.statements ?? []).slice(0, 30)
	const account = String(statements[0]?.account_id)
	await seed(
		page,
		fixture("dense", { statements: statements.map(s => ({ ...s, account_id: account })) }),
	)
	await page.goto(`/accounts/${account}?per_page=25&page=1`)
	const main = page.getByRole("main")
	await expect(main.getByText(/Showing 25 of/).filter({ visible: true })).toBeVisible()
	await settle(page)
	const bottom = await page.evaluate(() => {
		window.scrollTo(0, document.documentElement.scrollHeight)
		return window.scrollY
	})
	expect(bottom).toBeGreaterThan(300)
	await page.getByRole("link", { name: "Go to next page" }).click()
	await expect(page).toHaveURL(/[?&]page=2/)
	await settle(page)
	const search = page.getByPlaceholder("Search Statements...").filter({ visible: true })
	await search.fill("zzzz")
	await expect(page).toHaveURL(/query=zzzz/)
	await expect(main.getByText(/Showing 0 of/).filter({ visible: true })).toBeVisible()
	await page.goBack()
	await expect(page).toHaveURL(/[?&]page=2/)
	await page.goBack()
	await expect(page).toHaveURL(/[?&]page=1/)
	await settle(page)
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(bottom - 2)
})

test("list search: typed before a page change has finished, it wins, and one Back returns to the page before", async ({
	page,
}) => {
	const statements = (fixture("dense").stores.statements ?? []).slice(0, 30)
	const account = String(statements[0]?.account_id)
	await seed(
		page,
		fixture("dense", { statements: statements.map(s => ({ ...s, account_id: account })) }),
	)
	for (const [path, placeholder] of [
		["/records", RECORD_SEARCH],
		[`/accounts/${account}`, "Search Statements..."],
	] as const) {
		await page.goto(`${path}?per_page=10&page=1`)
		const summary = page
			.getByRole("main")
			.getByText(/^Showing \d+ of/)
			.filter({ visible: true })
		await expect(summary).toHaveText(/^Showing 10 of/)
		await settle(page)
		const next = page.getByRole("link", { name: "Go to next page" })
		const search = page.getByPlaceholder(placeholder).filter({ visible: true })
		const entries = await page.evaluate(() => history.length)
		// Both in one task: a person is only this quick on a slow device or connection.
		await next.evaluate(
			(link, box) => {
				if (!(link instanceof HTMLElement) || !(box instanceof HTMLInputElement)) return
				link.click()
				box.focus()
				box.select()
				document.execCommand("insertText", false, "zzzz")
			},
			await search.elementHandle(),
		)
		await expect(summary).toHaveText(/^Showing 0 of/)
		await page.waitForTimeout(500)
		await expect(summary).toHaveText(/^Showing 0 of/)
		await expect(page).toHaveURL(/query=zzzz/)
		expect(await page.evaluate(() => history.length)).toBe(entries + 1)
		await page.goBack()
		await expect(page).toHaveURL(/[?&]page=1/)
		await expect(summary).toHaveText(/^Showing 10 of/)
	}
})

test("list pagination: in WebKit, Back returns to where the page before was scrolled", async ({
	playwright,
	isMobile,
}) => {
	const page = await openWebKit(playwright)
	await seed(page, fixture("dense"))
	for (const [path, link] of [
		["/records", /^Open /],
		["/statements", /./],
	] as const) {
		await page.goto(`${path}?per_page=25&page=1`)
		await expect(page.getByRole("main").getByRole("link", { name: link }).first()).toBeVisible()
		await settle(page)
		const next = page.getByRole("link", { name: "Go to next page" })
		await next.scrollIntoViewIfNeeded()
		const scrolled = await page.evaluate(() => {
			window.scrollTo(0, document.documentElement.scrollHeight)
			return window.scrollY
		})
		expect(scrolled, path).toBeGreaterThan(300)
		await (isMobile ? next.tap() : next.click())
		await expect(page.getByText(/Showing \d+ of/).filter({ visible: true })).toBeVisible()
		await expect(page).toHaveURL(/[?&]page=2/)
		await settle(page)
		await page.goBack()
		await expect(page).toHaveURL(/[?&]page=1/)
		await settle(page)
		await expect
			.poll(() => page.evaluate(() => window.scrollY), path)
			.toBeGreaterThan(scrolled - 60)
	}
	await page.context().browser()?.close()
})

test("virtualised Records sheet: after a Record near the top was opened and closed, the scroll keys still work far down the list", async ({
	page,
	isMobile,
}) => {
	test.skip(isMobile, "A phone has no scroll keys.")
	await seedLongBudget(page)
	await page.goto("/?month=October&year=2026&records=1")
	const sheet = page.getByRole("dialog", { name: "Records", exact: true })
	const row = sheet.getByRole("link", { name: /^Open Budget Virt / }).nth(1)
	await expect(row).toBeVisible()
	await settle(page)
	await row.click()
	await expect(page.getByRole("dialog", { name: "Record", exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog", { name: "Record", exact: true })).toHaveCount(0)
	await expect(row).toBeFocused()

	const scrollTop = () =>
		sheet.getByRole("list").evaluate(list => {
			let scroller = list.parentElement
			while (scroller && scroller.scrollHeight <= scroller.clientHeight)
				scroller = scroller.parentElement
			return scroller?.scrollTop ?? 0
		})
	await sheet.getByRole("list").hover()
	await expect
		.poll(async () => {
			await page.mouse.wheel(0, 500)
			return scrollTop()
		})
		.toBeGreaterThan(3000)
	await settle(page)
	const before = await scrollTop()
	await page.keyboard.press("PageDown")
	await expect.poll(scrollTop).toBeGreaterThan(before + 100)
})

test("virtualised Budget detail: after a Record far down is deleted, focus goes to the Record after it", async ({
	page,
}) => {
	await seedLongBudget(page)
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	const links = page
		.getByRole("main")
		.getByRole("link", { name: /^Open Budget Virt / })
		.filter({ visible: true })
	await expect(links.first()).toBeVisible()
	await page.evaluate(() => window.scrollTo(0, 2500))
	await settle(page)
	const row = links.nth(12)
	const after = (await links.nth(13).getAttribute("aria-label")) ?? ""
	await row.click()
	const dialog = page.getByRole("dialog")
	await dialog.getByRole("button", { name: "Edit", exact: true }).click()
	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	await dialog.getByRole("button", { name: "Yes, delete Record" }).click()
	await expect(dialog).toHaveCount(0)
	await expect(page.getByRole("link", { name: after, exact: true })).toBeFocused()
	await page.keyboard.press("Tab")
	const nextStop = await page.evaluate(() => {
		const box = document.activeElement?.getBoundingClientRect()
		return !!box && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight
	})
	expect(nextStop, "Tab goes on beside it").toBe(true)
})

test("virtualised Budget detail: rows that scroll into view appear in place, without replaying the list's entrance", async ({
	page,
}) => {
	await seedLongBudget(page)
	await page.goto(`/budgets/${IDS.budgets.manual}`)
	const main = page.getByRole("main")
	await expect(main.getByRole("link", { name: /^Open Budget Virt / }).first()).toBeVisible()
	await settle(page)

	const entrances = await page.evaluate(async () => {
		const seen: string[] = []
		const record = (event: AnimationEvent) => {
			if (event.animationName.startsWith("row-")) seen.push(event.animationName)
		}
		const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
		document.addEventListener("animationstart", record, true)
		// Small steps, so each row that mounts is rendered again while it is still on screen.
		for (let step = 0; step < 40; step++) {
			window.scrollBy(0, 60)
			await frame()
			await frame()
		}
		document.removeEventListener("animationstart", record, true)
		return { seen, scrolled: window.scrollY }
	})
	expect(entrances.scrolled, "the page scrolled past its first rows").toBeGreaterThan(1000)
	expect(entrances.seen).toEqual([])
})

/** Where each visible Record link sits, and the opacity a person sees, by its title. */
async function restingBoxes(page: Page) {
	const links = page.getByRole("link", { name: /^Open / }).filter({ visible: true })
	return links.evaluateAll(elements =>
		elements.map(element => {
			let opacity = 1
			for (let node: Element | null = element; node; node = node.parentElement)
				opacity *= Number(getComputedStyle(node).opacity)
			const rect = element.getBoundingClientRect()
			return {
				name: element.getAttribute("aria-label"),
				x: Math.round(rect.x),
				y: Math.round(rect.y),
				opacity: Math.round(opacity * 100) / 100,
			}
		}),
	)
}

test("list URL state: a search left behind by the sidebar stays gone when the list is opened again, and Back and Forward still restore it", async ({
	page,
	isMobile,
}) => {
	const search = page.getByPlaceholder(RECORD_SEARCH).filter({ visible: true })
	const open = async (name: string) => {
		if (isMobile) await page.getByRole("button", { name: "Toggle Sidebar" }).first().click()
		await page.getByRole("link", { name, exact: true }).filter({ visible: true }).click()
		await expect(pageHeading(page)).toHaveText(name)
	}
	const shows = async (query: string) => {
		await expect(page).toHaveURL(
			url => url.pathname === "/records" && (url.searchParams.get("query") ?? "") === query,
		)
		await expect(search).toHaveValue(query)
		await expect(page.getByText("FairPrice Run").filter({ visible: true })).toHaveCount(
			query ? 0 : 1,
		)
	}
	// The sidebar's own address, so opening the list again lands on the one its search started from.
	await page.goto("/accounts")
	await open("Records")
	await shows("")
	await search.fill("zzz")
	await shows("zzz")

	await open("Accounts")
	await open("Records")
	await shows("")

	await page.goBack()
	await expect(pageHeading(page)).toHaveText("Accounts")
	await page.goBack()
	await shows("zzz")
	await page.goForward()
	await page.goForward()
	await shows("")

	await search.fill("zzz")
	await shows("zzz")
	await open("Records")
	await shows("")
})
