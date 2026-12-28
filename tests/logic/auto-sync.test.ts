import { afterAll, afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test"
import { db } from "@/data/db"
import { exportData } from "@/data/export-import"
import { disconnectDrive } from "@/data/google-drive"
import {
	getSyncSnapshot,
	resetSyncDisplay,
	runManualDrive,
	type SyncActivity,
	type SyncEvent,
	setSyncPaused,
	startAutoSync,
	subscribeSync,
	subscribeSyncEvents,
} from "@/logic/auto-sync"
import { createCategory, deleteCategory, listCategories, updateCategory } from "@/logic/categories"
import { disconnectDriveSync, driveStatus, pullDrive, pushDrive } from "@/logic/drive-sync"
import { fakeDrive } from "../support/fake-drive"

// The engine runs in a browser tab. The tab here is a fake whose timers never fire on their
// own: a test fires the debounce when it chooses, so nothing runs after the test ends. The
// engine lives exactly as long as this tab: it starts below and stops in afterAll, so a rerun
// of this file starts a fresh engine on a fresh tab.
const timers = new Map<number, () => void>()
const listeners = new Map<string, () => void>()
const listen = (type: string, run: () => void) => listeners.set(type, run)
const unlisten = (type: string, run: () => void) => {
	if (listeners.get(type) === run) listeners.delete(type)
}
let nextTimer = 1
const tab = {
	setTimeout: (run: () => void) => {
		timers.set(nextTimer, run)
		return nextTimer++
	},
	addEventListener: listen,
	removeEventListener: unlisten,
}
Object.defineProperty(globalThis, "window", { value: tab, writable: true, configurable: true })
Object.defineProperty(globalThis, "document", {
	value: { hidden: false, addEventListener: listen, removeEventListener: unlisten },
	writable: true,
	configurable: true,
})
const realClearTimeout = globalThis.clearTimeout
globalThis.clearTimeout = ((id: number) => {
	if (!timers.delete(id)) realClearTimeout(id)
}) as typeof clearTimeout

const drive = fakeDrive()
let stopAutoSync = startAutoSync()

/** The tab raises `type`; the engine must be listening for it. */
const fire = (type: "focus" | "online" | "pagehide" | "visibilitychange") => {
	expect([...listeners.keys()]).toContain(type)
	listeners.get(type)?.()
}

/** The debounce and any other due timer fire now. */
const fireTimers = () => {
	const due = [...timers.values()]
	timers.clear()
	for (const run of due) run()
}

/** Waits until `ready` holds, polling on the real clock (setSystemTime freezes Date). Fails
 * after ten seconds instead of hanging. */
const until = async (ready: () => boolean, what: string) => {
	const deadline = performance.now() + 10_000
	while (!ready()) {
		if (performance.now() > deadline) throw new Error(`Timed out waiting for ${what}.`)
		await new Promise(resolve => setTimeout(resolve, 5))
	}
}
const snapshot = getSyncSnapshot
/** A held upload has reached Drive and the display shows the push. */
const held = (arrived: number) =>
	until(
		() => drive.arrived === arrived && snapshot().activity === "pushing",
		`upload ${arrived} to be held`,
	)
/** The given number of uploads finished and the cycle that made the last one settled. */
const uploaded = (uploads: number) =>
	until(
		() => drive.uploads === uploads && snapshot().activity === null,
		`upload ${uploads} to settle`,
	)

// Every activity a cycle or manual operation starts, in order.
const started: SyncActivity[] = []
let shown: SyncActivity = null
const unsubscribeDisplay = subscribeSync(() => {
	const { activity } = snapshot()
	if (activity && activity !== shown) started.push(activity)
	shown = activity
})
/** A cycle that has started work has settled again. */
const cycled = (before: number) =>
	until(() => started.length > before && snapshot().activity === null, "the cycle to finish")
/**
 * Waits until a cycle the test just triggered has decided whether to run. A cycle reads its
 * pause flag from the meta store before it starts any work, and a write to that store waits
 * for the read, so once the write lands the cycle has either started (and shows in `started`)
 * or stood aside.
 */
const decided = () => db.meta.delete("auto-sync-test-barrier")
/**
 * Lets `count` meta-store reads go by, so work the engine started moves on that many steps.
 * Varying the count lands the next action at each point of that work in turn.
 */
const steps = async (count: number) => {
	for (let step = 0; step < count; step++) await db.meta.get("auto-sync-test-step")
}

/** Gives this tab a lock manager that records each request and grants it unless `free` is
 * false (another tab holds the lock). */
const flushes: Promise<unknown>[] = []
const lockManager = (free = true) =>
	Object.assign(navigator, {
		locks: {
			request: (_name: string, _options: object, run: (lock: object | null) => unknown) => {
				const done = Promise.resolve(run(free ? {} : null))
				flushes.push(done)
				return done
			},
		},
	})

let names = 0
const write = () =>
	createCategory({ name: `Category ${++names}`, icon: "circle", color: "#123456" })
type Row = { id: string; color: string }
/** The Categories in an uploaded backup: the given upload's, else the one on Drive. */
const uploadedCategories = (upload?: number): Row[] =>
	JSON.parse(
		(upload === undefined ? drive.file?.text : drive.bodies[upload - 1]) ?? '{"tables":{}}',
	).tables.categories ?? []
const ids = (rows: Row[]) => rows.map(row => row.id)

const events: SyncEvent[] = []
const unsubscribe = subscribeSyncEvents(event => events.push(event))

/** A fresh engine on an empty Drive, as every test starts. */
const reset = async () => {
	await drive.install()
	Object.assign(document, { hidden: false })
	await resetSyncDisplay()
	// Resuming runs a whole boot cycle against the empty Drive before resolving.
	await setSyncPaused(false)
	timers.clear()
	events.length = 0
	started.length = 0
	flushes.length = 0
	drive.uploads = 0
	drive.arrived = 0
	drive.bodies.length = 0
}
/** Nothing is held, running or armed any more. */
const quiet = async () => {
	drive.holdUploads = false
	await drive.drain()
	await until(() => snapshot().activity === null, "the last cycle to finish")
	await Promise.all(flushes)
	await drive.drain()
	timers.clear()
	setSystemTime()
}
beforeEach(reset)
afterEach(async () => {
	await quiet()
	drive.restore()
})
afterAll(async () => {
	unsubscribe()
	unsubscribeDisplay()
	// Removes the engine's write hooks from the shared database and its listeners from this tab.
	await stopAutoSync()
	globalThis.clearTimeout = realClearTimeout
})

test("Auto sync: a write made during a push is uploaded by a later cycle", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)

	const later = await write()
	drive.holdUploads = false
	drive.releaseUpload()
	await uploaded(1)
	expect(ids(uploadedCategories(1))).not.toContain(later.id)
	fireTimers()
	await uploaded(2)
	expect(ids(uploadedCategories(2))).toContain(later.id)
	expect(snapshot()).toMatchObject({ kind: "up-to-date", localDirty: false })
})

