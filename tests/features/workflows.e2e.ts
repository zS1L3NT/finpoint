// Workflows: Allocate to Records, Replace pending and Fix Duplicates, with their selections,
// reviews, searches and motion.
import type { Locator, Page } from "@playwright/test"
import { fixture, IDS, type Row } from "../fixtures"
import { expect, NOW, seed, test } from "../support/browser"
import { setDateOnly } from "../support/date-only"
import { expectModalEntrance, expectModalExit, expectModalMotion } from "../support/modal-motion"
import { expectVisibleRowCascade } from "../support/motion"
import {
	asRowSamples,
	entrances,
	expectPaintedStill,
	paintedTexts,
	type TextSample,
} from "../support/painted"
import {
	chooseCategory,
	holdWrites,
	pickOption,
	populatedWith,
	releaseWrites,
	storedRows,
} from "../support/record-editing"
import { box, settle } from "../support/shell"
import {
	openReplacement,
	queueSearch,
	rowText,
	statement,
	statementLink,
	toasts,
} from "../support/workflows"

const [donkiA, donkiB, starbucks, sheng] = IDS.statements.unallocated
const pendingStatement = statement(IDS.statements.pending)

const checkbox = (page: Page, id: string) =>
	page.getByRole("checkbox", { name: `Select Statement ${id}`, exact: true })
const pageCheckbox = (page: Page) =>
	page
		.getByRole("checkbox", { name: "Select all Statements on this page", exact: true })
		.filter({ visible: true })
const bar = (page: Page) => page.getByRole("complementary")
const preview = (page: Page) => page.getByRole("dialog", { name: "Statement", exact: true })

/** Every Statement a click picked shows in the selection bar's summary. */
async function expectSelection(page: Page, summary: string | RegExp) {
	await expect(bar(page).getByText(summary)).toBeVisible()
}

async function createRecord(page: Page, title: string) {
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const creator = page.getByRole("dialog", { name: "Create Record", exact: true })
	await expect(creator).toBeVisible()
	await creator.getByLabel("Title", { exact: true }).fill(title)
	await chooseCategory(page, creator)
	await creator.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator).toHaveCount(0)
}

// ---------------------------------------------------------------------------------------------
// Allocate to Records

test("Allocate to Records: checkboxes pick Statements, a row click previews without changing the pick, and Shift, Escape, page and day checkboxes select as expected", async ({
	page,
}) => {
	await page.goto("/allocator")
	await expect(checkbox(page, donkiA)).toBeVisible()
	await expect(pageCheckbox(page)).not.toBeChecked()

	await checkbox(page, starbucks).click()
	await expect(checkbox(page, starbucks)).toBeChecked()
	await expect(preview(page)).toHaveCount(0)
	await expectSelection(page, /^1 selected · -\$6\.80 to allocate$/)
	await expect(pageCheckbox(page)).toBeChecked({ indeterminate: true })

	// The title still opens the preview and leaves the pick alone.
	await statementLink(page, "DON DON DONKI PURCHASE 8821").click()
	await expect(preview(page)).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(preview(page)).toHaveCount(0)
	await expect(checkbox(page, starbucks)).toBeChecked()
	await expect(checkbox(page, donkiA)).not.toBeChecked()

	// Shift+click picks every row between the last checkbox clicked and this one.
	await checkbox(page, sheng).click({ modifiers: ["Shift"] })
	const order = await page
		.getByRole("checkbox", { name: /^Select Statement / })
		.filter({ visible: true })
		.evaluateAll(boxes => boxes.map(box => box.getAttribute("aria-label") ?? ""))
	const [from, to] = [
		order.indexOf(`Select Statement ${starbucks}`),
		order.indexOf(`Select Statement ${sheng}`),
	]
	const between = order.slice(Math.min(from, to), Math.max(from, to) + 1)
	expect(between.length).toBeGreaterThan(2)
	for (const name of order)
		await expect(page.getByRole("checkbox", { name, exact: true })).toBeChecked({
			checked: between.includes(name),
		})

	// Escape clears the selection once nothing else is open.
	await page.keyboard.press("Escape")
	await expect(bar(page)).toHaveCount(0)
	await expect(checkbox(page, starbucks)).not.toBeChecked()

	// The page checkbox picks every row on the page, and a day checkbox picks its day.
	await pageCheckbox(page).click()
	for (const name of order)
		await expect(page.getByRole("checkbox", { name, exact: true })).toBeChecked()
	await pageCheckbox(page).click()
	await expect(bar(page)).toHaveCount(0)
	const day = page
		.getByRole("checkbox", { name: /^Select all Statements on (?!this page)/ })
		.filter({ visible: true })
		.first()
	await day.click()
	await expect(day).toBeChecked()
	await expectSelection(page, /^\d+ selected · /)
})

test("Allocate to Records: a checkbox picks its Statement with Space, ignores Enter, and keeps focus", async ({
	page,
}) => {
	await page.goto("/allocator")
	const target = checkbox(page, starbucks)
	await expect(target).toBeVisible()
	await target.focus()
	await page.keyboard.press("Enter")
	await expect(target).not.toBeChecked()
	await expect(bar(page)).toHaveCount(0)
	await page.keyboard.press("Space")
	await expect(target).toBeChecked()
	await expect(target).toBeFocused()
	await expectSelection(page, /^1 selected · -\$6\.80 to allocate$/)
	await page.keyboard.press("Space")
	await expect(target).not.toBeChecked()
	await expect(target).toBeFocused()
	await expect(bar(page)).toHaveCount(0)
})

test("Allocate to Records: every row shows its checkbox with no Select mode, and a row click opens the Statement preview without changing the pick", async ({
	page,
}) => {
	await page.goto("/allocator")
	// The six unallocated Statements, each with its checkbox, before anything is turned on.
	await expect(
		page.getByRole("checkbox", { name: /^Select Statement / }).filter({ visible: true }),
	).toHaveCount(6)
	await expect(page.getByRole("button", { name: /^Select( mode)?$/ })).toHaveCount(0)
	await expect(page.getByRole("switch")).toHaveCount(0)
	const target = checkbox(page, starbucks)
	await target.click()
	await expect(target).toBeChecked()
	await statementLink(page, "STARBUCKS 4455").click()
	await expect(preview(page)).toContainText("STARBUCKS 4455")
	await page.keyboard.press("Escape")
	await expect(preview(page)).toHaveCount(0)
	await expect(target).toBeChecked()
})

test("Allocate to Records: every row always shows a checkbox with a 44px target, there is no Select mode, and clicking a row opens the Statement preview (D-080)", async ({
	page,
}) => {
	await page.goto("/allocator")
	const boxes = page
		.getByRole("checkbox", { name: /^Select Statement / })
		.filter({ visible: true })
	// The six unallocated Statements, each with its checkbox, before anything is turned on.
	await expect(boxes).toHaveCount(6)
	await expect(page.getByRole("button", { name: /^Select( mode)?$/ })).toHaveCount(0)
	await expect(page.getByRole("switch")).toHaveCount(0)

	// A press 21px from a checkbox's centre, in each direction, toggles it: a 44px target. Each
	// press aims at where the checkbox is now, as a finger would: the Selection Bar opening over a
	// lower row scrolls the row clear of it, and a press the bar still covers misses.
	for (const target of await boxes.all()) {
		const name = await target.getAttribute("aria-label")
		// The whole target area, centred in the viewport, so no press falls off screen.
		await target.evaluate(element => element.scrollIntoView({ block: "center" }))
		let checked = false
		for (const [dx, dy] of [
			[-21, 0],
			[21, 0],
			[0, -21],
			[0, 21],
		] as const) {
			const centre = await box(target)
			await page.mouse.click(
				centre.x + centre.width / 2 + dx,
				centre.y + centre.height / 2 + dy,
			)
			checked = !checked
			await expect(target, `${name}: a press at ${dx}, ${dy}`).toBeChecked({ checked })
			await expect(preview(page)).toHaveCount(0)
		}
	}

	// The row's body opens the preview and leaves the checkbox as it was.
	const target = checkbox(page, starbucks)
	await target.click()
	await expect(target).toBeChecked()
	await statementLink(page, "STARBUCKS 4455").click()
	await expect(preview(page)).toContainText("STARBUCKS 4455")
	await page.keyboard.press("Escape")
	await expect(preview(page)).toHaveCount(0)
	await expect(target).toBeChecked()
})

test("Allocate to Records: on a phone in WebKit, a tapped lower row rests clear of the Selection Bar and a second tap unticks it", async ({
	playwright,
}) => {
	// WebKit leaves focus on the page body after a tap, unlike Chromium, so this runs there.
	const browser = await playwright.webkit.launch()
	const { baseURL, colorScheme, locale, timezoneId } = test.info().project.use
	const context = await browser.newContext({
		baseURL,
		colorScheme,
		locale,
		timezoneId,
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
	})
	const page = await context.newPage()
	await setDateOnly(page, NOW)
	await seed(page, fixture("populated"))
	await page.goto("/allocator")
	// STARBUCKS 4455 is the last row, so the page cannot scroll it above where the bar opens.
	const target = checkbox(page, starbucks)
	await target.evaluate(element => element.scrollIntoView({ block: "center" }))
	await target.tap()
	await expect(target).toBeChecked()
	await expect(bar(page)).toBeVisible()
	await settle(page)
	const row = await box(target)
	// The whole 44px target, 22px past the checkbox's centre, sits above the bar.
	expect(row.y + row.height / 2 + 22).toBeLessThanOrEqual((await box(bar(page))).y)
	await target.tap()
	await expect(target).not.toBeChecked()
	await expect(bar(page)).toHaveCount(0)
	await browser.close()
})

