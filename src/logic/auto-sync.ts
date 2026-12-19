// Owns: background Drive sync: debounced push on local writes, checks on boot, focus, visibility
// and reconnect, and the SyncSnapshot the sidebar and Data page read.
// Entry points: startAutoSync (returns an async stop), subscribeSync, getSyncSnapshot,
// subscribeSyncEvents, runManualDrive, setSyncPaused, resetSyncDisplay.
// Invariants: manual controls stay authoritative; auto never pulls into a dirty browser or resolves
// a conflict; only a restore or a conflict is announced (D-098).

import { db } from "@/data/db"
import { SYNC_TABLES } from "@/data/export-import"
import {
	AuthNeededError,
	ensureDriveTokenSilent,
	findBackupFile,
	getClockSkewMs,
	getFileMeta,
	hasFreshDriveToken,
	isDriveConfigured,
} from "@/data/google-drive"
import {
	type DriveSyncResult,
	driveLocalDirty,
	driveStatus,
	driveSyncPaused,
	markDriveChecked,
	pullDrive,
	pushDrive,
	setDriveSyncPaused,
} from "@/logic/drive-sync"
import { isRemoteNewer } from "@/logic/shared"

export type SyncActivity = "checking" | "pushing" | "pulling" | null

export type SyncKind =
	| "unconfigured"
	| "never-synced"
	| "up-to-date"
	| "local-changes"
	| "conflict"
	| "needs-auth"
	| "offline"
	| "error"

export type SyncSnapshot = {
	configured: boolean
	kind: SyncKind
	activity: SyncActivity
	activityStartedAt: number | null
	lastSyncAt: string | null
	remoteModifiedTime: string | null
	lastCheckAt: string | null
	localDirty: boolean
	/** Background sync is paused in this browser; changes wait until it is resumed. */
	paused: boolean
	conflictAt: string | null
	error: string | null
}

export type SyncEvent = { key: string; title: string; detail?: string }

const PUSH_DEBOUNCE_MS = 20_000
const MIN_CYCLE_GAP_MS = 30_000
const LOCK_NAME = "finpoint-drive-sync"

let snapshot: SyncSnapshot = {
	configured: false,
	kind: "unconfigured",
	activity: null,
	activityStartedAt: null,
	lastSyncAt: null,
	remoteModifiedTime: null,
	lastCheckAt: null,
	localDirty: false,
	paused: false,
	conflictAt: null,
	error: null,
}

const snapshotListeners = new Set<() => void>()
const eventListeners = new Set<(event: SyncEvent) => void>()

/**
 * Starts background sync in this tab once. Returns a stop function that admits no new background
 * work, removes every hook, listener and timer the engine added, waits until every cycle and
 * flush it admitted has settled, and only then leaves the engine ready to start again. A call
 * that finds it already started returns a no-op.
 */
export function startAutoSync(): () => Promise<void> {
	if (started || typeof window === "undefined") return async () => undefined
	started = true
	const dirty = () => markDirty()
	for (const table of SYNC_TABLES) {
		db.table(table).hook("creating", dirty)
		db.table(table).hook("updating", dirty)
		db.table(table).hook("deleting", dirty)
	}
	const tab = window
	const page = document
	const online = () => void background("online")
	const focus = () => void background("focus")
	const visible = () => {
		if (!page.hidden) void background("focus")
	}
	tab.addEventListener("online", online)
	tab.addEventListener("focus", focus)
	page.addEventListener("visibilitychange", visible)
	tab.addEventListener("pagehide", flushOnHide)
	track(refreshSyncDisplay())
	const boot = tab.setTimeout(() => void background("boot"), 4000)
	return async () => {
		stopping = true
		for (const table of SYNC_TABLES) {
			db.table(table).hook("creating").unsubscribe(dirty)
			db.table(table).hook("updating").unsubscribe(dirty)
			db.table(table).hook("deleting").unsubscribe(dirty)
		}
		tab.removeEventListener("online", online)
		tab.removeEventListener("focus", focus)
		page.removeEventListener("visibilitychange", visible)
		tab.removeEventListener("pagehide", flushOnHide)
		clearTimeout(boot)
		// Work can arm the debounce as it settles, so the timer is cleared once nothing runs.
		while (work.size) await Promise.allSettled([...work])
		if (pushTimer) clearTimeout(pushTimer)
		pushTimer = null
		pendingPush = false
		lastCycleAt = 0
		started = false
		stopping = false
	}
}