test("Auto sync: an upload hashes the workspace once, however often its steps ask whether it changed", {
	timeout: 30_000,
}, async () => {
	const digest = spyOn(crypto.subtle, "digest")
	try {
		await write()
		fireTimers()
		await uploaded(1)
		expect(digest).toHaveBeenCalledTimes(1)
	} finally {
		digest.mockRestore()
	}
	expect(snapshot()).toMatchObject({ kind: "up-to-date", localDirty: false })
})

test("Auto sync: returning to a paused tab hashes nothing it hashed before", {
	timeout: 30_000,
}, async () => {
	await setSyncPaused(true)
	await write()
	await resetSyncDisplay()
	const digest = spyOn(crypto.subtle, "digest")
	const transaction = spyOn(db, "transaction")
	try {
		fire("visibilitychange")
		fire("focus")
		await until(
			() => transaction.mock.calls.filter(([mode]) => mode === "r").length === 2,
			"both events to read the workspace",
		)
		await Promise.all(transaction.mock.results.map(read => read.value))
		await steps(10)
		expect(digest).not.toHaveBeenCalled()
	} finally {
		digest.mockRestore()
		transaction.mockRestore()
	}
	expect(snapshot()).toMatchObject({ paused: true, localDirty: true })
	expect(drive.arrived).toBe(0)
})

test("Auto sync: a debounce that fires while a push runs is not lost, and the write is uploaded after it", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)

	const later = await write()
	// This cycle finds the push still running, stands aside and asks again later.
	fireTimers()
	await until(() => timers.size === 1, "the skipped cycle to arm the debounce again")
	expect(drive.arrived).toBe(1)
	drive.holdUploads = false
	drive.releaseUpload()
	await uploaded(1)

	fireTimers()
	await uploaded(2)
	expect(ids(uploadedCategories(2))).toContain(later.id)
})

test("Auto sync: a write during a push still shows as unsynced when the push settles", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)
	await write()
	drive.releaseUpload()
	await uploaded(1)

	expect(snapshot()).toMatchObject({
		kind: "local-changes",
		localDirty: true,
		activity: null,
	})
})