test("Allocate to Records: a press on a row the leaving Selection Bar still covers ticks that row", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto("/allocator")
	// Scrolled to the end once the list has settled, STARBUCKS 4455, the last row, sits where the
	// bar shows. Scrolled any earlier, rows still arriving above it push it off the screen.
	const last = checkbox(page, starbucks)
	await expect(page.getByRole("checkbox", { name: /^Select Statement / })).toHaveCount(6)
	await settle(page)
	await last.evaluate(element => element.scrollIntoView({ block: "end" }))
	const first = checkbox(page, sheng)
	await first.click()
	await expect(bar(page)).toBeVisible()
	await settle(page)
	const below = await box(last)
	expect(below.y + below.height / 2).toBeGreaterThan((await box(bar(page))).y)
	expect(below.y + below.height, "the row's checkbox is on the screen").toBeLessThanOrEqual(844)
	// Unticking the only pick sends the bar away. Animations held, the press lands while it is still
	// leaving, however slowly the press arrives.
	const cdp = await page.context().newCDPSession(page)
	await cdp.send("Animation.enable")
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 })
	await first.click()
	await expect(first).not.toBeChecked()
	await expect(bar(page)).toHaveCount(1)
	await page.mouse.click(below.x + below.width / 2, below.y + below.height / 2)
	await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 })
	await expect(last).toBeChecked()
})

test("Allocate to Records: the selection card offers no Replace pending action, on a phone or a desktop (D-081)", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [
				{ ...pendingStatement, id: "free-pending", description: "Free pending snack" },
			],
		}),
	)
	for (const width of [390, 1440]) {
		await page.setViewportSize({ width, height: 900 })
		await page.goto("/allocator")
		// One imported Statement, then that and a Pending Statement: the pairs a replacement needs.
		await checkbox(page, sheng).click()
		await expectSelection(page, /^1 selected · /)
		await expect(
			bar(page).getByRole("button", { name: "Create Record", exact: true }),
		).toBeVisible()
		await expect(bar(page).getByRole("button", { name: /replace/i })).toHaveCount(0)
		await expect(bar(page).getByRole("link", { name: /replace/i })).toHaveCount(0)
		await checkbox(page, "free-pending").click()
		await expectSelection(page, /^2 selected · /)
		await expect(bar(page).getByRole("button", { name: /replace/i })).toHaveCount(0)
		await expect(bar(page).getByRole("link", { name: /replace/i })).toHaveCount(0)
	}
})

test("Allocate to Records: on a phone, each Selection Bar action shows its whole label inside the bar", async ({
	page,
}) => {
	await seed(page, populatedWith({}))
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto("/allocator")
	await checkbox(page, sheng).click()
	await expectSelection(page, /^1 selected · /)
	const edge = await bar(page).boundingBox()
	for (const name of ["Create Record", "Allocate to Incomplete Record"]) {
		const action = bar(page).getByRole("button", { name, exact: true })
		await expect(action).toBeVisible()
		const fits = await action.evaluate(button => button.scrollWidth <= button.clientWidth)
		expect(fits, `${name}: label fits its button`).toBe(true)
		const box = await action.boundingBox()
		expect(
			box && edge && box.x + box.width <= edge.x + edge.width,
			`${name}: inside the bar`,
		).toBe(true)
	}
})