function sameSnapshot(a: SyncSnapshot, b: SyncSnapshot): boolean {
	return (
		a.configured === b.configured &&
		a.kind === b.kind &&
		a.activity === b.activity &&
		a.activityStartedAt === b.activityStartedAt &&
		a.lastSyncAt === b.lastSyncAt &&
		a.remoteModifiedTime === b.remoteModifiedTime &&
		a.lastCheckAt === b.lastCheckAt &&
		a.localDirty === b.localDirty &&
		a.paused === b.paused &&
		a.conflictAt === b.conflictAt &&
		a.error === b.error
	)
}

function set(patch: Partial<SyncSnapshot>): void {
	const next = { ...snapshot, ...patch }
	if (patch.activity !== undefined && !("activityStartedAt" in patch)) {
		next.activityStartedAt =
			patch.activity == null
				? null
				: snapshot.activity == null
					? Date.now()
					: snapshot.activityStartedAt
	}
	if (sameSnapshot(snapshot, next)) return
	snapshot = next
	for (const listener of snapshotListeners) listener()
}

function emit(event: SyncEvent): void {
	for (const listener of eventListeners) listener(event)
}

export function subscribeSync(listener: () => void): () => void {
	snapshotListeners.add(listener)
	return () => {
		snapshotListeners.delete(listener)
	}
}

export function getSyncSnapshot(): SyncSnapshot {
	return snapshot
}

export function subscribeSyncEvents(listener: (event: SyncEvent) => void): () => void {
	eventListeners.add(listener)
	return () => {
		eventListeners.delete(listener)
	}
}

let started = false
/** Set while the engine stops: no new background work is admitted in that lifetime. */
let stopping = false
let running = false
let pendingPush = false
let writeSeq = 0
let pauseSeq = 0
let pushTimer: number | null = null
let lastCycleAt = 0

function armPushTimer(): void {
	if (!started || stopping) return
	if (pushTimer) clearTimeout(pushTimer)
	pushTimer = window.setTimeout(() => {
		pushTimer = null
		void background("dirty")
	}, PUSH_DEBOUNCE_MS)
}

function markDirty(): void {
	pendingPush = true
	writeSeq++
	armPushTimer()
	if (snapshot.configured && !snapshot.localDirty) {
		// Only a settled display changes kind: states that need the user stay put.
		set({
			localDirty: true,
			...(snapshot.kind === "up-to-date" && {
				kind: snapshot.lastSyncAt ? "local-changes" : "never-synced",
			}),
		})
	}
}

type Locks = {
	request: <R>(
		name: string,
		options: { ifAvailable: boolean },
		callback: (lock: unknown) => Promise<R>,
	) => Promise<R>
}

/**
 * A background transfer's admission: asked at the transfer itself, after every network wait,
 * so a Pause that lands while a check is waiting on Drive (here or in another tab) still stops
 * it. Manual operations never ask, so they work while paused.
 */
const unpaused = async () => !(await driveSyncPaused().catch(() => snapshot.paused))

/**
 * The one way Drive work runs: under the cross-tab lock and this tab's `running` flag, so
 * two pieces of work never write the Drive keys together. Resolves "skipped" when work is
 * already running in this tab, or in another tab unless `wait` is set. Work that succeeds
 * settles the pending push: only a write made after it started still needs one. Work that
 * stood aside for a pause ("paused") moved nothing, so the pending push stays.
 */
async function exclusive<R>(wait: boolean, work: () => Promise<R>): Promise<R | "skipped"> {
	const guarded = async () => {
		if (running) return "skipped" as const
		running = true
		const seenWrites = writeSeq
		try {
			const result = await work()
			if (result === "paused") return result
			pendingPush = writeSeq !== seenWrites
			if (pendingPush) armPushTimer()
			return result
		} finally {
			running = false
		}
	}
	const locks = (navigator as Navigator & { locks?: Locks }).locks
	if (!locks) return guarded()
	return locks.request(LOCK_NAME, { ifAvailable: !wait }, lock =>
		lock ? guarded() : Promise.resolve("skipped" as const),
	)
}

async function refreshTimes(): Promise<{
	lastSyncAt: string | null
	remote: string | null
	check: string | null
}> {
	try {
		const status = await driveStatus()
		return {
			lastSyncAt: status.lastSyncAt,
			remote: status.remoteModifiedTime,
			check: status.lastCheckAt,
		}
	} catch {
		return {
			lastSyncAt: snapshot.lastSyncAt,
			remote: snapshot.remoteModifiedTime,
			check: snapshot.lastCheckAt,
		}
	}
}

