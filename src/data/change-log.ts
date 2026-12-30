// Owns: this browser's log of changes made outside the app, one row of the meta store: what core's log
// says, and whether the copy on Drive says it too.
// Invariants: it is saved in the transaction that changes the rows it speaks of; it is "unknown" when the
// rows came from an app version that keeps no log, and a backup carries no log until that is settled; an
// id stays until this browser has deleted its files, or none was listed for an hour, since a listing on
// Drive can lag.

import { type ChangeLog, EMPTY_LOG, readChangeLog, trimLog } from "@/core/change-files"
import { db } from "@/data/db"

const LOG_KEY = "change_log"
const FORGET_MS = 60 * 60_000

export type LocalChangeLog = ChangeLog & {
	/** Whether the log covers the rows here, and whether the copy on Drive carries one. */
	state: "unknown" | "local" | "synced"
	/** Handled ids the copy on Drive does not hold yet. */
	unsent: string[]
}

export async function loadChangeLog(): Promise<LocalChangeLog> {
	const row = await db.meta.get(LOG_KEY)
	const stored = row ? (JSON.parse(row.value ?? "null") as LocalChangeLog) : null
	return stored ?? { ...EMPTY_LOG, state: "unknown", unsent: [] }
}

export async function saveChangeLog(log: LocalChangeLog): Promise<void> {
	await db.meta.put({ key: LOG_KEY, value: JSON.stringify(log) })
}

/** What an export says of the log: nothing while it is unknown. */
export async function exportedLog(now: string): Promise<{ changes?: ChangeLog }> {
	const { state, unsent: _unsent, ...log } = await loadChangeLog()
	return state === "unknown" ? {} : { changes: trimLog(log, now) }
}

/** The log once an upload that carried `sent` is on Drive. */
export function logSent(log: LocalChangeLog, sent: unknown): LocalChangeLog {
	const carried = readChangeLog(sent)
	if (!carried) return log
	const ids = new Set(carried.handled.map(entry => entry.id))
	return { ...log, state: "synced", unsent: log.unsent.filter(id => !ids.has(id)) }
}

/**
 * The log once the copy on Drive has replaced the rows here. Its log covers exactly those rows. Without
 * one, the ids Drive once held are kept, since an older app version kept their effect.
 */
export function logPulled(log: LocalChangeLog, pulled: unknown): LocalChangeLog {
	const carried = readChangeLog(pulled)
	if (carried) return { ...carried, state: "synced", unsent: [] }
	const unsent = new Set(log.unsent)
	return {
		...log,
		state: "unknown",
		handled: log.handled.filter(entry => !unsent.has(entry.id)),
		unsent: [],
	}
}

/** The log after a listing: ids whose files are gone are forgotten once Drive holds them. */
export function logListed(log: LocalChangeLog, listed: Set<string>, now: string): LocalChangeLog {
	const handled = log.handled.filter(
		({ id, at }) =>
			listed.has(id) ||
			log.unsent.includes(id) ||
			Math.abs(Date.parse(now) - Date.parse(at)) < FORGET_MS,
	)
	return handled.length === log.handled.length ? log : { ...log, handled }
}