test("Auto sync: a write made while a push runs is still uploaded, wherever the debounce fires among the push's steps", {
	timeout: 60_000,
}, async () => {
	/** Lets everything the engine started run to its end. */
	const settle = async () => {
		await steps(30)
		await until(
			() => drive.inFlight === 0 && snapshot().activity === null,
			"the engine to go quiet",
		)
		await steps(30)
	}
	const lost: { fires: string; at: number; armed: number }[] = []
	for (const fires of ["before the push settles", "after the push settles"]) {
		for (let at = 0; at < 14; at++) {
			await db.delete()
			await db.open()
			await reset()
			drive.holdUploads = true
			await write()
			fireTimers()
			await held(1)

			// The debounce for this write fires `at` steps from the push settling.
			const later = await write()
			if (fires === "before the push settles") {
				fireTimers()
				await steps(at)
				drive.releaseUpload()
			} else {
				drive.releaseUpload()
				await steps(at)
				fireTimers()
			}
			drive.holdUploads = false
			drive.releaseUpload()
			await settle()
			// Whatever is still unsynced must have an upload coming.
			const armed = timers.size
			if (snapshot().localDirty && !armed) lost.push({ fires, at, armed })
			for (let again = 0; again < 4 && timers.size; again++) {
				fireTimers()
				await settle()
			}
			if (!ids(uploadedCategories()).includes(later.id)) lost.push({ fires, at, armed })
			await quiet()
		}
	}
	expect(lost).toEqual([])
})

test("Auto sync: a write made during a push is still uploaded when another tab pauses and resumes sync before the push settles", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)

	const later = await write()
	// Another tab pauses, so this write's debounce fires, finds sync paused and stands aside
	// before it reaches the running push.
	await db.meta.put({ key: "drive_sync_paused", value: "1" })
	fireTimers()
	await until(() => snapshot().paused, "the paused display")
	await steps(30)
	// The other tab resumes before the push settles. No event reaches this tab, so only the
	// settling push can ask for the write's upload.
	await db.meta.delete("drive_sync_paused")
	drive.holdUploads = false
	drive.releaseUpload()
	await uploaded(1)
	await steps(30)
	expect(ids(uploadedCategories(1))).not.toContain(later.id)
	expect(timers.size).toBe(1)
	fireTimers()
	await uploaded(2)
	expect(ids(uploadedCategories(2))).toContain(later.id)
})

test("Auto sync: settling a push stays inside it, so a manual operation started then is refused", {
	timeout: 30_000,
}, async () => {
	await write()
	let ran = false
	let manual: Promise<unknown> | undefined
	// The moment the push publishes its result, it is still the operation running.
	const stop = subscribeSync(() => {
		const { kind, activity } = snapshot()
		if (manual || kind !== "up-to-date" || activity !== "pushing") return
		manual = runManualDrive("pulling", async () => {
			ran = true
			return { outcome: "up-to-date" }
		})
		manual.catch(() => undefined)
	})
	try {
		fireTimers()
		await until(() => manual !== undefined, "the push to publish its result")
		await expect(manual).rejects.toThrow("Google Drive is busy syncing. Try again in a moment.")
		expect(ran).toBe(false)
	} finally {
		stop()
	}
	await uploaded(1)
})

test("Auto sync: a write keeps a state that needs the user, while marking local changes", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	await disconnectDrive()
	drive.signedIn = false
	await write()
	fireTimers()
	await until(() => snapshot().kind === "needs-auth" && snapshot().activity === null, "sign-in")
	expect(snapshot()).toMatchObject({ kind: "needs-auth", localDirty: true })

	await write()
	expect(snapshot()).toMatchObject({ kind: "needs-auth", localDirty: true })
	expect(drive.uploads).toBe(1)
})

test("Auto sync: a failed cycle's error stays shown while the display refreshes", {
	timeout: 30_000,
}, async () => {
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) throw new Error("Upload failed.")
	}
	await write()
	fireTimers()
	await until(() => snapshot().kind === "error" && snapshot().activity === null, "the failure")
	expect(snapshot()).toMatchObject({ kind: "error", error: "Upload failed." })

	// A paused cycle only refreshes the display. A sync behind its back gives the refresh a
	// new time to show, so the test can see that it ran.
	drive.onRequest = () => undefined
	await setSyncPaused(true)
	await pushDrive()
	const { lastSyncAt } = await driveStatus()
	await write()
	fireTimers()
	await until(() => snapshot().lastSyncAt === lastSyncAt, "the refresh")
	expect(snapshot()).toMatchObject({ kind: "error", error: "Upload failed." })
})

test("Auto sync: going offline does not clear the activity of a push still running", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)

	Object.assign(navigator, { onLine: false })
	fire("online")
	await setSyncPaused(false)
	expect(snapshot()).toMatchObject({ kind: "offline", activity: "pushing" })
})

