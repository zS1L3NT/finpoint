// Records the actual Budget and date-filtered Record reads at dfc4e416, including their
// transitive source dependencies. Run with --rev <sha> to read from git; --check compares bytes
// without rewriting the recording. Small cases retain full values; larger cases hash full JSON.
import { setSystemTime } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database, RecordRow, StatementRow } from "@/data/db"
import type * as budgets from "@/logic/budgets"
import type * as monthly from "@/logic/monthly"
import type * as records from "@/logic/records"
import { denseWorkspace } from "../../scripts/bench-seed"
import { type Fixture, fixture } from "../fixtures"
import { assertLocalCompiler, js, ROOT, read } from "./baseline"

export const BASE_FILE = "tests/logic/budgets.base.json"
export const REV = "dfc4e416b063d0be6c7b8478976b998681b7bca3"
export type Reads = Pick<typeof budgets, "listBudgets" | "getBudget"> &
	Pick<typeof records, "listRecords" | "getRecord"> &
	Pick<typeof monthly, "getMonthlyRecords">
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
	data.stores.locations = [
		{ id: "loc-sg", name: "Singapore", type: "country", parent_id: null },
		{ id: "loc-city", name: "Singapore", type: "city", parent_id: "loc-sg" },
		{ id: "loc-area", name: "Bugis", type: "area", parent_id: "loc-city" },
		{ id: "loc-place", name: "Cafe", type: "place", parent_id: "loc-area" },
	]
	data.stores.monthly_budgets = [
		{ id: "mb-daily", name: "Daily", color: "#ff5500", display_order: 0, archived: false },
	]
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
			name: "Auto",
			icon: "circle",
			color: "#3366ff",
			parent_category_id: null,
			analytics_treatment: "automatic",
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
	data.stores.records = [
		// Unattached records that raise Zoe's workspace frequency above Alice's (D-079)
		recordRow("r-sep-zoe-1", { datetime: "2026-09-10 09:00", people: ["Zoe"], amount: -10 }),
		recordRow("r-sep-zoe-2", { datetime: "2026-09-20 09:00", people: ["Zoe"], amount: -10 }),
		recordRow("r-sep-end", { datetime: "2026-09-30 23:59", amount: -100 }),
		// October records attached to budgets
		recordRow("r-oct-start", {
			datetime: "2026-10-01 00:00",
			amount: -12.35,
			people: ["Alice", "Zoe"],
			location_id: "loc-place",
		}),
		recordRow("r-oct-tie-b", {
			title: "Beta",
			datetime: "2026-10-05 12:00",
			amount: -0.1,
			category_id: "cat-coffee",
		}),
		recordRow("r-oct-tie-a", {
			title: "Alpha",
			datetime: "2026-10-05 12:00",
			amount: -0.2,
			description: "Cent check",
		}),
		recordRow("r-oct-refund", {
			datetime: "2026-10-08 12:00",
			amount: 50,
			category_id: "cat-food",
		}),
		recordRow("r-oct-income", {
			datetime: "2026-10-10 12:00",
			amount: 200,
			category_id: "cat-auto",
		}),
		recordRow("r-oct-neutral", {
			datetime: "2026-10-12 12:00",
			amount: -400,
			category_id: "cat-neutral",
		}),
		recordRow("r-oct-missing-cat", {
			datetime: "2026-10-14 12:00",
			amount: -15,
			category_id: "cat-gone",
		}),
		recordRow("r-oct-sched", {
			datetime: "2026-10-25 12:00",
			amount: -30,
			monthly_budget_choice: { kind: "unbudgeted" },
		}),
		recordRow("r-oct-end", { datetime: "2026-10-31 23:59", amount: -20 }),
		recordRow("r-nov-start", { datetime: "2026-11-01 00:00", amount: -40 }),
	]
	data.stores.statements = [
		statementRow("s-pending", {
			datetime: "2026-10-01 00:00",
			amount: -12.35,
			is_pending: 1,
		}),
		statementRow("s-confirmed", { datetime: "2026-10-05 12:00", amount: -0.1 }),
		statementRow("s-partial", { datetime: "2026-10-05 12:00", amount: -1 }),
	]
	data.stores.allocations = [
		{ statement_id: "s-pending", record_id: "r-oct-start", amount: -12.35 },
		{ statement_id: "s-confirmed", record_id: "r-oct-tie-b", amount: -0.1 },
		{ statement_id: "s-partial", record_id: "r-oct-tie-a", amount: -0.1 },
	]
	data.stores.budgets = [
		{
			id: "b-oct",
			name: "October Plan",
			amount: 500,
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			automatic: false,
		},
		{
			id: "b-refund",
			name: "Refund Heavy",
			amount: 100,
			start_date: "2026-10-10",
			end_date: "2026-10-20",
			automatic: false,
		},
		{
			id: "b-empty",
			name: "Empty Plan",
			amount: 0,
			start_date: "2026-11-01",
			end_date: "2026-11-30",
			automatic: true,
		},
		{
			id: "b-sep",
			name: "September Plan",
			amount: 250,
			start_date: "2026-09-01",
			end_date: "2026-09-30",
			automatic: true,
		},
	]
	data.stores.budget_records = [
		// Includes out-of-window records (D-038), missing category, and a dangling record id
		{ budget_id: "b-oct", record_id: "r-sep-end" },
		{ budget_id: "b-oct", record_id: "r-oct-start" },
		{ budget_id: "b-oct", record_id: "r-oct-tie-b" },
		{ budget_id: "b-oct", record_id: "r-oct-tie-a" },
		{ budget_id: "b-oct", record_id: "r-oct-income" },
		{ budget_id: "b-oct", record_id: "r-oct-neutral" },
		{ budget_id: "b-oct", record_id: "r-oct-missing-cat" },
		{ budget_id: "b-oct", record_id: "r-nov-start" },
		{ budget_id: "b-oct", record_id: "r-dangling" },
		{ budget_id: "b-refund", record_id: "r-oct-tie-b" },
		{ budget_id: "b-refund", record_id: "r-oct-refund" },
		{ budget_id: "b-sep", record_id: "r-sep-end" },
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
	const call = (method: keyof Reads, ...args: unknown[]): Call => ({ method, args })
	const cases: Record<string, Call> = {
		"budgets/no-args": call("listBudgets"),
		"budgets/all": call("listBudgets", {}),
		"budgets/empty-query": call("listBudgets", { query: "" }),
		"budgets/space-query": call("listBudgets", { query: "  " }),
		"budgets/name-query": call("listBudgets", { query: "OCTOBER" }),
		"budgets/amount-query": call("listBudgets", { query: "500" }),
		"budgets/absent-query": call("listBudgets", { query: "no-such-budget" }),
		"budget/missing": call("getBudget", "missing"),
		"records/no-args": call("listRecords"),
		"records/start-only": call("listRecords", { start_date: "2026-10-01" }),
		"records/end-only": call("listRecords", { end_date: "2026-10-15" }),
		"records/oct-range": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
		}),
		"records/oct-half": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-15",
		}),
		"records/single-day": call("listRecords", {
			start_date: "2026-10-05",
			end_date: "2026-10-05",
		}),
		"records/reversed-dates": call("listRecords", {
			start_date: "2026-10-20",
			end_date: "2026-10-01",
		}),
		"records/empty-range": call("listRecords", {
			start_date: "2025-01-01",
			end_date: "2025-01-31",
		}),
		"records/range-allocated": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			is_allocated: true,
		}),
		"records/range-incomplete": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			is_allocated: false,
		}),
		"records/range-unbudgeted": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			show_unbudgeted: true,
		}),
		"records/range-spending": call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			effective_spending: true,
		}),
		"monthly/oct": call("getMonthlyRecords", "October", 2026, {}),
		"monthly/oct-slice": call("getMonthlyRecords", "October", 2026, {
			start_date: "2026-10-01",
			end_date: "2026-10-15",
		}),
		"monthly/sep": call("getMonthlyRecords", "September", 2026, {}),
		"monthly/nov": call("getMonthlyRecords", "November", 2026, {}),
	}
	const budgetIds = store(data, "budgets")
		.slice(0, 5)
		.map(b => String(b.id))
	for (const id of budgetIds) cases[`budget/${id}`] = call("getBudget", id)
	if (budgetIds[0]) {
		cases["records/range-exclude-budget"] = call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			exclude_budget_id: budgetIds[0],
		})
	}
	if (name === "adversarial") {
		cases["record/r-oct-start"] = call("getRecord", "r-oct-start")
		cases["record/r-oct-missing-cat"] = call("getRecord", "r-oct-missing-cat")
		cases["record/missing"] = call("getRecord", "missing")
		cases["records/range-category"] = call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			category_ids: ["cat-food"],
		})
		cases["records/range-query"] = call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			query: "zoe",
		})
		cases["records/range-location"] = call("listRecords", {
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			location: "loc-area",
		})
	}
	if (name.startsWith("dense")) {
		cases["records/query-dense-1"] = call("listRecords", { query: "Dense 1" })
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
			if (
				!(error instanceof Error) ||
				!["Budget not found.", "Record not found."].includes(error.message)
			)
				throw error
			result = { error: error.message, name: error.name }
		}
		const keepFull =
			name === "empty" ||
			(name === "adversarial" &&
				(key.startsWith("budgets/") ||
					key.startsWith("budget/") ||
					key.startsWith("record/"))) ||
			(name === "populated" && key.startsWith("budgets/"))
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
	const reads = {
		...load("src/logic/budgets.ts"),
		...load("src/logic/records.ts"),
		...load("src/logic/monthly.ts"),
	} as Reads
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