test("Allocate to Records: a selection made by keyboard opens the Record creator, survives Escape and clears from the keyboard", async ({
	page,
}) => {
	await page.goto("/allocator")
	const box = checkbox(page, starbucks)
	await box.focus()
	await page.keyboard.press("Space")
	await expect(box).toBeChecked()
	await expectSelection(page, /^1 selected · -\$6\.80 to allocate$/)
	await page.getByRole("button", { name: "Create Record", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(page.getByRole("dialog", { name: "Create Record", exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(box).toBeChecked()
	await bar(page).getByRole("button", { name: "Clear", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(box).not.toBeChecked()
	await expect(bar(page)).toHaveCount(0)
})

test("Allocate to Records: two picks keep their total after a cancelled Record creator, and Clear is on screen and clears both", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto("/allocator")
	await checkbox(page, starbucks).click()
	await checkbox(page, sheng).click()
	// -6.80 + -52.40.
	await expectSelection(page, "2 selected · -$59.20")
	await page.getByRole("button", { name: "Create Record", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(page.getByRole("dialog", { name: "Create Record", exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
	await expect(checkbox(page, starbucks)).toBeChecked()
	await expect(checkbox(page, sheng)).toBeChecked()
	await expectSelection(page, "2 selected · -$59.20")

	const clear = bar(page).getByRole("button", { name: "Clear", exact: true })
	await expect(clear).toBeInViewport()
	await expect(clear).toHaveCSS("cursor", "pointer")
	await clear.click({ trial: true })
	await clear.focus()
	await page.keyboard.press("Enter")
	await expect(checkbox(page, starbucks)).not.toBeChecked()
	await expect(checkbox(page, sheng)).not.toBeChecked()
	await expect(bar(page)).toHaveCount(0)
	// The rows stay where they were.
	await expect(statementLink(page, "STARBUCKS 4455")).toBeVisible()
	await expect(statementLink(page, "SHENG SIONG 9902")).toBeVisible()
})

test("Allocate to Records: Statements allocated exactly to a new Record leave the list and stay allocated after a reload, with no Google calls", async ({
	page,
}) => {
	const google: string[] = []
	await page.route(/^https:\/\/[^/]*(google|gstatic|googleapis)[^/]*\//, route => {
		google.push(route.request().url())
		return route.abort()
	})
	await page.goto("/allocator")
	await checkbox(page, starbucks).click()
	await checkbox(page, sheng).click()
	await expectSelection(page, "2 selected · -$59.20")
	await expect(
		page.getByRole("main").getByText("2 selected. Showing 6 of 6 Statements."),
	).toBeVisible()
	await createRecord(page, "Workflow exact supper")
	await expect(bar(page)).toHaveCount(0)
	await expect(statementLink(page, "STARBUCKS 4455")).toHaveCount(0)
	await expect(statementLink(page, "SHENG SIONG 9902")).toHaveCount(0)

	const records = await storedRows(page, "records")
	expect(records).toHaveLength(16)
	const id = records.find(row => row.title === "Workflow exact supper")?.id
	await page.goto(`/records?record=${id}`)
	const record = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(record).toContainText("Workflow exact supper")
	await expect(record.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
	await expect(record.getByText("SHENG SIONG 9902", { exact: true })).toBeVisible()
	await expect(record.getByText("Mismatch", { exact: true })).toHaveCount(0)
	await page.reload()
	await expect(record.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
	await page.goto("/allocator")
	await expect(statementLink(page, "DON DON DONKI PURCHASE 8821")).toBeVisible()
	await expect(statementLink(page, "STARBUCKS 4455")).toHaveCount(0)
	expect(google).toEqual([])
})

test("Allocate to Records: the selection follows Statements edited or deleted in another tab", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [
				{ ...pendingStatement, id: "sel-a", description: "Selection probe A", amount: -10 },
				{ ...pendingStatement, id: "sel-b", description: "Selection probe B", amount: -20 },
			],
		}),
	)
	await page.goto("/allocator")
	await checkbox(page, "sel-a").click()
	await checkbox(page, "sel-b").click()
	await expectSelection(page, "2 selected · -$30.00")

	const other = await page.context().newPage()
	await other.goto("/statements?statement=sel-a")
	await other.getByRole("button", { name: "Edit", exact: true }).click()
	const editor = other.getByRole("dialog", { name: "Edit Statement", exact: true })
	await editor.getByLabel("Amount", { exact: true }).fill("-15")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	// -15 + -20.
	await expectSelection(page, "2 selected · -$35.00")

	await other.goto("/statements?statement=sel-b")
	await other.getByRole("button", { name: "Edit", exact: true }).click()
	await editor.getByRole("button", { name: "Delete", exact: true }).click()
	await editor.getByRole("button", { name: "Yes, delete Statement", exact: true }).click()
	await expect(editor).toHaveCount(0)
	await other.close()
	await expectSelection(page, "1 selected · -$15.00")
	await expect(page.getByRole("main").getByText(/^1 selected\. Showing/)).toBeVisible()
})

test("Workflows: with no data, Allocate, Replace pending and Fix Duplicates show their empty states and no loading copy", async ({
	page,
}) => {
	await seed(page, fixture("empty"))
	for (const [route, empty] of [
		["/allocator", "No Unallocated Statements."],
		["/allocator/pending", "No Pending Statements"],
		["/allocator/duplicates", "No duplicates found"],
	] as const) {
		await page.goto(route)
		await expect(page.getByText(empty, { exact: true }).filter({ visible: true })).toBeVisible()
		await expect(page.getByText(/^(Loading|Please wait)/)).toHaveCount(0)
	}
})

test("Workflows: the tabs move between views by keyboard, and Allocate to Records keeps its default date filter", async ({
	page,
}) => {
	await page.goto("/allocator")
	const tabs = page.getByRole("navigation", { name: "Workflow views" })
	await tabs.getByRole("link", { name: "Replace Pending", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(page).toHaveURL(/\/allocator\/pending$/)
	await expect(
		page.getByRole("region", { name: "Pending Statements", exact: true }),
	).toBeVisible()
	await tabs.getByRole("link", { name: "Fix Duplicates", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(page).toHaveURL(/\/allocator\/duplicates$/)
	await tabs.getByRole("link", { name: "Allocate to Records", exact: true }).click()
	// The saved default start date is 1 October 2026.
	await expect(page).toHaveURL(/\/allocator\?start_date=2026-10-01/)
	await expect(statementLink(page, "STARBUCKS 4455")).toBeVisible()
})

test("Allocate to Records: an allocated Statement fades out and the rows below slide up, or close the gap at once under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await seed(page, fixture("populated"))
		await page.goto("/allocator")
		await checkbox(page, sheng).click()
		await page
			.getByRole("button", { name: "Allocate to Incomplete Record", exact: true })
			.click()
		const sheet = page.getByRole("dialog", {
			name: "Allocate to Incomplete Record",
			exact: true,
		})
		await sheet.getByLabel("Search Records").fill("StashAway")
		await sheet.getByRole("button", { name: /StashAway Deposit/ }).click()
		const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
		await expect(editor).toBeVisible()
		// The rows below SHENG SIONG 9902 in the list.
		const below = await belowInList(page, "SHENG SIONG 9902")
		expect(below.length, "a row sits below").toBeGreaterThan(0)
		// Where the next row starts against the Allocate to Records tab, read before the save. A
		// recording skips a text that is off screen, and on a phone the page is scrolled past the tab
		// until the save shortens it, so the recording may start after the gap has closed.
		const main = page.getByRole("main")
		const startOf = async (text: string) =>
			(await box(main.getByText(text, { exact: true }).filter({ visible: true }).first())).y
		const first = (await startOf(below[0] ?? "")) - (await startOf("Allocate to Records"))
		// The tab above the list: tops are read against it, so a scroll moves nothing.
		const [anchor, leaving, next] = await paintedTexts(
			page,
			main,
			["Allocate to Records", "SHENG SIONG 9902", below[0] ?? ""],
			() => editor.getByRole("button", { name: "Save changes", exact: true }).click(),
			1500,
		)
		await expect(statementLink(page, "SHENG SIONG 9902")).toHaveCount(0)
		const anchorAt = new Map(anchor?.frames.map(frame => [frame.time, frame.y]))
		const tops = (next?.frames ?? []).flatMap(frame => {
			const at = anchorAt.get(frame.time)
			return at === undefined ? [] : [frame.y - at]
		})
		const last = tops.at(-1) ?? 0
		expect(last, "the rows below close the gap").toBeLessThan(first - 10)
		const sliding = tops.filter(top => top < first - 1 && top > last + 1)
		if (reducedMotion === "reduce") {
			expect(sliding, "reduced motion closes the gap without sliding").toHaveLength(0)
			continue
		}
		const fading = (leaving?.frames ?? []).filter(
			frame => frame.opacity > 0.01 && frame.opacity < 0.99,
		)
		expect(fading.length, "the allocated row fades through in-between frames").toBeGreaterThan(
			0,
		)
		expect(sliding.length, "the rows below slide into the gap").toBeGreaterThan(1)
	}
})

test("Allocate to Records: at the end of the page, where the browser scrolls as the page shortens, the rows below an allocated Statement still slide up", {
	tag: "@motion",
}, async ({ page, isMobile }) => {
	if (!isMobile) await page.setViewportSize({ width: 1280, height: 500 })
	await seed(page, fixture("populated"))
	await page.goto("/allocator")
	await checkbox(page, sheng).click()
	await page.getByRole("button", { name: "Allocate to Incomplete Record", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate to Incomplete Record", exact: true })
	await sheet.getByLabel("Search Records").fill("StashAway")
	await sheet.getByRole("button", { name: /StashAway Deposit/ }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(editor).toBeVisible()
	const [below] = await belowInList(page, "SHENG SIONG 9902")
	const left = await page.evaluate(() => {
		const root = document.documentElement
		window.scrollTo(0, root.scrollHeight)
		return { scrolled: window.scrollY, toEnd: root.scrollHeight - innerHeight - window.scrollY }
	})
	expect(left.scrolled, "the page scrolls").toBeGreaterThan(0)
	expect(left.toEnd, "the page is at its end").toBeLessThan(1)
	const [next] = await paintedTexts(
		page,
		page.getByRole("main"),
		[below ?? ""],
		() => editor.getByRole("button", { name: "Save changes", exact: true }).click(),
		1500,
	)
	await expect(statementLink(page, "SHENG SIONG 9902")).toHaveCount(0)
	const tops = next?.frames.map(frame => frame.y) ?? []
	const last = tops.at(-1) ?? 0
	const highest = Math.max(...tops)
	const sliding = tops.filter(top => top > last + 1 && top < highest - 1)
	expect(sliding.length, "the rows below slide into the gap").toBeGreaterThan(1)
})

test("Allocate to Records: the rows a search keeps slide up as the rows above them leave, and jump under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await seed(page, fixture("populated"))
		await page.goto("/allocator")
		const main = page.getByRole("main")
		// The last row, so every row the search drops sits above it.
		const kept = main.getByText("STARBUCKS 4455", { exact: true }).filter({ visible: true })
		await expect(kept).toBeVisible()
		await settle(page)
		const search = page.getByPlaceholder("Search descriptions...").filter({ visible: true })
		const [row] = await paintedTexts(
			page,
			main,
			["STARBUCKS 4455"],
			() => search.fill("STARBUCKS"),
			1200,
		)
		const tops = (row?.frames ?? []).map(frame => frame.y)
		const first = tops[0] ?? 0
		const last = tops.at(-1) ?? 0
		expect(last, "the row moves up").toBeLessThan(first - 10)
		const sliding = tops.filter(top => top < first - 1 && top > last + 1)
		if (reducedMotion === "reduce") expect(sliding).toHaveLength(0)
		else expect(sliding.length, "the row passes through in-between places").toBeGreaterThan(1)
	}
})

/** The descriptions of the Statement rows listed below `description`, nearest first. */
async function belowInList(page: Page, description: string) {
	const start = await box(statementLink(page, description))
	const links = page.getByRole("main").getByRole("link").filter({ visible: true })
	const rows: { name: string; y: number }[] = []
	for (const link of await links.all()) {
		const href = await link.getAttribute("href")
		if (!href?.includes("statement=")) continue
		const rect = await link.boundingBox()
		if (rect && rect.y > start.y + 4)
			rows.push({ name: (await link.innerText()).trim(), y: rect.y })
	}
	return rows.sort((a, b) => a.y - b.y).map(row => row.name)
}

// ---------------------------------------------------------------------------------------------
// Replace pending

/** The value printed under a summary label in the review: the label's column, just below it. */
async function expectUnder(review: Locator, label: string, value: string) {
	const values = review.getByText(value, { exact: true })
	await expect(values.first()).toBeVisible()
	// Judge the layout the review settles in, never one it passes through on the way: wait for
	// its animations to end, then until two reads in a row agree, and assert that read once.
	await settle(review.page())
	const read = async () => ({
		label: await box(review.getByText(label, { exact: true })),
		values: await values.evaluateAll(elements =>
			elements.map(element => element.getBoundingClientRect().toJSON() as DOMRect),
		),
	})
	let last = JSON.stringify(await read())
	await expect
		.poll(
			async () => {
				const next = JSON.stringify(await read())
				const still = next === last
				last = next
				return still
			},
			{ message: `the review stops moving before ${label} is read` },
		)
		.toBe(true)
	const { label: labelBox, values: boxes } = JSON.parse(last) as Awaited<ReturnType<typeof read>>
	expect(
		boxes.some(
			rect =>
				rect.y >= labelBox.y + labelBox.height - 1 &&
				rect.y <= labelBox.y + labelBox.height + 24 &&
				Math.abs(rect.x - labelBox.x) < 4,
		),
		`${label} reads ${value}`,
	).toBe(true)
}

test("Replace pending review: reconciles what moves, the difference and what is left, and blocks an import too small for the Allocations", async ({
	page,
}) => {
	// The Pending Statement is -14.50 with one -14.50 Allocation; SHENG SIONG 9902 is the import.
	for (const [allocations, amount, moving, difference, left] of [
		[1, -20, "-$14.50", "$5.50", "-$5.50"],
		[2, -20, "-$15.50", "$5.50", "-$4.50"],
		[2, -10, "-$15.50", "", ""],
	] as const) {
		const stores = fixture("populated").stores
		await seed(
			page,
			fixture("populated", {
				statements: (stores.statements ?? []).map(row =>
					row.id === sheng ? { ...row, amount } : row,
				),
				allocations: [
					...(stores.allocations ?? []),
					...(allocations === 2
						? [
								{
									statement_id: pendingStatement.id,
									record_id: IDS.records.partiallyAllocated,
									amount: -1,
								},
							]
						: []),
				],
			}),
		)
		const { replace, review } = await openReplacement(page)
		if (amount === -10) {
			// -15.50 cannot fit in -10.
			await expect(replace).toBeDisabled()
			await expect(
				page.getByText("Not enough capacity for the pending Allocations.", { exact: true }),
			).toBeVisible()
			continue
		}
		await replace.click()
		await expectUnder(review, "Moving", moving)
		await expectUnder(review, "Difference", difference)
		await expectUnder(review, "Left to allocate afterward", left)
		await expect(
			review.getByText(`${allocations} Allocation${allocations === 1 ? "" : "s"}`, {
				exact: true,
			}),
		).toBeVisible()
		await expect(review.getByRole("alert")).toHaveCount(0)
		await expect(
			review.getByRole("button", { name: "Replace Pending Statement", exact: true }),
		).toBeEnabled()
		await page.keyboard.press("Escape")
		await expect(review).toHaveCount(0)
	}
})

test("Replace pending review: shows both descriptions, and Cancel returns to the candidates", async ({
	page,
}) => {
	const { replace, review } = await openReplacement(page)
	await replace.click()
	await expect(review).toContainText("Pasar malam snacks")
	await expect(review).toContainText("SHENG SIONG 9902")
	await expect(
		review.getByRole("button", { name: "Replace Pending Statement", exact: true }),
	).toBeEnabled()
	await review.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(review).toHaveCount(0)
	await expect(replace).toBeVisible()
})

/** Picks Pasar malam snacks in the queue and switches to all unallocated imports. */
async function chooseSheng(page: Page) {
	await page.goto("/allocator/pending")
	await queueSearch(page).fill("Pasar malam")
	await page.getByRole("button", { name: /Pasar malam/ }).click()
	await expect(page).toHaveURL(/pending_statement_id=t1-s-pending/)
	await expect(
		page.getByRole("heading", { name: "Pasar malam snacks", exact: true }),
	).toBeVisible()
	await page.getByRole("radio", { name: "All unallocated", exact: true }).click()
}

const candidates = (page: Page) => page.getByRole("region", { name: "Replacements", exact: true })

/** After a replacement, the Pending Statement is gone and its -14.50 Allocation sits on SHENG SIONG 9902. */
async function expectReplaced(page: Page) {
	await expect(page.getByText("Pending Statement replaced.", { exact: true })).toBeVisible()
	await queueSearch(page).fill("Pasar malam")
	await expect(page.getByText("No Pending Statements", { exact: true })).toBeVisible()
	await page.goto(`/statements?statement=${pendingStatement.id}`)
	await expect(page.getByText("Unable to open this Statement.", { exact: true })).toBeVisible()
	await page.goto(`/records?record=${IDS.records.pendingStatement}`)
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("SHENG SIONG 9902", { exact: true }),
	).toBeVisible()
	// -52.40 with -14.50 now allocated leaves -37.90.
	await page.goto("/allocator")
	expect(await rowText(page, statementLink(page, "SHENG SIONG 9902"))).toContain("-$37.90")
}

test("Replace pending: replacing a Pending Statement moves its Allocations onto the imported Statement", async ({
	page,
}) => {
	await chooseSheng(page)
	// A candidate opens its preview before it is chosen; closing it leaves the choice alone.
	await candidates(page)
		.getByRole("button", { name: /^SHENG SIONG 9902/ })
		.click()
	await expect(preview(page)).toContainText("SHENG SIONG 9902")
	await page.keyboard.press("Escape")
	await expect(preview(page)).toHaveCount(0)
	await page.getByRole("button", { name: "Replace", exact: true }).click()
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	await expect(review.getByText(/Allocation.*ready to move/)).toBeVisible()
	await review.getByRole("button", { name: "Replace Pending Statement", exact: true }).click()
	await expect(review).toHaveCount(0)
	await expectReplaced(page)
})

test("Replace pending: the whole replacement can be done from the keyboard", async ({ page }) => {
	await page.goto("/allocator/pending")
	await queueSearch(page).fill("Pasar malam")
	await page.getByRole("button", { name: /Pasar malam/ }).focus()
	await page.keyboard.press("Enter")
	await expect(
		page.getByRole("heading", { name: "Pasar malam snacks", exact: true }),
	).toBeVisible()
	await page.getByRole("radio", { name: "All unallocated", exact: true }).focus()
	await page.keyboard.press("Space")
	await page.getByRole("button", { name: "Replace", exact: true }).focus()
	await page.keyboard.press("Enter")
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	await review.getByRole("button", { name: "Replace Pending Statement", exact: true }).focus()
	await page.keyboard.press("Enter")
	await expect(review).toHaveCount(0)
	await expectReplaced(page)
})

test("Replace pending review: repeated confirms while it saves replace the Pending Statement once", async ({
	page,
}) => {
	const { replace, review } = await openReplacement(page)
	await replace.click()
	await expect(review.getByText(/Allocation.*ready to move/)).toBeVisible()
	const confirm = review.getByRole("button", { name: "Replace Pending Statement", exact: true })
	await holdWrites(page, ["statements", "allocations"])
	for (let press = 0; press < 5; press++) await confirm.dispatchEvent("click")
	await releaseWrites(page)
	await expect(review).toHaveCount(0)
	await expect(page.getByText("Pending Statement replaced.", { exact: true })).toBeVisible()
	await page.waitForTimeout(500)
	await expect(toasts(page)).toHaveCount(1)
	const statements = await storedRows(page, "statements")
	expect(statements.some(row => row.id === pendingStatement.id)).toBe(false)
	expect(statements.filter(row => row.id === sheng)).toHaveLength(1)
	expect(
		(await storedRows(page, "allocations")).filter(row => row.statement_id === sheng),
	).toEqual([{ statement_id: sheng, record_id: IDS.records.pendingStatement, amount: -14.5 }])
})

test("Replace pending review: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/statement-replacement-review.tsx",
	},
}, async ({ page }) => {
	const { replace, review } = await openReplacement(page)
	await expectModalMotion(page, review, {
		open: () => replace.click(),
		close: () => review.getByRole("button", { name: "Cancel", exact: true }).click(),
	})
	await expect(replace).toBeVisible()
})

test("Replace pending review: Replace closes it with motion before it goes, and without movement under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await seed(page, fixture("populated"))
		const { replace, review } = await openReplacement(page)
		await expectModalEntrance(page, review, () => replace.click())
		await expectModalExit(page, review, () =>
			review.getByRole("button", { name: "Replace Pending Statement", exact: true }).click(),
		)
		await expect(page.getByRole("dialog")).toHaveCount(0)
	}
})

/** The populated scenario plus a second Pending Statement on Vault, whose imports differ. */
function twoPending() {
	return populatedWith({
		statements: [
			{
				id: "t1-s-pending-grab",
				account_id: IDS.accounts.revolut,
				datetime: "2026-10-13 09:00",
				description: "Pending grab ride",
				amount: -18,
				index: 0,
				is_pending: 1,
			},
		],
	})
}

const vaultImports = [
	"DON DON DONKI PURCHASE 8821",
	"DON DON DONKI 8821 PURCHASE",
	"GRAB RIDE 7712",
	"GRAB RIDE 7713",
]

test("Replace pending: picking another Pending Statement animates its candidate cards in once, never twice (D-085)", {
	tag: "@motion",
}, async ({ page, isMobile }) => {
	// Tall enough that every candidate card is on screen, at the phone or desktop width.
	await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 1600 })
	await seed(page, twoPending())
	await page.goto(
		`/allocator/pending?candidate_scope=all&pending_statement_id=${pendingStatement.id}`,
	)
	await expect(candidates(page).getByText("SHENG SIONG 9902", { exact: true })).toBeVisible()
	// Let the first card finish its own entrance, so any later rise is a return.
	await expect
		.poll(async () => {
			const [card] = await paintedTexts(
				page,
				candidates(page),
				["SHENG SIONG 9902"],
				() => Promise.resolve(),
				100,
			)
			return card?.frames.at(-1)?.opacity
		})
		.toBe(1)
	if (isMobile) {
		await page.getByRole("button", { name: "Back to Pending Statements", exact: true }).click()
		await expect(page).not.toHaveURL(/pending_statement_id=/)
		// Let the candidates panel finish leaving before the next pick.
		await expect
			.poll(async () => {
				const [card] = await paintedTexts(
					page,
					candidates(page),
					["SHENG SIONG 9902"],
					() => Promise.resolve(),
					100,
				)
				return card?.copies.some(copy => copy.opacities.length > 0)
			})
			.toBe(false)
	}
	// The queue names suggested matches too, so only the candidate cards are recorded.
	const texts = ["SHENG SIONG 9902", ...vaultImports]
	const [previous, ...next] = await paintedTexts(
		page,
		candidates(page),
		texts,
		() => page.getByRole("button", { name: /^Pending grab ride / }).click(),
		1500,
	)
	// Each new card is rendered once at a time and comes into view once, from off screen.
	for (const sample of next) {
		expect(
			sample.copies.filter(copy => copy.opacities.length > 1),
			`${sample.text} is rendered once at a time`,
		).toEqual([])
		expect(sample.frames.length, `${sample.text} shows`).toBeGreaterThan(0)
		expect(sample.missing[0], `${sample.text} was not on screen before the pick`).toBeLessThan(
			sample.frames[0]?.time ?? 0,
		)
		expect(entrances(sample), `${sample.text} enters once`).toBe(1)
	}
	// The earlier Pending Statement's import is never rendered twice, as it would be if the new
	// choice showed it while its old panel left, and is never painted brighter again: on a desktop
	// it only fades out with its panel, and on a phone its leaving panel may linger transparent.
	expect(
		previous?.copies.filter(copy => copy.opacities.length > 1) ?? [],
		"the earlier import is rendered once at a time",
	).toEqual([])
	const timeline = (previous?.copies ?? []).map(copy => ({
		time: copy.time,
		opacity: Math.max(0, ...copy.opacities),
	}))
	const rises = timeline.filter(
		(point, index) => index > 0 && point.opacity > (timeline[index - 1]?.opacity ?? 0) + 0.05,
	)
	expect(rises, "the earlier import never comes back into view").toEqual([])
	expect(timeline.at(-1)?.opacity ?? 0, "the earlier import has gone").toBe(0)
})

// ---------------------------------------------------------------------------------------------
// Fix Duplicates

const keepRadio = (page: Page, description: string) =>
	page.getByRole("radio", { name: `Keep ${description}`, exact: true })
const deleteRadio = (page: Page, description: string) =>
	page.getByRole("radio", { name: `Delete ${description}`, exact: true })
const deletion = (page: Page) =>
	page.getByRole("dialog", { name: "Delete duplicate Statements", exact: true })

const duplicateQueue = (page: Page) =>
	page.getByRole("region", { name: "Duplicate groups", exact: true })
const duplicateDetail = (page: Page) =>
	page.getByRole("region", { name: "Selected duplicate group", exact: true })

/** Opens a duplicate group in the detail pane (already open on desktop if first; tapped on mobile). */
async function openDuplicateGroup(page: Page, description: string, isMobile: boolean) {
	if (isMobile) {
		const back = page.getByRole("button", { name: "Back to duplicates", exact: true })
		if (await back.isVisible()) await back.click()
		await duplicateQueue(page)
			.getByRole("button", { name: new RegExp(description) })
			.click()
	} else {
		await duplicateQueue(page)
			.getByRole("button", { name: new RegExp(description) })
			.click()
	}
}

/** Keeps DON DON DONKI 8821 PURCHASE and deletes DON DON DONKI PURCHASE 8821. */
async function chooseDonki(page: Page, isMobile = false) {
	await page.goto("/allocator/duplicates")
	if (isMobile) await openDuplicateGroup(page, "DON DON DONKI", true)
	await keepRadio(page, "DON DON DONKI 8821 PURCHASE").click()
	await deleteRadio(page, "DON DON DONKI PURCHASE 8821").click()
}

test("Fix Duplicates: Review deletion waits for one Keep and one Delete, shows both, and keeps the choices after Cancel", async ({
	page,
	isMobile,
}) => {
	await page.goto("/allocator/duplicates")
	if (isMobile) await openDuplicateGroup(page, "DON DON DONKI", true)
	const review = page.getByRole("button", { name: "Review deletion", exact: true }).first()
	await expect(review).toBeDisabled()
	await keepRadio(page, "DON DON DONKI 8821 PURCHASE").click()
	await expect(review).toBeDisabled()
	await deleteRadio(page, "DON DON DONKI PURCHASE 8821").click()
	await review.click()
	await expect(deletion(page)).toContainText("DON DON DONKI 8821 PURCHASE")
	await expect(deletion(page)).toContainText("DON DON DONKI PURCHASE 8821")
	await expect(
		deletion(page).getByRole("button", { name: "Delete 1 Statement", exact: true }),
	).toBeEnabled()
	await deletion(page).getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(deletion(page)).toHaveCount(0)
	await expect(keepRadio(page, "DON DON DONKI 8821 PURCHASE")).toBeChecked()
	await expect(deleteRadio(page, "DON DON DONKI PURCHASE 8821")).toBeChecked()
	await review.click()
	await expect(deletion(page)).toContainText("DON DON DONKI PURCHASE 8821")
})

test("Fix Duplicates: keep, delete, review and cancel all work from the keyboard", async ({
	page,
	isMobile,
}) => {
	await page.goto("/allocator/duplicates")
	if (isMobile) {
		await duplicateQueue(page)
			.getByRole("button", { name: /DON DON DONKI/ })
			.focus()
		await page.keyboard.press("Enter")
	}
	await keepRadio(page, "DON DON DONKI 8821 PURCHASE").focus()
	await page.keyboard.press("Space")
	await expect(keepRadio(page, "DON DON DONKI 8821 PURCHASE")).toBeChecked()
	await deleteRadio(page, "DON DON DONKI PURCHASE 8821").focus()
	await page.keyboard.press("Space")
	await expect(deleteRadio(page, "DON DON DONKI PURCHASE 8821")).toBeChecked()
	const review = page.getByRole("button", { name: "Review deletion", exact: true })
	await expect(review).toBeEnabled()
	await review.focus()
	await page.keyboard.press("Enter")
	await expect(deletion(page).getByText("DON DON DONKI 8821 PURCHASE")).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(deletion(page)).toHaveCount(0)
})

/** Closes the DON DON DONKI review with `close`, then reviews a second pair on another group. */
async function reviewAfterClosing(
	page: Page,
	close: "Cancel" | "Delete 1 Statement",
	isMobile: boolean,
) {
	{
		await seed(
			page,
			populatedWith({
				statements: [
					{
						id: "t1-s-dupexit-a",
						account_id: IDS.accounts.revolut,
						datetime: "2026-10-06 09:14",
						description: "QUICKEXIT PROBE 5511 SECONDARY",
						amount: -31.4,
						index: 3,
						is_pending: 0,
					},
					{
						id: "t1-s-dupexit-b",
						account_id: IDS.accounts.revolut,
						datetime: "2026-10-06 09:14",
						description: "SECONDARY 5511 QUICKEXIT PROBE",
						amount: -31.4,
						index: 4,
						is_pending: 0,
					},
				],
			}),
		)
		await chooseDonki(page, isMobile)
		await page.getByRole("button", { name: "Review deletion", exact: true }).first().click()
		await expect(deletion(page)).toBeVisible()
		await deletion(page).getByRole("button", { name: close, exact: true }).click()
		await expect(page.getByRole("dialog")).toHaveCount(0)

		await openDuplicateGroup(page, "QUICKEXIT PROBE", isMobile)
		await keepRadio(page, "QUICKEXIT PROBE 5511 SECONDARY").click()
		await deleteRadio(page, "SECONDARY 5511 QUICKEXIT PROBE").click()
		await page.getByRole("button", { name: "Review deletion", exact: true }).click()
		await expect(deletion(page)).toContainText("QUICKEXIT PROBE 5511 SECONDARY")
		await expect(deletion(page)).toContainText("SECONDARY 5511 QUICKEXIT PROBE")
		await expect(
			deletion(page).getByText("DON DON DONKI 8821 PURCHASE", { exact: true }),
		).toHaveCount(0)
		await expect(
			deletion(page).getByText("DON DON DONKI PURCHASE 8821", { exact: true }),
		).toHaveCount(0)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("dialog")).toHaveCount(0)
	}
}

test("Fix Duplicates: after the review closes with Cancel, it is gone and reopening it for another pair shows only that pair", async ({
	page,
	isMobile,
}) => {
	await reviewAfterClosing(page, "Cancel", isMobile)
})

test("Fix Duplicates: after the review closes with Delete 1 Statement, it is gone and reopening it for another pair shows only that pair", async ({
	page,
	isMobile,
}) => {
	await reviewAfterClosing(page, "Delete 1 Statement", isMobile)
})

test("Fix Duplicates: keeping one Statement moves the other's Allocations to it and deletes the other", async ({
	page,
	isMobile,
}) => {
	await page.goto("/allocator")
	await checkbox(page, donkiA).click()
	await expectSelection(page, "1 selected · -$28.90")
	await createRecord(page, "Dup allocation dinner")

	await chooseDonki(page, isMobile)
	await page.getByRole("button", { name: "Review deletion", exact: true }).click()
	await expect(
		deletion(page).getByText("Move the duplicate’s Allocations to the kept Statement."),
	).toBeVisible()
	await deletion(page).getByRole("button", { name: "Delete 1 Statement", exact: true }).click()
	await expect(deletion(page)).toHaveCount(0)

	await page.goto(`/statements?statement=${donkiA}`)
	await expect(page.getByText("Unable to open this Statement.", { exact: true })).toBeVisible()
	const id = (await storedRows(page, "records")).find(
		row => row.title === "Dup allocation dinner",
	)?.id
	await page.goto(`/records?record=${id}`)
	await expect(
		page
			.getByRole("dialog", { name: "Record", exact: true })
			.getByText("DON DON DONKI 8821 PURCHASE", { exact: true }),
	).toBeVisible()
	// The kept Statement is now fully allocated, so Allocate no longer lists it.
	await page.goto("/allocator")
	await expect(statementLink(page, "STARBUCKS 4455")).toBeVisible()
	await expect(statementLink(page, "DON DON DONKI 8821 PURCHASE")).toHaveCount(0)
})

test("Fix Duplicates: restoring a pair marked Separate suggests its Statements again, after a reload too", async ({
	page,
	isMobile,
}) => {
	// The DON DON DONKI pair, a strong match, marked Separate instead of the GRAB RIDE pair.
	await seed(
		page,
		populatedWith(
			{},
			{ duplicate_dismissals: [{ statement_id: donkiA, other_statement_id: donkiB }] },
		),
	)
	await page.goto("/allocator/duplicates?query=DONKI")
	await expect(
		page.getByText("No duplicates found", { exact: true }).filter({ visible: true }),
	).toBeVisible()
	await page.goto("/allocator/duplicates?view=dismissed")
	if (isMobile) await openDuplicateGroup(page, "DON DON DONKI", true)
	await expect(duplicateDetail(page).getByText("DON DON DONKI PURCHASE 8821")).toBeVisible()
	await page.getByRole("button", { name: "Restore suggestion", exact: true }).click()
	await expect(
		page.getByText("Nothing marked separate", { exact: true }).filter({ visible: true }),
	).toBeVisible()
	await page.goto("/allocator/duplicates?query=DONKI")
	if (isMobile) await openDuplicateGroup(page, "DON DON DONKI", true)
	await expect(keepRadio(page, "DON DON DONKI PURCHASE 8821")).toBeVisible()
	await expect(keepRadio(page, "DON DON DONKI 8821 PURCHASE")).toBeVisible()
	await page.reload()
	await expect(keepRadio(page, "DON DON DONKI PURCHASE 8821")).toBeVisible()
	expect(await storedRows(page, "duplicate_dismissals")).toEqual([])
})

test("Fix Duplicates: repeated confirms while the review saves delete the duplicate once", async ({
	page,
	isMobile,
}) => {
	await chooseDonki(page, isMobile)
	await page.getByRole("button", { name: "Review deletion", exact: true }).click()
	const confirm = deletion(page).getByRole("button", { name: "Delete 1 Statement", exact: true })
	await expect(confirm).toBeEnabled()
	await holdWrites(page, ["statements", "allocations"])
	for (let press = 0; press < 5; press++) await confirm.dispatchEvent("click")
	await releaseWrites(page)
	await expect(deletion(page)).toHaveCount(0)
	await page.waitForTimeout(500)
	await expect(page.getByText(/could not|failed|changed while/i)).toHaveCount(0)
	const statements = await storedRows(page, "statements")
	expect(statements.map(row => row.id)).not.toContain(donkiA)
	expect(statements.filter(row => row.id === donkiB)).toHaveLength(1)
	expect(statements).toHaveLength(19)
})

test("Duplicate badge: marks each possible duplicate Statement and links to its own pair in Fix Duplicates", async ({
	page,
	isMobile,
}) => {
	await page.goto("/statements?per_page=100")
	for (const description of ["DON DON DONKI PURCHASE 8821", "DON DON DONKI 8821 PURCHASE"])
		expect(await rowText(page, statementLink(page, description))).toContain("Duplicate?")
	// The Separate pair and ordinary Statements carry no badge.
	for (const description of ["GRAB RIDE 7712", "GRAB RIDE 7713", "FairPrice Run · SGD 4412"])
		expect(await rowText(page, statementLink(page, description))).not.toContain("Duplicate?")
	const badge = page
		.getByRole("main")
		.getByRole("link", { name: "Duplicate?" })
		.filter({ visible: true })
	await expect(badge).toHaveCount(2)
	await expect(badge.first()).toHaveAttribute("title", "Possible duplicate Statement")
	await badge.first().click()
	await expect(page).toHaveURL(/\/allocator\/duplicates\?statement_id=/)
	await expect(keepRadio(page, "DON DON DONKI PURCHASE 8821")).toBeVisible()
	if (isMobile) {
		await page.getByRole("button", { name: "Back to duplicates", exact: true }).click()
		await expect(page).toHaveURL("/allocator/duplicates")
		await expect(
			duplicateQueue(page).getByRole("button", { name: /DON DON DONKI/ }),
		).toBeVisible()
	} else {
		await page.getByRole("button", { name: /^Clear/ }).click()
		await expect(page).toHaveURL("/allocator/duplicates")
		await expect(keepRadio(page, "DON DON DONKI PURCHASE 8821")).toBeVisible()
	}
})

/** The populated workspace once the bank copy of its Pending Statement has arrived. */
const bankCopy = {
	...pendingStatement,
	id: "t1-s-arrived",
	datetime: "2026-10-13 00:00",
	description: `${pendingStatement.description.toUpperCase()} 4471`,
	is_pending: 0,
}

test("Replace badge: a Pending Statement and its bank copy both open Replace Pending on that pair, and replacing moves the Allocations", async ({
	page,
}) => {
	await seed(page, populatedWith({ statements: [bankCopy] }))
	for (const description of [bankCopy.description, pendingStatement.description]) {
		await page.goto("/statements?per_page=100")
		const row = await rowText(page, statementLink(page, description))
		expect(row).toContain("Replace?")
		expect(row).not.toContain("Duplicate?")
		await statementLink(page, description).click()
		await preview(page).getByRole("link", { name: "Replace?" }).click()
		await expect(page).toHaveURL(
			`/allocator/pending?pending_statement_id=${pendingStatement.id}`,
		)
		await expect(
			page.getByRole("heading", { name: "Likely bank copy", exact: true }),
		).toBeVisible()
	}
	await page.getByRole("button", { name: "Replace", exact: true }).first().click()
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	await expect(review).toContainText(bankCopy.description)
	await review.getByRole("button", { name: "Replace Pending Statement", exact: true }).click()
	await expect(review).toHaveCount(0)
	expect((await storedRows(page, "statements")).map(s => s.id)).not.toContain(pendingStatement.id)
	const allocations = await storedRows(page, "allocations")
	expect(allocations.filter(a => a.record_id === IDS.records.pendingStatement)).toEqual([
		expect.objectContaining({ statement_id: bankCopy.id }),
	])
})

test("Replace badge: when both copies have Allocations, the review says the Pending Statement's are removed", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [bankCopy],
			allocations: [{ statement_id: bankCopy.id, record_id: "t1-r-nulls", amount: -14.5 }],
		}),
	)
	await page.goto(`/allocator/pending?pending_statement_id=${pendingStatement.id}`)
	await expect(
		page.getByText("Already allocated. Pending Allocations are removed.", { exact: true }),
	).toBeVisible()
	await expect(page.getByText(/carries over/)).toHaveCount(0)
	await page.getByRole("button", { name: "Replace", exact: true }).first().click()
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	await expect(review.getByText("1 pending Allocation removed", { exact: true })).toBeVisible()
	for (const label of ["Moving", "Difference", "Left to allocate afterward"])
		await expect(review.getByText(label, { exact: true })).toHaveCount(0)
	// The bank copy has no time of day, so its date stands alone.
	await expect(review.getByText("Imported, 13 Oct 2026", { exact: true })).toBeVisible()
	await review.getByRole("button", { name: "Replace Pending Statement", exact: true }).click()
	await expect(review).toHaveCount(0)
	const allocations = await storedRows(page, "allocations")
	expect(allocations.filter(a => a.record_id === IDS.records.pendingStatement)).toEqual([])
	expect(allocations.filter(a => a.statement_id === bankCopy.id)).toHaveLength(1)
})

