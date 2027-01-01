// Owns: picking up the change files made outside the app: finding them on Drive, applying each through
// core, and deleting those handled.
// Invariants: runs inside a sync cycle, under its lock; changes apply in their order, one transaction
// each, which also logs the change as handled, so none is applied twice; a file is claimed on Drive before
// its change touches the workspace, and only once the copy on Drive carries a log, so any device can tell a
// change that was never applied; a file is deleted only once a later check finds the backup that logs its
// change still in place; while one cannot be loaded, claimed or saved, those after it that would be refused
// wait, since they may depend on it.

import {
	type Change,
	changeIdOf,
	changeOutcome,
	compareChanges,
	logHandled,
	type Outcome,
	readChange,
	trimLog,
	WAITING_LIMITS,
} from "@/core/change-files"
import { applyWrite } from "@/core/changes"
import { DEFAULT_BASE_CURRENCY } from "@/core/currencies"
import type { Workspace } from "@/core/operations"
import { TABLES } from "@/core/rows"
import { type LocalChangeLog, loadChangeLog, logListed, saveChangeLog } from "@/data/change-log"
import { db } from "@/data/db"
import { exportData, hashExport } from "@/data/export-import"
import {
	type ChangeFile,
	claimChangeFile,
	deleteSmallFile,
	driveTime,
	hasFreshDriveToken,
	listChangeFiles,
	readSmallFile,
} from "@/data/google-drive"
import { driveLocalState, saveChangesHash } from "@/logic/drive-sync"
import { saveWrite } from "@/logic/writes"

const IN_PROGRESS_MS = 10 * 60_000
const KEEP_MS = 30 * 24 * 60 * 60_000
const AT_ONCE = 10
const UNREADABLE = "This change could not be read."

/** A file whose name holds no change id goes by Drive's own. */
const idOf = (file: ChangeFile) => changeIdOf(file.name) ?? file.id

const age = (at: string) => Date.parse(driveTime()) - Date.parse(at)

async function inBatches<T>(items: T[], run: (item: T) => Promise<unknown>) {
	for (let i = 0; i < items.length; i += AT_ONCE)
		await Promise.all(items.slice(i, i + AT_ONCE).map(run))
}

/** A failed request's answer, unless Google refused the sign-in, which ends the cycle. */
async function unlessFailed<T, F>(request: Promise<T>, failed: F): Promise<T | F> {
	try {
		return await request
	} catch (cause) {
		if (!hasFreshDriveToken()) throw cause
		return failed
	}
}

const unhandled = (files: ChangeFile[], log: LocalChangeLog) => {
	const handled = new Set(log.handled.map(entry => entry.id))
	return files.filter(file => !handled.has(idOf(file)))
}

const updateLog = (update: (log: LocalChangeLog) => LocalChangeLog) =>
	db.transaction("rw", db.meta, async () => {
		const log = await loadChangeLog()
		const next = update(log)
		if (next !== log) await saveChangeLog(next)
		return next
	})

/** With nobody's claim left open, no change is in the rows here that the log leaves out. */
const settled = (log: LocalChangeLog, files: ChangeFile[]): LocalChangeLog =>
	log.state === "unknown" && !unhandled(files, log).some(file => file.claimedAt)
		? { ...log, state: "local" }
		: log

/** The change files on Drive, or none when they could not be listed. */
export async function findChangeFiles(token: string): Promise<ChangeFile[]> {
	const files = await unlessFailed(listChangeFiles(token), null)
	if (!files) return []
	const listed = new Set(files.map(idOf))
	await updateLog(log => settled(logListed(log, listed, driveTime()), files))
	return files
}

/** How many change files on Drive are not handled yet, and the changes refused lately, latest first. */
export async function changesOutside(token: string) {
	const files = await listChangeFiles(token)
	const log = await loadChangeLog()
	return {
		waiting: unhandled(files, log).length,
		refused: trimLog(log, driveTime()).refused.toReversed(),
	}
}

/** Whether the copy on Drive lacks something the log says. */
export const hasUnsentChanges = async () => (await loadChangeLog()).unsent.length > 0

type ReadFile = { file: ChangeFile; change: Change; state: "read" | "unreadable" | "unloaded" }

const readFiles = new Map<string, ReadFile>()

/** Stands in for a file whose change is not known. */
const withoutChange = (file: ChangeFile, state: "unreadable" | "unloaded"): ReadFile => ({
	file,
	change: {
		format: 0,
		id: idOf(file),
		time: new Date(file.savedAt).toISOString(),
		base: DEFAULT_BASE_CURRENCY,
		operation: "",
		input: null,
	},
	state,
})

const isExpired = (file: ChangeFile) => age(file.savedAt) > KEEP_MS

async function readFile(token: string, file: ChangeFile): Promise<ReadFile> {
	const id = changeIdOf(file.name)
	if (!id || file.bytes > WAITING_LIMITS.fileBytes) return withoutChange(file, "unreadable")
	const text = await unlessFailed(readSmallFile(token, file.id), null)
	if (text === null) return withoutChange(file, isExpired(file) ? "unreadable" : "unloaded")
	const change = readChange(text, id, file.savedAt)
	return change ? { file, change, state: "read" } : withoutChange(file, "unreadable")
}