/** Cheap local-only refresh: no network, safe to call after any write burst. */
async function refreshSyncDisplay(): Promise<void> {
	if (!isDriveConfigured()) {
		set({
			configured: false,
			kind: "unconfigured",
			activity: null,
			localDirty: false,
			error: null,
		})
		return
	}
	const seen = { writes: writeSeq, pauses: pauseSeq }
	const [times, storedDirty, storedPaused] = await Promise.all([
		refreshTimes(),
		driveLocalDirty().catch(() => snapshot.localDirty),
		driveSyncPaused().catch(() => snapshot.paused),
	])
	// A write or a pause in this tab that landed while these were read is newer than them.
	const dirty = writeSeq === seen.writes ? storedDirty : snapshot.localDirty
	const paused = pauseSeq === seen.pauses ? storedPaused : snapshot.paused
	const kind =
		snapshot.kind === "conflict" || snapshot.kind === "needs-auth" || snapshot.kind === "error"
			? snapshot.kind
			: !times.lastSyncAt
				? "never-synced"
				: dirty
					? "local-changes"
					: "up-to-date"
	set({
		configured: true,
		kind,
		localDirty: dirty,
		paused,
		lastSyncAt: times.lastSyncAt,
		remoteModifiedTime: times.remote,
		lastCheckAt: times.check,
		error: kind === "error" ? snapshot.error : null,
	})
}

async function finishCycle(outcome: DriveSyncResult, announced: boolean): Promise<void> {
	lastCycleAt = Date.now()
	await markDriveChecked().catch(() => undefined)
	const times = await refreshTimes()
	if (outcome.outcome === "pushed" || outcome.outcome === "pulled") {
		// A write made while the transfer ran is not in it, so ask instead of assuming.
		const dirty = await driveLocalDirty().catch(() => false)
		set({
			kind: dirty ? "local-changes" : "up-to-date",
			localDirty: dirty,
			lastSyncAt: times.lastSyncAt,
			remoteModifiedTime: times.remote,
			lastCheckAt: times.check,
			conflictAt: null,
			error: null,
		})
		if (outcome.outcome === "pulled" && announced) {
			emit({
				key: `pulled-${times.lastSyncAt}`,
				title: "Restored from Drive.",
			})
		}
	} else if (outcome.outcome === "conflict") {
		set({
			kind: "conflict",
			localDirty: true,
			lastSyncAt: times.lastSyncAt,
			remoteModifiedTime: times.remote,
			lastCheckAt: times.check,
			conflictAt: outcome.remoteModifiedTime ?? times.remote,
			error: null,
		})
		if (announced) {
			emit({
				key: `conflict-${outcome.remoteModifiedTime}`,
				title: "Both sides changed - choose which to keep.",
				detail: "Open Data and choose which copy to keep.",
			})
		}
	} else {
		set({
			kind: times.lastSyncAt ? "up-to-date" : "never-synced",
			localDirty: outcome.outcome === "empty" ? false : snapshot.localDirty,
			lastSyncAt: times.lastSyncAt,
			remoteModifiedTime: times.remote,
			lastCheckAt: times.check,
			conflictAt: null,
			error: null,
		})
	}
}

/**
 * Run a manual Drive operation the way a background cycle runs, waiting for one in another
 * tab to finish. Its result feeds the shared display; the page keeps its own toasts.
 */
export async function runManualDrive(
	activity: Exclude<SyncActivity, null>,
	operation: () => Promise<DriveSyncResult>,
): Promise<DriveSyncResult> {
	const result = await exclusive(true, async () => {
		set({ configured: isDriveConfigured(), activity, error: null })
		try {
			const result = await operation()
			await finishCycle(result, false)
			await refreshSyncDisplay()
			return result
		} finally {
			set({ activity: null })
		}
	})
	if (result === "skipped")
		throw new Error("Google Drive is busy syncing. Try again in a moment.")
	return result
}

/** Forget Drive state on this device (after disconnect). */
export async function resetSyncDisplay(): Promise<void> {
	pendingPush = false
	set({
		activity: null,
		activityStartedAt: null,
		...(snapshot.kind === "error" && { kind: "up-to-date", error: null }),
	})
	await refreshSyncDisplay()
}

/** Pause or resume background sync in this browser. Resuming checks Drive straight away. */
export async function setSyncPaused(paused: boolean): Promise<void> {
	await setDriveSyncPaused(paused)
	pauseSeq++
	set({ paused })
	if (!paused) await background("boot")
}

/** An early return must not clear the activity of a cycle that is still running. */
const idle = () => (running ? {} : { activity: null })

