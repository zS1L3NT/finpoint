// Owns: the Drive operations behind the Data page and auto-sync: plaintext snapshot sync to the
// user's own Google Drive appDataFolder, and the stored baseline (file id, hash, times, pause).
// Invariants: dirty means the snapshot hash differs from the last synced hash; a pull hashes what
// the restore stored, so an edit made during it still pushes; admit() lets auto-sync stop a push
// or pull before anything is sent; a restore that keeps local changes decides inside the replacing
// transaction, so an edit made while it waited is never overwritten.

import { db } from "@/data/db"
import {
	exportData,
	type FinpointExport,
	importData,
	LocalChangedError,
	parseImportFile,
} from "@/data/export-import"
import {
	AuthRedirectError,
	completeDriveRedirect,
	type DriveAction,
	disconnectDrive,
	downloadBackupFile,
	ensureDriveToken,
	findBackupFile,
	getClockSkewMs,
	getFileMeta,
	isDriveConfigured,
	takeDriveRedirectCallback,
	uploadBackupFile,
	wasVaultProven,
} from "@/data/google-drive"
import { SEED_HASH_KEY } from "@/data/seed"
import { hasCustomSettings } from "@/data/settings"
import { hashSnapshot } from "@/data/snapshot-hash"
import type { SyncActivity } from "@/logic/auto-sync"
import { isRemoteNewer } from "@/logic/shared"

const FILE_ID_KEY = "drive_file_id"
const LAST_SYNC_KEY = "drive_last_sync_at"
const LAST_HASH_KEY = "drive_last_hash"
const REMOTE_TIME_KEY = "drive_remote_time"
const LAST_CHECK_KEY = "drive_last_check_at"
const PAUSED_KEY = "drive_sync_paused"

export type DriveSyncOutcome = "up-to-date" | "pushed" | "pulled" | "conflict" | "empty"

export type DriveSyncResult = {
	outcome: DriveSyncOutcome
	remoteModifiedTime?: string | null
}

type DriveStatus = {
	configured: boolean
	fileId: string | null
	lastSyncAt: string | null
	remoteModifiedTime: string | null
	lastCheckAt: string | null
}

async function metaGet(key: string): Promise<string | null> {
	return (await db.meta.get(key))?.value ?? null
}

export async function driveStatus(): Promise<DriveStatus> {
	const [fileId, lastSyncAt, remoteModifiedTime, lastCheckAt] = await Promise.all([
		metaGet(FILE_ID_KEY),
		metaGet(LAST_SYNC_KEY),
		metaGet(REMOTE_TIME_KEY),
		metaGet(LAST_CHECK_KEY),
	])
	return { configured: isDriveConfigured(), fileId, lastSyncAt, remoteModifiedTime, lastCheckAt }
}

/** Whether background sync is paused in this browser. Manual operations still run. */
export async function driveSyncPaused(): Promise<boolean> {
	return (await metaGet(PAUSED_KEY)) === "1"
}

export async function setDriveSyncPaused(paused: boolean): Promise<void> {
	if (paused) await db.meta.put({ key: PAUSED_KEY, value: "1" })
	else await db.meta.delete(PAUSED_KEY)
}

export async function markDriveChecked(): Promise<void> {
	await db.meta.put({ key: LAST_CHECK_KEY, value: new Date().toISOString() })
}

async function baselineHash(): Promise<string | null> {
	return (await metaGet(LAST_HASH_KEY)) ?? (await metaGet(SEED_HASH_KEY))
}

function changedSince(baseline: string | null, snapshot: FinpointExport, hash: string): boolean {
	if (!baseline) {
		return (
			hasCustomSettings(snapshot.settings) ||
			Object.values(snapshot.tables).some(rows => Array.isArray(rows) && rows.length > 0)
		)
	}
	return hash !== baseline
}

export async function driveLocalDirty(): Promise<boolean> {
	const snapshot = await exportData()
	return changedSince(await baselineHash(), snapshot, await hashSnapshot(snapshot))
}

