// The app shell: modals, the sidebar, keyboard chrome, navigation history, and what every
// route shows while it loads, when it is empty and when it fits a narrow screen.
import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, NOW, seed, test } from "../support/browser"
import { setDateOnly } from "../support/date-only"
import { expectModalMotion } from "../support/modal-motion"
import { expectVisibleRowCascade } from "../support/motion"
import { asRowSamples, expectPaintedStill, paintedRows, record } from "../support/painted"
import {
	backdropAlpha,
	box,
	expectBackAboveHeading,
	expectNoBack,
	expectOpenKeepsScroll,
	gotoReady,
	pageHeading,
	resetHistory,
	settle,
} from "../support/shell"

const toggleSidebar = (page: Page) =>
	page.getByRole("button", { name: "Toggle Sidebar", exact: true }).first()

// ---------------------------------------------------------------------------------------------
// Modals

test("app modals: show a backdrop, return focus to the trigger after Escape and reopen cleanly three times", async ({
	page,
}) => {
	await page.goto("/categories")
	const trigger = page.getByRole("button", { name: "Create Category", exact: true })
	await expect(trigger).toBeVisible()
	for (let cycle = 0; cycle < 3; cycle++) {
		await trigger.click()
		await expect(page.getByRole("dialog")).toHaveCount(1)
		expect(await backdropAlpha(page)).toBeGreaterThan(0.3)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("dialog")).toHaveCount(0)
		await expect(trigger).toBeFocused()
	}
	await page.goto(`/records?record=${IDS.records.partiallyAllocated}`)
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toBeVisible()
	expect(await backdropAlpha(page)).toBeGreaterThan(0.3)
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
})

test("app modals: Tab and Shift+Tab cycle through an open dialog and an open sheet without leaving it", async ({
	page,
}) => {
	for (const { url, trigger, name } of [
		{ url: "/categories", trigger: "Create Category", name: "Create Category" },
		{ url: "/?month=October&year=2026", trigger: null, name: "Records" },
	]) {
		await page.goto(url)
		const opener = trigger
			? page.getByRole("button", { name: trigger, exact: true })
			: page.getByRole("link", { name: /Pending review|Records/ }).first()
		if (trigger) {
			await opener.focus()
			await page.keyboard.press("Enter")
		} else await page.goto("/?month=October&year=2026&records=1")
		const modal = page.getByRole("dialog", { name, exact: true })
		await expect(modal).toBeVisible()
		// Wait for the sheet's Records, so every control is there before tabbing.
		if (!trigger)
			await expect(modal.getByRole("link", { name: /^Open / }).first()).toBeVisible()
		await settle(page)
		// Which element has focus, once it is back inside the modal. Base UI briefly focuses an
		// outside focus guard before returning focus inside.
		const focused = async (key: string) => {
			await page.keyboard.press(key)
			await expect
				.poll(() => modal.evaluate(element => element.contains(document.activeElement)))
				.toBe(true)
			// A stable number per element, kept in a WeakMap so nothing is written to the page.
			return page.evaluate(() => {
				const ids: WeakMap<Element, number> =
					Reflect.get(window, "__focusIds") ?? new WeakMap<Element, number>()
				Reflect.set(window, "__focusIds", ids)
				const element = document.activeElement
				if (!element) return -1
				if (!ids.has(element)) {
					const next = Number(Reflect.get(window, "__focusCount") ?? 0) + 1
					Reflect.set(window, "__focusCount", next)
					ids.set(element, next)
				}
				return ids.get(element) ?? -1
			})
		}
		// Tab through every control until focus comes round again: it must wrap from the last
		// control back to the first without ever leaving the modal.
		const cycle: number[] = []
		for (let step = 0; step < 200; step++) {
			const next = await focused("Tab")
			if (cycle.includes(next)) {
				expect(next, `${name}: Tab wraps from the last control to the first`).toBe(cycle[0])
				break
			}
			cycle.push(next)
		}
		expect(cycle.length, `${name}: several controls`).toBeGreaterThan(1)
		// Focus is on the first control again; Shift+Tab wraps back to the last, then walks back.
		expect(await focused("Shift+Tab"), `${name}: Shift+Tab wraps to the last`).toBe(
			cycle.at(-1),
		)
		expect(await focused("Shift+Tab")).toBe(cycle.at(-2))
		await page.keyboard.press("Escape")
		await expect(modal).toHaveCount(0)
		if (trigger) await expect(opener).toBeFocused()
	}
})

test("app modals: dialog and sheet backdrops darken the page at half opacity", async ({ page }) => {
	await page.emulateMedia({ colorScheme: "light" })
	await page.goto("/categories")
	await page.getByRole("button", { name: "Create Category", exact: true }).click()
	await expect(page.getByRole("dialog")).toBeVisible()
	const dialog = await backdropAlpha(page)
	expect(dialog).toBeGreaterThanOrEqual(0.48)
	expect(dialog).toBeLessThanOrEqual(0.52)
	await page.keyboard.press("Escape")
	await page.goto("/?month=October&year=2026&records=1")
	await expect(page.getByRole("dialog", { name: "Records", exact: true })).toBeVisible()
	const sheet = await backdropAlpha(page)
	expect(sheet).toBeGreaterThanOrEqual(0.48)
	expect(sheet).toBeLessThanOrEqual(0.52)
})

test("Record creator: a tall form scrolls its body between a pinned header and footer", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 600 })
	await page.goto("/records")
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create Record" })
	await expect(dialog).toBeVisible()
	await settle(page)
	const heading = dialog.getByRole("heading", { name: "Create Record" })
	const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
	const save = dialog.getByRole("button", { name: "Create Record", exact: true })
	const title = dialog.getByLabel("Title", { exact: true })
	const [headingBefore, cancelBefore, titleBefore] = [
		await box(heading),
		await box(cancel),
		await box(title),
	]
	await page.mouse.move(195, titleBefore.y + titleBefore.height / 2)
	await page.mouse.wheel(0, 2000)
	await expect.poll(async () => (await box(title)).y).toBeLessThan(titleBefore.y - 20)
	expect(await box(heading)).toEqual(headingBefore)
	expect(await box(cancel)).toEqual(cancelBefore)
	for (const control of [heading, cancel, save]) await expect(control).toBeInViewport()
})

test("list filters: a docked select keeps the page scrollbar while open and returns focus on Escape", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	await page.setViewportSize({ width: 1600, height: 900 })
	for (const [url, label] of [
		["/records?per_page=100", "All budgets"],
		["/statements?per_page=100", "All Accounts"],
	] as const) {
		await page.goto(url)
		const filter = page.getByRole("combobox").filter({ hasText: new RegExp(`^${label}$`) })
		await expect(filter).toBeVisible()
		await expectOpenKeepsScroll(page, filter)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("listbox")).toHaveCount(0)
		await expect(filter).toBeFocused()
	}
})

test("form pickers: the date range, Treatment and Monthly Budget pickers keep page scroll and close with Escape", async ({
	page,
}) => {
	await seed(page, fixture("dense"))
	const size = page.viewportSize()
	if (!size) throw new Error("The test needs a viewport")
	await page.setViewportSize({ width: 1600, height: 900 })
	await page.goto("/records?per_page=100")
	{
		const picker = page.getByRole("button", { name: /^(Any date|\d{1,2} \w{3})/ }).first()
		await expect(picker).toBeVisible()
		await expectOpenKeepsScroll(page, picker)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("dialog")).toHaveCount(0)
		await expect(page.getByRole("listbox")).toHaveCount(0)
	}
	await page.setViewportSize(size)
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Create Record" })
	await expect(editor).toBeVisible()
	for (const label of ["Treatment", "Monthly Budget"]) {
		const select = editor.getByRole("combobox", { name: label })
		await select.scrollIntoViewIfNeeded()
		const top = Math.round(await page.evaluate(() => scrollY))
		await select.click()
		await expect(page.getByRole("listbox")).toBeVisible()
		expect(Math.round(await page.evaluate(() => scrollY))).toBe(top)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("listbox")).toHaveCount(0)
		await expect(editor).toBeVisible()
		// A Monthly Budget applies only to spending, so choose it before the next picker.
		if (label === "Treatment") {
			await select.click()
			await page.getByRole("option", { name: "Spending", exact: true }).click()
		}
	}
})

