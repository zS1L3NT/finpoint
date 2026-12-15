// Helpers for the T23 slice: starting the app over a database it did not write this visit (an
// older version's, or one with rows but no seeding yet), and the backup another device left in
// Drive, which fakeDrive in tests/support/workflows.ts serves. Nothing here reads the page by
// selector.
import type { Page } from "@playwright/test"
import type { Row } from "../fixtures"

/**
 * The stores version 10 of the app declared, written out as T19's migrations test does
 * (tests/logic/migrations.test.ts, `V10`): Dexie's schema syntax, primary key first.
 */
export const V10_SCHEMA: Record<string, string> = {
	accounts: "id, name, bank",
	statements:
		"id, account_id, datetime, is_pending, [account_id+datetime], [account_id+is_pending]",
	categories: "id, &name, parent_category_id",
	records: "id, datetime, category_id",
	allocations: "[statement_id+record_id], statement_id, record_id",
	budgets: "id, start_date",
	budget_records: "[budget_id+record_id], budget_id, record_id",
	analytics_months: "month",
	meta: "key",
	settings: "key",
	monthly_budgets: "id, &name, display_order",
	monthly_budget_defaults:
		"[monthly_budget_id+effective_month], monthly_budget_id, effective_month",
	monthly_budget_amounts: "[monthly_budget_id+month], monthly_budget_id, month",
	duplicate_dismissals: "[statement_id+other_statement_id], statement_id, other_statement_id",
	statement_rules: "id",
}

/** A database as an older version left it: its version, its stores (Dexie syntax) and rows. */
type OldDatabase = {
	version: number
	schema: Record<string, string>
	stores: Record<string, Row[]>
}

/**
 * Opens the app at `path` over the database an older version left behind: `version` with
 * `schema` (Dexie syntax) and `stores`, written with IndexedDB alone before the app's own
 * scripts run, so the app opens and upgrades it as it would after an update. Without a
 * database the app finds none and starts fresh. Only this visit starts over.
 */
export async function startOver(page: Page, path: string, database?: OldDatabase) {
	// Leave the app first, so it holds no connection that would delay the swap.
	await page.goto("about:blank")
	const script = await page.addInitScript(writeOldDatabase, {
		name: "finpoint",
		database: database ?? null,
	})
	await page.goto(path)
	await script.dispose()
}

// Runs in the browser before the page's scripts. IndexedDB serves open and delete requests for
// one database in the order they were made, so the app's own open waits for these.
function writeOldDatabase({ name, database }: { name: string; database: OldDatabase | null }) {
	if (location.protocol !== "http:" && location.protocol !== "https:") return
	indexedDB.deleteDatabase(name)
	if (!database) return
	const keyPath = (spec: string) =>
		spec.startsWith("[") ? spec.slice(1, -1).split("+") : spec.replace(/^(\+\+|&|\*)/, "")
	// Dexie stores version N as IndexedDB version N × 10.
	const open = indexedDB.open(name, database.version * 10)
	open.onupgradeneeded = () => {
		const opened = open.result
		const transaction = open.transaction
		if (!transaction) throw new Error("An upgrade always has its transaction")
		for (const [store, spec] of Object.entries(database.schema)) {
			const [primary = "", ...indexes] = spec.split(",").map(part => part.trim())
			const created = opened.createObjectStore(store, { keyPath: keyPath(primary) })
			for (const index of indexes)
				created.createIndex(index.replace(/^(&|\*)/, ""), keyPath(index), {
					unique: index.startsWith("&"),
				})
		}
		for (const [store, rows] of Object.entries(database.stores))
			for (const row of rows) transaction.objectStore(store).add(row)
	}
	open.onsuccess = () => open.result.close()
}

/** The backup file another device left in Drive: `tables` over empty ones, default settings. */
export function driveBackup(tables: Record<string, Row[]>) {
	const empty = Object.fromEntries(
		[
			"statement_rules",
			"accounts",
			"statements",
			"duplicate_dismissals",
			"categories",
			"locations",
			"records",
			"allocations",
			"budgets",
			"budget_records",
			"monthly_budgets",
			"monthly_budget_defaults",
			"monthly_budget_amounts",
			"analytics_months",
		].map(table => [table, [] as Row[]]),
	)
	return JSON.stringify({
		app: "finpoint",
		version: 10,
		exported_at: "2026-10-14T09:00:00.000Z",
		settings: { default_filter_start_date: null, default_filter_end_date_today: false },
		tables: { ...empty, ...tables },
	})
}