test("Replace pending review: a bank copy whose own Allocations add up to more than it says how much it is over", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [bankCopy],
			allocations: [{ statement_id: bankCopy.id, record_id: "t1-r-nulls", amount: -16 }],
		}),
	)
	await page.goto(`/allocator/pending?pending_statement_id=${pendingStatement.id}`)
	await page.getByRole("button", { name: "Replace", exact: true }).first().click()
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	await expectUnder(review, "Over its amount", "$1.50")
	await expect(review.getByText("Left to allocate afterward", { exact: true })).toHaveCount(0)
})

test("Replace pending: detected bank copies group at the top, and empty suggestions offer all unallocated imports", async ({
	page,
}) => {
	await seed(
		page,
		populatedWith({
			statements: [
				bankCopy,
				{
					id: "t1-s-pending-early",
					account_id: IDS.accounts.revolut,
					datetime: "2026-10-01 09:00",
					description: "Earlier pending coffee",
					amount: -4.2,
					index: 0,
					is_pending: 1,
				},
			],
		}),
	)
	await page.goto("/allocator/pending")
	const queue = page.getByRole("region", { name: "Pending Statements", exact: true })
	await expect(queue.getByRole("heading", { name: "Bank copy found", exact: true })).toBeVisible()
	await expect(
		queue.getByRole("heading", { name: "No bank copy yet", exact: true }),
	).toBeVisible()
	await expect(queue.getByText("No suggested match", { exact: true })).toHaveCount(0)
	const buttons = queue.getByRole("button", { name: /-\$14\.50|-\$4\.20/ })
	await expect(buttons.first()).toContainText("Pasar malam snacks")
	await expect(buttons.nth(1)).toContainText("Earlier pending coffee")
	await buttons.nth(1).click()
	await expect(candidates(page).getByRole("textbox")).toHaveCount(0)
	await candidates(page)
		.getByRole("button", { name: "Show all unallocated", exact: true })
		.click()
	await expect(page).toHaveURL(/candidate_scope=all/)
	await expect(
		candidates(page).getByRole("radio", { name: "All unallocated", exact: true }),
	).toBeChecked()
})

