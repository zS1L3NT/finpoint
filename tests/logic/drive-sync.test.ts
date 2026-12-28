import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test"
import Dexie from "dexie"
import { db } from "@/data/db"
import { exportData } from "@/data/export-import"
import { getSyncSnapshot, resetSyncDisplay, setSyncPaused } from "@/logic/auto-sync"
import { createCategory, listCategories, updateCategory } from "@/logic/categories"
import {
	disconnectDriveSync,
	driveStatus,
	driveVaultProven,
	isAuthRedirect,
	type PendingDriveRedirect,
	pullDrive,
	pushDrive,
	syncDrive,
	takePendingDriveRedirect,
} from "@/logic/drive-sync"
import { getSettings, updateSettings } from "@/logic/settings"
import { clearWorkspace, countWorkspaceRows, importWorkspace } from "@/logic/workspace"
import { NOW } from "../support/database"
import { fakeDrive } from "../support/fake-drive"

const drive = fakeDrive()
const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
beforeEach(async () => {
	setSystemTime(NOW)
	await drive.install()
})
afterEach(() => {
	drive.restore()
	if (realWindow) Object.defineProperty(globalThis, "window", realWindow)
	else Reflect.deleteProperty(globalThis, "window")
	setSystemTime()
})

const SYNC_PAGE = "https://finpoint.zectan.com/sync"

/** An installed app at the Finpoint sync page, which signs in to Google by redirect. */
function openSyncPage() {
	const page = { href: SYNC_PAGE, assigned: null as string | null }
	const storage = new Map<string, string>()
	Object.defineProperty(globalThis, "window", {
		value: {
			location: {
				get href() {
					return page.href
				},
				origin: "https://finpoint.zectan.com",
				assign: (url: string) => {
					page.assigned = url
				},
			},
			history: {
				state: null,
				replaceState: (_state: unknown, _title: string, url: string) => {
					page.href = new URL(url, SYNC_PAGE).href
				},
			},
			localStorage: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => storage.set(key, value),
				removeItem: (key: string) => storage.delete(key),
			},
			matchMedia: (query: string) => ({ matches: query === "(display-mode: standalone)" }),
		},
		writable: true,
		configurable: true,
	})
	return page
}

/** Starts a Drive operation that needs sign-in, then returns to the page the way Google does. */
async function returnFromGoogle(
	page: ReturnType<typeof openSyncPage>,
	start: () => Promise<unknown>,
	code: string,
) {
	expect(isAuthRedirect(await start().catch(error => error))).toBe(true)
	const state = new URL(page.assigned ?? "").searchParams.get("state")
	page.href = `${SYNC_PAGE}?code=${code}&state=${state}`
	return takePendingDriveRedirect()
}

async function resume(pending: PendingDriveRedirect | null) {
	if (!pending || "error" in pending) throw new Error("There was no sign-in to resume.")
	return { activity: pending.activity, result: await pending.resume() }
}

async function localChanges() {
	await resetSyncDisplay()
	return getSyncSnapshot().localDirty
}
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString()
async function renamedElsewhere(name: string) {
	const backup = await exportData()
	const target = (await firstCategory()).id
	const row = (backup.tables.categories as { id: string; name: string }[]).find(
		c => c.id === target,
	)
	if (row) row.name = name
	return JSON.stringify(backup)
}
const firstCategory = async () => (await listCategories())[0]
const categoryNames = async () => (await listCategories()).map(c => c.name)
const rename = async (name: string) => {
	const category = await firstCategory()
	await updateCategory(category.id, { name, icon: category.icon, color: category.color })
}

test("Drive: an untouched starter workspace has no changes for Drive, and editing a starter row does", async () => {
	await clearWorkspace()
	expect(await localChanges()).toBe(false)

	await rename("Renamed")
	expect(await localChanges()).toBe(true)
})

test("Drive: a new device with untouched starter rows restores the Drive backup instead of reporting a conflict", async () => {
	await clearWorkspace()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(-60),
		text: await renamedElsewhere("From the other device"),
	}

	expect(await syncDrive()).toMatchObject({ outcome: "pulled" })
	expect(await categoryNames()).toContain("From the other device")
	expect(await localChanges()).toBe(false)
})

