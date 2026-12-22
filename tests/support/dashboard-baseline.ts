// Records the actual Dashboard reads at dfc4e416, including their transitive source dependencies.
// Run with --rev <sha> to read from git; --check compares bytes without rewriting the recording.
// Small cases retain full values; dense cases hash the complete ordered JSON.
import { setSystemTime } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database, RecordRow, StatementRow } from "@/data/db"
import type * as dashboard from "@/logic/dashboard"
import { denseWorkspace } from "../../scripts/bench-seed"
import { type Fixture, fixture } from "../fixtures"
import { assertLocalCompiler, js, ROOT, read } from "./baseline"

export const BASE_FILE = "tests/logic/dashboard.base.json"
export const REV = "dfc4e416b063d0be6c7b8478976b998681b7bca3"
export type Reads = Pick<typeof dashboard, "getDashboardView">
type Call = { method: keyof Reads; args: unknown[] }
export type Recording = Call & { name: string; result: unknown }
export type Baseline = {
	revision: string
	outputs: unknown[]
	workspaces: Record<string, (Call & { name: string; output: number })[]>
}

const recordRow = (id: string, overrides: Partial<RecordRow> = {}): RecordRow => ({
	id,
	title: id,
	people: [],
	location_id: null,
	to_location_id: null,
	description: null,
	datetime: "2026-10-05 12:00",
	amount: -25,
	category_id: "cat-food",
	treatment_choice: { kind: "category" },
	monthly_budget_choice: { kind: "category" },
	revision: 1,
	...overrides,
})

const statementRow = (id: string, overrides: Partial<StatementRow> = {}): StatementRow => ({
	id,
	account_id: "acc-1",
	datetime: "2026-10-05 12:00",
	index: 0,
	description: id,
	amount: -25,
	is_pending: 0,
	...overrides,
})

function store(data: Fixture, name: string) {
	const rows = data.stores[name]
	if (!rows) throw new Error(`The workspace has no ${name} store.`)
	return rows
}