test("Replace badge: Not a match clears it, and Suggest again brings it back", async ({ page }) => {
	await seed(page, populatedWith({ statements: [bankCopy] }))
	await page.goto(`/allocator/pending?pending_statement_id=${pendingStatement.id}`)
	await page.getByRole("button", { name: "Not a match", exact: true }).click()
	await expect(page.getByRole("heading", { name: "Likely bank copy", exact: true })).toHaveCount(
		0,
	)
	await page.goto("/statements?per_page=100")
	expect(await rowText(page, statementLink(page, bankCopy.description))).not.toContain("Replace?")
	await page.goto(
		`/allocator/pending?pending_statement_id=${pendingStatement.id}&candidate_scope=all`,
	)
	await page.getByRole("button", { name: "Suggest again", exact: true }).click()
	await expect(page.getByRole("heading", { name: "Likely bank copy", exact: true })).toBeVisible()
})

test("Duplicate badge: disappears once the pair is resolved", async ({ page, isMobile }) => {
	await page.goto("/statements?per_page=100")
	await expect(
		page.getByRole("main").getByRole("link", { name: "Duplicate?" }).filter({ visible: true }),
	).toHaveCount(2)
	await chooseDonki(page, isMobile)
	await page.getByRole("button", { name: "Review deletion", exact: true }).click()
	await deletion(page).getByRole("button", { name: "Delete 1 Statement", exact: true }).click()
	await expect(deletion(page)).toHaveCount(0)
	await page.goto("/statements?per_page=100")
	await expect(statementLink(page, "DON DON DONKI 8821 PURCHASE")).toBeVisible()
	await expect(statementLink(page, "DON DON DONKI PURCHASE 8821")).toHaveCount(0)
	expect(await rowText(page, statementLink(page, "DON DON DONKI 8821 PURCHASE"))).not.toContain(
		"Duplicate?",
	)
	await expect(page.getByText("Duplicate?", { exact: true })).toHaveCount(0)
})