test("Drive: once synced, the last sync and not the starter rows is what changes are measured from", async () => {
	await clearWorkspace()
	const starter = await firstCategory()
	await rename("Synced name")
	await pushDrive()
	expect(await localChanges()).toBe(false)

	const synced = (await listCategories()).find(c => c.name === "Synced name")
	await updateCategory(synced?.id ?? "", {
		name: starter.name,
		icon: starter.icon,
		color: starter.color,
	})
	expect(await categoryNames()).toContain(starter.name)
	expect(await localChanges()).toBe(true)
})

test("Drive: another tab's write counts as a change until it is undone, and a rolled-back write never does", async () => {
	await clearWorkspace()
	await pushDrive()
	const { id, name } = await firstCategory()
	const otherTab = await new Dexie(db.name).open()
	try {
		await otherTab.table("categories").update(id, { name: "Renamed in another tab" })
		expect(await localChanges()).toBe(true)
		await otherTab.table("categories").update(id, { name })
		expect(await localChanges()).toBe(false)

		const abandoned = db.transaction("rw", db.categories, async () => {
			await db.categories.update(id, { name: "Rolled back" })
			throw new Error("Abandoned.")
		})
		await expect(abandoned).rejects.toThrow("Abandoned.")
		expect(await localChanges()).toBe(false)

		await otherTab.table("categories").update(id, { name: "Changed in another tab" })
		drive.onRequest = async path => {
			if (path.startsWith("/drive/v3/files/") && !drive.uploads)
				await otherTab.table("categories").update(id, { name: "Written during the check" })
		}
		drive.uploads = 0
		expect(await syncDrive()).toEqual({ outcome: "pushed" })
		expect(drive.file?.text).toContain("Written during the check")
		expect(await localChanges()).toBe(false)
	} finally {
		otherTab.close()
	}
})

/** Every pause that depends on the clock happens; `scheduler` stands in for the browser's own. */
function alwaysPause(scheduler?: { yield: () => Promise<unknown> }) {
	let time = 0
	const clock = spyOn(performance, "now").mockImplementation(() => (time += 10))
	const real = Object.getOwnPropertyDescriptor(globalThis, "scheduler")
	Object.defineProperty(globalThis, "scheduler", { value: scheduler, configurable: true })
	return () => {
		if (real) Object.defineProperty(globalThis, "scheduler", real)
		else Reflect.deleteProperty(globalThis, "scheduler")
		clock.mockRestore()
	}
}

test("Drive: the browser gets a turn between reading a workspace out and hashing it", async () => {
	await clearWorkspace()
	await rename("Not hashed before")
	const digest = spyOn(crypto.subtle, "digest")
	const hashedBeforeTurn: number[] = []
	const stopPausing = alwaysPause({
		yield: async () => hashedBeforeTurn.push(digest.mock.calls.length),
	})
	try {
		expect(await localChanges()).toBe(true)
		expect(hashedBeforeTurn).toEqual([0])
		expect(digest).toHaveBeenCalledTimes(1)
	} finally {
		stopPausing()
		digest.mockRestore()
	}
})

test("Drive: a restore that fails halfway keeps every row, even when its check pauses in a browser without scheduler.yield", async () => {
	await clearWorkspace()
	await pushDrive()
	const { id, color } = await firstCategory()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Newer on Drive"),
	}
	// An edit that was hashed and then undone, so the restore's own check has to hash again.
	drive.onRequest = async path => {
		if (!path.includes("alt=media")) return
		await db.categories.update(id, { color: "#123456" })
		await localChanges()
		await db.categories.update(id, { color })
	}
	const before = (await exportData()).tables
	const diskFull = () => {
		throw new Error("Disk full.")
	}
	const stopPausing = alwaysPause()
	try {
		db.categories.hook("creating", diskFull)
		const failed = await syncDrive().catch(error => error)
		db.categories.hook("creating").unsubscribe(diskFull)
		expect((await exportData()).tables).toEqual(before)
		expect(failed).toBeInstanceOf(Error)

		expect(await syncDrive()).toMatchObject({ outcome: "pulled" })
		expect(await categoryNames()).toContain("Newer on Drive")
		expect(await localChanges()).toBe(false)
	} finally {
		db.categories.hook("creating").unsubscribe(diskFull)
		stopPausing()
	}
})

