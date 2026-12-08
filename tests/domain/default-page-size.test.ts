import { indexedDB, IDBKeyRange } from "fake-indexeddb"
import Dexie from "dexie"
Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
import { beforeEach, expect, test } from "bun:test"
const { db } = await import("../../src/data/db")
const { exportData, parseImportFile } = await import("../../src/data/export-import")
const { hashSnapshot } = await import("../../src/data/snapshot-hash")
const { getSettings, updateSettings } = await import("../../src/logic/settings")
const { driveLocalDirty } = await import("../../src/logic/drive-sync")

beforeEach(async () => {
	for (const table of db.tables) await table.clear()
})

const defaults = {
	default_filter_start_date: null,
	default_filter_end_date_today: false,
	default_page_size: 25,
	default_location_country: "Singapore",
	default_location_city: "Singapore",
}

test("the default rows per page is 25 and a saved custom number persists", async () => {
	expect((await getSettings()).default_page_size).toBe(25)

	await updateSettings({ ...defaults, default_page_size: 37 })

	expect((await getSettings()).default_page_size).toBe(37)
})

test("rows per page must be a whole number from 1 to 250", async () => {
	for (const size of [0, 251, 2.5, Number.NaN]) {
		await expect(updateSettings({ ...defaults, default_page_size: size })).rejects.toMatchObject({
			errors: { default_page_size: ["Enter a whole number from 1 to 250."] },
		})
	}
	expect((await getSettings()).default_page_size).toBe(25)
})

test("saving rows per page keeps the default filters", async () => {
	await updateSettings({ ...defaults, default_filter_start_date: "2026-10-01" })
	await updateSettings({ ...(await getSettings()), default_page_size: 50 })

	expect(await getSettings()).toEqual({ ...defaults, default_filter_start_date: "2026-10-01", default_page_size: 50 })
})

test("the default rows per page leaves the sync hash as it was before the setting existed", async () => {
	const tables = { accounts: [] }
	const legacy = { default_filter_start_date: "2026-10-01", default_filter_end_date_today: false }

	expect(await hashSnapshot({ settings: defaults, tables })).toBe(
		await hashSnapshot({ settings: { ...defaults, default_page_size: undefined }, tables }),
	)
	expect(await hashSnapshot({ settings: { ...legacy, default_page_size: 25 }, tables })).toBe(
		await hashSnapshot({ settings: legacy, tables }),
	)
	expect(await hashSnapshot({ settings: { ...defaults, default_page_size: 50 }, tables })).not.toBe(
		await hashSnapshot({ settings: defaults, tables }),
	)
})

test("a custom rows per page counts as a change for Drive and survives a backup round trip", async () => {
	expect(await driveLocalDirty()).toBe(false)
	await updateSettings({ ...defaults, default_page_size: 100 })
	expect(await driveLocalDirty()).toBe(true)

	const backup = parseImportFile(JSON.stringify(await exportData()))
	expect(backup.settings.default_page_size).toBe(100)
})

test("a backup without rows per page restores the default and an invalid one is refused", async () => {
	const backup = await exportData()
	const { default_page_size: _, ...legacy } = backup.settings

	expect(parseImportFile(JSON.stringify({ ...backup, settings: legacy })).settings.default_page_size).toBe(25)
	expect(() =>
		parseImportFile(JSON.stringify({ ...backup, settings: { ...legacy, default_page_size: 0 } })),
	).toThrow("This backup contains an invalid default rows per page.")
})
