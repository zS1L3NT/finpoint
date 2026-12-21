// Offline use: production bundles register a service worker that saves Finpoint on its first
// visit, so it reopens, moves between pages and opens a saved Account with no connection.
import type { Page } from "@playwright/test"
import { IDS } from "../fixtures"
import { expect, test } from "../support/browser"
import { PRODUCTION } from "../support/servers"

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

test("Data page: with no connection it says Finpoint is running locally and is saved for offline use", async ({
	page,
	context,
}) => {
	await saveForOffline(page, "/sync")

	await context.setOffline(true)
	await page.reload()

	await expect(page.getByText("You're offline - Finpoint is running locally")).toBeVisible()
	await expect(page.getByText("Ready for offline use")).toBeVisible()
	await expect(page.getByRole("button", { name: "Check for updates" })).toBeDisabled()
})
