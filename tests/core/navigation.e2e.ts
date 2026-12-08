import type { Page } from "@playwright/test"
import { expect, test } from "../support/fixtures"

async function expectBackAboveHeadingFromHistoryRegressions(page: Page, backName: string) {
	const back = page.getByRole("button", { name: backName, exact: true })
	await expect(back).toBeVisible()
	// Poll: the heading may still be in its entrance animation.
	await expect
		.poll(async () => {
			const backBox = await back.boundingBox()
			const headingBox = await page.locator("main h2").first().boundingBox()
			if (!backBox || !headingBox) return Number.NaN
			return headingBox.y - (backBox.y + backBox.height)
		}, "Back sits above the heading")
		.toBeGreaterThan(0)
}

// The history provider writes localStorage once it has loaded, which proves hydration:
// before then link clicks are plain browser navigations and record no origin.
async function gotoReady(page: Page, url: string) {
	await page.goto(url)
	await expect.poll(() => page.evaluate(() => localStorage.getItem("history"))).not.toBeNull()
}

// An absent Back control must stay absent: a bare count of zero passes before a late commit.
async function expectNoBack(page: Page) {
	await expect(page.getByRole("button", { name: /^Back to / })).toHaveCount(0)
	const appeared = await page.evaluate(
		() =>
			new Promise<boolean>(resolve => {
				const end = performance.now() + 300
				const check = () => {
					const found = [...document.querySelectorAll("button")].some(button =>
						button.textContent?.trim().startsWith("Back to"),
					)
					if (found || performance.now() > end) resolve(found)
					else requestAnimationFrame(check)
				}
				check()
			}),
	)
	expect(appeared, "No Back control appears after the page settles").toBe(false)
}

async function expectBackAboveHeadingFromKeyboardNavigation(page: Page, name: string) {
	const back = page.getByRole("button", { name, exact: true })
	await expect(back).toBeVisible()
	const backBox = await back.boundingBox()
	const headingBox = await page.locator("main h2").first().boundingBox()
	if (!backBox || !headingBox) throw new Error("Back and heading need layout boxes")
	expect(backBox.y + backBox.height).toBeLessThan(headingBox.y)
}

async function keyboardBack(page: Page, name: string, url: RegExp | string) {
	const back = page.getByRole("button", { name, exact: true })
	await expectBackAboveHeadingFromKeyboardNavigation(page, name)
	await back.focus()
	await page.keyboard.press("Enter")
	await expect(page).toHaveURL(url)
}

// Steps that assert history behaviour reset the provider first: clearing
// localStorage then navigating starts each step with the empty history a
// fresh context would have, so earlier steps never pollute later origins.
async function resetHistory(page: Page, url: string) {
	await page.evaluate(() => localStorage.clear())
	await page.goto(url)
	await expect.poll(() => page.evaluate(() => localStorage.getItem("history"))).not.toBeNull()
}

test("Account root: fresh root drops persisted self-target without a dead Back click", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/accounts?query=Everyday")
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem("history")))
		.toContain("/accounts?query=Everyday")
	await gotoReady(page, "/accounts?query=Everyday")
	await expect(
		page.locator("main").getByRole("heading", { name: "Accounts", level: 2, exact: true }),
	).toBeVisible()
	await expect.poll(() => page.evaluate(() => localStorage.getItem("history"))).toBe("[]")
	await expectNoBack(page)
})

test("ordinary link: cycle preserves the latest distinct origin across browser traversal", async ({
	page,
}) => {
	await gotoReady(page, "/terms")
	await page.locator("main").getByRole("link", { name: "Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL(/\/privacy$/)
	await page.locator("main").getByRole("link", { name: "Terms of Service", exact: true }).click()
	await expect(page).toHaveURL(/\/terms$/)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Privacy Policy")
	await page.goBack()
	await expect(page).toHaveURL(/\/privacy$/)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Terms of Service")
	await page.goForward()
	await expect(page).toHaveURL(/\/terms$/)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Privacy Policy")
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL(/\/privacy$/)
})

test("Account root: browser Back returns without a self-target and Forward restores its exact origin", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	const detail = page.url()
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
})

test("browser traversal: rejects malformed snapshot URLs and retains the valid filtered origin", async ({
	page,
	workspace,
}) => {
	void workspace
	const errors: string[] = []
	page.on("pageerror", error => errors.push(error.message))
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	const detail = page.url()
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.evaluate(origin => {
		const url = new URL(origin)
		history.replaceState(
			{
				...history.state,
				finpointHistory: [
					{ name: "Invalid", url: "//[" },
					{ name: "Accounts", url: url.pathname + url.search },
				],
			},
			"",
		)
	}, origin)
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin)
	expect(errors).toEqual([])
})

