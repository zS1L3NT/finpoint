// Offline use: production bundles register a service worker that saves Finpoint on its first
// visit, so it reopens, moves between pages, filters its lists and opens a saved Account with no connection.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import { IDS } from "../fixtures"
import { expect, NOW, test } from "../support/browser"
import { setDateOnly } from "../support/date-only"
import { CHECKOUT, PRODUCTION } from "../support/servers"
import { openFilters } from "../support/shell"

test.use({ serviceWorkers: "allow" })
test.skip(!PRODUCTION, "The service worker registers only in production bundles.")

/** Opens `path` and waits until the service worker controls the page and has saved the app. */
async function saveForOffline(page: Page, path: string) {
	await page.goto(path)
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
			timeout: 30_000,
		})
		.toBe(true)
	// The worker saves each Account's page after boot; wait for the one this file opens.
	await expect
		.poll(
			() =>
				page.evaluate(
					async id =>
						(await caches.keys()).length > 0 &&
						!!(await caches.match(`/accounts/${id}`)),
					IDS.accounts.dbs,
				),
			{ timeout: 30_000 },
		)
		.toBe(true)
}

test("Offline: a reload with no connection opens Finpoint with the workspace in it", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/accounts")

	await context.setOffline(true)
	await page.reload()

	await expect(page.getByRole("heading", { name: "Accounts", level: 2 })).toBeVisible()
	await expect(page.getByText("Everyday Savings").first()).toBeVisible()
})

test("Offline: moving between pages and opening a saved Account works with no connection", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/accounts")

	await context.setOffline(true)
	await page.getByText("Everyday Savings").first().click()
	await expect(page).toHaveURL(new RegExp(`/accounts/${IDS.accounts.dbs}$`))
	await expect(page.getByRole("heading", { name: "Everyday Savings", level: 2 })).toBeVisible()

	await page.goto("/budgets")
	await expect(page.getByText("October Buffer").first()).toBeVisible()
})

// Runs in the browser: whether an icon inside `element` has drawn; one still loading is an empty box.
const drawsShape = (element: Element) =>
	document
		.createTreeWalker(element, NodeFilter.SHOW_ELEMENT, node =>
			node instanceof SVGGeometryElement ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
		)
		.nextNode() !== null

test("Offline: every icon a Category can use is saved, packed into few files", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/categories")
	const scripts = await page.evaluate(async () => {
		const paths: string[] = []
		for (const key of await caches.keys())
			for (const request of await (await caches.open(key)).keys())
				paths.push(new URL(request.url).pathname)
		return paths.filter(path => path.endsWith(".js"))
	})
	expect(scripts.length).toBeLessThan(200)

	await context.setOffline(true)
	await page.reload()
	await page.getByRole("button", { name: "Create Category" }).first().click()
	const dialog = page.getByRole("dialog", { name: "Create Category" })
	for (const icon of ["anchor", "microscope", "zodiac-aries"]) {
		await dialog.getByPlaceholder("Search Lucide icons...").fill(icon.replaceAll("-", " "))
		const option = page.getByRole("option", { name: icon.replaceAll("-", " "), exact: true })
		await expect.poll(() => option.evaluate(drawsShape), icon).toBe(true)
	}
})

test("Settings: with no connection it says Finpoint is running locally and is saved for offline use", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/settings")

	await context.setOffline(true)
	await page.reload()

	await expect(page.getByText("You're offline - Finpoint is running locally")).toBeVisible()
	await expect(page.getByRole("button", { name: "Check for updates" })).toHaveCount(0)

	await context.setOffline(false)
	await expect(page.getByText("Ready for offline use")).toBeVisible()
	await expect(page.getByText("Version dev")).toBeVisible()
	await expect(page.getByRole("button", { name: "Check for updates" })).toBeEnabled()

	await page.goto("/sync")
	await expect(page.getByText("Saved in this browser only", { exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Check for updates" })).toHaveCount(0)
	await expect(page.getByText("Ready for offline use")).toHaveCount(0)
})

test("Offline: Accounts that arrive after launch are saved without a reload", async ({ page }) => {
	await saveForOffline(page, "/sync")
	const savedPages = () =>
		page.evaluate(async () => {
			const paths: string[] = []
			for (const key of await caches.keys())
				for (const request of await (await caches.open(key)).keys())
					paths.push(new URL(request.url).pathname)
			return paths.filter(path => path.startsWith("/accounts/") && !path.includes("."))
		})
	const before = await savedPages()

	await page.getByRole("button", { name: "Load demo data" }).click()
	await page.getByRole("button", { name: "Replace with demo data" }).click()
	await expect(page.getByText("Demo workspace loaded.")).toBeVisible()

	await expect
		.poll(async () => (await savedPages()).filter(path => !before.includes(path)).length, {
			timeout: 30_000,
		})
		.toBeGreaterThan(0)
})

test("Settings: a failed update check says so instead of claiming Finpoint is up to date", async ({
	page,
}) => {
	await saveForOffline(page, "/settings")
	await page.evaluate(() => {
		ServiceWorkerRegistration.prototype.update = () => Promise.reject(new TypeError("Failed"))
	})

	await page.getByRole("button", { name: "Check for updates" }).click()

	await expect(page.getByText("Could not check for updates.")).toBeVisible()
	await expect(page.getByText("Finpoint is up to date.")).toHaveCount(0)
})

test("First visit: Finpoint being saved for offline use is never announced as an update", async ({
	page,
}) => {
	// The first worker sits in `waiting` for a moment before it activates. WebKit often shows it
	// there; this holds it there for every engine.
	await page.addInitScript(() => {
		Object.defineProperty(ServiceWorkerRegistration.prototype, "waiting", {
			get: () => ({ state: "installed", postMessage: () => undefined }),
		})
		Object.defineProperty(ServiceWorkerRegistration.prototype, "active", { get: () => null })
	})
	await page.goto("/sync")
	await expect(page.getByRole("heading", { name: "Data", level: 2 })).toBeVisible()
	await expect
		.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())))
		.toBe(true)
	await page.waitForTimeout(500)
	await expect(page.getByText("Update Finpoint")).toHaveCount(0)
})