function adversarial(): Fixture {
	const data = fixture("empty")
	data.stores.accounts = [{ id: "acc-1", name: "Card", bank: "DBS", balance: 0 }]
	data.stores.categories = [
		{
			id: "cat-food",
			name: "Food",
			icon: "utensils",
			color: "#ff5500",
			parent_category_id: null,
			analytics_treatment: "spending",
			default_monthly_budget_id: "mb-daily",
		},
		{
			id: "cat-coffee",
			name: "Coffee",
			icon: "coffee",
			color: "#aa4400",
			parent_category_id: "cat-food",
			analytics_treatment: "spending",
			default_monthly_budget_id: "mb-daily",
		},
		{
			id: "cat-auto",
			name: "General",
			icon: "circle",
			color: "#3366ff",
			parent_category_id: null,
			analytics_treatment: "automatic",
			default_monthly_budget_id: null,
		},
		{
			id: "cat-income",
			name: "Salary",
			icon: "wallet",
			color: "#00aa55",
			parent_category_id: null,
			analytics_treatment: "income",
			default_monthly_budget_id: null,
		},
		{
			id: "cat-invest",
			name: "Invest",
			icon: "trending-up",
			color: "#7744cc",
			parent_category_id: null,
			analytics_treatment: "saving_investment",
			default_monthly_budget_id: null,
		},
		{
			id: "cat-neutral",
			name: "Transfer",
			icon: "repeat",
			color: "#888888",
			parent_category_id: null,
			analytics_treatment: "neutral",
			default_monthly_budget_id: null,
		},
	]
	data.stores.monthly_budgets = [
		{ id: "mb-daily", name: "Daily", color: "#ff5500", display_order: 0, archived: false },
		{ id: "mb-zero", name: "Zero", color: "#22aa88", display_order: 1, archived: false },
		{ id: "mb-sched", name: "Scheduled", color: "#3377ee", display_order: 2, archived: false },
		{ id: "mb-empty", name: "Hidden", color: "#999999", display_order: 3, archived: false },
		{ id: "mb-arch", name: "Archived", color: "#cc33aa", display_order: 4, archived: true },
	]
	data.stores.monthly_budget_defaults = [
		{ monthly_budget_id: "mb-daily", effective_month: "2026-01-01", amount: 300 },
		{ monthly_budget_id: "mb-daily", effective_month: "2026-09-01", amount: 400 },
		{ monthly_budget_id: "mb-zero", effective_month: "2026-01-01", amount: 0 },
	]
	data.stores.monthly_budget_amounts = [
		{ monthly_budget_id: "mb-daily", month: "2026-10-01", amount: 500 },
		{ monthly_budget_id: "mb-empty", month: "2026-10-01", amount: null },
	]
	data.stores.analytics_months = [
		{
			month: "2026-09-01",
			coverage: "complete",
			covered_through: "2026-09-30",
			excluded_from_comparisons: false,
		},
		{
			month: "2026-07-01",
			coverage: "incomplete",
			covered_through: null,
			excluded_from_comparisons: false,
		},
		{
			month: "2026-06-01",
			coverage: "complete",
			covered_through: null,
			excluded_from_comparisons: true,
		},
	]
	data.stores.records = [
		// Outside the 5-month October window, and covering Jan/Feb/Mar edge month lengths
		recordRow("r-jan-31", { datetime: "2026-01-31 23:59", amount: -100 }),
		recordRow("r-feb-28", { datetime: "2026-02-28 23:59", amount: -50 }),
		recordRow("r-mar-31", { datetime: "2026-03-31 12:00", amount: -75 }),
		recordRow("r-apr", { datetime: "2026-04-15 12:00", amount: -200 }),
		// May-Sep history
		recordRow("r-jun", { datetime: "2026-06-10 10:00", amount: -80 }),
		recordRow("r-jul", { datetime: "2026-07-05 10:00", amount: -40 }),
		recordRow("r-aug-1", { datetime: "2026-08-03 09:00", amount: -60.1 }),
		recordRow("r-aug-2", {
			datetime: "2026-08-20 09:00",
			amount: 1000,
			category_id: "cat-income",
		}),
		recordRow("r-sep-income", {
			datetime: "2026-09-01 08:00",
			amount: 1200,
			category_id: "cat-income",
		}),
		recordRow("r-sep-food", { datetime: "2026-09-05 12:00", amount: -90.2 }),
		recordRow("r-sep-coffee", {
			datetime: "2026-09-10 12:00",
			amount: -15.35,
			category_id: "cat-coffee",
			monthly_budget_choice: { kind: "unbudgeted" },
		}),
		recordRow("r-sep-arch", {
			datetime: "2026-09-14 12:00",
			amount: -33.33,
			monthly_budget_choice: { kind: "explicit", id: "mb-arch" },
		}),
		recordRow("r-sep-late", { datetime: "2026-09-30 23:59", amount: -45 }),
		// October boundary and current-month actuals (through 2026-10-15)
		recordRow("r-oct-start", { datetime: "2026-10-01 00:00", amount: -9.46 }),
		recordRow("r-oct-cents", { datetime: "2026-10-02 12:00", amount: -90.54 }),
		recordRow("r-oct-coffee", {
			datetime: "2026-10-03 12:00",
			amount: -12.3,
			category_id: "cat-coffee",
			monthly_budget_choice: { kind: "unbudgeted" },
		}),
		recordRow("r-oct-refund", { datetime: "2026-10-04 12:00", amount: 20 }),
		recordRow("r-oct-income", {
			datetime: "2026-10-05 09:00",
			amount: 1500,
			category_id: "cat-income",
		}),
		recordRow("r-oct-auto-neg", {
			datetime: "2026-10-06 12:00",
			amount: -18.7,
			category_id: "cat-auto",
		}),
		recordRow("r-oct-auto-pos", {
			datetime: "2026-10-06 13:00",
			amount: 25,
			category_id: "cat-auto",
		}),
		recordRow("r-oct-invest-in", {
			datetime: "2026-10-07 12:00",
			amount: -200,
			category_id: "cat-invest",
		}),
		recordRow("r-oct-invest-out", {
			datetime: "2026-10-08 12:00",
			amount: 50,
			category_id: "cat-invest",
		}),
		recordRow("r-oct-neutral", {
			datetime: "2026-10-09 12:00",
			amount: -500,
			category_id: "cat-neutral",
		}),
		recordRow("r-oct-arch", {
			datetime: "2026-10-10 12:00",
			amount: -22.22,
			monthly_budget_choice: { kind: "explicit", id: "mb-arch" },
		}),
		recordRow("r-oct-missing-cat", {
			datetime: "2026-10-11 12:00",
			amount: -10,
			category_id: "cat-deleted",
		}),
		recordRow("r-oct-cutoff", { datetime: "2026-10-15 23:59", amount: -30 }),
		// Scheduled future records in October (after 2026-10-15)
		recordRow("r-oct-sched-daily", { datetime: "2026-10-16 00:00", amount: -40 }),
		recordRow("r-oct-sched-only", {
			datetime: "2026-10-20 12:00",
			amount: -65,
			monthly_budget_choice: { kind: "explicit", id: "mb-sched" },
		}),
		recordRow("r-oct-sched-unbudgeted", {
			datetime: "2026-10-31 23:59",
			amount: -15,
			monthly_budget_choice: { kind: "unbudgeted" },
		}),
		// Next month
		recordRow("r-nov-start", { datetime: "2026-11-01 00:00", amount: -55 }),
	]
	data.stores.statements = [
		statementRow("s-sep", { datetime: "2026-09-30 23:59", amount: -45 }),
		statementRow("s-oct-pending", {
			datetime: "2026-10-01 00:00",
			amount: -9.46,
			is_pending: 1,
		}),
		statementRow("s-oct-exact", { datetime: "2026-10-02 12:00", amount: -90.54 }),
		statementRow("s-oct-partial", { datetime: "2026-10-03 12:00", amount: -20 }),
		statementRow("s-oct-unalloc", { datetime: "2026-10-31 23:59", amount: -10 }),
		statementRow("s-nov", { datetime: "2026-11-01 00:00", amount: -55 }),
	]
	data.stores.allocations = [
		{ statement_id: "s-oct-pending", record_id: "r-oct-start", amount: -9.46 },
		{ statement_id: "s-oct-exact", record_id: "r-oct-cents", amount: -90.54 },
		{ statement_id: "s-oct-partial", record_id: "r-oct-coffee", amount: -12.3 },
	]
	return data
}