test("Auto sync: leaving the page uploads pending writes, but not while another tab holds the Drive lock", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	drive.uploads = 0
	await write()
	lockManager(false)
	fire("pagehide")
	expect(flushes).toHaveLength(1)
	await Promise.all(flushes)
	expect(drive.arrived).toBe(1)
	expect(drive.uploads).toBe(0)

	lockManager()
	fire("pagehide")
	expect(flushes).toHaveLength(2)
	await Promise.all(flushes)
	expect(drive.uploads).toBe(1)
})

test("Auto sync: a manual Drive operation is refused while a background cycle is still running", {
	timeout: 30_000,
}, async () => {
	drive.holdUploads = true
	await write()
	fireTimers()
	await held(1)

	let ran = false
	const manual = runManualDrive("pulling", async () => {
		ran = true
		return { outcome: "up-to-date" }
	})
	await expect(manual).rejects.toThrow("Google Drive is busy syncing. Try again in a moment.")
	expect(ran).toBe(false)
	drive.releaseUpload()
	await uploaded(1)
})

test("Auto sync: a paused sync keeps writes pending and uploads them on resume", {
	timeout: 30_000,
}, async () => {
	await setSyncPaused(true)
	// A sync behind the engine's back gives the paused cycle's refresh a new time to show.
	await pushDrive()
	const { lastSyncAt } = await driveStatus()
	const pending = await write()
	fireTimers()
	await until(() => snapshot().lastSyncAt === lastSyncAt, "the paused cycle's refresh")
	expect(started).toEqual([])
	expect(drive.arrived).toBe(1)
	expect(snapshot()).toMatchObject({ paused: true, localDirty: true })

	await setSyncPaused(false)
	expect(drive.uploads).toBe(2)
	expect(ids(uploadedCategories(2))).toContain(pending.id)
	expect(snapshot()).toMatchObject({ paused: false, localDirty: false })
})

test("Auto sync: saving to Drive announces nothing, and background sync announces only a restore or a conflict (D-098)", {
	timeout: 30_000,
}, async () => {
	await write()
	fireTimers()
	await uploaded(1)
	await runManualDrive("pushing", async () => {
		await pushDrive()
		return { outcome: "pushed" }
	})
	await runManualDrive("pulling", async () => {
		await pullDrive()
		return { outcome: "pulled" }
	})
	expect(events).toEqual([])

	// Another device saves a newer backup; the next background check restores it.
	const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
	if (drive.file) drive.file = { ...drive.file, modifiedTime: later(5) }
	await setSyncPaused(false)
	expect(events.map(event => event.title)).toEqual(["Restored from Drive."])

	// Both sides change: the check asks the user to choose.
	if (drive.file) drive.file = { ...drive.file, modifiedTime: later(10) }
	await write()
	await setSyncPaused(false)
	expect(events.map(event => event.title)).toEqual([
		"Restored from Drive.",
		"Both copies changed - choose which to overwrite.",
	])
})

test("Auto sync: an upload leaves the display settled, with the backup's times and nothing pending", {
	timeout: 30_000,
}, async () => {
	await write()
	expect(snapshot()).toMatchObject({ kind: "never-synced", localDirty: true })
	fireTimers()
	await uploaded(1)

	expect(snapshot()).toEqual({
		configured: true,
		kind: "up-to-date",
		activity: null,
		activityStartedAt: null,
		lastSyncAt: expect.any(String),
		remoteModifiedTime: drive.file?.modifiedTime ?? "missing",
		lastCheckAt: expect.any(String),
		localDirty: false,
		paused: false,
		conflictAt: null,
		error: null,
	})

	await write()
	expect(snapshot()).toMatchObject({ kind: "local-changes", localDirty: true })
})

test("Auto sync: the activity keeps the time it started while a check turns into a push", {
	timeout: 30_000,
}, async () => {
	const start = new Date("2026-10-15T12:00:00+08:00")
	// A minute passes while the check looks for the backup.
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files?")) setSystemTime(new Date(start.getTime() + 60_000))
	}
	drive.holdUploads = true
	await write()
	setSystemTime(start)
	fireTimers()
	await held(1)

	expect(started).toEqual(["checking", "pushing"])
	expect(snapshot()).toMatchObject({ activity: "pushing", activityStartedAt: start.getTime() })
	drive.releaseUpload()
	await uploaded(1)
	expect(snapshot()).toMatchObject({ activity: null, activityStartedAt: null })
})