/** The files' changes in order. A file never changes, so one still waiting is not loaded again. */
async function readChanges(token: string, files: ChangeFile[]): Promise<ReadFile[]> {
	const ids = new Set(files.map(file => file.id))
	for (const id of readFiles.keys()) if (!ids.has(id)) readFiles.delete(id)
	const reads: ReadFile[] = []
	await inBatches(files, async file => {
		const known = readFiles.get(file.id)
		const read = known ? { ...known, file } : await readFile(token, file)
		if (read.state !== "unloaded") readFiles.set(file.id, read)
		reads.push(read)
	})
	return reads.sort((a, b) => compareChanges(a.change, b.change))
}

function outcomeOf(
	rows: Workspace,
	log: LocalChangeLog,
	{ file, change, state }: ReadFile,
	isBehind: boolean,
): Outcome {
	if (log.handled.some(entry => entry.id === change.id)) return { kind: "handled" }
	if (state === "unloaded") return { kind: "waiting" }
	if (state === "unreadable") return { kind: "refused", message: UNREADABLE }
	return changeOutcome(rows, log, change, {
		now: driveTime(),
		isBehind,
		isUnsure: log.state === "unknown" && !!file.claimedAt,
	})
}

const readWorkspace = async () => {
	const { tables, settings } = await exportData()
	return { ...tables, settings } as Workspace
}

const split = ({ settings, ...tables }: Workspace) => ({ settings, tables })

/** Applies or refuses one change and logs it. `expectedHash` is the workspace's once it is applied. */
async function handle(read: ReadFile, isBehind: boolean, expectedHash: string | null) {
	const { change } = read
	const stores = [...TABLES.map(table => db.table(table)), db.settings, db.meta]
	return db.transaction("rw", stores, async () => {
		const log = await loadChangeLog()
		const rows = await readWorkspace()
		const outcome = outcomeOf(rows, log, read, isBehind)
		if (outcome.kind === "waiting" || outcome.kind === "handled") return outcome.kind
		if (outcome.kind === "applied") {
			await saveWrite(outcome.write, rows)
			if (expectedHash) await saveChangesHash(expectedHash)
		}
		await saveChangeLog({
			...log,
			...logHandled(
				log,
				change,
				driveTime(),
				outcome.kind === "refused" ? outcome.message : undefined,
			),
			unsent: [...log.unsent, change.id],
		})
		return outcome.kind
	})
}

type Steps = { admit: () => Promise<boolean>; push: () => Promise<boolean> }

const isInProgress = ({ claimedAt }: ChangeFile) =>
	!!claimedAt && Math.abs(age(claimedAt)) < IN_PROGRESS_MS

/**
 * Applies the changes waiting in `files`. `push` uploads the workspace, before the first claim when the
 * copy on Drive has no log yet; `admit` is asked before each change. False when either said to stop.
 */
export async function applyChangeFiles(token: string, files: ChangeFile[], steps: Steps) {
	const log = await loadChangeLog()
	const open = unhandled(files, log)
	if (!open.length) return true
	if (!(await steps.admit())) return false
	const reads = await readChanges(token, open.slice(0, WAITING_LIMITS.files))

	if (log.state === "unknown") {
		if (open.some(isInProgress)) return true
		for (const read of reads) if (read.file.claimedAt) await handle(read, true, null)
		if ((await updateLog(log => settled(log, files))).state === "unknown") return true
	}
	return applyInOrder(token, reads, steps)
}

async function applyInOrder(token: string, reads: ReadFile[], { admit, push }: Steps) {
	let rows = await readWorkspace()
	const isFollowed = (await driveLocalState(split(rows))) !== "edited"
	let isBehind = false
	for (const read of reads) {
		const { file } = read
		const log = await loadChangeLog()
		const outcome = outcomeOf(rows, log, read, isBehind)
		if (outcome.kind === "handled") continue
		if (outcome.kind === "waiting") {
			isBehind = true
			continue
		}
		if (!(await admit())) return false
		if (log.state !== "synced" && !(await push())) return false
		if (!file.claimedAt && !(await unlessFailed(claimChangeFile(token, file.id), false))) {
			isBehind = true
			continue
		}

		const next = outcome.kind === "applied" ? applyWrite(rows, outcome.write) : rows
		const hash = isFollowed && next !== rows ? await hashExport(split(next)) : null
		const result = await handle(read, isBehind, hash).catch(() => {
			if (!isExpired(file)) return "waiting" as const
			return handle(withoutChange(file, "unreadable"), false, null)
		})
		if (result === "waiting") isBehind = true
		else if (result === outcome.kind) rows = next
	}
	return true
}

/** Whether an upload from here logged one of these files' changes. */
export async function hasLoggedFiles(files: ChangeFile[]) {
	return (await loggedFiles(files)).length > 0
}

async function loggedFiles(files: ChangeFile[]) {
	const { handled, unsent } = await loadChangeLog()
	const logged = new Set(handled.map(entry => entry.id).filter(id => !unsent.includes(id)))
	return files.filter(file => logged.has(idOf(file)))
}

/**
 * Deletes the files whose changes the copy on Drive logs, which the caller has just checked is the one this
 * browser last sent or restored, and forgets each change whose files are all gone. A failed delete is
 * tried again by the next check. Answers with the files left.
 */
export async function deleteLoggedFiles(token: string, files: ChangeFile[]): Promise<ChangeFile[]> {
	const left = new Set(files)
	await inBatches(await loggedFiles(files), file =>
		deleteSmallFile(token, file.id).then(
			() => left.delete(file),
			() => undefined,
		),
	)
	const kept = new Set([...left].map(idOf))
	const gone = new Set(files.map(idOf).filter(id => !kept.has(id)))
	if (gone.size)
		await updateLog(log => ({
			...log,
			handled: log.handled.filter(entry => !gone.has(entry.id)),
		}))
	return [...left]
}