test("drill: browser Back and Forward restore a filtered drill, and a Statement opens over its Account", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	const detail = page.url()
	// A Statement opens in a preview over the Account, so the drill stack still ends here.
	await page
		.locator('a[href="/statements?statement=t1-s-groceries"]')
		.filter({ visible: true })
		.click()
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toBeVisible()
	await expect(page).toHaveURL(detail)
	await page.keyboard.press("Escape")
	await expect(preview).toHaveCount(0)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
})

test("browser traversal: distinguishes the same detail URL entered from two filtered origins", async ({
	page,
	workspace,
}) => {
	void workspace
	// Starting a search pushes an entry; refining an existing query replaces
	// it. Keep the first origin unsearched so both browser entries exist.
	await gotoReady(page, "/accounts")
	const firstOrigin = page.url()
	const open = () => page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await open()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	const detail = page.url()
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(firstOrigin)
	await page.getByPlaceholder("Search accounts...").fill("Everyday")
	await expect(page).toHaveURL(/query=Everyday/)
	const secondOrigin = page.url()
	expect(secondOrigin).not.toBe(firstOrigin)
	await open()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.goBack()
	await expect(page).toHaveURL(secondOrigin)
	await expectNoBack(page)
	await page.goBack()
	await expect(page).toHaveURL(firstOrigin)
	await page.goBack()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.goForward()
	await expect(page).toHaveURL(firstOrigin)
	await page.goForward()
	await expect(page).toHaveURL(secondOrigin)
	await page.goForward()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(secondOrigin)
	// Return to the first detail entry again and use its Back, rather than
	// merely accepting the label shared by both origins.
	await page.goBack()
	await expect(page).toHaveURL(detail)
	await page.goBack()
	await expect(page).toHaveURL(secondOrigin)
	await page.goBack()
	await expect(page).toHaveURL(firstOrigin)
	await page.goBack()
	await expect(page).toHaveURL(detail)
	await expectBackAboveHeadingFromHistoryRegressions(page, "Back to Accounts")
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(firstOrigin)
})

test("Records sheet: a chart drill adds no Back, browser Back closes it and Forward reopens it", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/?month=October&year=2026")
	const origin = page.url()
	const sheet = page.getByRole("dialog", { name: "Groceries", exact: true })
	await page
		.locator('[data-slot="card"]')
		.filter({
			has: page
				.locator('[data-slot="card-title"]')
				.filter({ hasText: "Categories this month" }),
		})
		.getByRole("link", { name: /Groceries/ })
		.click()
	await expect(page).toHaveURL(/category_ids=t1-cat-groceries/)
	const records = page.url()
	await expect(sheet).toBeVisible()
	await expectNoBack(page)
	await page.goBack()
	await expect(page).toHaveURL(origin)
	await expect(sheet).toHaveCount(0)
	await page.goForward()
	await expect(page).toHaveURL(records)
	await expect(sheet).toBeVisible()
	// Closing pops the entry the drill pushed, so no duplicate Dashboard entry is left behind.
	await page.keyboard.press("Escape")
	await expect(page).toHaveURL(origin)
	await expect(sheet).toHaveCount(0)
	await expectNoBack(page)
	await page.goForward()
	await expect(page).toHaveURL(records)
	await expect(sheet).toBeVisible()
})

test("delayed navigation: ordinary navigation survives an intervening inert click", async ({
	page,
}) => {
	await gotoReady(page, "/privacy")
	await expectNoBack(page)
	// Dispatch both clicks in one task so the paragraph click lands before
	// the route arrival commits the pending origin.
	await page.evaluate(() => {
		const link = document.querySelector('main a[href="/terms"]')
		const paragraph = document.querySelector("main p")
		if (!(link instanceof HTMLAnchorElement) || !(paragraph instanceof Element))
			throw new Error("Expected the Terms link and body copy")
		link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
		paragraph.dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
		)
	})
	await expect(page).toHaveURL(/\/terms$/)
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL(/\/privacy$/)
	await expectNoBack(page)
})

test("delayed navigation: ordinary navigation survives an intervening modified click", async ({
	page,
}) => {
	await gotoReady(page, "/privacy")
	await expectNoBack(page)
	await page.evaluate(() => {
		const link = document.querySelector('main a[href="/terms"]')
		if (!(link instanceof HTMLAnchorElement)) throw new Error("Expected the Terms link")
		link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
		const modifier = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
		link.dispatchEvent(
			new MouseEvent("click", {
				bubbles: true,
				cancelable: true,
				button: 0,
				...modifier,
			}),
		)
	})
	await expect(page).toHaveURL(/\/terms$/)
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL(/\/privacy$/)
	await expectNoBack(page)
})