test("Auto sync: listeners hear each change of the display once, and nothing after they unsubscribe", {
	timeout: 30_000,
}, async () => {
	await resetSyncDisplay()
	let heard = 0
	const stop = subscribeSync(() => heard++)

	await resetSyncDisplay()
	expect(heard).toBe(0)
	await write()
	expect(heard).toBe(1)
	await write()
	expect(heard).toBe(1)

	stop()
	fireTimers()
	await uploaded(1)
	expect(heard).toBe(1)
	expect(snapshot().localDirty).toBe(false)
})

test("Auto sync: without a Google client the display reads unconfigured and nothing is checked", {
	timeout: 30_000,
}, async () => {
	let requests = 0
	drive.onRequest = () => {
		requests++
	}
	lockManager()
	await write()
	delete process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
	await resetSyncDisplay()
	expect(snapshot()).toMatchObject({
		configured: false,
		kind: "unconfigured",
		activity: null,
		localDirty: false,
		error: null,
	})

	fireTimers()
	fire("pagehide")
	await decided()
	expect(started).toEqual([])
	expect(flushes).toEqual([])
	expect(snapshot()).toMatchObject({ configured: false, kind: "unconfigured" })
	expect(requests).toBe(0)
})

test("Auto sync: a restore and a conflict are announced with keys of their own, and a conflict waits for the user", {
	timeout: 30_000,
}, async () => {
	await write()
	fireTimers()
	await uploaded(1)
	const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

	const restored = later(5)
	if (drive.file) drive.file = { ...drive.file, modifiedTime: restored }
	await setSyncPaused(false)
	const { lastSyncAt } = snapshot()
	expect(events).toEqual([{ key: `pulled-${lastSyncAt}`, title: "Restored from Drive." }])
	expect(snapshot()).toMatchObject({
		kind: "up-to-date",
		remoteModifiedTime: restored,
		conflictAt: null,
	})

	const theirs = later(10)
	if (drive.file) drive.file = { ...drive.file, modifiedTime: theirs }
	await write()
	await setSyncPaused(false)
	expect(events[1]).toEqual({
		key: `conflict-${theirs}`,
		title: "Both copies changed - choose which to overwrite.",
		detail: "Open Data and choose which copy to overwrite.",
	})
	expect(snapshot()).toMatchObject({
		kind: "conflict",
		localDirty: true,
		conflictAt: theirs,
		// The last synced backup stays the reference until the user chooses.
		remoteModifiedTime: restored,
		activity: null,
		error: null,
	})

	// Later writes keep the conflict until the user picks a side.
	await write()
	await resetSyncDisplay()
	expect(snapshot().kind).toBe("conflict")
	await runManualDrive("pushing", async () => {
		await pushDrive()
		return { outcome: "pushed" }
	})
	expect(snapshot()).toMatchObject({
		kind: "up-to-date",
		localDirty: false,
		conflictAt: null,
		activity: null,
	})
	expect(events).toHaveLength(2)
})

/** Drive holds a newer backup with one Category this browser lacks; this browser has nothing unsynced. */
const newerBackup = async () => {
	await pushDrive()
	const theirs = await write()
	const backup = JSON.stringify(await exportData())
	await deleteCategory(theirs.id)
	if (drive.file)
		drive.file = {
			...drive.file,
			modifiedTime: new Date(Date.now() + 300_000).toISOString(),
			text: backup,
		}
	return { theirs, uploads: drive.uploads }
}

/** `request` is the Drive request the check is waiting on when a write lands. */
const writeWhileRestoring = async (request: string) => {
	const { theirs, uploads } = await newerBackup()
	let mine: Awaited<ReturnType<typeof write>> | undefined
	drive.onRequest = async path => {
		if (!mine && path.includes(request)) mine = await write()
	}
	await setSyncPaused(false)
	if (!mine) throw new Error(`The check never asked Drive for ${request}.`)
	return { mine, theirs, uploads }
}

test("Auto sync: a write made while the check reads the backup's details is kept, and the restore waits for the user", {
	timeout: 30_000,
}, async () => {
	const { mine, theirs, uploads } = await writeWhileRestoring("fields=id")

	expect(ids(await listCategories())).toContain(mine.id)
	expect(ids(await listCategories())).not.toContain(theirs.id)
	expect(snapshot()).toMatchObject({ kind: "conflict", localDirty: true, activity: null })
	expect(drive.uploads).toBe(uploads)
})

test("Auto sync: a write made while the backup downloads is kept, and the restore waits for the user", {
	timeout: 30_000,
}, async () => {
	const { mine, theirs, uploads } = await writeWhileRestoring("alt=media")

	expect(ids(await listCategories())).toContain(mine.id)
	expect(ids(await listCategories())).not.toContain(theirs.id)
	expect(snapshot()).toMatchObject({ kind: "conflict", localDirty: true, activity: null })
	expect(drive.uploads).toBe(uploads)
})