test("Fix Duplicates: typing in the search narrows the list, and one Back undoes the search", async ({
	page,
}) => {
	await page.goto("/allocator/duplicates?view=all")
	const search = page.getByRole("textbox", { name: "Search Statement descriptions" })
	await expect(duplicateQueue(page).getByRole("button", { name: /GRAB RIDE 7712/ })).toBeVisible()
	const entries = await page.evaluate(() => history.length)
	await search.pressSequentially("DONKI", { delay: 40 })
	await expect(page).toHaveURL(/query=DONKI$/)
	await expect(duplicateQueue(page).getByRole("button", { name: /GRAB RIDE 7712/ })).toHaveCount(
		0,
	)
	await expect(
		duplicateQueue(page).getByRole("button", { name: /DON DON DONKI PURCHASE 8821/ }),
	).toBeVisible()
	expect(await page.evaluate(() => history.length)).toBe(entries + 1)
	await page.goBack()
	await expect(page).not.toHaveURL(/query=/)
	await expect(search).toHaveValue("")
	await expect(duplicateQueue(page).getByRole("button", { name: /GRAB RIDE 7712/ })).toBeVisible()
})

test("Fix Duplicates: Statement times read in the shared 12-hour format", async ({
	page,
	isMobile,
}) => {
	await page.goto("/allocator/duplicates")
	if (isMobile) await openDuplicateGroup(page, "DON DON DONKI", true)
	// DON DON DONKI was at 09:14.
	await expect(page.getByText("9:14 AM", { exact: true }).first()).toBeVisible()
	await expect(page.getByText(/09:14/)).toHaveCount(0)
})

test("Duplicate review: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/duplicate-review.tsx" },
}, async ({ page, isMobile }) => {
	await chooseDonki(page, isMobile)
	const review = page.getByRole("button", { name: "Review deletion", exact: true })
	await expect(review).toBeEnabled()
	await expectModalMotion(page, deletion(page), {
		open: () => review.click(),
		close: () => deletion(page).getByRole("button", { name: "Cancel", exact: true }).click(),
	})
})

test("Fix Duplicates: duplicate groups and Separate pairs enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1440 })
	const kopitiam = [
		{ id: "kopi-a", description: "KOPITIAM 7781 MEAL" },
		{ id: "kopi-b", description: "KOPITIAM MEAL 7781" },
	].map(row => ({
		...row,
		account_id: IDS.accounts.uob,
		datetime: "2026-10-08 12:30",
		amount: -9.5,
		index: 0,
		is_pending: 0,
	}))
	/** One description from each group in the queue, in visible order once they have entered. */
	const record = async (texts: string[], reveal: () => Promise<unknown>) =>
		(await paintedTexts(page, duplicateQueue(page), texts, reveal, 1200)).toSorted(
			(a, b) => (a.frames.at(-1)?.y ?? 0) - (b.frames.at(-1)?.y ?? 0),
		)
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		const check = (samples: TextSample[]) => {
			expect(samples.filter(sample => sample.frames.length > 2)).toHaveLength(2)
			if (reducedMotion === "reduce") expectPaintedStill(samples, 2)
			else expectVisibleRowCascade(asRowSamples(samples), 2)
		}

		// Two suggested groups: DON DON DONKI on Vault and KOPITIAM on One Card.
		await seed(page, populatedWith({ statements: kopitiam }))
		await page.goto("/allocator/pending")
		await expect(queueSearch(page)).toBeVisible()
		check(
			await record(["DON DON DONKI PURCHASE 8821", "KOPITIAM 7781 MEAL"], () =>
				page
					.getByRole("navigation", { name: "Workflow views" })
					.getByRole("link", { name: "Fix Duplicates", exact: true })
					.click(),
			),
		)

		// Two pairs marked Separate: GRAB RIDE, and DON DON DONKI too.
		await seed(
			page,
			populatedWith({
				duplicate_dismissals: [{ statement_id: donkiA, other_statement_id: donkiB }],
			}),
		)
		await page.goto("/allocator/duplicates")
		await expect(page.getByText("No duplicates found", { exact: true })).toBeVisible()
		check(
			await record(["GRAB RIDE 7712", "DON DON DONKI PURCHASE 8821"], () =>
				page.getByRole("radio", { name: "Marked separate", exact: true }).click(),
			),
		)
	}
})