export function workspaces(): Record<string, Fixture> {
	return {
		empty: fixture("empty"),
		populated: fixture("populated"),
		adversarial: adversarial(),
		"dense-1": denseWorkspace(1),
		"dense-3": denseWorkspace(3),
	}
}

function calls(name: string, data: Fixture): Record<string, Call> {
	const call = (input: Parameters<Reads["getDashboardView"]>[0]): Call => ({
		method: "getDashboardView",
		args: [input],
	})
	const budgets = store(data, "monthly_budgets").map(b => String(b.id))
	const cases: Record<string, Call> = {
		"oct/all": call({ month: "October", year: 2026, scope: "all" }),
		"oct/default": call({ month: "October", year: 2026 }),
		"oct/unknown-scope": call({ month: "October", year: 2026, scope: "core" }),
		"sep/all": call({ month: "September", year: 2026, scope: "all" }),
		"aug/all": call({ month: "August", year: 2026, scope: "all" }),
		"nov/all": call({ month: "November", year: 2026, scope: "all" }),
		"empty-month/jan-2025": call({ month: "January", year: 2025, scope: "all" }),
		"edge-month/mar-2026": call({ month: "March", year: 2026, scope: "all" }),
		"edge-month/feb-2026": call({ month: "February", year: 2026, scope: "all" }),
	}
	for (const id of budgets) {
		cases[`oct/scope/${id}`] = call({ month: "October", year: 2026, scope: id })
	}
	if (budgets[0]) {
		cases[`sep/scope/${budgets[0]}`] = call({
			month: "September",
			year: 2026,
			scope: budgets[0],
		})
		cases[`nov/scope/${budgets[0]}`] = call({
			month: "November",
			year: 2026,
			scope: budgets[0],
		})
	}
	if (name === "adversarial") {
		cases["sep/scope/mb-arch"] = call({
			month: "September",
			year: 2026,
			scope: "mb-arch",
		})
		cases["oct/invalid"] = call({ month: "Octember", year: 2026 })
	}
	return cases
}