test("Auto sync: a failure that is not an error reads as a failed sync, and forgetting Drive clears it", {
	timeout: 30_000,
}, async () => {
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) throw "broken"
	}
	await write()
	fireTimers()
	await until(() => snapshot().kind === "error" && snapshot().activity === null, "the failure")
	expect(snapshot()).toMatchObject({ kind: "error", error: "Sync failed.", activity: null })

	drive.onRequest = () => undefined
	await resetSyncDisplay()
	expect(snapshot()).toMatchObject({ kind: "never-synced", error: null, localDirty: true })
})

test("Auto sync: a request that fails because the device went offline reads as offline, not as an error", {
	timeout: 30_000,
}, async () => {
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) {
			Object.assign(navigator, { onLine: false })
			throw new TypeError("Failed to fetch")
		}
	}
	await write()
	fireTimers()
	await until(() => snapshot().kind === "offline" && snapshot().activity === null, "the failure")
	expect(snapshot()).toMatchObject({ kind: "offline", error: null, activity: null })
	expect(drive.arrived).toBe(1)
	expect(drive.uploads).toBe(0)
})

test("Auto sync: a hidden tab waits until it is shown, and a recent check is not repeated without a write", {
	timeout: 30_000,
}, async () => {
	let checks = 0
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files?")) checks++
	}
	await write()
	Object.assign(document, { hidden: true })
	fireTimers()
	fire("focus")
	await decided()
	expect(started).toEqual([])

	Object.assign(document, { hidden: false })
	fire("visibilitychange")
	await uploaded(1)
	const after = { checks, started: started.length }

	fire("focus")
	fire("online")
	await decided()
	expect(started).toHaveLength(after.started)
	expect(checks).toBe(after.checks)

	await write()
	timers.clear()
	fire("focus")
	await uploaded(2)
})

test("Auto sync: a check with nothing changed on either side uploads nothing and reads up to date", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	drive.uploads = 0
	await setSyncPaused(false)

	expect(started).toEqual(["checking"])
	expect(drive.uploads).toBe(0)
	expect(snapshot()).toMatchObject({
		kind: "up-to-date",
		localDirty: false,
		activity: null,
		error: null,
	})
	await runManualDrive("pulling", async () => ({ outcome: "empty" }))
	expect(snapshot()).toMatchObject({ kind: "up-to-date", localDirty: false })
})

test("Auto sync: leaving the page uploads nothing over a newer backup, and the display shows the conflict", {
	timeout: 30_000,
}, async () => {
	const { theirs, uploads } = await newerBackup()
	const mine = await write()
	lockManager()
	fire("pagehide")
	await Promise.all(flushes)

	expect(drive.uploads).toBe(uploads)
	expect(drive.file?.text).toContain(theirs.id)
	expect(ids(await listCategories())).toContain(mine.id)
	expect(snapshot()).toMatchObject({ kind: "conflict", localDirty: true, activity: null })
})

test("Auto sync: leaving the page uploads nothing while paused, offline or without a fresh sign-in", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	await write()
	lockManager()
	// The control: unpaused, online and signed in, leaving uploads the write.
	fire("pagehide")
	await Promise.all(flushes)
	expect(drive.uploads).toBe(2)
	flushes.length = 0

	await write()
	await setSyncPaused(true)
	fire("pagehide")
	expect(flushes).toEqual([])

	Object.assign(navigator, { onLine: false })
	await setSyncPaused(false)
	fire("pagehide")
	expect(flushes).toEqual([])

	Object.assign(navigator, { onLine: true })
	await disconnectDrive()
	fire("pagehide")
	expect(flushes).toEqual([])
	expect(drive.uploads).toBe(2)
})

test("Auto sync: Pause pressed while a focus check is still reading stays shown, and leaving the page then uploads nothing", {
	timeout: 30_000,
}, async () => {
	lockManager()
	const leaks: { at: number; paused: boolean; uploads: number }[] = []
	for (let at = 0; at < 24; at++) {
		await setSyncPaused(false)
		fire("focus")
		await steps(at % 12)
		await setSyncPaused(true)
		// Long enough for the focus check to finish whatever it started.
		await steps(30)
		await write()
		const before = drive.uploads
		fire("pagehide")
		await Promise.all(flushes)
		const paused = snapshot().paused
		const uploads = drive.uploads - before
		if (!paused || uploads) leaks.push({ at, paused, uploads })
	}
	expect(leaks).toEqual([])

	// The controls: resumed, the same focus and leaving events each upload a new write.
	await setSyncPaused(false)
	const resumed = drive.uploads
	await write()
	fire("focus")
	await uploaded(resumed + 1)
	await write()
	fire("pagehide")
	await Promise.all(flushes)
	expect(drive.uploads).toBe(resumed + 2)
})