test("Replace pending: a Pending Statement's candidate cards enter as a cascade, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: 1920, height: 1440 })
	await seed(page, twoPending())
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/allocator/pending?candidate_scope=all")
		await expect(queueSearch(page)).toBeVisible()
		const cards = await paintedTexts(
			page,
			candidates(page),
			vaultImports,
			() => page.getByRole("button", { name: /^Pending grab ride / }).click(),
			1200,
		)
		expect(cards.filter(card => card.frames.length > 2)).toHaveLength(4)
		// In visible order, top to bottom.
		const order = cards.toSorted(
			(a, b) => (a.frames.at(-1)?.y ?? 0) - (b.frames.at(-1)?.y ?? 0),
		)
		if (reducedMotion === "reduce") expectPaintedStill(order, 4)
		else expectVisibleRowCascade(asRowSamples(order), 4)
	}
})

// ---------------------------------------------------------------------------------------------
// The Replace pending queue, with the dense scenario's 30 Pending Statements.

test.describe("Replace pending queue", () => {
	test.use({ scenario: "dense" })

	const queue = (page: Page) =>
		page.getByRole("region", { name: "Pending Statements", exact: true })
	const rows = (page: Page) => queue(page).getByRole("button", { name: /^Dense pending \d+ / })
	const allUnallocated = (page: Page) =>
		candidates(page)
			.getByRole("radio", { name: "All unallocated", exact: true })
			.filter({ visible: true })

	test("Replace pending queue: typing on while an earlier query commits keeps every character", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		await expect(queueSearch(page)).toBeVisible()
		// Type "D", then the rest the moment "D" reaches the URL, before React renders it.
		const typedAtCommit = await queueSearch(page).evaluate(
			(input: HTMLInputElement) =>
				new Promise<string>(resolve => {
					const setValue = Object.getOwnPropertyDescriptor(
						HTMLInputElement.prototype,
						"value",
					)?.set
					const type = (text: string) => {
						for (const character of text) {
							setValue?.call(input, input.value + character)
							input.dispatchEvent(new Event("input", { bubbles: true }))
						}
					}
					const navigation = (window as unknown as { navigation: EventTarget }).navigation
					const onCommit = () => {
						if (new URLSearchParams(location.search).get("query") !== "D") return
						navigation.removeEventListener("currententrychange", onCommit)
						queueMicrotask(() => {
							type("ense pending 26")
							resolve(input.value)
						})
					}
					navigation.addEventListener("currententrychange", onCommit)
					type("D")
				}),
		)
		expect(typedAtCommit).toBe("Dense pending 26")
		await expect(page).toHaveURL(/query=Dense\+pending\+26/)
		await expect(queueSearch(page)).toHaveValue("Dense pending 26")
	})

	test("Replace pending queue: typing clears a missing selection and its alert, and keeps every character", async ({
		page,
	}) => {
		await page.goto(
			"/allocator/pending?pending_statement_id=deleted-pending-statement&candidate_page=2",
		)
		const alert = page.getByRole("alert").filter({ hasText: "Pending Statement unavailable" })
		await expect(alert).toBeVisible()
		await queueSearch(page).pressSequentially("Dense pending 26", { delay: 10 })
		await expect(alert).toHaveCount(0)
		await expect(page).toHaveURL(/query=Dense\+pending\+26/)
		await expect(page).not.toHaveURL(/pending_statement_id=|candidate_page=/)
		await page.waitForTimeout(650)
		await expect(queueSearch(page)).toHaveValue("Dense pending 26")
		await expect(alert).toHaveCount(0)
		await expect(page.getByRole("button", { name: /^Dense pending 26\b/ })).toBeVisible()
	})

	test("Replace pending queue: typing drops a leftover candidate page in at most two history entries", async ({
		page,
	}) => {
		await page.goto("/allocator/pending?candidate_page=2")
		await expect(queueSearch(page)).toBeVisible()
		const entries = await page.evaluate(() => history.length)
		await queueSearch(page).pressSequentially("Dense pending 26", { delay: 10 })
		await expect(page).toHaveURL(/query=Dense\+pending\+26/)
		await page.waitForTimeout(650)
		await expect(queueSearch(page)).toHaveValue("Dense pending 26")
		await expect(page).not.toHaveURL(/candidate_page=/)
		await expect(page.getByRole("button", { name: /^Dense pending 26\b/ })).toBeVisible()
		expect((await page.evaluate(() => history.length)) - entries).toBeLessThanOrEqual(2)
	})

	test("Replace pending queue: typing keeps every character while it clears the chosen row, in at most two history entries", async ({
		page,
		isMobile,
	}) => {
		await page.goto("/allocator/pending")
		await rows(page).first().click()
		await expect(page).toHaveURL(/pending_statement_id=/)
		if (isMobile) {
			await page
				.getByRole("button", { name: "Back to Pending Statements", exact: true })
				.click()
			await expect(page).not.toHaveURL(/pending_statement_id=/)
		}
		const entries = await page.evaluate(() => history.length)
		await queueSearch(page).pressSequentially("Dense pending 26", { delay: 10 })
		await expect(queueSearch(page)).toHaveValue("Dense pending 26")
		await expect(page).toHaveURL(/query=Dense\+pending\+26/)
		await expect(page).not.toHaveURL(/pending_statement_id=/)
		await page.waitForTimeout(650)
		await expect(queueSearch(page)).toHaveValue("Dense pending 26")
		await expect(page.getByRole("button", { name: /^Dense pending 26\b/ })).toBeVisible()
		expect((await page.evaluate(() => history.length)) - entries).toBeLessThanOrEqual(2)
	})

	test("Replace pending queue: the queue page survives switching the replacement scope", async ({
		page,
	}) => {
		await page.goto("/allocator/pending?per_page=2")
		await rows(page).first().click()
		await expect(page).toHaveURL(/pending_statement_id=/)
		const chosen = new URL(page.url()).searchParams.get("pending_statement_id")
		const next = queue(page).getByRole("link", { name: "Go to next page", exact: true })
		if (await next.isVisible()) await next.click()
		else await page.goto(`/allocator/pending?per_page=2&page=2&pending_statement_id=${chosen}`)
		await expect(page).toHaveURL(/[?&]page=2(&|$)/)
		await allUnallocated(page).click()
		await expect(page).toHaveURL(/candidate_scope=all/)
		await expect(page).toHaveURL(/[?&]page=2(&|$)/)
		await expect(page).toHaveURL(/pending_statement_id=/)
	})

	test("Replace pending queue: the queue page survives switching the replacement scope as the chosen row's panel settles", async ({
		page,
		isMobile,
	}) => {
		test.skip(
			isMobile,
			"Phones hide the queue, and its page links, while a Pending Statement is chosen.",
		)
		// The empty panel's exit ending while the page link's navigation renders left the candidate
		// panel on its children from before that page. Animations held until the link is followed,
		// on a slowed CPU, line the two up; each attempt starts from a fresh load.
		for (let attempt = 0; attempt < 4; attempt++) {
			// A fresh tab each time, so every attempt loads the route as cold as the first.
			const tab = attempt ? await page.context().newPage() : page
			if (attempt) await setDateOnly(tab, NOW)
			const cdp = await tab.context().newCDPSession(tab)
			await cdp.send("Animation.enable")
			await tab.goto("/allocator/pending?per_page=2")
			const next = queue(tab).getByRole("link", { name: "Go to next page", exact: true })
			await expect(next).toBeVisible()
			const link = await next.boundingBox()
			if (!link) throw new Error("The next page link has no box.")
			// The rows settle first; then animations hold, so the empty panel's exit waits.
			await rows(tab).first().click({ trial: true })
			await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 })
			await rows(tab).first().click()
			await tab.waitForURL(/pending_statement_id=/)
			await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 })
			await tab.mouse.click(link.x + link.width / 2, link.y + link.height / 2)
			await cdp.send("Animation.setPlaybackRate", { playbackRate: 1000 })
			await expect(tab).toHaveURL(/[?&]page=2(&|$)/)
			await allUnallocated(tab).click()
			await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 })
			await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 })
			await expect(tab).toHaveURL(/candidate_scope=all/)
			await expect(tab).toHaveURL(/[?&]page=2(&|$)/)
			if (attempt) await tab.close()
		}
	})

	test("Replace pending queue: an Account filter undone with Back does not come back when typing", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		await queue(page).getByRole("combobox").first().click()
		await pickOption(page.getByRole("option", { name: "Dense Account 1", exact: true }))
		await expect(page).toHaveURL(/account_id=t1-d-acc-01/)
		await page.goBack()
		await expect(page).not.toHaveURL(/account_id=/)
		await queueSearch(page).pressSequentially("Dense pending 26", { delay: 10 })
		await expect(page).toHaveURL(/query=Dense\+pending\+26/)
		await expect(page).not.toHaveURL(/account_id=/)
	})

	/** Hovers an option of the open list until it is the highlighted one a click commits. */
	async function highlight(page: Page, option: Locator) {
		await expect(option).toBeVisible()
		await option.hover({ position: { x: 8, y: 8 } })
		await page.waitForTimeout(150)
	}

	test("Replace pending queue: a page link followed before an Account filter commits keeps the filter from coming back", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		const next = queue(page).getByRole("link", { name: "Next" })
		await expect(next).toBeVisible()
		await queue(page).getByRole("combobox").first().click()
		const option = page.getByRole("option", { name: "Dense Account 1", exact: true })
		await highlight(page, option)
		// Pick the Account and follow Next in one task, so the link wins over the filter.
		await page.evaluate(
			([option, next]) => {
				;(option as HTMLElement).click()
				;(next as HTMLElement).click()
			},
			[await option.elementHandle(), await next.elementHandle()] as const,
		)
		await expect(page.getByRole("listbox")).toHaveCount(0)
		await expect(page).not.toHaveURL(/account_id=/)
		await queueSearch(page).pressSequentially("Dense", { delay: 20 })
		await expect(page).toHaveURL(/query=Dense/)
		await expect(page).not.toHaveURL(/account_id=/)
	})

	test("Replace pending queue: a row chosen while an Account filter is still committing keeps that filter", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		const row = rows(page).first()
		await expect(row).toBeVisible()
		const account = (await row.innerText()).match(/Dense Account \d+/)?.[0] ?? ""
		expect(account).not.toBe("")
		await queue(page).getByRole("combobox").first().click()
		const option = page.getByRole("option", { name: account, exact: true })
		await highlight(page, option)
		await page.evaluate(
			async ([option, row]) => {
				;(option as HTMLElement).click()
				await Promise.resolve()
				;(row as HTMLElement).click()
			},
			[await option.elementHandle(), await row.elementHandle()] as const,
		)
		await expect(page).toHaveURL(/pending_statement_id=/)
		await expect(page).toHaveURL(/account_id=t1-d-acc-\d+/)
	})

	test("Replace pending queue: Back during a search commit puts the address's search back in the box", async ({
		page,
	}) => {
		await page.goto("/allocator/pending?query=Dense+pending+1")
		await expect(queueSearch(page)).toHaveValue("Dense pending 1")
		// An Account filter adds a history entry above the address's search.
		await queue(page).getByRole("combobox").first().click()
		await pickOption(page.getByRole("option", { name: "Dense Account 13", exact: true }))
		await expect(page).toHaveURL(/account_id=t1-d-acc-13/)
		// Type one more character and go Back in one task, before the search commits.
		await queueSearch(page).evaluate((input: HTMLInputElement) => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
				input,
				`${input.value}2`,
			)
			input.dispatchEvent(new Event("input", { bubbles: true }))
			history.back()
		})
		await expect(page).toHaveURL(/query=Dense\+pending\+1$/)
		await expect(queueSearch(page)).toHaveValue("Dense pending 1")
		// The abandoned "Dense pending 12" never commits later.
		await page.waitForTimeout(650)
		await expect(page).toHaveURL(/query=Dense\+pending\+1$/)
		await expect(queueSearch(page)).toHaveValue("Dense pending 1")
	})

	test("Replace pending queue: one Back undoes a search, and Forward brings it back", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		await expect(queueSearch(page)).toBeVisible()
		const entries = await page.evaluate(() => history.length)
		await queueSearch(page).pressSequentially("Dense pending 2", { delay: 40 })
		await expect(page).toHaveURL(/query=Dense\+pending\+2$/)
		expect(await page.evaluate(() => history.length)).toBe(entries + 1)
		await page.goBack()
		await expect(page).not.toHaveURL(/query=/)
		await expect(queueSearch(page)).toHaveValue("")
		await page.goForward()
		await expect(page).toHaveURL(/query=Dense\+pending\+2$/)
		await expect(queueSearch(page)).toHaveValue("Dense pending 2")
	})

	test("Replace pending queue: Back pressed right after typing restores the address and the box", async ({
		page,
	}) => {
		await page.goto("/allocator/pending")
		await queueSearch(page).fill("Dense pending 1")
		await expect(page).toHaveURL(/query=Dense\+pending\+1$/)
		await queueSearch(page).evaluate((input: HTMLInputElement) => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
				input,
				"Dense pending 12",
			)
			input.dispatchEvent(new Event("input", { bubbles: true }))
			history.back()
		})
		await expect(page).not.toHaveURL(/query=/)
		await expect(queueSearch(page)).toHaveValue("")
		await page.waitForTimeout(650)
		await expect(page).not.toHaveURL(/query=/)
		await expect(queueSearch(page)).toHaveValue("")
	})

	test("Replace pending queue: a valid selection in the address never flashes the unavailable alert while loading", async ({
		page,
	}) => {
		await page.addInitScript(() => {
			Reflect.set(window, "__sawUnavailable", false)
			new MutationObserver(() => {
				if (document.body?.textContent?.includes("Pending Statement unavailable"))
					Reflect.set(window, "__sawUnavailable", true)
			}).observe(document, { childList: true, subtree: true, characterData: true })
		})
		await page.goto("/allocator/pending?pending_statement_id=t1-d-s-0013")
		await expect(candidates(page)).toBeVisible()
		await page.waitForTimeout(500)
		expect(await page.evaluate(() => Reflect.get(window, "__sawUnavailable"))).toBe(false)
	})

	test("Replace pending queue: on a phone, a chosen row's panel replaces the queue in the frame its address changes", async ({
		page,
		isMobile,
	}) => {
		test.skip(!isMobile, "A wide screen keeps the queue beside the panel.")
		await page.goto("/allocator/pending")
		await expect(rows(page).first()).toBeVisible()
		const cdp = await page.context().newCDPSession(page)
		await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 })
		// Frames whose address names a chosen row while the queue still shows.
		await queue(page).evaluate(element => {
			const late = { frames: 0, done: false }
			Reflect.set(window, "__late", late)
			const tick = () => {
				const chosen = new URLSearchParams(location.search).has("pending_statement_id")
				late.done = chosen && element.getClientRects().length === 0
				if (late.done) return
				if (chosen) late.frames++
				requestAnimationFrame(tick)
			}
			requestAnimationFrame(tick)
		})
		await rows(page).first().click()
		await expect(
			page.getByRole("button", { name: "Back to Pending Statements", exact: true }),
		).toBeVisible()
		await page.waitForFunction(() => Reflect.get(window, "__late").done)
		const late: { frames: number } = await page.evaluate(() => Reflect.get(window, "__late"))
		expect(late.frames).toBeLessThanOrEqual(1)
	})

	test("Replace pending queue: choosing another row never shows the previous row's imports", async ({
		page,
		isMobile,
	}) => {
		// Each Pending Statement's Account gets its own import, named for that Pending Statement.
		const stores = fixture("dense").stores
		const pending = (stores.statements ?? []).filter(row => row.is_pending === 1)
		await seed(
			page,
			fixture("dense", {
				statements: [
					...(stores.statements ?? []),
					...pending.map(
						(row): Row => ({
							id: `import-${row.id}`,
							account_id: row.account_id,
							description: `Import for ${row.id}`,
							datetime: "2026-10-01 09:00",
							amount: -1,
							index: 0,
							is_pending: 0,
						}),
					),
				],
			}),
		)
		await page.goto("/allocator/pending?candidate_scope=all")
		await page.addInitScript(() => undefined)
		await rows(page).first().click()
		await expect(
			candidates(page)
				.getByText(/^Import for /)
				.first(),
		).toBeVisible()
		const before = await candidates(page)
			.getByText(/^Import for /)
			.allInnerTexts()
		// Every import description that appears from now on.
		await page.evaluate(() => {
			const shown: string[] = []
			Reflect.set(window, "__shown", shown)
			new MutationObserver(records => {
				for (const record of records)
					for (const node of record.addedNodes) {
						const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
						for (
							let text = walker.currentNode as Node | null;
							text;
							text = walker.nextNode()
						)
							if (
								text.nodeType === Node.TEXT_NODE &&
								text.textContent?.startsWith("Import for ")
							)
								shown.push(text.textContent.trim())
					}
			}).observe(document.body, { childList: true, subtree: true })
		})
		if (isMobile)
			await page
				.getByRole("button", { name: "Back to Pending Statements", exact: true })
				.click()
		const second = rows(page).nth(1)
		const chosen = new URL(page.url()).searchParams.get("pending_statement_id")
		await second.click()
		await expect(page).not.toHaveURL(new RegExp(`pending_statement_id=${chosen}(&|$)`))
		await expect(page).toHaveURL(/pending_statement_id=/)
		await expect(
			candidates(page)
				.getByText(/^Import for /)
				.first(),
		).toBeVisible()
		await page.waitForTimeout(1000)
		const after = await candidates(page)
			.getByText(/^Import for /)
			.allInnerTexts()
		expect(after).not.toEqual(before)
		const shown: string[] = await page.evaluate(() => Reflect.get(window, "__shown"))
		expect(shown.filter(text => !after.includes(text))).toEqual([])
	})
})