async function cycle(reason: "boot" | "dirty" | "focus" | "online"): Promise<void> {
	if (!isDriveConfigured()) {
		set({ configured: false, kind: "unconfigured", error: null, ...idle() })
		return
	}
	if (!navigator.onLine) {
		set({ configured: true, kind: "offline", error: null, ...idle() })
		return
	}
	if (typeof document !== "undefined" && document.hidden && reason !== "boot") return
	// Read each time, so a pause set in another tab holds here too. Pending writes stay pending.
	if (await driveSyncPaused().catch(() => snapshot.paused)) {
		await refreshSyncDisplay()
		return
	}
	if (!pendingPush && Date.now() - lastCycleAt < MIN_CYCLE_GAP_MS && reason !== "boot") {
		await refreshSyncDisplay()
		return
	}
	const check = async (): Promise<DriveSyncResult | "paused"> => {
		set({ configured: true, activity: "checking", error: null })
		const token = await ensureDriveTokenSilent()
		const [status, localDirty] = await Promise.all([driveStatus(), driveLocalDirty()])
		let remote =
			status.fileId != null ? await getFileMeta(token, status.fileId).catch(() => null) : null
		remote ??= await findBackupFile(token)
		if (!remote) {
			if (!localDirty) return { outcome: "up-to-date" }
			set({ activity: "pushing" })
			return (await pushDrive(unpaused)) ? { outcome: "pushed" } : "paused"
		}
		const remoteDirty = isRemoteNewer(remote.modifiedTime, status.lastSyncAt, getClockSkewMs())
		if (!localDirty && !remoteDirty) return { outcome: "up-to-date" }
		if (localDirty && remoteDirty)
			return { outcome: "conflict", remoteModifiedTime: remote.modifiedTime }
		if (remoteDirty) {
			// The restore's own writes count as writes here, so one more check follows.
			set({ activity: "pulling" })
			return (await pullDrive(unpaused))
				? { outcome: "pulled", remoteModifiedTime: remote.modifiedTime }
				: "paused"
		}
		set({ activity: "pushing" })
		return (await pushDrive(unpaused)) ? { outcome: "pushed" } : "paused"
	}
	let outcome: DriveSyncResult | "paused" | "skipped"
	try {
		// Settling stays inside the lock: a later operation must not start, and have its
		// activity cleared, while this one is still writing its result.
		outcome = await exclusive(false, async () => {
			const result = await check()
			if (result !== "paused") await finishCycle(result, true)
			return result
		})
	} catch (cause) {
		lastCycleAt = Date.now()
		if (cause instanceof AuthNeededError) {
			const status = await driveStatus().catch(() => null)
			const dirty = await driveLocalDirty().catch(() => snapshot.localDirty)
			set({
				configured: true,
				activity: null,
				kind: status?.lastSyncAt ? "needs-auth" : "never-synced",
				localDirty: dirty,
				lastSyncAt: status?.lastSyncAt ?? snapshot.lastSyncAt,
				remoteModifiedTime: status?.remoteModifiedTime ?? snapshot.remoteModifiedTime,
				error: null,
			})
		} else if (!navigator.onLine) {
			set({ configured: true, kind: "offline", activity: null, error: null })
		} else {
			set({
				configured: true,
				kind: "error",
				activity: null,
				error: cause instanceof Error ? cause.message : "Sync failed.",
			})
		}
		return
	}
	if (outcome === "skipped") {
		if (pendingPush) armPushTimer()
		return
	}
	set({ activity: null })
	if (outcome === "paused") await refreshSyncDisplay()
}

function flushOnHide(): void {
	if (
		running ||
		snapshot.paused ||
		!pendingPush ||
		!navigator.onLine ||
		!hasFreshDriveToken() ||
		!isDriveConfigured()
	)
		return
	// Best effort: the pending flag survives for the next visit. Skipped when another tab is
	// syncing, so two uploads cannot overwrite each other, and when the stored flag says sync
	// was paused, here or in another tab, after this display last read it.
	track(
		exclusive(false, async () => ((await pushDrive(unpaused)) ? undefined : "paused")).catch(
			() => undefined,
		),
	)
}

/** Engine work in flight (cycles and hide flushes), so stopping can wait for all of it. */
const work = new Set<Promise<unknown>>()
function track(promise: Promise<unknown>): void {
	work.add(promise)
	void promise.finally(() => work.delete(promise))
}

/**
 * Every background cycle starts here, whatever started it (an event, a timer, the debounce or
 * Resume). A running engine tracks it, so stopping waits for it, and admits none once it is
 * stopping. With no engine running, Resume's cycle belongs to its caller, who awaits it. Manual
 * operations are not background work either.
 */
function background(reason: "boot" | "dirty" | "focus" | "online"): Promise<void> {
	if (stopping) return Promise.resolve()
	const run = cycle(reason)
	if (started) track(run)
	return run
}