test("Offline: only a different worker taking over is announced as an update, never the first one's own late event", async ({
	page,
}) => {
	await saveForOffline(page, "/settings")
	await page.reload()
	await expect(page.getByText("Ready for offline use")).toBeVisible()
	const takeOver = () =>
		page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event("controllerchange")))

	await takeOver()
	await page.waitForTimeout(500)
	await expect(page.getByText("Update Finpoint")).toHaveCount(0)

	await page.evaluate(() =>
		Object.defineProperty(navigator.serviceWorker, "controller", { value: {} }),
	)
	await takeOver()
	await expect(page.getByText("Update Finpoint")).toBeVisible()
})

test("Settings: installing a new PWA version keeps the notice visible and announces the update once installed", async ({
	page,
}) => {
	await saveForOffline(page, "/settings")
	await page.addInitScript(() => {
		const original = navigator.serviceWorker.register.bind(navigator.serviceWorker)
		const target = new EventTarget()
		let workerState: ServiceWorkerState = "installing"
		const fakeWorker = Object.defineProperties(target, {
			state: { get: () => workerState },
			postMessage: { value: () => undefined },
		}) as unknown as ServiceWorker
		let releaseRegister!: () => void
		const registerGate = new Promise<void>(resolve => {
			releaseRegister = resolve
		})
		Reflect.set(window, "__finishRegister", () => releaseRegister())
		Reflect.set(window, "__finishInstall", () => {
			workerState = "installed"
			target.dispatchEvent(new Event("statechange"))
		})
		navigator.serviceWorker.register = async (...args) => {
			await registerGate
			const reg = await original(...args)
			Object.defineProperty(reg, "installing", {
				configurable: true,
				get: () => (workerState === "installing" ? fakeWorker : null),
			})
			Object.defineProperty(reg, "waiting", {
				configurable: true,
				get: () => (workerState === "installed" ? fakeWorker : null),
			})
			return reg
		}
	})

	await page.reload()
	// Even while `/sw.js` registration is still pending, the controlling worker keeps the card visible.
	await expect(page.getByText("Ready for offline use")).toBeVisible()

	await page.evaluate(() => (Reflect.get(window, "__finishRegister") as () => void)())
	await expect(page.getByText("Installing update…")).toBeVisible()
	await expect(page.getByRole("button", { name: "Check for updates" })).toHaveCount(0)

	await page.evaluate(() => (Reflect.get(window, "__finishInstall") as () => void)())
	await expect(page.getByText("Update ready")).toBeVisible()
	await expect(page.getByText("Update Finpoint")).toBeVisible()
	await expect(page.getByRole("button", { name: "Update now" }).first()).toBeVisible()
})

/** Types in the search of every list that keeps it in the URL, then picks a status, an hour after the list opened. */
async function filterStaleLists(
	page: Page,
	interrupt: () => Promise<unknown>,
	resume: () => Promise<unknown>,
) {
	const lists = [
		["/records", "Complete"],
		["/statements", "Confirmed"],
		["/allocator", null],
		[`/accounts/${IDS.accounts.dbs}`, null],
	] as const
	for (const [index, [path, status]] of lists.entries()) {
		await page.goto(path)
		const search = page.getByPlaceholder(/^Search/).filter({ visible: true })
		await expect(search).toBeVisible()
		await page.evaluate(() => Reflect.set(window, "__sameDocument", true))
		const sameDocument = () => page.evaluate(() => Reflect.has(window, "__sameDocument"))
		// Next keeps a page it has opened for five minutes, then asks the server for it again.
		await setDateOnly(page, NOW.getTime() + (index + 1) * 3_600_000)
		await interrupt()

		await search.click()
		await page.keyboard.type("zzz", { delay: 150 })
		await page.waitForTimeout(500)
		expect(await sameDocument(), `${path} stays open while typing`).toBe(true)
		await expect(search).toBeFocused()
		await expect(search).toHaveValue("zzz")
		await expect(page).toHaveURL(/[?&]query=zzz/)

		if (status) {
			const filters = await openFilters(page)
			await filters.getByRole("radio", { name: status, exact: true }).click()
			await expect(page).toHaveURL(/[?&]is_(allocated|pending)=/)
			await page.waitForTimeout(500)
			expect(await sameDocument(), `${path} stays open when filtered`).toBe(true)
		}
		await resume()
	}
}

test("Offline: searching and filtering a list left open for an hour never reloads it or drops focus", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/accounts")
	await filterStaleLists(
		page,
		() => context.setOffline(true),
		() => context.setOffline(false),
	)
})

test("Waiting update: searching and filtering a list left open for an hour never reloads it or drops focus", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/accounts")
	const build = readFileSync(join(CHECKOUT, ".next", "BUILD_ID"), "utf8")
	const isPageData = (url: URL) => url.searchParams.has("_rsc")
	await filterStaleLists(
		page,
		// The server answers as the next build would: Next reloads the page when the ids differ.
		() =>
			context.route(isPageData, async route => {
				const response = await route.fetch()
				const body = (await response.text()).replaceAll(build, "newer-build")
				await route.fulfill({ response, body })
			}),
		() => context.unroute(isPageData),
	)
})