test("Drive: a hash that failed is worked out again by the next sync", async () => {
	await clearWorkspace()
	await rename("Hashed twice")
	const digest = spyOn(crypto.subtle, "digest").mockRejectedValueOnce(new Error("No digest."))
	try {
		await expect(syncDrive()).rejects.toThrow("No digest.")
		expect(await syncDrive().catch(error => error)).toEqual({ outcome: "pushed" })
	} finally {
		digest.mockRestore()
	}
})

test("Drive: clearing the workspace forgets the one it held", async () => {
	await clearWorkspace()
	await rename("Cleared later")
	const backup = JSON.stringify(await exportData())
	expect(await localChanges()).toBe(true)
	await clearWorkspace()
	await importWorkspace(backup)
	const digest = spyOn(crypto.subtle, "digest")
	try {
		await localChanges()
		expect(digest).toHaveBeenCalledTimes(1)
	} finally {
		digest.mockRestore()
	}
})

test("Drive: saving the default rows per page is no change for Drive, and another page size is", async () => {
	await clearWorkspace()
	await pushDrive()

	await updateSettings({ ...(await getSettings()), default_page_size: 25 })
	expect(await localChanges()).toBe(false)
	await updateSettings({ ...(await getSettings()), default_page_size: 50 })
	expect(await localChanges()).toBe(true)
})

test("Drive: sync uploads a first backup, then finds nothing to do while neither side changed", async () => {
	expect(await syncDrive()).toEqual({ outcome: "empty" })
	expect(drive.uploads).toBe(0)

	await clearWorkspace()
	await rename("Mine")
	expect(await syncDrive()).toEqual({ outcome: "pushed" })
	expect(drive.uploads).toBe(1)
	expect(await syncDrive()).toEqual({ outcome: "up-to-date" })
	expect(drive.uploads).toBe(1)
})

test("Drive: sync restores a backup saved after the last sync, and reports a conflict when both sides changed", async () => {
	await clearWorkspace()
	await pushDrive()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Newer on Drive"),
	}

	expect(await syncDrive()).toEqual({ outcome: "pulled", remoteModifiedTime: minutes(1) })
	expect(await categoryNames()).toContain("Newer on Drive")

	drive.file = {
		id: "backup",
		modifiedTime: minutes(2),
		text: await renamedElsewhere("Changed again on Drive"),
	}
	await rename("Changed here")
	expect(await syncDrive()).toEqual({ outcome: "conflict", remoteModifiedTime: minutes(2) })
	expect(await categoryNames()).toContain("Changed here")
})

test("Drive: sync keeps an edit made while it downloads a newer backup, and reports a conflict", async () => {
	await clearWorkspace()
	await pushDrive()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Newer on Drive"),
	}
	drive.onRequest = async path => {
		if (path.includes("alt=media")) await rename("Edited during the download")
	}

	expect(await syncDrive()).toEqual({ outcome: "conflict", remoteModifiedTime: minutes(1) })
	expect(await categoryNames()).toContain("Edited during the download")
	expect(await categoryNames()).not.toContain("Newer on Drive")
	expect(await localChanges()).toBe(true)
})

test("Drive: a device clock running ahead still sees a backup saved after the last sync", async () => {
	// Google's clock is 10 minutes behind this device's.
	drive.serverTime = minutes(-10)
	await clearWorkspace()
	await pushDrive()
	// Saved 5 minutes after the sync in true time, which this device's clock reads as 5 minutes before it.
	drive.file = {
		id: "backup",
		modifiedTime: minutes(-5),
		text: await renamedElsewhere("Saved after the sync"),
	}

	expect(await syncDrive()).toMatchObject({ outcome: "pulled" })
	expect(await categoryNames()).toContain("Saved after the sync")
})

test("Drive: an edit made while a restore finishes still counts as a change", async () => {
	await clearWorkspace()
	await pushDrive()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Restored"),
	}
	let downloaded = false
	drive.onRequest = async path => {
		if (path.includes("alt=media")) downloaded = true
		// The restore has replaced the data and is asking Drive for the file's timestamp.
		else if (downloaded && path.includes("fields=id")) await rename("Edited during the restore")
	}

	await pullDrive()

	expect(await categoryNames()).toContain("Edited during the restore")
	expect(await localChanges()).toBe(true)
})

