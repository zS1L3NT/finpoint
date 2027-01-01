// Owns: exporting, restoring and clearing the whole database, and the hash of an export. Core parses a
// backup (`src/core/backup.ts`).
// Invariants: the whole file is checked before importData clears a table, so a bad backup replaces
// nothing; an export reads every table in one transaction, so it is one snapshot; a restore given a guard asks it inside the replacing transaction and, when refused,
// replaces nothing; hashExport reuses a hash only for an export with the same text, never because
// no write was seen.

import Dexie from "dexie"
import { DateTime } from "luxon"
import * as core from "@/core/backup"
import { EXPORT_VERSION, type FinpointExport, monthlyBudgetFields } from "@/core/backup"
import { TABLES, type TableName } from "@/core/rows"
import { exportedLog, type LocalChangeLog, loadChangeLog, saveChangeLog } from "@/data/change-log"
import { db } from "@/data/db"
import { readSettings, replaceSettings } from "@/data/settings"
import { hashSnapshot } from "@/data/snapshot-hash"
import { timeSlices } from "@/lib/time-slices"

export { EXPORT_VERSION, type FinpointExport } from "@/core/backup"

export const SYNC_TABLES = [...TABLES, "settings"] as const

export async function exportData(): Promise<FinpointExport> {
	const stores = [...TABLES.map(table => db.table(table)), db.settings, db.meta]
	return db.transaction("r", stores, async () => {
		const tables = {} as Record<TableName, unknown[]>
		for (const table of TABLES) {
			tables[table] = await db.table(table).toArray()
		}
		tables.accounts = (tables.accounts as Record<string, unknown>[]).map(row => ({
			origin: "imported",
			...row,
		}))
		tables.monthly_budgets = (tables.monthly_budgets as Record<string, unknown>[]).map(
			monthlyBudgetFields,
		)
		const exported_at = new Date().toISOString()
		return {
			app: "finpoint",
			version: EXPORT_VERSION,
			exported_at,
			settings: await readSettings(),
			tables,
			...(await exportedLog(exported_at)),
		}
	})
}

export function downloadExport(data: FinpointExport): void {
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
	const url = URL.createObjectURL(blob)
	const anchor = document.createElement("a")
	anchor.href = url
	anchor.download = `finpoint-backup-${DateTime.now().setZone("Asia/Singapore").toFormat("yyyyLLdd-HHmmss")}.json`
	document.body.appendChild(anchor)
	anchor.click()
	anchor.remove()
	URL.revokeObjectURL(url)
}

let lastHash: { text: string; hash: Promise<string> } | null = null

/** `hashSnapshot` of an export, computed again only when its settings or rows differ from the last one's. */
export async function hashExport({
	settings,
	tables,
}: Pick<FinpointExport, "settings" | "tables">): Promise<string> {
	const turn = timeSlices()
	const text = JSON.stringify([settings, tables])
	if (lastHash?.text !== text) {
		const entry = { text, hash: turn().then(() => hashSnapshot({ settings, tables })) }
		lastHash = entry
		entry.hash.catch(() => {
			if (lastHash === entry) lastHash = null
		})
	}
	return lastHash.hash
}

export const parseImportFile = (text: string) =>
	core.parseImportFile(text, () => crypto.randomUUID())

export class LocalChangedError extends Error {
	constructor() {
		super("This browser changed while the backup was being restored. Nothing was replaced.")
	}
}

/**
 * Replaces the whole database. Returns it as stored, read in the same transaction, so a
 * caller can fingerprint exactly what it wrote and nothing written after. `canReplace` sees the
 * data and its hash as that transaction finds them; when it answers false nothing is replaced
 * and this throws `LocalChangedError`. `logAfter` answers with the change log the new rows go with.
 */
export async function importData(
	data: FinpointExport,
	canReplace?: (current: FinpointExport, hash: string) => Promise<boolean>,
	logAfter?: (log: LocalChangeLog) => LocalChangeLog,
): Promise<FinpointExport> {
	// Restore compatibility includes JSON number normalisation: -0 becomes 0 and overflow becomes null.
	data = parseImportFile(JSON.stringify(data))
	return db.transaction(
		"rw",
		[...TABLES.map(table => db.table(table)), db.settings, db.meta],
		async () => {
			if (canReplace) {
				const current = await exportData()
				// Dexie can lose the transaction when hashExport runs inside it, so the hash runs outside.
				const hash = await Dexie.waitFor(Dexie.ignoreTransaction(() => hashExport(current)))
				if (!(await canReplace(current, hash))) throw new LocalChangedError()
			}
			for (const table of TABLES) {
				await db.table(table).clear()
				const rows = data.tables[table]
				if (rows.length) await db.table(table).bulkAdd(rows)
			}
			await replaceSettings(data.settings)
			await db.meta.put({ key: "seeded_v1", value: "1" })
			await db.meta.put({ key: "seeded_v2", value: "1" })
			if (logAfter) await saveChangeLog(logAfter(await loadChangeLog()))
			return exportData()
		},
	)
}

export async function clearAllData(
	logAfter?: (log: LocalChangeLog) => LocalChangeLog,
): Promise<void> {
	await db.transaction("rw", [...TABLES.map(table => db.table(table)), db.meta], async () => {
		for (const table of TABLES) {
			await db.table(table).clear()
		}
		await db.meta.delete("seeded_v1")
		await db.meta.delete("seeded_v2")
		if (logAfter) await saveChangeLog(logAfter(await loadChangeLog()))
	})
	lastHash = null
}

export async function tableCounts(): Promise<Record<TableName, number>> {
	const counts = {} as Record<TableName, number>
	for (const table of TABLES) {
		counts[table] = await db.table(table).count()
	}
	return counts
}
