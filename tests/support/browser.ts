// The Playwright `test` for tests/features and tests/motion. Every test starts with the
// calendar pinned to 15 October 2026, 12:00 in Singapore, and its scenario seeded through the
// frozen Dexie schema from tests/fixtures. Pick the scenario with `test.use({ scenario })`;
// call `seed` again to start over with replaced stores.
import { test as base, expect, type Page } from "@playwright/test"
import { type Fixture, fixture, type Scenario } from "../fixtures"
import { setDateOnly } from "./date-only"

export { expect }

export const NOW = new Date("2026-10-15T12:00:00+08:00")

export const test = base.extend<{ scenario: Scenario; seeded: void }>({
	scenario: ["populated", { option: true }],
	seeded: [
		async ({ page, scenario }, use) => {
			await setDateOnly(page, NOW)
			await seed(page, fixture(scenario))
			await use()
		},
		{ auto: true },
	],
})

/**
 * Replaces the app's database with `data` once the app has created and seeded it, then
 * forgets the visit (navigation history lives in localStorage). The caller navigates next.
 */
export async function seed(page: Page, data: Fixture) {
	await page.goto("/")
	await expect
		.poll(() => page.evaluate(seededByApp, data.database), { timeout: 30_000 })
		.toBe(true)
	await page.evaluate(replaceStores, data)
}

// Runs in the browser: whether the app has opened its database and written its seed marker.
async function seededByApp(name: string) {
	if (!(await indexedDB.databases()).some(database => database.name === name)) return false
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const open = indexedDB.open(name)
		open.onsuccess = () => resolve(open.result)
		open.onerror = () => reject(open.error)
	})
	try {
		if (!database.objectStoreNames.contains("meta")) return false
		const marker = await new Promise<unknown>((resolve, reject) => {
			const request = database.transaction("meta").objectStore("meta").get("seeded_v2")
			request.onsuccess = () => resolve(request.result)
			request.onerror = () => reject(request.error)
		})
		return (marker as { value?: string } | undefined)?.value === "1"
	} finally {
		database.close()
	}
}

// Runs in the browser: replaces every store's rows in one transaction. The fixture must name
// exactly the database's stores, so a schema change cannot leave a store unseeded.
async function replaceStores({ database: name, stores }: Fixture) {
	const database = await new Promise<IDBDatabase>((resolve, reject) => {
		const open = indexedDB.open(name)
		open.onsuccess = () => resolve(open.result)
		open.onerror = () => reject(open.error)
	})
	try {
		const present = [...database.objectStoreNames].sort().join(", ")
		const seeded = Object.keys(stores).sort().join(", ")
		if (present !== seeded)
			throw new Error(
				`The database has stores ${present} but the fixture has ${seeded}. ` +
					"Add the new store, with its rows, to each of tests/fixtures/*.json.",
			)
		await new Promise<void>((resolve, reject) => {
			const transaction = database.transaction(Object.keys(stores), "readwrite")
			transaction.oncomplete = () => resolve()
			transaction.onabort = () => reject(transaction.error)
			for (const [store, rows] of Object.entries(stores)) {
				transaction.objectStore(store).clear()
				for (const row of rows) transaction.objectStore(store).put(row)
			}
		})
	} finally {
		database.close()
	}
	localStorage.clear()
	sessionStorage.clear()
}