// ---------------------------------------------------------------------------------------------
// Sidebar and keyboard chrome

test("shell chrome: the text font is requested with the page, once, so a list does not move when it arrives", async ({
	page,
}) => {
	await page.goto("/allocator/pending")
	await page.evaluate(() => document.fonts.ready.then(() => undefined))
	const requests = await page.evaluate(() =>
		(performance.getEntriesByType("resource") as PerformanceResourceTiming[])
			.filter(entry => entry.name.includes("inter-latin-wght"))
			.map(entry => entry.initiatorType),
	)
	expect(requests).toEqual(["link"])
})

test("shell chrome: month navigation, Create Record and the sidebar trigger work by keyboard with pointer cursors", async ({
	page,
}) => {
	await page.goto("/?month=October&year=2026")
	const previous = page.getByRole("button", { name: "Previous month", exact: true })
	await expect(previous).toHaveCSS("cursor", "pointer")
	await previous.focus()
	await page.keyboard.press("Enter")
	await expect(page.getByRole("heading", { name: "September 2026", level: 2 })).toBeVisible()
	await page.goto("/records")
	const create = page.getByRole("button", { name: "Create Record", exact: true })
	await expect(create).toHaveCSS("cursor", "pointer")
	await create.focus()
	await page.keyboard.press("Space")
	await expect(page.getByRole("dialog", { name: "Create Record" })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(page.getByRole("dialog")).toHaveCount(0)
	const toggle = toggleSidebar(page)
	await expect(toggle).toHaveCSS("cursor", "pointer")
	await toggle.focus()
	await page.keyboard.press("Enter")
	await expect(
		page
			.getByRole("link", { name: "Statements", exact: true })
			.filter({ visible: true })
			.first(),
	).toBeVisible()
})

test("sidebar: Ctrl+B collapses and expands it on a desktop, and the shell has no rail handle", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 })
	await gotoReady(page, "/records")
	// Collapsed, the sidebar keeps only its icons, so a link shrinks to an icon's width.
	const statements = page.getByRole("link", { name: "Statements", exact: true }).first()
	const width = async () => (await box(statements)).width
	await expect.poll(width).toBeGreaterThan(120)
	// The rail looked like a resize handle but only toggled the sidebar.
	await expect(page.getByRole("button", { name: "Toggle Sidebar", exact: true })).toHaveCount(1)
	await page.keyboard.press("Control+b")
	await expect.poll(width).toBeLessThan(48)
	await page.keyboard.press("Control+b")
	await expect.poll(width).toBeGreaterThan(120)
})

test("sidebar: on a phone it opens as a sheet showing the brand and returns focus on close", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await gotoReady(page, "/privacy")
	const toggle = toggleSidebar(page)
	await toggle.focus()
	await page.keyboard.press("Enter")
	const sheet = page.getByRole("dialog")
	await expect(sheet).toBeVisible()
	await expect(sheet.getByText("Finpoint", { exact: true })).toBeVisible()
	await expect(sheet.getByText("Local-first finance", { exact: true })).toBeVisible()
	await page.keyboard.press("Escape")
	await expect(sheet).toHaveCount(0)
	await expect(toggle).toBeFocused()
})

test("sidebar: Categories, Statement Rules and Data keep their own sidebar routes, with no top-bar navigation or Settings tabs (D-011)", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 900 })
	await page.goto("/records")
	for (const [name, path] of [
		["Categories", "/categories"],
		["Statement Rules", "/statement-rules"],
		["Data", "/sync"],
		["Settings", "/settings"],
	] as const) {
		const link = page.getByRole("link", { name, exact: true }).first()
		await expect(link).toBeInViewport()
		await link.click()
		await expect(page).toHaveURL(path)
	}
	// The page header holds the sidebar trigger and the title, and no navigation of its own.
	const heading = page.getByRole("heading", { level: 1 })
	await expect(heading).toHaveText("Settings")
	const header = await box(heading)
	const links = await page.getByRole("link").filter({ visible: true }).all()
	for (const link of links) {
		const rect = await link.boundingBox()
		if (!rect) continue
		const inHeaderBand = rect.y < header.y + header.height && rect.x > header.x - 8
		expect(inHeaderBand, `${await link.textContent()} is not a top-bar link`).toBe(false)
	}
	await expect(page.getByRole("tablist")).toHaveCount(0)
	await expect(page.getByRole("tab")).toHaveCount(0)
})

test("sidebar: a tap on its trigger before the phone layout settles opens the mobile menu", async ({
	page,
}) => {
	// Report a desktop width until released, so the app boots believing it is on a desktop,
	// as it does for the moment before its mobile check runs.
	await page.addInitScript(() => {
		const width = Object.getOwnPropertyDescriptor(window, "innerWidth")?.get
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			get: () => (Reflect.get(window, "__released") ? width?.call(window) : 1440),
		})
	})
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto("/")
	const trigger = toggleSidebar(page)
	await expect(trigger).toBeVisible()
	await page.evaluate(() => Reflect.set(window, "__released", true))
	await trigger.click()
	// Let the mobile check catch up with the real width.
	await page.setViewportSize({ width: 800, height: 844 })
	await page.setViewportSize({ width: 390, height: 844 })
	const menu = page.getByRole("dialog")
	await expect(menu).toBeVisible()
	await expect(menu.getByRole("link", { name: "Records", exact: true })).toBeVisible()
})