test("workflow tabs: do not capture history", async ({ page }) => {
	await gotoReady(page, "/allocator")
	await expectNoBack(page)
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

test("workflow tabs: established ordinary origin clears across tabs", async ({ page }) => {
	await gotoReady(page, "/privacy")
	await page.getByRole("link", { name: "Terms of Service", exact: true }).click()
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	await gotoReady(page, "/allocator")
	await expect(
		page.getByRole("button", { name: "Back to Privacy Policy", exact: true }),
	).toBeVisible()
	await page
		.getByRole("navigation", { name: "Workflow views" })
		.getByRole("link", { name: "Replace Pending", exact: true })
		.click()
	await expect(page).toHaveURL(/\/allocator\/pending/)
	await expectNoBack(page)
})

test("stored history: malformed entries never crash and expose no Back entry", async ({ page }) => {
	const payloads = [
		"not-json{",
		"null",
		"{}",
		"[{}]",
		'[{"name":"","url":"/privacy"}]',
		'[{"name":"x","url":"https://evil.com/"}]',
		'[{"name":"x","url":"not-a-path"}]',
		JSON.stringify([{ name: "x", url: "//evil.com/" }]),
		JSON.stringify([{ name: "x", url: String.fromCharCode(47, 92) + "evil.com/" }]),
	]
	for (const payload of payloads) {
		await gotoReady(page, "/terms")
		await page.evaluate(stored => localStorage.setItem("history", stored), payload)
		await page.reload()
		await expect(page.locator("main h2").first()).toBeVisible()
		await expectNoBack(page)
	}
})

test("stored history: valid entries survive alongside invalid ones", async ({ page }) => {
	await gotoReady(page, "/terms")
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
	await expect(page).toHaveURL(/\/privacy$/)
})

test("reloaded detail: keeps its Back origin", async ({ page, workspace }) => {
	void workspace
	await gotoReady(page, "/accounts")
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	// Reload only after the detail URL commits, or the reload lands on the list.
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	await expect(page.getByRole("button", { name: "Back to Accounts", exact: true })).toBeVisible()
	await page.reload()
	await expect(page.getByRole("button", { name: "Back to Accounts", exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts(\?|$)/)
})

test("multifilter Unicode origin: a Statement preview keeps the exact filtered list across reload", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(
		page,
		"/statements?query=K%C5%8Dpi&account_id=t1-acc-revolut&start_date=2026-10-01&end_date=2026-10-31",
	)
	const origin = page.url()
	await page
		.locator('a[href="/statements?statement=t1-s-unicode"]')
		.filter({ visible: true })
		.click()
	// The preview opens over the list: the filtered URL is untouched, so nothing can be lost.
	const preview = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(preview).toContainText("Kōpi")
	await expect(page).toHaveURL(origin)
	await page.reload()
	await expect(page).toHaveURL(origin)
	await expect(
		page.locator('a[href="/statements?statement=t1-s-unicode"]').filter({ visible: true }),
	).toBeVisible()
	await expectNoBack(page)
})

test("rapid Back clicks: pop exactly once while navigation is pending", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/accounts?query=Everyday")
	const origin = page.url()
	await page.getByRole("heading", { name: "Everyday Savings", exact: true }).click()
	await expect(page).toHaveURL(/\/accounts\/t1-acc-dbs$/)
	// Two synchronous activations: the second lands while the first
	// navigation is still pending and must be ignored.
	await page.getByRole("button", { name: "Back to Accounts", exact: true }).evaluate(back => {
		back.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
		back.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }))
	})
	await expect(page).toHaveURL(origin)
	await expectNoBack(page)
})

test("detail fallback: keeps Back above its heading", async ({ page, workspace }) => {
	void workspace
	for (const [route, backName] of [
		["/accounts/t1-acc-dbs", "Back to Accounts"],
		["/budgets/t1-b-manual", "Back to Budgets"],
	] as const) {
		await gotoReady(page, route)
		await expectBackAboveHeadingFromHistoryRegressions(page, backName)
	}
})

test("encoded URL: Back pops an equivalent URL without becoming stuck disabled", async ({
	page,
	workspace,
}) => {
	void workspace
	await gotoReady(page, "/statements?query=FairPrice+Run")
	// Exercise the runtime equal-target guard through a validated traversal
	// snapshot; fresh loads now discard their trailing self entries earlier.
	await expect(
		page.locator('a[href="/statements?statement=t1-s-groceries"]').filter({ visible: true }),
	).toBeVisible()
	await page.evaluate(() => {
		window.dispatchEvent(
			new PopStateEvent("popstate", {
				state: {
					...history.state,
					finpointHistory: [
						{ name: "Privacy Policy", url: "/privacy" },
						{ name: "Statements", url: "/statements?query=FairPrice%20Run" },
					],
				},
			}),
		)
	})
	await page.getByRole("button", { name: "Back to Statements", exact: true }).click()
	const back = page.getByRole("button", { name: "Back to Privacy Policy", exact: true })
	await expect(back).toBeEnabled()
	await back.click()
	await expect(page).toHaveURL(/\/privacy$/)
})