export function driveSyncDecision(
	localDirty: boolean,
	remoteModifiedTime: string,
	lastSyncAt: string | null,
): "pull" | "push" | "conflict" | "nothing" {
	if (isRemoteNewer(remoteModifiedTime, lastSyncAt, getClockSkewMs()))
		return localDirty ? "conflict" : "pull"
	return localDirty ? "push" : "nothing"
}

export async function syncDrive(): Promise<DriveSyncResult> {
	if (!isDriveConfigured()) throw new Error("Google Drive is not set up yet (missing client ID).")

	const token = await ensureDriveToken("sync")
	const snapshot = await exportData()
	const localHash = await hashSnapshot(snapshot)

	const [storedFileId, lastSyncAt, baseline] = await Promise.all([
		metaGet(FILE_ID_KEY),
		metaGet(LAST_SYNC_KEY),
		baselineHash(),
	])

	let fileId = storedFileId
	let remoteMeta = fileId ? await getFileMeta(token, fileId).catch(() => null) : null
	if (!remoteMeta) {
		remoteMeta = await findBackupFile(token)
		fileId = remoteMeta?.id ?? null
	}
	if (!remoteMeta || !fileId) {
		const total = Object.values(snapshot.tables).reduce(
			(sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0),
			0,
		)
		if (!total && !hasCustomSettings(snapshot.settings)) {
			return { outcome: "empty" }
		}
		const uploaded = await uploadBackupFile(token, JSON.stringify(snapshot), null)
		const now = new Date().toISOString()
		await Promise.all([
			db.meta.put({ key: FILE_ID_KEY, value: uploaded.id }),
			db.meta.put({ key: LAST_SYNC_KEY, value: now }),
			db.meta.put({ key: LAST_HASH_KEY, value: localHash }),
		])
		return { outcome: "pushed" }
	}

	const localDirty = baseline ? localHash !== baseline : true
	const decision = driveSyncDecision(localDirty, remoteMeta.modifiedTime, lastSyncAt)
	await db.meta.put({ key: REMOTE_TIME_KEY, value: remoteMeta.modifiedTime })
	if (decision === "nothing") return { outcome: "up-to-date" }
	if (decision === "conflict") {
		return { outcome: "conflict", remoteModifiedTime: remoteMeta.modifiedTime }
	}
	if (decision === "pull") {
		return (await pullDrive({ keepLocalChanges: true })) === "changed"
			? { outcome: "conflict", remoteModifiedTime: remoteMeta.modifiedTime }
			: { outcome: "pulled", remoteModifiedTime: remoteMeta.modifiedTime }
	}

	await pushDrive()
	return { outcome: "pushed" }
}

/**
 * Upload this browser's data. `admit`, when given, is asked once everything before the upload
 * has answered; false stops before anything is sent, and the result is false.
 */
export async function pushDrive(admit?: () => Promise<boolean>): Promise<boolean> {
	if (!isDriveConfigured()) throw new Error("Google Drive is not set up yet (missing client ID).")

	const token = await ensureDriveToken("push")
	const snapshot = await exportData()
	const localHash = await hashSnapshot(snapshot)

	const storedFileId = await metaGet(FILE_ID_KEY)
	let fileId = storedFileId
	if (!fileId) fileId = (await findBackupFile(token))?.id ?? null
	if (admit && !(await admit())) return false
	const uploaded = await uploadBackupFile(token, JSON.stringify(snapshot), fileId)
	const meta = await getFileMeta(token, uploaded.id).catch(() => null)
	const now = new Date().toISOString()
	await Promise.all([
		db.meta.put({ key: FILE_ID_KEY, value: uploaded.id }),
		db.meta.put({ key: LAST_SYNC_KEY, value: now }),
		db.meta.put({ key: LAST_HASH_KEY, value: localHash }),
		db.meta.put({ key: REMOTE_TIME_KEY, value: meta?.modifiedTime ?? now }),
	])
	return true
}