test("mobile sheets: the sidebar and the filters animate in and out, and appear without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/table/filter-sidebar.tsx" },
}, async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await gotoReady(page, "/records")
	const filters = page.getByRole("button", { name: "Filters", exact: true })
	await expect(filters).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Filters", exact: true }), {
		open: () => filters.click(),
		close: () => page.keyboard.press("Escape"),
	})
	await page.emulateMedia({ reducedMotion: "no-preference" })
	const trigger = toggleSidebar(page)
	await expectModalMotion(page, page.getByRole("dialog", { name: "Sidebar", exact: true }), {
		open: () => trigger.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

// ---------------------------------------------------------------------------------------------
// Navigation history

test("Account root: a fresh visit drops a persisted self-target and shows no dead Back", async ({
	page,
}) => {
	await gotoReady(page, "/accounts?query=Everyday")
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	await expectBackAboveHeading(page, "Back to Accounts")
	await gotoReady(page, "/accounts?query=Everyday")
	await expect(pageHeading(page)).toHaveText("Accounts")
	await expectNoBack(page)
	await page.reload()
	await expect(pageHeading(page)).toHaveText("Accounts")
	await expectNoBack(page)
})

test("ordinary links: Back and Forward keep the latest distinct origin", async ({ page }) => {
	await gotoReady(page, "/terms")
	await page.getByRole("main").getByRole("link", { name: "Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL("/privacy")
	await page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
		.click()
	await expect(page).toHaveURL("/terms")
	await expectBackAboveHeading(page, "Back to Privacy Policy")
	await page.goBack()
	await expect(page).toHaveURL("/privacy")
	await expectBackAboveHeading(page, "Back to Terms of Service")
	await page.goForward()
	await expect(page).toHaveURL("/terms")
	await expectBackAboveHeading(page, "Back to Privacy Policy")
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL("/privacy")
})

test("ordinary links: an origin captured on click survives a filter URL update before the route changes", async ({
	page,
}) => {
	await gotoReady(page, "/privacy?query=before")
	const terms = page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
	await terms.evaluate(link =>
		link.addEventListener(
			"click",
			() => window.history.replaceState(null, "", "/privacy?query=after"),
			{ once: true },
		),
	)
	await terms.click()
	await expect(page).toHaveURL("/terms")
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL("/privacy?query=before")
})

test("Account root: browser Back leaves no self-target and Forward restores the exact origin", async ({
	page,
}) => {
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	const detail = page.url()
	await expectBackAboveHeading(page, "Back to Accounts")
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
})

test("browser traversal: a malformed history snapshot is ignored and the valid filtered origin is kept", async ({
	page,
}) => {
	const errors: string[] = []
	page.on("pageerror", error => errors.push(error.message))
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = new URL(page.url())
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	await expectBackAboveHeading(page, "Back to Accounts")
	// The app keeps its Back stack in the browser's history entry, which outlives the page;
	// an entry written by an older or broken build must not take the app down.
	await page.evaluate(
		url =>
			history.replaceState(
				{
					...history.state,
					finpointHistory: [
						{ name: "Invalid", url: "//[" },
						{ name: "Accounts", url },
					],
				},
				"",
			),
		origin.pathname + origin.search,
	)
	await page.goBack()
	await expect(page).toHaveURL(origin.href)
	await page.goForward()
	await expectBackAboveHeading(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin.href)
	expect(errors).toEqual([])
})

test("stored history: malformed entries never crash and show no Back, and valid entries survive beside them", async ({
	page,
}) => {
	const errors: string[] = []
	page.on("pageerror", error => errors.push(error.message))
	for (const stored of [
		"not-json{",
		"null",
		"{}",
		"[{}]",
		'[{"name":"","url":"/privacy"}]',
		'[{"name":"x","url":"https://evil.com/"}]',
		'[{"name":"x","url":"not-a-path"}]',
		JSON.stringify([{ name: "x", url: "//evil.com/" }]),
		JSON.stringify([{ name: "x", url: "/\\evil.com/" }]),
	]) {
		await gotoReady(page, "/terms")
		await page.evaluate(value => localStorage.setItem("history", value), stored)
		await page.reload()
		await expect(pageHeading(page)).toBeVisible()
		await expectNoBack(page)
	}
	await page.evaluate(() =>
		localStorage.setItem(
			"history",
			JSON.stringify([
				{ name: "Privacy Policy", url: "/privacy" },
				{ junk: 1 },
				{ name: "Malformed", url: "//[" },
			]),
		),
	)
	await page.reload()
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL("/privacy")
	expect(errors).toEqual([])
})

test("drills: Back and Forward restore a filtered drill, and a Statement opens over its Account", async ({
	page,
}) => {
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	const detail = page.url()
	await page
		.getByRole("link", { name: /FairPrice Run/ })
		.filter({ visible: true })
		.first()
		.click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toContainText("FairPrice Run")
	await expect(page).toHaveURL(detail)
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expectBackAboveHeading(page, "Back to Accounts")
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin)
})

test("browser traversal: the same detail entered from two filtered origins returns to each", async ({
	page,
}) => {
	// Starting a search pushes an entry, so the unsearched list and the search are two entries.
	await gotoReady(page, "/accounts")
	const first = page.url()
	const back = page.getByRole("button", { name: "Back to Accounts", exact: true })
	const open = () => page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	const atDetail = async () => {
		await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
		await expectBackAboveHeading(page, "Back to Accounts")
	}
	await open()
	await atDetail()
	await back.click()
	await expect(page).toHaveURL(first)
	await page.getByPlaceholder("Search Accounts...").fill("Everyday")
	await expect(page).toHaveURL(/query=Everyday/)
	const second = page.url()
	await open()
	await atDetail()
	// Entries: first, first-visit detail, second, second-visit detail.
	await page.goBack()
	await expect(page).toHaveURL(second)
	await expectNoBack(page)
	await page.goBack()
	await expect(page).toHaveURL(first)
	await page.goBack()
	await atDetail()
	await page.goForward()
	await expect(page).toHaveURL(first)
	await page.goForward()
	await expect(page).toHaveURL(second)
	await page.goForward()
	await atDetail()
	await back.click()
	await expect(page).toHaveURL(second)
	// The first visit's entry returns to the unsearched list, not to the search.
	await page.goBack()
	await atDetail()
	await page.goBack()
	await expect(page).toHaveURL(second)
	await page.goBack()
	await expect(page).toHaveURL(first)
	await page.goBack()
	await atDetail()
	await back.click()
	await expect(page).toHaveURL(first)
})

test("Records sheet: a chart drill adds no Back; browser Back closes it, Forward reopens it and Escape pops it", async ({
	page,
}) => {
	await gotoReady(page, "/?month=October&year=2026")
	const origin = page.url()
	const sheet = page.getByRole("dialog", { name: "Groceries", exact: true })
	await page
		.getByRole("link", { name: /^Groceries/ })
		.first()
		.click()
	await expect(page).toHaveURL(new RegExp(`category_ids=${IDS.categories.groceries}`))
	const drilled = page.url()
	await expect(sheet).toBeVisible()
	await expectNoBack(page)
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expect(sheet).toHaveCount(0)
	await page.goForward()
	await expect(page).toHaveURL(drilled)
	await expect(sheet).toBeVisible()
	// Closing pops the entry the drill pushed, so no duplicate Dashboard entry is left behind.
	await page.keyboard.press("Escape")
	await expect(page).toHaveURL(origin)
	await expect(sheet).toHaveCount(0)
	await page.goForward()
	await expect(page).toHaveURL(drilled)
})

test("delayed navigation: an ordinary link survives an inert click and a modified click before it commits", async ({
	page,
}) => {
	for (const second of ["inert", "modified"] as const) {
		await resetHistory(page, "/privacy")
		const terms = page
			.getByRole("main")
			.getByRole("link", { name: "Terms of Service", exact: true })
		const paragraph = await page
			.getByRole("main")
			.getByRole("paragraph")
			.first()
			.elementHandle()
		// Dispatch both clicks in one task, so the second lands before the route commits.
		await terms.evaluate(
			(link, { other, second }) => {
				const click = (target: Element, extra: MouseEventInit = {}) =>
					target.dispatchEvent(
						new MouseEvent("click", {
							bubbles: true,
							cancelable: true,
							button: 0,
							...extra,
						}),
					)
				click(link)
				if (second === "inert" && other) click(other)
				else
					click(
						link,
						navigator.platform.includes("Mac") ? { metaKey: true } : { ctrlKey: true },
					)
			},
			{ other: paragraph, second },
		)
		await expect(page).toHaveURL("/terms")
		await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
		await expect(page).toHaveURL("/privacy")
		await expectNoBack(page)
	}
})

test("Workflow tabs: switching tabs captures no history and clears an established origin", async ({
	page,
}) => {
	await gotoReady(page, "/privacy")
	await page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
		.click()
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	await gotoReady(page, "/allocator")
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	const tabs = page.getByRole("navigation", { name: "Workflow views" })
	await tabs.getByRole("link", { name: "Replace Pending", exact: true }).click()
	await expect(page).toHaveURL(/\/allocator\/pending/)
	await expectNoBack(page)
	await tabs.getByRole("link", { name: "Fix Duplicates", exact: true }).click()
	await expect(page).toHaveURL(/\/allocator\/duplicates/)
	await expectNoBack(page)
	await tabs.getByRole("link", { name: "Allocate to Records", exact: true }).click()
	await expect(page).toHaveURL(/\/allocator(\?|$)/)
	await expectNoBack(page)
})

test("detail pages: a reload keeps the Back origin, including a Unicode multi-filter list behind a Statement preview", async ({
	page,
}) => {
	await gotoReady(page, "/accounts")
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	await expect(page.getByRole("button", { name: "Back to Accounts", exact: true })).toBeVisible()
	await page.reload()
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL("/accounts")

	const origin =
		"/statements?query=K%C5%8Dpi&account_id=t1-acc-revolut&start_date=2026-10-01&end_date=2026-10-31"
	await gotoReady(page, origin)
	await page
		.getByRole("link", { name: /Kōpi Gathering/ })
		.filter({ visible: true })
		.first()
		.click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toContainText("Kōpi")
	await expect(page).toHaveURL(origin)
	await page.reload()
	await expect(page).toHaveURL(origin)
	await expect(
		page
			.getByRole("link", { name: /Kōpi Gathering/ })
			.filter({ visible: true })
			.first(),
	).toBeVisible()
	await expectNoBack(page)
})

test("Back: rapid clicks pop exactly once while navigation is pending", async ({ page }) => {
	await gotoReady(page, "/privacy")
	await page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
		.click()
	await expect(page).toHaveURL("/terms")
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(`/accounts/${IDS.accounts.dbs}`)
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).evaluate(back => {
		back.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
		back.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
	})
	await expect(page).toHaveURL(origin)
	await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 500)))
	await expect(page).toHaveURL(origin)
})