test("ordinary navigation: keeps its captured origin across an intervening filter URL update", async ({
	page,
}) => {
	await gotoReady(page, "/privacy?query=before")
	await page.locator('main a[href="/terms"]').evaluate(link => {
		link.addEventListener(
			"click",
			() => window.history.replaceState(null, "", "/privacy?query=after"),
			{ once: true },
		)
	})
	await page.getByRole("link", { name: "Terms of Service", exact: true }).click()
	await expect(page).toHaveURL(/\/terms$/)
	await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
	await expect(page).toHaveURL(/\/privacy\?query=before$/)
})

// Origin drills share one seed but reset the history provider between steps:
// each drill asserts an exact origin that a previous drill's entries would
// otherwise pollute. Clearing localStorage then navigating starts each drill
// with the same empty history a fresh context would have.
test("keyboard origins: Records, Statements, Accounts, Budgets and Categories drills keep exact origins", async ({
	page,
	workspace,
}) => {
	expect(workspace).toBe("populated")
	const reset = async (origin: string) => {
		await page.evaluate(() => localStorage.clear())
		await page.goto(origin)
	}
	await test.step("Records list: keyboard opens the Record preview over the filtered list", async () => {
		const origin =
			"/records?query=FairPrice+Run&page=1&per_page=5&start_date=2026-10-01&end_date=2026-10-31&min_amount=-100&max_amount=0"
		await reset(origin)
		const open = page
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true })
			.first()
		await expect(open).toBeVisible()
		await open.focus()
		await page.keyboard.press("Enter")
		// The Record opens over its list: nothing navigates, so there is no origin to lose.
		const editor = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(editor).toBeVisible()
		await expect(editor).toContainText("FairPrice Run")
		// The preview opens on Edit, so the keyboard can go straight on to the form.
		await expect(editor.getByRole("button", { name: "Edit", exact: true })).toBeFocused()
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(editor).toHaveCount(0)
		await expect(page).toHaveURL(origin)
		await expect(open).toBeFocused()
	})
	await test.step("Statements list: keyboard opens the Statement preview over the filtered list", async () => {
		const origin =
			"/statements?query=STARBUCKS&page=1&per_page=5&start_date=2026-10-01&end_date=2026-10-31&min_amount=-10&max_amount=0"
		await reset(origin)
		// The description renders in both the mobile list and the desktop table;
		// exactly one is visible per viewport.
		await expect(
			page.locator("main").getByText("STARBUCKS 4455").filter({ visible: true }).first(),
		).toBeVisible()
		const open = page
			.locator('a[href^="/statements?statement="]')
			.filter({ visible: true })
			.first()
		await expect(open).toBeVisible()
		await open.focus()
		await page.keyboard.press("Enter")
		// The Statement opens over its list: nothing navigates, so there is no origin to lose.
		const preview = page.getByRole("dialog", { name: "Statement", exact: true })
		await expect(preview).toContainText("STARBUCKS 4455")
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(preview).toHaveCount(0)
		await expect(page).toHaveURL(origin)
		await expect(open).toBeFocused()
	})
	await test.step("Account card: keyboard card to detail to Back keeps exact origin", async () => {
		const origin = "/accounts?query=One+Card"
		await reset(origin)
		const card = page
			.locator("article", { has: page.getByRole("heading", { name: "One Card" }) })
			.first()
		await expect(card).toBeVisible()
		await card.focus()
		await page.keyboard.press("Enter")
		await expect(page).toHaveURL(/\/accounts\/t1-acc-uob/)
		await keyboardBack(page, "Back to Accounts", origin)
	})
	await test.step("Budget card: keyboard card Enter to detail to Back keeps exact origin", async () => {
		const origin = "/budgets?query=October+Buffer"
		await reset(origin)
		const card = page.locator("article", { hasText: "October Buffer" }).first()
		await expect(card).toBeVisible()
		await card.focus()
		await page.keyboard.press("Enter")
		await expect(page).toHaveURL(/\/budgets\/t1-b-manual/)
		await keyboardBack(page, "Back to Budgets", origin)
	})
	await test.step("Budget drill: keyboard opens a Record over the Budget and Back returns to Budgets", async () => {
		await reset("/budgets?query=October+Buffer")
		const card = page.locator("article", { hasText: "October Buffer" }).first()
		await expect(card).toBeVisible()
		await card.focus()
		await page.keyboard.press("Enter")
		await expect(page).toHaveURL(/\/budgets\/t1-b-manual/)
		const budgetUrl = page.url()
		await expect(
			page.getByRole("button", { name: "Back to Budgets", exact: true }),
		).toBeVisible()
		const open = page
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true })
			.first()
		await open.focus()
		await page.keyboard.press("Enter")
		// The Record opens over the Budget, so Budgets stays the only origin.
		const editor = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(editor).toBeVisible()
		await expect(page).toHaveURL(budgetUrl)
		await page.keyboard.press("Escape")
		await expect(editor).toHaveCount(0)
		await keyboardBack(page, "Back to Budgets", /\/budgets(\?|$)/)
	})
})