export const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

export async function recordWorkspace(
	name: string,
	data: Fixture,
	db: typeof database,
	reads: Reads,
): Promise<Recording[]> {
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkPut(store(data, table.name))
		}
	})
	const output: Recording[] = []
	for (const [key, { method, args }] of Object.entries(calls(name, data))) {
		let result: unknown
		try {
			const fn = reads[method] as (...args: unknown[]) => Promise<unknown>
			result = plain(await fn(...args))
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "Invalid month.") throw error
			result = { error: error.message, name: error.name }
		}
		const keepFull =
			(name === "empty" && key === "oct/all") ||
			(name === "populated" && key === "oct/all") ||
			(name === "adversarial" && (key === "oct/all" || key === "oct/invalid"))
		if (!keepFull) {
			result = { sha256: createHash("sha256").update(JSON.stringify(result)).digest("hex") }
		}
		output.push({ name: key, method, args, result })
	}
	return output
}

function modules(rev?: string) {
	assertLocalCompiler()
	const cache = new Map<string, { exports: Record<string, unknown> }>()
	const external = createRequire(join(ROOT, "package.json"))
	const load = (path: string): Record<string, unknown> => {
		const cached = cache.get(path)
		if (cached) return cached.exports
		const module = { exports: {} }
		cache.set(path, module)
		const require = (specifier: string): unknown => {
			if (specifier.startsWith("@/")) return load(`src/${specifier.slice(2)}.ts`)
			if (specifier.startsWith("."))
				return load(`${normalize(join(dirname(path), specifier))}.ts`)
			return external(specifier)
		}
		new Function("require", "module", "exports", js(read(path, rev).text))(
			require,
			module,
			module.exports,
		)
		return module.exports
	}
	return load
}

export async function generate(rev?: string): Promise<Baseline> {
	setSystemTime(new Date("2026-10-15T04:00:00Z"))
	Dexie.dependencies.indexedDB = new IDBFactory()
	Dexie.dependencies.IDBKeyRange = IDBKeyRange
	const load = modules(rev)
	const db = load("src/data/db.ts").db as typeof database
	const reads = { ...load("src/logic/dashboard.ts") } as Reads
	try {
		await db.open()
		const output: Baseline = { revision: REV, outputs: [], workspaces: {} }
		const seen = new Map<string, number>()
		for (const [name, data] of Object.entries(workspaces())) {
			output.workspaces[name] = (await recordWorkspace(name, data, db, reads)).map(
				({ result, ...call }) => {
					const key = JSON.stringify(result)
					if (!seen.has(key)) seen.set(key, output.outputs.push(result) - 1)
					return { ...call, output: seen.get(key) as number }
				},
			)
		}
		return output
	} finally {
		await db.delete()
		setSystemTime()
	}
}

export function serialize(base: Baseline): string {
	const lines = (rows: unknown[]) => rows.map(row => `\t\t${JSON.stringify(row)}`).join(",\n")
	const spaces = Object.entries(base.workspaces)
		.map(([name, rows]) => `\t\t${JSON.stringify(name)}: [\n${lines(rows)}\n\t\t]`)
		.join(",\n")
	return `{\n\t"revision": ${JSON.stringify(base.revision)},\n\t"outputs": [\n${lines(base.outputs)}\n\t],\n\t"workspaces": {\n${spaces}\n\t}\n}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2)
	const rev = args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined
	const base = await generate(rev)
	const file = join(ROOT, BASE_FILE)
	if (args.includes("--check")) {
		if (!existsSync(file) || readFileSync(file, "utf8") !== serialize(base)) {
			console.error(`${BASE_FILE} differs from a fresh baseline.`)
			process.exit(1)
		}
	} else writeFileSync(file, serialize(base))
	console.log(
		`${Object.keys(base.workspaces).length} workspaces, ${Object.values(base.workspaces).reduce((n, rows) => n + rows.length, 0)} cases`,
	)
}
