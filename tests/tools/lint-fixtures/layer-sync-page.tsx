// Layer rule past mistake: UI importing persistence. Lines 31-41 and 180-185 of
// `git show c756d54e^:app/sync/page.tsx` (the commit before "route data page through a workspace
// logic module", which moved these reads into src/logic/workspace.ts; the page came in with
// 9c1a55ba), verbatim. Only the wrapper is added.
import { db } from "@/data/db"
import {
	clearAllData,
	downloadExport,
	exportData,
	importData,
	parseImportFile,
	tableCounts,
} from "@/data/export-import"
import { seedStarterDataOnce } from "@/data/seed"
import { generateTestData } from "@/data/test-data"
export function DataSettingsPage() {
	const counts =
		useLiveQuery(async () => {
			// Re-run whenever any table changes by depending on a cheap aggregate.
			await db.statements.toCollection().count()
			return tableCounts()
		}, []) ?? null
}