/**
 * Restore from Drive; `admit` works as for `pushDrive`, asked before the download. With
 * `keepLocalChanges`, a change made in this browser since the last sync, even one made while the
 * download ran, stops the restore before it replaces anything: the result is "changed".
 */
export async function pullDrive({
	admit,
	keepLocalChanges = false,
}: {
	admit?: () => Promise<boolean>
	keepLocalChanges?: boolean
} = {}): Promise<"pulled" | "paused" | "changed"> {
	if (!isDriveConfigured()) throw new Error("Google Drive is not set up yet (missing client ID).")

	const token = await ensureDriveToken("pull")
	const storedFileId = await metaGet(FILE_ID_KEY)
	const fileId = storedFileId ?? (await findBackupFile(token))?.id
	if (!fileId) throw new Error("No backup found in Google Drive yet.")
	if (admit && !(await admit())) return "paused"

	const text = await downloadBackupFile(token, fileId)
	const stored = await importData(
		parseImportFile(text),
		keepLocalChanges
			? async (current, hash) => !changedSince(await baselineHash(), current, hash)
			: undefined,
	).catch(cause => {
		if (cause instanceof LocalChangedError) return null
		throw cause
	})
	if (!stored) return "changed"
	const storedHash = await hashSnapshot(stored)
	const meta = await getFileMeta(token, fileId).catch(() => null)
	const now = new Date().toISOString()
	await Promise.all([
		db.meta.put({ key: FILE_ID_KEY, value: fileId }),
		db.meta.put({ key: LAST_SYNC_KEY, value: now }),
		db.meta.put({ key: LAST_HASH_KEY, value: storedHash }),
		db.meta.put({ key: REMOTE_TIME_KEY, value: meta?.modifiedTime ?? now }),
	])
	return "pulled"
}

export function isAuthRedirect(cause: unknown): boolean {
	return cause instanceof AuthRedirectError
}

/** Whether the last manual connect proved sign-in lasts. Only an explicit false means it did not. */
export function driveVaultProven(): boolean | null {
	return wasVaultProven()
}

const REDIRECT_ACTIVITY = {
	sync: "checking",
	push: "pushing",
	pull: "pulling",
} as const satisfies Record<DriveAction, Exclude<SyncActivity, null>>

async function resumeDriveRedirect(code: string, action: DriveAction): Promise<DriveSyncResult> {
	await completeDriveRedirect(code)
	if (action === "push") {
		await pushDrive()
		return { outcome: "pushed" }
	}
	if (action === "pull") {
		await pullDrive()
		return { outcome: "pulled" }
	}
	return syncDrive()
}

export type PendingDriveRedirect =
	| { error: string }
	| { activity: Exclude<SyncActivity, null>; resume: () => Promise<DriveSyncResult> }

/**
 * Takes the Google sign-in return this page was opened by (an installed app or a blocked popup
 * signs in by redirect), or null when it was not. `resume` finishes the sign-in and runs the
 * action that asked for it; the caller runs it under `runManualDrive` with `activity`.
 */
export function takePendingDriveRedirect(): PendingDriveRedirect | null {
	const pending = takeDriveRedirectCallback()
	if (!pending) return null
	if (pending.error) return { error: pending.error }
	const { action, code } = pending
	if (!code) return null
	return {
		activity: REDIRECT_ACTIVITY[action],
		resume: () => resumeDriveRedirect(code, action),
	}
}

export async function disconnectDriveSync(): Promise<void> {
	await disconnectDrive()
	await Promise.all([
		db.meta.delete(FILE_ID_KEY),
		db.meta.delete(LAST_SYNC_KEY),
		db.meta.delete(LAST_HASH_KEY),
		db.meta.delete(REMOTE_TIME_KEY),
		db.meta.delete(PAUSED_KEY),
	])
}