test("navigation history: Budget drill, fallbacks and static links preserve history", async ({
	page,
	workspace,
}) => {
	void workspace
	await test.step("Budget drill: a Record opens over the Budget and Back returns to Budgets", async () => {
		void workspace
		await resetHistory(page, "/budgets?query=October+Buffer")
		await page.locator("article", { hasText: "October Buffer" }).first().click()
		await expect(page).toHaveURL(/\/budgets\/t1-b-manual$/)
		await expect(
			page.getByRole("button", { name: "Back to Budgets", exact: true }),
		).toBeVisible()
		const origin = page.url()
		const back = await page
			.getByRole("button", { name: "Back to Budgets", exact: true })
			.boundingBox()
		const heading = await page
			.getByRole("heading", { name: "October Buffer", level: 2, exact: true })
			.boundingBox()
		if (!back || !heading) throw new Error("Back button and heading must have layout boxes")
		expect(back.y + back.height).toBeLessThan(heading.y)
		// A Record opens over the Budget, so the drill stack still ends at Budgets.
		await page
			.getByRole("link", { name: "Open FairPrice Run", exact: true })
			.filter({ visible: true })
			.first()
			.click()
		const editor = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(editor).toBeVisible()
		await expect(page).toHaveURL(origin)
		await page.keyboard.press("Escape")
		await expect(editor).toHaveCount(0)
		await expect(page).toHaveURL(origin)
		await page.getByRole("button", { name: "Back to Budgets", exact: true }).click()
		await expect(page).toHaveURL(/\/budgets\?query=October\+Buffer$/)
	})
	for (const [route, name, fallback] of [
		["/accounts/t1-acc-dbs", "Accounts", "/accounts"],
		["/budgets/t1-b-manual", "Budgets", "/budgets"],
	] as const) {
		await test.step(`direct ${name} detail: has a working fallback`, async () => {
			await resetHistory(page, route)
			await page.getByRole("button", { name: new RegExp(`^Back to ${name}$`, "i") }).click()
			await expect(page).toHaveURL(new RegExp(`${fallback}(\\?|$)`))
		})
	}
	await test.step("static-page links: preserve nested back history", async () => {
		await resetHistory(page, "/sync")
		await page.getByRole("link", { name: "Privacy Policy", exact: true }).click()
		await expect(page.getByRole("button", { name: /^Back to / })).toBeVisible()
		await page.getByRole("link", { name: "Terms of Service", exact: true }).click()
		// Privacy's own Back matches /^Back to / until Terms commits: wait for Terms.
		await expect(page).toHaveURL(/\/terms$/)
		await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
		await expect(page).toHaveURL(/\/privacy$/)
		// A successful Back unmounts its own button mid-tap on touch
		// viewports while the navigation still commits, hanging the tap on
		// the detached target. Bound the tap and keep the strict URL proof.
		// TODO: the hang mechanism is inferred from a completion-less trace, not
		// proven (e.g. actionability retry vs post-action wait). If a real mobile
		// Back defect ever hides behind this catch, split tap and navigation
		// proof instead.
		await page
			.getByRole("button", { name: /^Back to / })
			.click({ timeout: 5000 })
			.catch(() => undefined)
		await expect(page).toHaveURL(/\/sync$/)
	})
})