test("detail pages: with no origin, a fallback Back sits above the heading and opens the list", async ({
	page,
}) => {
	for (const [route, name, list] of [
		[`/accounts/${IDS.accounts.dbs}`, "Back to Accounts", "/accounts"],
		[`/budgets/${IDS.budgets.manual}`, "Back to Budgets", "/budgets"],
	] as const) {
		await resetHistory(page, route)
		await expectBackAboveHeading(page, name)
		await page.getByRole("button", { name, exact: true }).click()
		await expect(page).toHaveURL(list)
	}
})

test("keyboard drills: Records, Statements, Accounts, Budgets and Categories keep exact origins and return focus", async ({
	page,
}) => {
	await test.step("Records: Enter opens the Record over its filtered list and Escape returns focus", async () => {
		const origin =
			"/records?query=FairPrice+Run&page=1&per_page=5&start_date=2026-10-01&end_date=2026-10-31&min_amount=-100&max_amount=0"
		await resetHistory(page, origin)
		const open = page
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true })
			.first()
		await open.focus()
		await page.keyboard.press("Enter")
		const preview = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(preview).toContainText("FairPrice Run")
		await expect(preview.getByRole("button", { name: "Edit", exact: true })).toBeFocused()
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(preview).toHaveCount(0)
		await expect(page).toHaveURL(origin)
		await expect(open).toBeFocused()
	})
	await test.step("Statements: Enter opens the Statement over its filtered list and Escape returns focus", async () => {
		const origin =
			"/statements?query=STARBUCKS&page=1&per_page=5&start_date=2026-10-01&end_date=2026-10-31"
		await resetHistory(page, origin)
		const open = page
			.getByRole("link", { name: /STARBUCKS 4455/ })
			.filter({ visible: true })
			.first()
		await open.focus()
		await page.keyboard.press("Enter")
		const preview = page.getByRole("dialog", { name: "Statement", exact: true })
		await expect(preview).toContainText("STARBUCKS 4455")
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(preview).toHaveCount(0)
		await expect(open).toBeFocused()
	})
	for (const [origin, card, detail, back] of [
		[
			"/accounts?query=One+Card",
			"One Card",
			`/accounts/${IDS.accounts.uob}`,
			"Back to Accounts",
		],
		[
			"/budgets?query=October+Buffer",
			"October Buffer",
			`/budgets/${IDS.budgets.manual}`,
			"Back to Budgets",
		],
	] as const) {
		await test.step(`${card}: Enter on the card opens its page and Back by keyboard returns to the filtered list`, async () => {
			await resetHistory(page, origin)
			const article = page
				.getByRole("article")
				.filter({ has: page.getByRole("heading", { name: card, exact: true }) })
			await article.focus()
			await page.keyboard.press("Enter")
			await expect(page).toHaveURL(detail)
			await expectBackAboveHeading(page, back)
			await page.getByRole("button", { name: back, exact: true }).focus()
			await page.keyboard.press("Enter")
			await expect(page).toHaveURL(origin)
		})
	}
	await test.step("Budget: a Record opened over the Budget leaves Budgets as the only origin", async () => {
		await resetHistory(page, "/budgets?query=October+Buffer")
		await page.getByRole("article").filter({ hasText: "October Buffer" }).focus()
		await page.keyboard.press("Enter")
		await expect(page).toHaveURL(`/budgets/${IDS.budgets.manual}`)
		const budget = page.url()
		const open = page
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true })
			.first()
		await open.focus()
		await page.keyboard.press("Enter")
		const preview = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(preview).toBeVisible()
		await expect(page).toHaveURL(budget)
		await page.keyboard.press("Escape")
		await expect(preview).toHaveCount(0)
		await expect(open).toBeFocused()
		await page.getByRole("button", { name: "Back to Budgets", exact: true }).click()
		await expect(page).toHaveURL("/budgets?query=October+Buffer")
	})
	await test.step("Categories: Enter on a Category opens its editor over the filtered list and Escape returns focus", async () => {
		const origin = "/categories?query=Groceries"
		await resetHistory(page, origin)
		const edit = page.getByRole("button", { name: "Edit Groceries", exact: true })
		await edit.focus()
		await page.keyboard.press("Enter")
		await expect(page.getByRole("dialog")).toBeVisible()
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(page.getByRole("dialog")).toHaveCount(0)
		await expect(edit).toBeFocused()
	})
})

test("static links: a link nested in a detail page keeps the Back history", async ({ page }) => {
	await resetHistory(page, "/sync")
	await page.getByRole("link", { name: "Privacy Policy", exact: true }).first().click()
	await expect(page).toHaveURL("/privacy")
	await expectBackAboveHeading(page, "Back to Data")
	await page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
		.click()
	await expect(page).toHaveURL("/terms")
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL("/privacy")
	await page.getByRole("button", { name: "Back to Data", exact: true }).click()
	await expect(page).toHaveURL("/sync")
})

test("history clearing: a cancelled link and the sidebar clear history, and drills over the Records sheet close in Escape order", async ({
	page,
}) => {
	await resetHistory(page, "/privacy")
	const terms = page
		.getByRole("main")
		.getByRole("link", { name: "Terms of Service", exact: true })
	await terms.evaluate(link =>
		link.addEventListener("click", event => event.preventDefault(), { once: true }),
	)
	await terms.click()
	await expect(page).toHaveURL("/privacy")
	await expectNoBack(page)
	await terms.click()
	await expect(page).toHaveURL("/terms")
	await expect(page.getByRole("button", { name: /^Back to / })).toHaveCount(1)

	if ((page.viewportSize()?.width ?? 0) < 768) await toggleSidebar(page).click()
	await page
		.getByRole("link", { name: "Dashboard", exact: true })
		.filter({ visible: true })
		.click()
	await expect(page).toHaveURL(/\/(\?|$)/)
	await expectNoBack(page)

	const origin = "/?month=October&year=2026&scope=all"
	await resetHistory(page, origin)
	await page.getByRole("button", { name: /^5 October: \$84\.20 spent/ }).click()
	await expect(page).toHaveURL(/start_date=2026-10-05/)
	const sheet = page.getByRole("dialog", { name: "Records", exact: true })
	await expect(sheet).toBeVisible()
	const drilled = page.url()
	await sheet.getByRole("link", { name: "Open FairPrice Run", exact: true }).click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview).toBeVisible()
	await expect(page).toHaveURL(drilled)
	// Escape closes the Record first and leaves the sheet it was opened from.
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expect(sheet).toBeVisible()
	await expectNoBack(page)
	await page.keyboard.press("Escape")
	await expect(sheet).toHaveCount(0)
	await expect(page).toHaveURL(origin)
})