test("Drive: disconnecting keeps the connection when Google sign-out fails, and forgets it when sign-out succeeds", async () => {
	await clearWorkspace()
	await pushDrive()
	const connected = await driveStatus()
	expect(connected.fileId).toBe("backup")
	expect(connected.lastSyncAt).toBe(NOW.toISOString())

	for (const failure of ["offline", 500] as const) {
		drive.logout = failure
		await expect(disconnectDriveSync()).rejects.toThrow()
		expect(await driveStatus()).toEqual(connected)
	}

	drive.logout = 200
	await disconnectDriveSync()
	expect(await driveStatus()).toMatchObject({
		fileId: null,
		lastSyncAt: null,
		remoteModifiedTime: null,
	})
	expect((await countWorkspaceRows()).categories).toBeGreaterThan(0)
})

test("Drive: every Drive operation is refused while no Google client is set up", async () => {
	delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
	const reason = (operation: () => Promise<unknown>) =>
		operation().then(
			() => "ran",
			(error: Error) => error.message,
		)
	const message = "Google Drive is not set up yet (missing client ID)."

	expect(await reason(syncDrive)).toBe(message)
	expect(await reason(pushDrive)).toBe(message)
	expect(await reason(pullDrive)).toBe(message)
	expect((await driveStatus()).configured).toBe(false)
	expect(drive.uploads).toBe(0)
})

test("Drive: restoring is refused while Drive holds no backup", async () => {
	await clearWorkspace()
	await expect(pullDrive()).rejects.toThrow("No backup found in Google Drive yet.")
	expect(await driveStatus()).toMatchObject({ fileId: null, lastSyncAt: null })
})

test("Drive: the sync record names the backup, when this browser synced, and when Drive saved it", async () => {
	await clearWorkspace()
	await pushDrive()
	expect(await driveStatus()).toEqual({
		configured: true,
		fileId: "backup",
		lastSyncAt: NOW.toISOString(),
		remoteModifiedTime: NOW.toISOString(),
		lastCheckAt: null,
	})

	drive.file = { id: "backup", modifiedTime: minutes(1), text: await renamedElsewhere("Newer") }
	setSystemTime(new Date(minutes(3)))
	await pullDrive()
	expect(await driveStatus()).toMatchObject({
		fileId: "backup",
		lastSyncAt: minutes(3),
		remoteModifiedTime: minutes(1),
	})

	// When Drive will not say when it saved the file, the sync time stands in.
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files/")) throw new Error("No metadata.")
	}
	setSystemTime(new Date(minutes(4)))
	await rename("Pushed without metadata")
	await pushDrive()
	expect(await driveStatus()).toMatchObject({
		lastSyncAt: minutes(4),
		remoteModifiedTime: minutes(4),
	})
})

test("Drive: a backup deleted from Drive is uploaded again, and a device that forgot Drive finds the backup there", async () => {
	await clearWorkspace()
	await rename("Mine")
	await pushDrive()
	drive.file = null

	expect(await syncDrive()).toEqual({ outcome: "pushed" })
	expect(drive.uploads).toBe(2)
	expect(drive.file).not.toBeNull()

	await disconnectDriveSync()
	await rename("Forgotten here")
	await pullDrive()
	expect(await categoryNames()).toContain("Mine")
	expect(await categoryNames()).not.toContain("Forgotten here")
	expect((await driveStatus()).fileId).toBe("backup")
})

test("Drive: a workspace with no rows but its own settings still has something to upload", async () => {
	expect(await localChanges()).toBe(false)
	await updateSettings({ ...(await getSettings()), default_page_size: 50 })
	expect(await localChanges()).toBe(true)

	expect(await syncDrive()).toEqual({ outcome: "pushed" })
	expect(drive.uploads).toBe(1)
	expect(await localChanges()).toBe(false)
})

test("Drive: a change made here since the last sync is uploaded by the next sync", async () => {
	// Google's clock agrees with this device's, whatever an earlier answer said.
	drive.serverTime = NOW.toISOString()
	await clearWorkspace()
	await pushDrive()
	await rename("Changed here only")

	expect(await syncDrive()).toEqual({ outcome: "pushed" })
	expect(drive.uploads).toBe(2)
	expect(drive.file?.text).toContain("Changed here only")
	expect(await syncDrive()).toEqual({ outcome: "up-to-date" })
})

