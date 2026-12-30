// Owns: background Drive sync and the SyncSnapshot the sidebar and Data page read.
// Invariants: manual controls stay authoritative; auto never pulls into a dirty browser or resolves
// a conflict; only a restore or a conflict is announced (D-098).

import { db } from "@/data/db"
import { exportData, SYNC_TABLES } from "@/data/export-import"
import {
	AuthNeededError,
	type DriveFileMeta,
	ensureDriveTokenSilent,
	findBackupFile,
	getFileMeta,
	hasFreshDriveToken,
	isDriveConfigured,
} from "@/data/google-drive"
import {
	applyChangeFiles,
	deleteLoggedFiles,
	findChangeFiles,
	hasLoggedFiles,
	hasUnsentChanges,
} from "@/logic/change-pickup"
import {
	type DriveSyncResult,
	driveLocalDirty,
	driveLocalState,
	driveStatus,
	driveSyncDecision,
	driveSyncPaused,
	isLastSynced,
	type LocalState,
	markDriveChecked,
	pullDrive,
	pushDrive,
	setDriveSyncPaused,
} from "@/logic/drive-sync"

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
	if (engine.state !== "stopped" || typeof window === "undefined") return async () => undefined
	engine.state = "started"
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
		engine.state = "stopping"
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
		while (engine.work.size) await Promise.allSettled([...engine.work])
		if (engine.pushTimer) clearTimeout(engine.pushTimer)
		engine.pushTimer = null
		pendingPush = false
		lastCycleAt = 0
		engine.state = "stopped"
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

type EngineLifetime = "stopped" | "started" | "stopping"

const engine: {
	state: EngineLifetime
	pushTimer: number | null
	work: Set<Promise<unknown>>
} = { state: "stopped", pushTimer: null, work: new Set() }
let running = false
let pendingPush = false
let writeSeq = 0
let pauseSeq = 0
let lastCycleAt = 0

function armPushTimer(): void {
	if (engine.state !== "started") return
	if (engine.pushTimer) clearTimeout(engine.pushTimer)
	engine.pushTimer = window.setTimeout(() => {
		engine.pushTimer = null
		void background("dirty")
	}, PUSH_DEBOUNCE_MS)
}

function markDirty(): void {
	pendingPush = true
	writeSeq++
	armPushTimer()
	if (snapshot.configured && !snapshot.localDirty) {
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

const unpaused = async () => !(await driveSyncPaused().catch(() => snapshot.paused))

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
				title: "Both copies changed - choose which to overwrite.",
				detail: "Open Data and choose which copy to overwrite.",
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

const idle = () => (running ? {} : { activity: null })

const push = async () => {
	set({ activity: "pushing" })
	return pushDrive(unpaused)
}

async function pull(remoteModifiedTime: string): Promise<DriveSyncResult | "paused"> {
	set({ activity: "pulling" })
	const pulled = await pullDrive({
		admit: unpaused,
		keepLocalChanges: true,
		seenAt: remoteModifiedTime,
	})
	if (pulled === "paused") return "paused"
	return { outcome: pulled === "pulled" ? "pulled" : "conflict", remoteModifiedTime }
}

const readLocal = async () => driveLocalState(await exportData())

async function checkDrive(picksUp: boolean): Promise<DriveSyncResult | "paused"> {
	set({ configured: true, activity: "checking", error: null })
	const token = await ensureDriveTokenSilent()
	const [status, local] = await Promise.all([driveStatus(), readLocal()])
	let remote =
		status.fileId != null ? await getFileMeta(token, status.fileId).catch(() => null) : null
	remote ??= await findBackupFile(token)
	if (!remote) {
		if (local === "same") return { outcome: "up-to-date" }
		return (await push()) ? { outcome: "pushed" } : "paused"
	}
	const decision = driveSyncDecision(local, remote.modifiedTime, status.lastSyncAt)
	if (decision === "conflict")
		return { outcome: "conflict", remoteModifiedTime: remote.modifiedTime }
	if (decision === "pull") {
		const pulled = await pull(remote.modifiedTime)
		if (pulled === "paused" || pulled.outcome === "conflict" || !picksUp) return pulled
		const settled = await settleChanges(token, remote, "same").catch(() => pulled)
		return settled !== "paused" && settled.outcome === "conflict" ? settled : pulled
	}
	if (picksUp) return settleChanges(token, remote, local)
	if (decision === "nothing" && !(await hasUnsentChanges())) return { outcome: "up-to-date" }
	return (await push()) ? { outcome: "pushed" } : "paused"
}

/**
 * Picks up the change files on Drive, then uploads whatever this browser has that Drive lacks. `local` is
 * how the workspace stood when the backup `remote` was found.
 */
async function settleChanges(
	token: string,
	remote: DriveFileMeta,
	local: LocalState,
): Promise<DriveSyncResult | "paused"> {
	let files = await findChangeFiles(token)
	if (await hasLoggedFiles(files)) {
		const { modifiedTime } = await getFileMeta(token, remote.id)
		if (!(await isLastSynced(modifiedTime))) return takeNewer({ ...remote, modifiedTime })
		files = await deleteLoggedFiles(token, files)
	}

	let hasPushed = false
	let newer: DriveFileMeta | null = null
	const send = async () => {
		if (files.length) {
			// Another device may have saved a backup while the changes were read.
			const [latest, { lastSyncAt }] = await Promise.all([
				getFileMeta(token, remote.id),
				driveStatus(),
			])
			if (driveSyncDecision("same", latest.modifiedTime, lastSyncAt) === "pull")
				newer = latest
		}
		if (newer || !(await push())) return false
		hasPushed = true
		return true
	}
	const isDone =
		(await applyChangeFiles(token, files, { admit: unpaused, push: send })) &&
		(((files.length ? await readLocal() : local) === "same" && !(await hasUnsentChanges())) ||
			(await send()))
	if (newer) return takeNewer(newer)
	if (!isDone) return "paused"
	return { outcome: hasPushed ? "pushed" : "up-to-date" }
}

/** Restores a backup another device saved, or reports a conflict with an edit made here. */
async function takeNewer({ modifiedTime }: DriveFileMeta): Promise<DriveSyncResult | "paused"> {
	return (await readLocal()) === "edited"
		? { outcome: "conflict", remoteModifiedTime: modifiedTime }
		: pull(modifiedTime)
}

const checkAndSettle = (picksUp: boolean) =>
	exclusive(false, async () => {
		try {
			const result = await checkDrive(picksUp)
			if (result !== "paused") await finishCycle(result, true)
			return result
		} finally {
			set({ activity: null })
		}
	})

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
	if (await driveSyncPaused().catch(() => snapshot.paused)) {
		await refreshSyncDisplay()
		return
	}
	if (!pendingPush && Date.now() - lastCycleAt < MIN_CYCLE_GAP_MS && reason !== "boot") {
		await refreshSyncDisplay()
		return
	}
	let outcome: DriveSyncResult | "paused" | "skipped"
	try {
		outcome = await checkAndSettle(true)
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
	track(checkAndSettle(false).catch(() => undefined))
}

function track(promise: Promise<unknown>): void {
	engine.work.add(promise)
	void promise.finally(() => engine.work.delete(promise))
}

function background(reason: "boot" | "dirty" | "focus" | "online"): Promise<void> {
	if (engine.state === "stopping") return Promise.resolve()
	const run = cycle(reason)
	if (engine.state !== "stopped") track(run)
	return run
}