test("Auto sync: Pause pressed while a focus check waits on Drive stops its upload, and resuming uploads the write", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	const pending = await write()
	// Hold Drive's answer about the backup, the focus check's last request before it uploads.
	let asked = false
	const { promise: held, resolve: answer } = Promise.withResolvers<void>()
	drive.onRequest = async path => {
		if (asked || !path.startsWith("/drive/v3/files/")) return
		asked = true
		await held
	}
	timers.clear()
	fire("focus")
	await until(() => asked, "the focus check to ask Drive about the backup")
	await setSyncPaused(true)
	answer()
	await until(() => snapshot().activity === null, "the focus check to settle")
	// No upload request reached Drive after Pause.
	expect(drive.arrived).toBe(1)
	expect(snapshot()).toMatchObject({ paused: true, localDirty: true })

	await setSyncPaused(false)
	expect(drive.uploads).toBe(2)
	expect(ids(uploadedCategories(2))).toContain(pending.id)
	expect(snapshot()).toMatchObject({ paused: false, localDirty: false })
})

test("Auto sync: stopping waits for the cycle a Resume started, and the engine starts again afterwards", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	const pending = await write()
	await setSyncPaused(true)
	// Hold Drive's answer about the backup while Resume's cycle checks it.
	let asked = false
	const { promise: held, resolve: answer } = Promise.withResolvers<void>()
	drive.onRequest = async path => {
		if (asked || !path.startsWith("/drive/v3/files/")) return
		asked = true
		await held
	}
	const resumed = setSyncPaused(false)
	await until(() => asked, "Resume's cycle to ask Drive about the backup")
	let stopped = false
	const stopping = stopAutoSync().then(() => {
		stopped = true
	})
	try {
		await steps(10)
		expect(stopped).toBe(false)
	} finally {
		// Released either way, so a failure here never leaves the cycle hanging.
		answer()
		await resumed
		await stopping
	}
	// The cycle it admitted finished its upload before stopping resolved, and nothing runs now.
	expect(drive.uploads).toBe(2)
	expect(ids(uploadedCategories(2))).toContain(pending.id)
	expect(drive.inFlight).toBe(0)
	expect(snapshot().activity).toBeNull()
	expect(listeners.size).toBe(0)
	await steps(10)
	expect(drive.uploads).toBe(2)

	// Started again on the same tab, it listens and uploads a new write on focus.
	stopAutoSync = startAutoSync()
	timers.clear()
	await write()
	fire("focus")
	await uploaded(3)
})

test("Auto sync: a Resume while the engine is stopping starts no cycle", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	await write()
	await setSyncPaused(true)
	let asked = false
	const { promise: held, resolve: answer } = Promise.withResolvers<void>()
	drive.onRequest = async path => {
		if (asked || !path.startsWith("/drive/v3/files/")) return
		asked = true
		await held
	}
	const resumed = setSyncPaused(false)
	await until(() => asked, "Resume's cycle to ask Drive about the backup")
	const stopping = stopAutoSync()
	try {
		// A cycle that started now would read the device as offline before it did anything else.
		expect(snapshot().kind).not.toBe("offline")
		Object.assign(navigator, { onLine: false })
		await setSyncPaused(false)
		await steps(10)
		expect(snapshot().kind).not.toBe("offline")
	} finally {
		Object.assign(navigator, { onLine: true })
		answer()
		await resumed
		await stopping
	}

	stopAutoSync = startAutoSync()
	timers.clear()
})

test("Auto sync: leaving the page uploads nothing while another tab has paused sync, and leaving after it resumes uploads the same write", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	const pending = await write()
	lockManager()
	// Pausing in another tab writes the shared flag; this tab's display has not caught up.
	await db.meta.put({ key: "drive_sync_paused", value: "1" })
	fire("pagehide")
	await Promise.all(flushes)
	expect(drive.uploads).toBe(1)

	// The other tab resumes. Nothing new is written, and leaving again uploads that write.
	await db.meta.delete("drive_sync_paused")
	fire("pagehide")
	await Promise.all(flushes)
	expect(drive.uploads).toBe(2)
	expect(ids(uploadedCategories(2))).toContain(pending.id)
})

test("Auto sync: a display refresh that overlaps a write still shows the write as unsynced", {
	timeout: 30_000,
}, async () => {
	// Paused, so no cycle uploads the write before the display is read.
	await setSyncPaused(true)
	const lost: number[] = []
	for (let at = 0; at < 16; at++) {
		await pushDrive()
		await resetSyncDisplay()
		const refresh = resetSyncDisplay()
		await steps(at)
		await write()
		await refresh
		if (!snapshot().localDirty) lost.push(at)
	}
	expect(lost).toEqual([])
})