test("Drive: rows written before any sync or starter rows, beside a backup on Drive, are a conflict", async () => {
	await createCategory({ name: "Mine before Drive", icon: "circle", color: "#123456" })
	expect(await localChanges()).toBe(true)
	drive.file = {
		id: "backup",
		modifiedTime: minutes(-60),
		text: await renamedElsewhere("Theirs"),
	}

	expect(await syncDrive()).toEqual({ outcome: "conflict", remoteModifiedTime: minutes(-60) })
	expect(await categoryNames()).toContain("Mine before Drive")
})

test("Drive: a device that forgot Drive updates the backup already there instead of adding one", async () => {
	await clearWorkspace()
	await pushDrive()
	await disconnectDriveSync()
	const uploads: string[] = []
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) uploads.push(path.split("?")[0])
	}

	await rename("After forgetting")
	await pushDrive()
	expect(uploads).toEqual(["/upload/drive/v3/files/backup"])

	// Without its metadata, a restore records the restore time as Drive's save time.
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files/") && !path.includes("alt=media"))
			throw new Error("No metadata.")
	}
	setSystemTime(new Date(minutes(7)))
	await pullDrive()
	expect(await driveStatus()).toMatchObject({
		lastSyncAt: minutes(7),
		remoteModifiedTime: minutes(7),
	})
})

test("Drive: pausing is remembered in this browser, and the check on resume is stamped", async () => {
	await clearWorkspace()
	await pushDrive()
	await setSyncPaused(true)
	await resetSyncDisplay()
	expect(getSyncSnapshot().paused).toBe(true)
	expect((await driveStatus()).lastCheckAt).toBeNull()

	setSystemTime(new Date(minutes(2)))
	await setSyncPaused(false)
	await resetSyncDisplay()
	expect(getSyncSnapshot().paused).toBe(false)
	expect((await driveStatus()).lastCheckAt).toBe(minutes(2))
})

test("Drive: returning from Google sign-in resumes the action that sent the page there", async () => {
	const page = openSyncPage()

	drive.signedIn = false
	const checked = await resume(await returnFromGoogle(page, syncDrive, "sync-code"))
	expect(checked).toEqual({ activity: "checking", result: { outcome: "empty" } })
	expect(drive.exchanges.at(-1)).toEqual({ code: "sync-code", mode: "redirect" })
	expect(drive.uploads).toBe(0)
	// The broker holds no lasting grant, so the sign-in did not stick.
	expect(driveVaultProven()).toBe(false)

	await disconnectDriveSync()
	await clearWorkspace()
	await rename("Mine")
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Theirs"),
	}
	drive.signedIn = false
	const pushing = await returnFromGoogle(page, pushDrive, "push-code")
	drive.signedIn = true
	expect(await resume(pushing)).toEqual({ activity: "pushing", result: { outcome: "pushed" } })
	expect(drive.exchanges.at(-1)).toEqual({ code: "push-code", mode: "redirect" })
	expect(drive.file?.text).toContain("Mine")
	expect(driveVaultProven()).toBe(true)

	await disconnectDriveSync()
	drive.file = {
		id: "backup",
		modifiedTime: minutes(1),
		text: await renamedElsewhere("Theirs"),
	}
	drive.signedIn = false
	const pulling = await returnFromGoogle(page, pullDrive, "pull-code")
	expect(await resume(pulling)).toEqual({ activity: "pulling", result: { outcome: "pulled" } })
	expect(drive.exchanges.at(-1)).toEqual({ code: "pull-code", mode: "redirect" })
	expect(await categoryNames()).toContain("Theirs")
})

test("Drive: a page Google did not send back has nothing to resume, and a declined or stale return says why", () => {
	const page = openSyncPage()
	expect(takePendingDriveRedirect()).toBeNull()

	page.href = `${SYNC_PAGE}?error=access_denied`
	expect(takePendingDriveRedirect()).toEqual({ error: "Google Drive connection was cancelled." })
	expect(page.href).toBe(SYNC_PAGE)

	page.href = `${SYNC_PAGE}?error=server_error`
	expect(takePendingDriveRedirect()).toEqual({ error: "Could not connect Google Drive." })

	// A return this tab never asked for has no state to match.
	page.href = `${SYNC_PAGE}?code=stale-code&state=unknown`
	expect(takePendingDriveRedirect()).toEqual({
		error: "Google sign-in expired or opened in a different browser. Try connecting again.",
	})

	expect(isAuthRedirect(new Error("Google Drive connection was cancelled."))).toBe(false)
})
