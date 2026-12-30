// Owns: whole-workspace operations behind the Data page: backup, restore, reset, demo data.
// Invariants: a backup that fails validation replaces nothing (data/export-import); clearing keeps
// Settings and seeds the starter lists again; clearing or restoring ends the changes made outside the app
// before it, so none is applied to the new workspace, and a downloaded backup carries no log of them.

import type { LocalChangeLog } from "@/data/change-log"
import { db } from "@/data/db"
import {
	clearAllData,
	downloadExport,
	exportData,
	importData,
	parseImportFile,
	tableCounts,
} from "@/data/export-import"
import { driveTime } from "@/data/google-drive"
import { seedStarterDataOnce } from "@/data/seed"
import { generateTestData } from "@/data/test-data"

export async function countWorkspaceRows() {
	return tableCounts()
}

export async function hasWorkspaceActivity() {
	const counts = await Promise.all([
		db.accounts.count(),
		db.statements.count(),
		db.records.count(),
	])
	return counts.some(Boolean)
}

const replacedNow = (log: LocalChangeLog): LocalChangeLog => ({ ...log, replaced_at: driveTime() })

export async function exportWorkspace() {
	const { changes: _changes, ...backup } = await exportData()
	downloadExport(backup)
}

export async function importWorkspace(text: string) {
	await importData(parseImportFile(text), undefined, replacedNow)
}

export async function clearWorkspace() {
	await clearAllData(replacedNow)
	await seedStarterDataOnce()
}

export async function loadDemoWorkspace() {
	await importData(generateTestData(), undefined, replacedNow)
}