test("history clearing: cancelled links, sidebar and chart drills clear or preserve history", async ({
	page,
	workspace,
	isMobile,
}) => {
	void workspace
	await test.step("cancelled links: do not add a back destination", async () => {
		await resetHistory(page, "/privacy")
		const link = page.getByRole("link", { name: "Terms of Service", exact: true })
		await link.evaluate(element =>
			element.addEventListener("click", event => event.preventDefault(), { once: true }),
		)
		await link.click()
		await expect(page).toHaveURL(/\/privacy$/)
		await expect(page.getByRole("button", { name: /^Back to / })).toHaveCount(0)
		// A subsequent real navigation must record exactly one origin.
		await link.click()
		await page.getByRole("button", { name: "Back to Privacy Policy", exact: true }).click()
		await expect(page).toHaveURL(/\/privacy$/)
		await expect(page.getByRole("button", { name: /^Back to / })).toHaveCount(0)
	})
	await test.step("sidebar: clears drill history", async () => {
		await resetHistory(page, "/privacy")
		await page.getByRole("link", { name: "Terms of Service", exact: true }).click()
		await expect(page.getByRole("button", { name: /^Back to / })).toBeVisible()
		if (isMobile) await page.locator('header [data-slot="sidebar-trigger"]').click()
		// Desktop and mobile sidebars both render a Dashboard link; only one is visible.
		await page
			.getByRole("link", { name: "Dashboard", exact: true })
			.filter({ visible: true })
			.click()
		// The sidebar clears history at once, so Terms can lose its Back before Dashboard commits.
		await expect(page).toHaveURL(/\/(\?|$)/)
		await expect(page.getByRole("button", { name: /^Back to / })).toHaveCount(0)
	})
	await test.step("chart drill: a Record opens over the Records sheet and closes back to it", async () => {
		const origin = "/?month=October&year=2026&scope=all"
		await resetHistory(page, origin)
		await page.getByRole("button", { name: /^5 October: \$84.20 spent/ }).click()
		await expect(page).toHaveURL(/start_date=2026-10-05/)
		const sheet = page.getByRole("dialog", { name: "Records", exact: true })
		await expect(sheet).toBeVisible()
		await expectNoBack(page)
		const drilled = page.url()
		await sheet.getByRole("link", { name: "Open FairPrice Run", exact: true }).click()
		const editor = page.getByRole("dialog", { name: "Record", exact: true })
		await expect(editor).toBeVisible()
		await expect(page).toHaveURL(drilled)
		// Escape closes the Record first and leaves the sheet it was opened from.
		await page.keyboard.press("Escape")
		await expect(editor).toHaveCount(0)
		await expect(sheet).toBeVisible()
		await expect(page).toHaveURL(drilled)
		await expectNoBack(page)
		await page.keyboard.press("Escape")
		await expect(page).toHaveURL(origin)
	})
})

test("Back button: returns to its origin when pressed as soon as a drilled Account appears", async ({
	page,
	workspace,
}) => {
	void workspace
	await resetHistory(page, "/accounts?query=Everyday")
	const origin = page.url()
	await expect(page.getByRole("heading", { name: "Everyday Savings", exact: true })).toBeVisible()
	// Click Back from inside the page on the first frame it exists, before the drill's URL
	// commits: the drill must not override the back navigation.
	await page.evaluate(() => {
		const card = [...document.querySelectorAll("main h3")].find(
			heading => heading.textContent === "Everyday Savings",
		)
		if (!(card instanceof HTMLElement)) throw new Error("Expected the Everyday Savings card")
		card.click()
		const pressBack = () => {
			const back = [...document.querySelectorAll("button")].find(button =>
				button.textContent?.trim().startsWith("Back to Accounts"),
			)
			if (!back) {
				requestAnimationFrame(pressBack)
				return
			}
			back.click()
			Reflect.set(window, "__pressedBack", true)
		}
		requestAnimationFrame(pressBack)
	})
	await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pressedBack"))).toBe(true)
	await expect(page).toHaveURL(origin)
	await page.waitForTimeout(1000)
	await expect(page).toHaveURL(origin)
	await expect(page.getByRole("heading", { name: "Everyday Savings", exact: true })).toBeVisible()
})

test("mobile sidebar: a tap before the mobile layout settles opens the mobile menu", async ({
	page,
	isMobile,
}) => {
	test.skip(!isMobile, "Only phones switch to the mobile menu.")
	// Report a desktop width until released, so the app boots believing it is on a desktop,
	// as it does for the moment before its mobile check runs.
	await page.addInitScript(() => {
		const width = Object.getOwnPropertyDescriptor(window, "innerWidth")?.get
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			get: () => (Reflect.get(window, "__released") ? width?.call(window) : 1440),
		})
	})
	await page.goto("/")
	const trigger = page.locator('header [data-slot="sidebar-trigger"]')
	await expect(trigger).toBeVisible()
	await page.evaluate(() => Reflect.set(window, "__released", true))
	await trigger.click()
	// Let the mobile check catch up with the real width.
	await page.setViewportSize({ width: 800, height: 844 })
	await page.setViewportSize({ width: 390, height: 844 })
	await expect(page.locator('[data-sidebar="sidebar"][data-mobile="true"]')).toBeVisible()
})