test("Back: pressed as soon as a drilled Account appears, it returns to its origin", async ({
	page,
}) => {
	await resetHistory(page, "/accounts?query=Everyday")
	const origin = page.url()
	const card = page.getByRole("heading", { name: "Everyday Savings", exact: true })
	await expect(card).toBeVisible()
	// Press Back from inside the page on the first frame it exists, before the drill's URL
	// commits: the drill must not override the back navigation.
	await card.evaluate(heading => (heading as HTMLElement).click())
	// The Back button is found by role and name, and clicked on the frame it appears.
	await page
		.getByRole("button", { name: /^Back to Accounts/ })
		.evaluate(back => (back as HTMLElement).click())
	await expect(page).toHaveURL(origin)
	await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1000)))
	await expect(page).toHaveURL(origin)
	await expect(card).toBeVisible()
})

test("Back: after a link opened in a new tab, it returns this one to the month and scope of its address", async ({
	page,
	context,
}) => {
	await page.goto("/?month=October&year=2026")
	const main = page.getByRole("main")
	const month = main.getByRole("heading", { level: 2 })
	await expect(month).toHaveText(/October/)
	const opened = context.waitForEvent("page")
	await main
		.getByRole("link", { name: /Unallocated Statements/ })
		.filter({ visible: true })
		.first()
		.click({ modifiers: ["ControlOrMeta"] })
	await (await opened).close()
	await page.bringToFront()

	await page.getByRole("button", { name: "Previous month", exact: true }).click()
	await expect(month).toHaveText(/September/)
	await page.getByRole("button", { name: /^Back to / }).click()
	await expect(page).toHaveURL(/month=October/)
	await expect(month).toHaveText(/October/)
	await page.getByRole("button", { name: "Next month", exact: true }).click()
	await expect(month).toHaveText(/November/)
})

test("month navigation: a screen reader hears the month it lands on", async ({ page }) => {
	await page.goto("/?month=October&year=2026")
	await expect(page).toHaveTitle("Oct 2026 Overview · Finpoint")
	const heard = (title: string) => page.getByRole("alert").filter({ hasText: title })
	await expect(heard("Overview")).toHaveCount(0)
	await page.getByRole("button", { name: "Previous month", exact: true }).click()
	await expect(heard("Sep 2026 Overview · Finpoint")).toHaveCount(1)
	await page.getByRole("button", { name: "Next month", exact: true }).click()
	await expect(heard("Oct 2026 Overview · Finpoint")).toHaveCount(1)
})

test("month navigation: two fast clicks on Next month advance two months", async ({ page }) => {
	await page.goto("/?month=October&year=2026")
	const next = page.getByRole("button", { name: "Next month", exact: true })
	await expect(page.getByRole("heading", { name: "October 2026" })).toBeVisible()
	// The second click lands as soon as the first has rendered November or a frame has passed,
	// before the first navigation has necessarily settled.
	await next.evaluate(
		(button: HTMLButtonElement) =>
			new Promise<void>(resolve => {
				let clicked = false
				const clickAgain = () => {
					if (clicked) return
					clicked = true
					observer.disconnect()
					button.click()
					resolve()
				}
				const observer = new MutationObserver(() => {
					if (document.body.innerText.includes("November 2026")) clickAgain()
				})
				observer.observe(document.body, {
					childList: true,
					subtree: true,
					characterData: true,
				})
				button.click()
				requestAnimationFrame(() => requestAnimationFrame(clickAgain))
			}),
	)
	await expect(page).toHaveURL(/month=December&year=2026/)
	await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible()
})

// ---------------------------------------------------------------------------------------------
// Routes

const TITLES = {
	"/": "Dashboard",
	"/records": "Records",
	"/statements": "Statements",
	"/accounts": "Accounts",
	"/budgets": "Budgets",
	"/categories": "Categories",
	"/allocator": "Workflows",
	"/allocator/pending": "Workflows",
	"/allocator/duplicates": "Workflows",
	"/importer": "Importer",
	"/settings": "Settings",
	"/sync": "Data",
	"/statement-rules": "Statement Rules",
	"/privacy": "Privacy Policy",
	"/terms": "Terms of Service",
	[`/accounts/${IDS.accounts.dbs}`]: "Account",
	[`/budgets/${IDS.budgets.manual}`]: "Budget",
} as Record<string, string>

test("every page: fits the viewport, titles its header and document, and every enabled button shows a pointer and is Tab-reachable", async ({
	page,
}) => {
	test.setTimeout(180_000)
	for (const [route, title] of Object.entries(TITLES)) {
		await test.step(route, async () => {
			await page.goto(route)
			await expect(pageHeading(page)).toBeVisible()
			await expect(page.getByRole("heading", { level: 1 })).toHaveText(title)
			await expect(page).toHaveTitle(/ · Finpoint$/)
			await settle(page)
			const width = page.viewportSize()?.width ?? 0
			expect(
				await page.evaluate(
					() =>
						document.documentElement.scrollWidth - document.documentElement.clientWidth,
				),
				`${route} has no horizontal scroll`,
			).toBeLessThanOrEqual(1)
			const failures = await page
				.getByRole("button")
				.filter({ visible: true })
				.evaluateAll(
					(buttons, width) =>
						buttons.flatMap(element => {
							const button = element as HTMLButtonElement
							if (button.disabled || button.getAttribute("aria-disabled") === "true")
								return []
							const rect = button.getBoundingClientRect()
							const parent = button.parentElement
							const composite = [
								parent?.closest('[role="tablist"]'),
								parent?.closest('[role="menu"]'),
								parent?.closest('[role="grid"]'),
								parent?.closest('[role="radiogroup"]'),
								parent?.closest('[role="toolbar"]'),
								parent?.closest('[role="group"]'),
							].some(Boolean)
							const problems = [
								getComputedStyle(button).cursor !== "pointer" && "cursor",
								button.tabIndex < 0 && !composite && "tab",
								(rect.x < -1 || rect.right > width + 1) && "offscreen",
							].filter(Boolean)
							return problems.length
								? [
										`${button.getAttribute("aria-label") || button.textContent?.trim()}: ${problems.join(", ")}`,
									]
								: []
						}),
					width,
				)
			expect(failures, route).toEqual([])
		})
	}
})

// Every empty, missing or loading message these routes can show. None may appear while the
// database is still opening, because nothing has been read yet.
const PREMATURE = [
	"Loading",
	"Please wait",
	"No Records found.",
	"No Records attached.",
	"No matching Records",
	"No Statements found.",
	"No Unallocated Statements.",
	"No Statements",
	"No Pending Statements",
	"No unallocated imports",
	"No Accounts yet.",
	"No Categories yet.",
	"No Categories found.",
	"No Budgets yet.",
	"No Allocations",
	"No Statements allocated yet",
	"Account not found.",
	"Budget not found.",
	"Page not found",
	"Unable to open",
]