test("Auto sync: coming back online uploads what was written offline", {
	timeout: 30_000,
}, async () => {
	Object.assign(navigator, { onLine: false })
	await write()
	fireTimers()
	expect(snapshot()).toMatchObject({ configured: true, kind: "offline", localDirty: true })
	await decided()
	expect(started).toEqual([])

	Object.assign(navigator, { onLine: true })
	fire("online")
	await uploaded(1)
	expect(snapshot()).toMatchObject({ kind: "up-to-date", localDirty: false })
})

test("Auto sync: a tab that is hidden again checks nothing, but resuming checks even while hidden", {
	timeout: 30_000,
}, async () => {
	await write()
	timers.clear()
	Object.assign(document, { hidden: true })
	fire("visibilitychange")
	await decided()
	expect(started).toEqual([])

	await setSyncPaused(false)
	expect(drive.uploads).toBe(1)
})

test("Auto sync: with nothing written, a check waits thirty seconds after the last one", {
	timeout: 30_000,
}, async () => {
	let checks = 0
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files?")) checks++
	}
	const start = Date.now()
	setSystemTime(new Date(start))
	await setSyncPaused(false)
	const first = { checks, started: started.length }

	setSystemTime(new Date(start + 29_999))
	fire("focus")
	await decided()
	expect(started).toHaveLength(first.started)
	expect(checks).toBe(first.checks)

	setSystemTime(new Date(start + 30_000))
	fire("focus")
	await cycled(first.started)
	expect(checks).toBe(first.checks + 1)
})

test("Auto sync: a browser that never synced and lost its sign-in reads as never synced", {
	timeout: 30_000,
}, async () => {
	await disconnectDriveSync()
	drive.signedIn = false
	await write()
	fireTimers()
	await cycled(0)

	expect(snapshot()).toMatchObject({
		configured: true,
		kind: "never-synced",
		localDirty: true,
		lastSyncAt: null,
		activity: null,
		error: null,
	})
	expect(drive.arrived).toBe(0)
})

test("Auto sync: forgetting Drive drops a pending upload", { timeout: 30_000 }, async () => {
	await pushDrive()
	await write()
	timers.clear()
	lockManager()
	await resetSyncDisplay()
	fire("pagehide")
	expect(flushes).toEqual([])
	expect(drive.uploads).toBe(1)
})

test("Auto sync: a failed check after an earlier sync clears back to up to date once Drive is forgotten", {
	timeout: 30_000,
}, async () => {
	await pushDrive()
	drive.onRequest = path => {
		if (path.startsWith("/drive/v3/files?") || path.startsWith("/drive/v3/files/"))
			throw new Error("Drive is down.")
	}
	await write()
	fireTimers()
	await until(() => snapshot().kind === "error" && snapshot().activity === null, "the failure")
	expect(snapshot()).toMatchObject({ kind: "error", error: "Drive is down." })

	drive.onRequest = () => undefined
	await resetSyncDisplay()
	expect(snapshot()).toMatchObject({ kind: "local-changes", error: null })
})

test("Auto sync: editing a row in place counts as a write, and the upload carries the edit", {
	timeout: 30_000,
}, async () => {
	const category = await write()
	fireTimers()
	await uploaded(1)
	expect(snapshot().localDirty).toBe(false)

	// Keeping the name keeps the Category's id, so this edits the row where it is.
	const edited = await updateCategory(category.id, {
		name: category.name,
		icon: "circle",
		color: "#654321",
	})
	expect(edited.id).toBe(category.id)
	expect(snapshot().localDirty).toBe(true)
	fireTimers()
	await uploaded(2)
	expect(uploadedCategories().find(row => row.id === category.id)?.color).toBe("#654321")
	expect(snapshot().localDirty).toBe(false)
})

test("Auto sync: deleting a row counts as a write, and the upload drops it", {
	timeout: 30_000,
}, async () => {
	const category = await write()
	// A rename moves the Category to a new id.
	const renamed = await updateCategory(category.id, {
		name: "Renamed",
		icon: "circle",
		color: "#123456",
	})
	fireTimers()
	await uploaded(1)
	expect(ids(uploadedCategories())).toContain(renamed.id)

	await deleteCategory(renamed.id)
	expect(snapshot().localDirty).toBe(true)
	fireTimers()
	await uploaded(2)
	expect(await db.categories.get(renamed.id)).toBeUndefined()
	expect(ids(uploadedCategories())).not.toContain(renamed.id)
	expect(snapshot().localDirty).toBe(false)
})