test("month navigation: two fast clicks on Next month advance two months", async ({
	page,
	workspace,
}) => {
	void workspace
	await page.goto("/?month=October&year=2026")
	const next = page.getByRole("button", { name: "Next month", exact: true })
	await expect(page.getByRole("heading", { name: "October 2026" })).toBeVisible()
	// The second click lands once the first navigation has rendered (the heading shows the
	// optimistic month) or a frame has passed, and it must find the URL still on October: the
	// first navigation has not committed.
	const urlAtSecondClick = await next.evaluate(
		(button: HTMLButtonElement) =>
			new Promise<string>(resolve => {
				let clicked = false
				const clickAgain = () => {
					if (clicked) return
					clicked = true
					observer.disconnect()
					const url = location.search
					button.click()
					resolve(url)
				}
				const observer = new MutationObserver(() => {
					const rendered = [...document.querySelectorAll("h1, h2, h3")].some(heading =>
						heading.textContent?.includes("November 2026"),
					)
					if (rendered) clickAgain()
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
	expect(urlAtSecondClick).toContain("month=October")
	await expect(page).toHaveURL(/month=December&year=2026/)
	await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible()
})

test("duplicates search: typing filters the list and one Back undoes the search", async ({
	page,
	workspace,
}) => {
	void workspace
	await page.goto("/allocator/duplicates?view=all")
	const search = page.getByRole("textbox", { name: "Search statement descriptions" })
	await expect(page.getByText("GRAB RIDE 7712").first()).toBeVisible()
	const entries = await page.evaluate(() => history.length)
	await search.pressSequentially("DONKI", { delay: 40 })
	await expect(search).toHaveValue("DONKI")
	await expect(page).toHaveURL(/query=DONKI$/)
	await expect(page.getByText("GRAB RIDE 7712")).toHaveCount(0)
	await expect(page.getByText("DON DON DONKI PURCHASE 8821").first()).toBeVisible()
	expect(await page.evaluate(() => history.length)).toBe(entries + 1)
	await page.goBack()
	await expect(page).not.toHaveURL(/query=/)
	await expect(search).toHaveValue("")
	await expect(page.getByText("GRAB RIDE 7712").first()).toBeVisible()
})

test.describe("pending queue URL state", () => {
	test.use({ workspaceScenario: "dense" })
	const queueSearch = (page: Page) =>
		page
			.locator('section[aria-label="Pending statements"]')
			.getByPlaceholder("Search descriptions...")

	test("pending queue: a row chosen while an Account filter is pending keeps that filter", async ({
		page,
		workspace,
	}) => {
		void workspace
		await page.goto("/allocator/pending")
		const queue = page.locator('section[aria-label="Pending statements"]')
		const row = queue.locator("button[aria-pressed]").first()
		await expect(row).toBeVisible()
		const account = (await row.innerText()).match(/Dense Account \d+/)?.[0] ?? ""
		expect(account).not.toBe("")
		await queue.locator('[data-slot="select-trigger"]').first().click()
		const option = page.getByRole("option", { name: account, exact: true })
		await expect(async () => {
			await option.hover({ position: { x: 8, y: 8 } })
			await expect(option).toHaveAttribute("data-highlighted", "", { timeout: 250 })
		}).toPass({ timeout: 5000 })
		// The row is chosen after the filter's optimistic render but before its navigation
		// commits: a microtask later, in the same task.
		await page.evaluate(async () => {
			document.querySelector<HTMLElement>('[role="option"][data-highlighted]')?.click()
			await Promise.resolve()
			document
				.querySelector<HTMLElement>(
					'section[aria-label="Pending statements"] button[aria-pressed]',
				)
				?.click()
		})
		await expect(page).toHaveURL(/pending_statement_id=/)
		await expect(page).toHaveURL(/account_id=t1-d-acc-\d+/)
	})

	test("pending queue: choosing another row never shows the previous row's imports", async ({
		page,
		workspace,
	}) => {
		void workspace
		await page.goto("/allocator/pending?candidate_scope=all")
		await expect(
			page.locator('section[aria-label="Pending statements"] button[aria-pressed]').first(),
		).toBeVisible()
		// Each pending Statement's Account gets its own unallocated import to offer.
		await page.evaluate(
			() =>
				new Promise<void>((resolve, reject) => {
					const open = indexedDB.open("finpoint")
					open.onerror = () => reject(open.error)
					open.onsuccess = () => {
						const tx = open.result.transaction("statements", "readwrite")
						const store = tx.objectStore("statements")
						const all = store.getAll()
						all.onsuccess = () => {
							for (const row of all.result as {
								id: string
								account_id: string
								is_pending: number
							}[])
								if (row.is_pending === 1)
									store.put({
										id: `import-${row.id}`,
										account_id: row.account_id,
										description: `Import for ${row.id}`,
										datetime: "2026-10-01 09:00",
										amount: -1,
										index: 0,
										is_pending: 0,
									})
						}
						tx.oncomplete = () => resolve()
						tx.onerror = () => reject(tx.error)
					}
				}),
		)
		await page.reload()
		const rows = page.locator('section[aria-label="Pending statements"] button[aria-pressed]')
		const items = page.locator('[data-slot="pending-candidate-item"]')
		await rows.first().click()
		await expect(items.first()).toBeVisible()
		const before = await items.allInnerTexts()
		await page.evaluate(() => {
			const shown: string[] = []
			;(window as unknown as { shownCandidates: string[] }).shownCandidates = shown
			new MutationObserver(records => {
				for (const record of records)
					for (const node of record.addedNodes)
						if (node instanceof HTMLElement)
							for (const item of [node, ...node.querySelectorAll<HTMLElement>("*")])
								if (item.dataset.slot === "pending-candidate-item")
									shown.push(item.innerText)
			}).observe(document.body, { childList: true, subtree: true })
		})
		const back = page.getByRole("button", { name: "Back to pending Statements" })
		if (await back.isVisible()) await back.click()
		await rows.nth(1).click()
		await expect(rows.nth(1)).toHaveAttribute("aria-pressed", "true")
		await expect(items.first()).toBeVisible()
		await page.waitForTimeout(1000)
		const shown = await page.evaluate(
			() => (window as unknown as { shownCandidates: string[] }).shownCandidates,
		)
		const after = await items.allInnerTexts()
		expect(after).not.toEqual(before)
		expect(shown.filter(text => !after.includes(text))).toEqual([])
	})

	test("pending queue: one Back undoes a search and restores the URL and the box", async ({
		page,
		workspace,
	}) => {
		void workspace
		await page.goto("/allocator/pending")
		const search = queueSearch(page)
		await expect(search).toBeVisible()
		const entries = await page.evaluate(() => history.length)
		await search.pressSequentially("Dense pending 2", { delay: 40 })
		await expect(search).toHaveValue("Dense pending 2")
		await expect(page).toHaveURL(/query=Dense\+pending\+2$/)
		expect(await page.evaluate(() => history.length)).toBe(entries + 1)
		await page.goBack()
		await expect(page).not.toHaveURL(/query=/)
		await expect(search).toHaveValue("")
		await page.goForward()
		await expect(page).toHaveURL(/query=Dense\+pending\+2$/)
		await expect(search).toHaveValue("Dense pending 2")
	})

	test("pending queue: Back pressed right after typing restores the URL and the box", async ({
		page,
		workspace,
	}) => {
		void workspace
		await page.goto("/allocator/pending")
		const search = queueSearch(page)
		await expect(search).toBeVisible()
		await search.fill("Dense pending 1")
		await expect(page).toHaveURL(/query=Dense\+pending\+1$/)
		// Type and press Back in one task, before the typed search commits.
		await page.evaluate(() => {
			const input = document.querySelector<HTMLInputElement>(
				'section[aria-label="Pending statements"] input[placeholder="Search descriptions..."]',
			)
			const setValue = Object.getOwnPropertyDescriptor(
				HTMLInputElement.prototype,
				"value",
			)?.set
			setValue?.call(input, "Dense pending 12")
			input?.dispatchEvent(new Event("input", { bubbles: true }))
			history.back()
		})
		await expect(page).not.toHaveURL(/query=/)
		await expect(search).toHaveValue("")
		await page.waitForTimeout(650)
		await expect(page).not.toHaveURL(/query=/)
		await expect(search).toHaveValue("")
	})
})

test("Budget cards: prefetched details open without another route request", async ({
	page,
	workspace,
}) => {
	test.skip(
		process.env.PLAYWRIGHT_SERVER !== "production",
		"Next.js prefetches only in production",
	)
	void workspace
	const prefetched = page.waitForResponse(
		response =>
			new URL(response.url()).pathname === "/budgets/t1-b-manual" &&
			response.request().headers().rsc === "1" &&
			!response.request().headers()["next-router-prefetch"],
	)
	await page.goto("/budgets?query=October+Buffer")
	const response = await prefetched
	expect(response.ok()).toBe(true)
	// RSC prefetch streams can remain open. Let that request continue, but reject any
	// new detail request so navigation must use the route already being prefetched.
	const detailRoute = "**/budgets/t1-b-manual?**"
	await page.route(detailRoute, route => route.abort())
	try {
		await page.getByRole("link", { name: "October Buffer", exact: true }).click()
		await expect(
			page.getByRole("heading", { name: "October Buffer", exact: true }),
		).toBeVisible()
		await expect(page.getByRole("main")).toContainText("FairPrice Run")
	} finally {
		await page.unroute(detailRoute)
	}
	await page.getByRole("button", { name: "Back to Budgets", exact: true }).click()
	await expect(page).toHaveURL(/\/budgets\?query=October\+Buffer$/)
})
