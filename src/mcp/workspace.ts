// Owns: a user's workspace for one request: their backup with the changes still waiting on Drive replayed
// over it, and preparing a change to add to them.
// Invariants: everything about the user, their base currency and today included, comes from their own files
// and is returned, never kept; the changes are listed before the backup is read and a file that vanishes in
// between starts the read again, so a change the app has just applied is never missed; a change is replayed
// before its file is made, and is dated after every one it was made on; no file is made past WAITING_LIMITS.

import { DateTime, IANAZone } from "luxon"
import { NewerBackupError, parseImportFile } from "@/core/backup"
import {
	changeIdOf,
	changeOutcome,
	EMPTY_LOG,
	makeChange,
	type Outcome,
	readChange,
	readChangeLog,
	replayChanges,
	textBytes,
	WAITING_LIMITS,
} from "@/core/change-files"
import { applyWrite } from "@/core/changes"
import type { OperationInputs, OperationName, Workspace } from "@/core/operations"
import type { ChangeFile } from "@/lib/drive-files"
import type { Drive } from "@/mcp/drive"
import { DriveError, logFailure, ToolError } from "@/mcp/failures"

const AT_ONCE = 10
const ATTEMPTS = 3

export type View = Awaited<ReturnType<typeof openWorkspace>>

class OldBackupError extends Error {}

/** The user's time zone, from the file that turns assistants on. */
function timeZoneOf(connection: string | null) {
	if (connection === null)
		throw new ToolError(
			"AI assistants are turned off in Finpoint. Ask the user to turn them on in Finpoint's Settings.",
		)
	let zone: unknown
	try {
		zone = JSON.parse(connection)?.time_zone
	} catch {
		zone = null
	}
	if (typeof zone !== "string" || !IANAZone.isValidZone(zone))
		throw new ToolError(
			"Finpoint's AI assistant setting could not be read. Ask the user to turn it off and on again in Finpoint's Settings.",
		)
	return zone
}

function parseBackup(text: string) {
	try {
		return parseImportFile(text, () => {
			throw new OldBackupError()
		})
	} catch (cause) {
		if (cause instanceof NewerBackupError)
			throw new ToolError(
				"This Finpoint backup is from a newer version of Finpoint than this server. Try again later.",
			)
		if (cause instanceof OldBackupError)
			throw new ToolError(
				"This Finpoint backup is from an old version of Finpoint. Ask the user to open Finpoint and let it sync first.",
			)
		logFailure("backup unreadable")
		throw new ToolError(
			"The Finpoint backup in Google Drive could not be read. Ask the user to open Finpoint and check its Data page.",
		)
	}
}

async function readTexts(drive: Drive, files: ChangeFile[]) {
	const texts: (string | null)[] = []
	for (let i = 0; i < files.length; i += AT_ONCE)
		texts.push(
			...(await Promise.all(
				files.slice(i, i + AT_ONCE).map(file => drive.readChange(file.id)),
			)),
		)
	return texts
}

/** The backup, its log and the files of changes it does not log yet; undefined when one vanished meanwhile. */
async function readFiles(drive: Drive) {
	const [listed, file] = await Promise.all([drive.listChanges(), drive.findBackup()])
	if (!file)
		throw new ToolError(
			"There is no Finpoint backup in Google Drive yet. Ask the user to open Finpoint and sync it to Google Drive.",
		)
	const text = await drive.readBackup(file.id)
	if (text === null) return undefined
	const backup = parseBackup(text)
	const log = readChangeLog(backup.changes)
	const handled = new Set(log?.handled.map(entry => entry.id))
	const files = listed.filter(({ id, name }) => !handled.has(changeIdOf(name) ?? id))
	const open = files.slice(0, WAITING_LIMITS.files)
	const texts = await readTexts(drive, open)
	if (texts.includes(null)) return undefined
	const changes = open.flatMap(({ name, savedAt }, i) => {
		const id = changeIdOf(name)
		return (id && readChange(texts[i] ?? "", id, savedAt)) || []
	})
	const claimed = open.flatMap(({ name, claimedAt }) => (claimedAt && changeIdOf(name)) || [])
	return { backup, log, files, changes, claimed, syncedAt: file.modifiedTime }
}