/**
 * Holds the app's database open request at the browser boundary, once `hold` is set in
 * session storage, until `__resumeDatabase()` releases it.
 */
async function holdDatabase(page: Page) {
	await page.addInitScript(() => {
		const open = indexedDB.open.bind(indexedDB)
		const waiting: (() => void)[] = []
		Object.defineProperty(window, "__pendingDatabaseOpen", { get: () => waiting.length })
		Object.defineProperty(window, "__resumeDatabase", {
			value: () => {
				for (const resume of waiting.splice(0)) resume()
			},
		})
		indexedDB.open = (...args: Parameters<IDBFactory["open"]>) => {
			const request = open(...args)
			if (args[0] !== "finpoint" || !sessionStorage.getItem("hold")) return request
			let callback: IDBOpenDBRequest["onsuccess"] = null
			Object.defineProperty(request, "onsuccess", {
				get: () => callback,
				set: handler => {
					callback = handler
				},
			})
			request.addEventListener("success", event =>
				waiting.push(() => callback?.call(request, event)),
			)
			return request
		}
	})
}

/**
 * The chrome a route may paint before its data, by role and name. Each entry's descendants
 * count as that chrome; its ancestors may paint only their own box. Everything else in the
 * main landmark or an open dialog must paint nothing while the database is held.
 */
function heldChrome(page: Page) {
	const main = page.getByRole("main")
	return [
		// The page title above a directory or workflow: route copy, not data.
		main.getByRole("heading", {
			level: 2,
			name: /^(Workflows|Accounts|Categories|Budgets|October 2026)$/,
		}),
		// The line under the title: fixed route copy.
		main.getByText(
			/^(Balances and activity across imported and manual Accounts|Through 15 Oct · SGD|The expenses, income|Imported and manually entered activity|Spending plans with|What each Record is for|Allocate Statements, fix duplicates|Automatic Record attachment|Manual Record attachment|\w+ Account · ID )/,
		),
		// The Workflows tabs: navigation between routes.
		main.getByRole("navigation", { name: "Workflow views" }),
		// Search and filter controls: the user's input, not the data.
		main.getByRole("searchbox", { name: /^Search/ }),
		main.getByRole("textbox", { name: /^Search/ }),
		main.getByRole("combobox").filter({ hasText: /^All Accounts$/ }),
		main.getByRole("button", {
			name: /^(Filters|Clear|Create Category|Create Budget)$/,
		}),
		// The Allocate table's column headers: the shape of the list, with no rows.
		main.getByRole("row", { name: /^Select all Statements on this page/ }),
		// On a phone the same headers are the select-all checkbox and a Statement label.
		main.getByRole("checkbox", { name: "Select all Statements on this page" }),
		main.getByText("Statement", { exact: true }),
		// Paging controls: the page number comes from the URL.
		main.getByRole("navigation", { name: "pagination" }),
		// The Dashboard's month controls: the month comes from the URL.
		main.getByRole("button", { name: /^(Previous month|Oct 2026|Next month)$/ }),
		// The pending queue's "Select a Pending Statement" pane: it asks for a choice, and
		// shows before and after the data alike.
		main.getByRole("region").filter({ hasText: /^Select a Pending Statement/ }),
		// An open dialog's title and close button.
		page.getByRole("dialog").getByRole("heading"),
		page.getByRole("dialog").getByRole("button", { name: "Close" }),
	]
}

test("every route: paints no loading copy, empty copy, busy indicator or placeholder while the database opens, then reveals its data (D-010)", async ({
	page,
}) => {
	test.setTimeout(180_000)
	await holdDatabase(page)
	await page.goto("/privacy")
	await page.evaluate(() => sessionStorage.setItem("hold", "1"))
	for (const [route, ready] of [
		["/records", "FairPrice Run"],
		["/statements", "Pasar malam snacks"],
		["/allocator", "STARBUCKS 4455"],
		["/allocator/pending", "Pasar malam snacks"],
		[`/accounts/${IDS.accounts.dbs}`, "Everyday Savings"],
		[`/budgets/${IDS.budgets.manual}`, "October Buffer"],
		["/accounts", "Everyday Savings"],
		["/categories", "Groceries"],
		["/budgets", "October Buffer"],
		["/?month=October&year=2026&records=1", "FairPrice Run"],
		[`/records?record=${IDS.records.groceries}`, "FairPrice Run"],
	] as const) {
		await test.step(route, async () => {
			await page.goto(route)
			await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
			await expect
				.poll(() => page.evaluate(() => Reflect.get(window, "__pendingDatabaseOpen")))
				.toBeGreaterThan(0)
			// The data surfaces, the header row's ends and the allowed chrome, by role and name.
			const main = await page.getByRole("main").elementHandle()
			const toggle = await page
				.getByRole("main")
				.getByRole("button", { name: "Toggle Sidebar" })
				.elementHandle()
			const title = await page.getByRole("heading", { level: 1 }).elementHandle()
			const dialogs = await page.getByRole("dialog").elementHandles()
			const chrome = (
				await Promise.all(heldChrome(page).map(locator => locator.elementHandles()))
			).flat()
			// Watch every frame of a held interval, not a single moment.
			const seen = await page.evaluate(
				held =>
					new Promise<string[]>(resolve => {
						const premature = held.premature
						const main = held.main as Element | null
						const toggle = held.toggle as Element | null
						const title = held.title as Element | null
						const dialogs = held.dialogs as Element[]
						const chrome = held.chrome as Element[]
						const found = new Set<string>()
						const end = performance.now() + 500
						const check = () => {
							const text = document.body.innerText
							for (const message of premature)
								if (text.includes(message)) found.add(message)
							if (document.querySelector('[role="progressbar"]'))
								found.add("progress bar")
							if (document.querySelector('[aria-busy="true"]'))
								found.add("busy region")
							// A skeleton or spinner loops forever, labelled or not.
							if (
								document
									.getAnimations()
									.some(
										animation =>
											animation.playState === "running" &&
											animation.effect?.getComputedTiming().iterations ===
												Infinity,
									)
							)
								found.add("looping placeholder")
							// The header row is the smallest element holding both the sidebar toggle
							// and the page heading; it is chrome. Its ancestors, the allowed chrome's
							// ancestors and each surface may paint only their own box.
							let header: Element | null = toggle
							while (header && title && !header.contains(title))
								header = header.parentElement
							const allowed = new Set<Element>([
								...chrome,
								...(header ? [header] : []),
							])
							const boxes = new Set<Element>()
							for (const element of allowed)
								for (
									let node = element.parentElement;
									node;
									node = node.parentElement
								)
									boxes.add(node)
							const clear = /^rgba\(.*, 0\)$|^transparent$/
							const paints = (element: Element) => {
								const rect = element.getBoundingClientRect()
								if (!rect.width || !rect.height) return []
								const style = getComputedStyle(element)
								if (style.visibility === "hidden" || Number(style.opacity) === 0)
									return []
								const out: string[] = []
								const box =
									boxes.has(element) ||
									element === main ||
									dialogs.includes(element)
								// What a box paints of its own: a fill (colour or image, so a
								// gradient shimmer counts), a border, a shadow or an outline.
								const surface = (style: CSSStyleDeclaration, prefix = "") => {
									if (!style.backgroundColor.match(clear))
										out.push(`${prefix}background`)
									if (style.backgroundImage !== "none")
										out.push(`${prefix}background image`)
									if (
										Number.parseFloat(style.borderTopWidth) +
											Number.parseFloat(style.borderRightWidth) +
											Number.parseFloat(style.borderBottomWidth) +
											Number.parseFloat(style.borderLeftWidth) >
										0
									)
										out.push(`${prefix}border`)
									if (style.boxShadow !== "none") out.push(`${prefix}shadow`)
									if (
										style.outlineStyle !== "none" &&
										Number.parseFloat(style.outlineWidth) > 0
									)
										out.push(`${prefix}outline`)
								}
								if (!box) {
									surface(style)
									// A ::before or ::after paints for its element: its box, and any
									// content other than an empty string (text, a counter, an image).
									for (const pseudo of ["::before", "::after"]) {
										const generated = getComputedStyle(element, pseudo)
										if (
											generated.content !== "none" &&
											generated.content !== "normal" &&
											generated.display !== "none" &&
											generated.visibility !== "hidden" &&
											Number(generated.opacity) !== 0
										) {
											surface(generated, `${pseudo} `)
											if (generated.content !== '""')
												out.push(`${pseudo} content`)
										}
									}
									// Graphics paint whatever their source: inline svg, img, canvas,
									// video and embedded documents. A decorative one (aria-hidden, or
									// an img with empty alt) that sits right beside allowed chrome and
									// fits in a square as tall as it (a search field's glass) belongs
									// to it. Any other paints: one further up the allowed chrome's
									// ancestors, or one wide or tall enough to stand in for rows.
									const tag = element.tagName.toLowerCase()
									if (
										[
											"svg",
											"img",
											"canvas",
											"video",
											"object",
											"embed",
											"iframe",
										].includes(tag) &&
										!(
											(element.getAttribute("aria-hidden") === "true" ||
												(tag === "img" &&
													element.getAttribute("alt") === "")) &&
											[...(element.parentElement?.children ?? [])].some(
												sibling => {
													if (
														sibling === element ||
														!allowed.has(sibling)
													)
														return false
													const side =
														sibling.getBoundingClientRect().height
													return rect.width <= side && rect.height <= side
												},
											)
										)
									)
										out.push(tag === "svg" ? "icon" : tag)
								}
								if (
									[...element.childNodes].some(
										node =>
											node.nodeType === Node.TEXT_NODE &&
											node.textContent?.trim(),
									)
								)
									out.push("text")
								return out
							}
							const walk = (element: Element) => {
								if (allowed.has(element)) return
								const painted = paints(element)
								if (painted.length) {
									const rect = element.getBoundingClientRect()
									found.add(
										`${element.tagName} paints ${painted.join(", ")} (${Math.round(rect.width)}x${Math.round(rect.height)} "${element.textContent?.trim().slice(0, 30)}")`,
									)
									return
								}
								for (const child of element.children) walk(child)
							}
							for (const surface of [main, ...dialogs]) if (surface) walk(surface)
							if (performance.now() <= end) {
								requestAnimationFrame(check)
								return
							}
							resolve([...found])
						}
						check()
					}),
				{ premature: PREMATURE, main, toggle, title, dialogs, chrome },
			)
			expect(seen, "nothing premature renders while the database is opening").toEqual([])
			await expect(page.getByText(ready).filter({ visible: true })).toHaveCount(0)
			await page.evaluate(() => Reflect.get(window, "__resumeDatabase")())
			await expect(page.getByText(ready).filter({ visible: true }).first()).toBeVisible()
		})
	}
})