test("virtualised Fix Duplicates: mounts only a large group's Statements near the viewport, keeps accessible counts, and retains choices across scroll", async ({
	page,
	isMobile,
}) => {
	const base = fixture("populated")
	const largeGroup = Array.from({ length: 40 }, (_, i) => ({
		id: `vdup-big-${String(i + 1).padStart(2, "0")}`,
		account_id: IDS.accounts.revolut,
		datetime: `2026-10-14 09:${String(i % 60).padStart(2, "0")}`,
		description: "BIG DUP CLUSTER 9901 MERCHANT",
		amount: -45.5,
		index: i,
		is_pending: 0,
	}))
	await seed(page, {
		...base,
		stores: {
			...base.stores,
			statements: largeGroup,
			allocations: [],
			duplicate_dismissals: [],
		},
	})
	await page.goto("/allocator/duplicates")
	if (isMobile) await openDuplicateGroup(page, "BIG DUP CLUSTER", true)
	const detail = duplicateDetail(page)
	const keeps = detail.getByRole("radio", {
		name: "Keep BIG DUP CLUSTER 9901 MERCHANT",
		exact: true,
	})
	await expect(keeps.first()).toBeVisible()

	const items = detail.getByRole("listitem")
	await expect(items.first()).toHaveAttribute("aria-setsize", "40")
	await expect(items.first()).toHaveAttribute("aria-posinset", "1")
	const mounted = await keeps.count()
	expect(mounted).toBeGreaterThan(3)
	expect(mounted).toBeLessThan(35)

	await keeps.first().click()
	await expect(keeps.first()).toBeChecked()
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
	await expect(items.last()).toHaveAttribute("aria-posinset", "40")
	await expect(items.last()).toBeInViewport()
	await expect(detail.getByRole("radio", { checked: true })).toHaveCount(0)

	await page.evaluate(() => window.scrollTo(0, 0))
	await expect(items.first()).toHaveAttribute("aria-posinset", "1")
	await expect(keeps.first()).toBeChecked()
})