export async function openWorkspace(drive: Drive, now = new Date()) {
	const timeZone = timeZoneOf(await drive.connection())
	let read: Awaited<ReturnType<typeof readFiles>>
	for (let i = 0; i < ATTEMPTS && !read; i++) read = await readFiles(drive)
	if (!read) throw new ToolError("Finpoint is syncing right now. Try again in a minute.")

	const { backup, files, changes, syncedAt } = read
	const { rows, log, outcomes } = replayChanges(
		{ ...backup.tables, settings: backup.settings } as Workspace,
		read.log ?? EMPTY_LOG,
		changes,
		now.toISOString(),
		new Set(read.log ? [] : read.claimed),
	)
	const kindOf = (kind: Outcome["kind"]) =>
		outcomes.filter(({ outcome }) => outcome.kind === kind).map(({ change }) => change.id)
	return {
		rows,
		base: rows.settings.base_currency,
		log,
		now,
		timeZone,
		/** The user's local date. */
		today: DateTime.fromJSDate(now, { zone: timeZone }).toFormat("yyyy-MM-dd"),
		syncedAt,
		files,
		changes,
		/** Changes that will apply when Finpoint syncs. */
		waiting: kindOf("applied"),
		/** Changes this version cannot apply, because one of them needs a newer Finpoint. */
		held: kindOf("waiting"),
	}
}

function refusal({ message, errors }: Extract<Outcome, { kind: "refused" }>) {
	const lines = Object.entries(errors ?? {}).flatMap(([field, messages]) =>
		messages.map(text => `${field}: ${text}`),
	)
	return new ToolError(lines.length ? lines.join("\n") : message)
}

/** A change on this workspace, checked, with the workspace it leaves; `save` adds it to those waiting. */
export function prepareChange<Name extends OperationName>(
	view: View,
	operation: Name,
	input: OperationInputs[Name],
) {
	const id = crypto.randomUUID()
	const latest = Math.max(0, ...view.changes.map(change => Date.parse(change.time)))
	const time = new Date(Math.max(view.now.getTime(), latest + 1)).toISOString()
	const change = makeChange(view.rows, operation, input, { id, time })
	const outcome = changeOutcome(view.rows, view.log, change, {
		now: time,
		isBehind: view.held.length > 0,
		isUnsure: false,
	})
	if (outcome.kind === "refused") throw refusal(outcome)
	if (outcome.kind !== "applied")
		throw new ToolError(
			"An earlier change waits for a newer version of Finpoint, and this one may depend on it. Ask the user to update Finpoint and let it sync.",
		)

	const text = JSON.stringify(change)
	const bytes = textBytes(text)
	if (bytes > WAITING_LIMITS.fileBytes)
		throw new ToolError("This change is too large. Make it in smaller parts.")
	const waitingBytes = view.files.reduce((sum, file) => sum + file.bytes, bytes)
	if (view.files.length >= WAITING_LIMITS.files || waitingBytes > WAITING_LIMITS.bytes)
		throw new ToolError(
			"Too many changes are waiting for Finpoint already, so this one was not made. Ask the user to open Finpoint and let it sync, then try again.",
		)
	return {
		id,
		write: outcome.write,
		rows: applyWrite(view.rows, outcome.write),
		save: (drive: Drive) =>
			drive.addChange(id, text).catch(cause => {
				if (!(cause instanceof DriveError) || (cause.status > 0 && cause.status < 500))
					throw cause
				logFailure("drive", cause.status)
				throw new ToolError(
					"Google Drive did not confirm this change, so it may or may not have been made. Look for it before trying again.",
				)
			}),
	}
}