test("every route: once the database opens, its data enters once and stays", {
	tag: "@motion",
}, async ({ page }) => {
	await holdDatabase(page)
	await page.goto("/privacy")
	await page.evaluate(() => sessionStorage.setItem("hold", "1"))
	for (const [route, ready] of [
		["/records", (page: Page) => page.getByRole("link", { name: /^Open / }).first()],
		["/statements", (page: Page) => page.getByText("Pasar malam snacks", { exact: true })],
	] as const) {
		await page.goto(route)
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
		await expect
			.poll(() => page.evaluate(() => Reflect.get(window, "__pendingDatabaseOpen")))
			.toBeGreaterThan(0)
		// Let the shell and the route's own entrance finish while the database stays held, so
		// any progress recorded below belongs to the data's arrival.
		await settle(page)
		await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)))
		// Release the database, then record the painted opacity of the ready item every frame for
		// 1.5 seconds; a frame where it is not on screen counts as fully transparent.
		const { times, targets } = await record(
			page,
			[ready(page)],
			() => page.evaluate(() => Reflect.get(window, "__resumeDatabase")()),
			{ until: 1500 },
		)
		const frames = times.map(
			time =>
				(targets[0] ?? []).flatMap(copy =>
					copy.frames.filter(frame => frame.time === time),
				)[0]?.opacity ?? 0,
		)
		const shown = frames.findIndex(opacity => opacity > 0.01)
		expect(shown, `${route}: the data arrives`).toBeGreaterThanOrEqual(0)
		const after = frames.slice(shown)
		expect(Math.min(...after), `${route}: the data enters, not appears at once`).toBeLessThan(
			0.95,
		)
		const settled = after.findIndex(opacity => opacity > 0.99)
		expect(settled, `${route}: the entrance finishes`).toBeGreaterThan(0)
		expect(
			Math.min(...after.slice(settled)),
			`${route}: once entered, the data does not enter again`,
		).toBeGreaterThan(0.99)
	}
})

test("empty pages: Records, Statements, Accounts, Categories, Budgets and the Records sheet show useful copy", async ({
	page,
}) => {
	await seed(page, fixture("empty"))
	for (const [route, empty] of [
		["/records", "No Records found."],
		["/statements", "No Statements found."],
		["/accounts", "No Accounts yet. Import a bank export or create a Manual Account."],
		["/categories", "No Categories yet."],
		["/budgets", "No Budgets yet."],
		["/?month=October&year=2026&records=1", "No matching Records"],
	] as const) {
		await page.goto(route)
		await expect(page.getByText(empty, { exact: true }).filter({ visible: true })).toBeVisible()
	}
})

test("missing IDs: Account and Budget pages say not found, and a missing preview says so over a usable list", async ({
	page,
}) => {
	for (const [list, param, name, row] of [
		["/records", "record", "Record", "Open FairPrice Run"],
		["/statements", "statement", "Statement", /SHENG SIONG/],
	] as const) {
		await page.goto(`${list}?${param}=no-such-id`)
		await expect(page.getByText(`Unable to open this ${name}.`, { exact: true })).toBeVisible()
		await expect(page.getByRole("dialog")).toHaveCount(0)
		await expect(pageHeading(page)).toHaveText(`${name}s`)
		await page.getByRole("link", { name: row }).filter({ visible: true }).first().click()
		await expect(page.getByRole("dialog", { name, exact: true })).toBeVisible()
	}
	for (const [route, copy] of [
		["/accounts/no-such-id", "Account not found."],
		["/budgets/no-such-id", "Budget not found."],
	] as const) {
		await page.goto(route)
		await expect(page.getByText(copy, { exact: true })).toBeVisible()
	}
})

test("static pages: Privacy and Terms are readable, and an unmatched route offers Records", async ({
	page,
}) => {
	for (const [route, heading] of [
		["/privacy", "Privacy Policy"],
		["/terms", "Terms of Service"],
	] as const) {
		await page.goto(route)
		await expect(pageHeading(page)).toHaveText(heading)
		expect((await page.getByRole("main").innerText()).length).toBeGreaterThan(500)
	}
	await page.goto("/no-such-route")
	await expect(
		page.getByRole("heading", { name: "Page not found", level: 2, exact: true }),
	).toBeVisible()
	await page.getByRole("link", { name: "Browse Records", exact: true }).click()
	await expect(page).toHaveURL("/records")
	await expect(pageHeading(page)).toHaveText("Records")
})

test("monthly headers: hydrate without errors when the browser date differs from the server's", async ({
	page,
}) => {
	const errors: string[] = []
	page.on("pageerror", error => errors.push(error.message))
	page.on("console", message => {
		if (message.type() === "error") errors.push(message.text())
	})
	await setDateOnly(page, new Date("2001-01-15T12:00:00+08:00"))
	for (const [route, heading, subtitle] of [
		["/", "January 2001", "Through 15 Jan · SGD · Based on Record dates"],
		["/?month=December&year=2000", "December 2000", "Full month · SGD · Based on Record dates"],
	] as const) {
		await page.goto(route)
		await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
		await expect(page.getByText(subtitle, { exact: true })).toBeVisible()
		await expect(page.getByRole("button", { name: "Next month" })).toBeEnabled()
	}
	expect(errors.filter(error => error.match(/hydrat|server rendered/i))).toEqual([])
	await setDateOnly(page, NOW)
})

test("narrow desktop: pages stack by width and popups keep 8px side margins", async ({ page }) => {
	await page.setViewportSize({ width: 900, height: 800 })
	await page.goto("/allocator/pending")
	const queue = page.getByRole("region", { name: "Pending Statements", exact: true })
	await expect(queue).toBeVisible()
	await page.getByRole("button", { name: /^Pasar malam snacks/ }).click()
	await expect(queue).toBeHidden()
	await expect(
		page.getByRole("button", { name: "Back to Pending Statements", exact: true }),
	).toBeVisible()
	for (const route of ["/accounts", "/budgets", "/categories", "/statement-rules"]) {
		await page.goto(route)
		await expect(page.getByRole("article").first()).toBeVisible()
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth,
			),
			route,
		).toBeLessThanOrEqual(1)
	}
	await page.setViewportSize({ width: 800, height: 800 })
	await page.goto("/records")
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const creator = await box(page.getByRole("dialog", { name: "Create Record" }))
	expect(creator.x).toBeGreaterThanOrEqual(8)
	expect(creator.x + creator.width).toBeLessThanOrEqual(800 - 8)
})

test("toasts and theme: saving shows a toast, and the Appearance control switches the painted theme", async ({
	page,
}) => {
	await page.goto("/settings")
	await page.getByRole("radio", { name: "50" }).click()
	await page.getByRole("button", { name: "Save rows per page" }).click()
	await expect(page.getByText("Rows per page saved.", { exact: true })).toBeVisible()
	// The colour painted under the page heading: the first opaque background behind it.
	// On a phone the sidebar sheet hides the page from assistive tech while it is open.
	const heading = page.getByRole("heading", { level: 1, includeHidden: true })
	const luminance = () =>
		heading.evaluate(heading => {
			for (let node: Element | null = heading; node; node = node.parentElement) {
				const canvas = document.createElement("canvas")
				canvas.width = canvas.height = 1
				const context = canvas.getContext("2d")
				if (!context) throw new Error("Canvas is required to read a colour")
				context.fillStyle = getComputedStyle(node).backgroundColor
				context.fillRect(0, 0, 1, 1)
				const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data
				if (a === 255) return (r + g + b) / 3
			}
			return Number.NaN
		})
	if ((page.viewportSize()?.width ?? 0) < 768) await toggleSidebar(page).click()
	const appearance = page
		.getByRole("radiogroup", { name: "Appearance" })
		.filter({ visible: true })
	await appearance.getByRole("radio", { name: "Light" }).click()
	await expect.poll(luminance).toBeGreaterThan(200)
	await appearance.getByRole("radio", { name: "Dark" }).click()
	await expect.poll(luminance).toBeLessThan(60)
})

test("iOS viewport: keeps one viewport meta with maximum-scale=1 on iPhone and iPadOS across navigations, and leaves Android and desktop untouched", async ({
	browser,
	baseURL,
	isMobile,
}) => {
	// WebKit applies the last viewport meta in <head>, so every tag must be checked.
	const readViewports = (p: Page) =>
		p.evaluate(() =>
			[...document.head.children]
				.filter(node => node.getAttribute("name") === "viewport")
				.map(node => node.getAttribute("content") ?? ""),
		)
	const cases = [
		{
			label: "iPhone",
			userAgent:
				"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
			touchPoints: 5,
			locks: true,
		},
		{
			label: "iPadOS desktop mode",
			userAgent:
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
			touchPoints: 5,
			locks: true,
		},
		{
			label: "Android",
			userAgent:
				"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
			touchPoints: 5,
			locks: false,
		},
		{
			label: "macOS desktop",
			userAgent:
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
			touchPoints: 0,
			locks: false,
		},
	] as const

	for (const { label, userAgent, touchPoints, locks } of cases) {
		const context = await browser.newContext({
			baseURL,
			userAgent,
			serviceWorkers: "block",
			viewport: isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
		})
		await context.addInitScript(points => {
			Object.defineProperty(navigator, "maxTouchPoints", {
				configurable: true,
				get: () => points,
			})
		}, touchPoints)
		const p = await context.newPage()
		const errors: string[] = []
		p.on("pageerror", error => errors.push(error.message))
		await p.goto("/records")
		await expect(pageHeading(p)).toBeVisible()
		const onLoad = await readViewports(p)
		expect(onLoad, `${label} on load has one viewport meta`).toHaveLength(1)
		if (locks) expect(onLoad.at(-1), `${label} on load`).toContain("maximum-scale=1")
		else expect(onLoad.at(-1), `${label} on load`).not.toContain("maximum-scale")
		if (locks) {
			if (isMobile) await toggleSidebar(p).click()
			await p.getByRole("link", { name: "Statements", exact: true }).first().click()
			await expect(pageHeading(p)).toHaveText("Statements")
			const afterNav = await readViewports(p)
			expect(afterNav, `${label} after navigation has one viewport meta`).toHaveLength(1)
			expect(afterNav.at(-1), `${label} after navigation`).toContain("maximum-scale=1")
		}
		expect(errors, `${label} has no page errors`).toEqual([])
		await context.close()
	}
})

// ---------------------------------------------------------------------------------------------
// Route motion

test("card grids: Accounts, Budgets and Categories enter as a cascade in the viewport, and stay still under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	test.setTimeout(180_000)
	await seed(page, fixture("dense"))
	await page.setViewportSize({ width: 1920, height: 1440 })
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		for (const target of ["Accounts", "Budgets", "Categories"]) {
			await page.goto("/records")
			await expect(pageHeading(page)).toBeVisible()
			const samples = await paintedRows(page, page.getByRole("article"), () =>
				page.getByRole("link", { name: target, exact: true }).first().click(),
			)
			// Dense has 32 Accounts, 35 Budgets and 40 Categories: a tall screen shows more than twelve.
			if (reducedMotion === "reduce") expectPaintedStill(samples, 2)
			else expectVisibleRowCascade(asRowSamples(samples), 13)
		}
	}
})

test("route entrances: a page fades in on client navigation", {
	tag: "@motion",
}, async ({ page }) => {
	await gotoReady(page, "/privacy")
	await expect(pageHeading(page)).toHaveText("Privacy Policy")
	// Follow the arriving page's heading, frame by frame, as the link opens it.
	const [heading] = await paintedRows(
		page,
		page.getByRole("heading", { name: "Terms of Service", level: 2 }),
		() =>
			page
				.getByRole("main")
				.getByRole("link", { name: "Terms of Service", exact: true })
				.click(),
	)
	const opacities = (heading?.frames ?? []).map(frame => frame.opacity)
	expect(opacities.length, "the page arrived within a second").toBeGreaterThan(2)
	expect(opacities[0], "the page starts faded").toBeLessThan(0.95)
	expect(opacities.at(-1), "the page settles opaque").toBe(1)
})
