// Records the actual reads at d5fd647a, including their transitive source dependencies.
// Run with --rev <sha> to read from git; --check compares bytes without rewriting the recording.
// Small cases retain full values; larger cases hash the complete ordered JSON, including Set order.
import { setSystemTime } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database, StatementRow } from "@/data/db"
import type * as duplicates from "@/logic/duplicates"
import type * as replacements from "@/logic/replacements"
import type * as statements from "@/logic/statements"
import { denseWorkspace } from "../../scripts/bench-seed"
import { type Fixture, fixture } from "../fixtures"
import { assertLocalCompiler, js, ROOT, read } from "./baseline"

export const BASE_FILE = "tests/logic/statements.base.json"
export const REV = "d5fd647a2b84ab0cf3f98da435ce46c7fe766d6b"
export type Reads = Pick<typeof statements, "listStatements"> &
	Pick<typeof duplicates, "duplicateGroups" | "duplicateStatementIds"> &
	Pick<
		typeof replacements,
		"suggestedReplacementCounts" | "replacementCandidates" | "replacementReview"
	>
type Call = { method: keyof Reads; args: unknown[] }
export type Recording = Call & { name: string; result: unknown }
export type Baseline = {
	revision: string
	outputs: unknown[]
	workspaces: Record<string, (Call & { name: string; output: number })[]>
}

const row = (id: string, overrides: Partial<StatementRow> = {}): StatementRow => ({
	id,
	account_id: "card",
	datetime: "2026-10-03 12:00",
	index: 0,
	description: "Orchid coffee merchant",
	amount: -20,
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
	data.stores.accounts = [
		{ id: "card", name: "Card café", bank: "Bank", opening_balance: 123.45, closed_at: null },
		{ id: "other", name: "Other", bank: "", opening_balance: 0, closed_at: null },
	]
	data.stores.statements = [
		row("z-new-a", { datetime: "2026-10-05 00:00" }),
		row("z-new-b", { datetime: "2026-10-05 23:59" }),
		row("a-old-a"),
		row("a-old-b"),
		row("a-old-c"),
		row("chain-a", { description: "Sunflower bakery" }),
		row("chain-b", { description: "Sunflower bakery" }),
		row("chain-c", { description: "Sunflower bakery" }),
		row("b-other-text-a", { description: "Marigold bookshop" }),
		row("b-other-text-b", { description: "Marigold bookshop" }),
		row("reference-a", { description: "Orchid coffee REF123" }),
		row("reference-b", { description: "Orchid coffee REF456" }),
		row("generic-a", { description: "FAST PAYMENT OTHR" }),
		row("generic-b", { description: "FAST PAYMENT OTHR" }),
		row("unicode-a", { description: "東京 café 茶" }),
		row("unicode-b", { description: "東京 café 茶" }),
		row("fraction-a", { amount: -20.001 }),
		row("fraction-b", { amount: -20.009 }),
		row("tie-b", { datetime: "2026-10-04 12:00", index: 2 }),
		row("tie-a", { datetime: "2026-10-04 12:00", index: 2 }),
		row("tie-index", { datetime: "2026-10-04 12:00", index: 3 }),
		row("mask", { description: " POS 4111-2222-3333-4444 and 5555-6666-7777-8888 COFFEE  " }),
		row("missing-account", { account_id: "absent", amount: 10 }),
		row("other-account", { account_id: "other" }),
		row("opposite", { amount: 20 }),
		row("zero", { amount: 0 }),
		row("small", { amount: -2 }),
		row("similar", { amount: -25 }),
		row("history", {
			amount: -50,
			description: "Marigold bookshop",
			datetime: "2026-09-01 12:00",
		}),
		row("history-candidate", { amount: -30, description: "Marigold bookshop" }),
		row("pending", { is_pending: 1 }),
		row("pending-free", { is_pending: 1, description: "No historical examples", amount: -20 }),
		row("pending-positive", { is_pending: 1, amount: 20 }),
		row("pending-zero", { is_pending: 1, amount: 0 }),
		row("positive-large", { amount: 25 }),
	]
	data.stores.duplicate_dismissals = [{ statement_id: "chain-a", other_statement_id: "chain-c" }]
	data.stores.records = [
		"pending-record",
		"history-record",
		"second-record",
		"positive-record",
	].map(id => ({
		id,
		title: id === "second-record" ? "Other title" : "Books",
		people: [],
		location_id: null,
		to_location_id: null,
		description: null,
		datetime: "2026-10-03 12:00",
		amount: id === "positive-record" ? 10 : -5,
		category_id: "absent",
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "unbudgeted" },
		revision: 1,
	}))
	data.stores.allocations = [
		{ statement_id: "pending", record_id: "pending-record", amount: -5 },
		{ statement_id: "pending", record_id: "second-record", amount: -2 },
		{ statement_id: "history", record_id: "history-record", amount: -5 },
		{ statement_id: "a-old-a", record_id: "second-record", amount: -20 },
		{ statement_id: "a-old-b", record_id: "second-record", amount: -5 },
		{ statement_id: "pending-positive", record_id: "positive-record", amount: 10 },
	]
	return data
}

export function workspaces(): Record<string, Fixture> {
	const dismissed = adversarial()
	store(dismissed, "duplicate_dismissals").push(
		{ statement_id: "a-old-a", other_statement_id: "a-old-b" },
		{ statement_id: "a-old-a", other_statement_id: "a-old-c" },
		{ statement_id: "z-new-a", other_statement_id: "z-new-b" },
	)
	const corpus = adversarial()
	store(corpus, "statements").push(
		...Array.from({ length: 12 }, (_, i) =>
			row(`corpus-${i}`, {
				account_id: "other",
				description: `Orchid coffee merchant unrelated ${i}`,
				amount: -100 - i,
			}),
		),
	)
	const dense = (copies: number) => {
		const data = denseWorkspace(copies)
		const extra = adversarial()
		for (const name of [
			"accounts",
			"statements",
			"records",
			"allocations",
			"duplicate_dismissals",
		])
			store(data, name).push(...store(extra, name))
		return data
	}
	const generated = adversarial()
	let state = 731
	store(generated, "statements").push(
		...Array.from({ length: 24 }, (_, i) => {
			state = (Math.imul(state, 1664525) + 1013904223) >>> 0
			return row(`generated-${String(i).padStart(2, "0")}`, {
				account_id: state % 3 ? "card" : "other",
				amount: -(10 + (state % 3)),
				description: ["Orchid coffee", "Marigold bookshop", "Sunflower bakery"][state % 3],
				datetime: `2026-10-0${1 + (state % 4)} 12:00`,
				index: state % 2,
			})
		}),
	)
	return {
		empty: fixture("empty"),
		minimal: fixture("empty", { statements: [row("only")] }),
		adversarial: adversarial(),
		dismissed,
		corpus,
		generated,
		"dense-1": dense(1),
		"dense-3": dense(3),
	}
}

function calls(data: Fixture): Record<string, Call> {
	const call = (method: keyof Reads, ...args: unknown[]): Call => ({ method, args })
	const pending = "pending"
	const account = "card"
	const cases: Record<string, Call> = {}
	const filters: Record<string, statements.StatementFilters> = {
		all: {},
		"null-query": { query: null },
		"empty-query": { query: "" },
		"space-query": { query: "  " },
		query: { query: "  COFFEE " },
		"absent-query": { query: "no such merchant" },
		"masked-query": { query: "XXXX-XXXX-XXXX-4444" },
		"hidden-query": { query: "4111-2222" },
		"second-card-query": { query: "XXXX-XXXX-XXXX-8888" },
		account: { account_id: account },
		"missing-account": { account_id: "absent" },
		"empty-account": { account_id: "" },
		"null-account": { account_id: null },
		min: { min_amount: -20 },
		max: { max_amount: -20 },
		amount: { min_amount: -20, max_amount: -20 },
		"reversed-amount": { min_amount: 20, max_amount: -20 },
		"zero-amount": { min_amount: 0, max_amount: 0 },
		start: { start_date: "2026-10-03" },
		end: { end_date: "2026-10-03" },
		day: { start_date: "2026-10-03", end_date: "2026-10-03" },
		"reversed-dates": { start_date: "2026-10-05", end_date: "2026-10-01" },
		pending: { is_pending: true },
		confirmed: { is_pending: false },
		unallocated: { is_unallocated: true },
		allocated: { is_unallocated: false },
		combined: {
			account_id: account,
			is_pending: false,
			is_unallocated: true,
			min_amount: -25,
			max_amount: -20,
			query: "coffee",
		},
		ids: { ids: ["tie-b", "missing", "tie-a", "tie-b", "a-old-b"] },
		"empty-ids": { ids: [] },
		"missing-ids": { ids: ["missing"] },
		"ids-filtered": { ids: ["a-old-b", "a-old-b", "opposite"], max_amount: 0 },
		exclude: { exclude_ids: ["a-old-a", "pending", "missing"] },
		"empty-exclude": { exclude_ids: [] },
	}
	for (const [key, filter] of Object.entries(filters))
		cases[`list/${key}`] = call("listStatements", filter)
	cases["list/no-arguments"] = call("listStatements")
	cases["list/dense-account"] = call("listStatements", { account_id: "t1-d-acc-13" })
	cases["duplicates/default"] = call("duplicateGroups")
	cases["duplicates/ignore-descriptions"] = call("duplicateGroups", true)
	cases["duplicates/ordered-ids"] = call("duplicateStatementIds")
	cases["counts/all-pending"] = call(
		"suggestedReplacementCounts",
		store(data, "statements")
			.filter(s => s.is_pending === 1)
			.map(s => s.id),
	)
	cases["counts/empty"] = call("suggestedReplacementCounts", [])
	cases["counts/mixed"] = call("suggestedReplacementCounts", [
		pending,
		"missing",
		"a-old-c",
		pending,
		"pending-positive",
		"pending-free",
		"pending-zero",
	])
	for (const scope of ["suggested", "all"] as const)
		for (const page of [-1, 1, 2, 3, 999])
			cases[`candidates/${scope}/${page}`] = call("replacementCandidates", pending, {
				scope,
				page,
				per_page: 2,
			})
	cases["candidates/default"] = call("replacementCandidates", pending)
	for (const per_page of [0, 1000])
		cases[`candidates/size-${per_page}`] = call("replacementCandidates", pending, {
			scope: "all",
			per_page,
		})
	for (const query of [
		"",
		"  ",
		" BOOKSHOP ",
		"XXXX-XXXX-XXXX-4444",
		"4111-2222",
		"no such merchant",
	])
		cases[`candidates/query-${query}`] = call("replacementCandidates", pending, {
			scope: "all",
			query,
		})
	for (const id of ["missing", "a-old-c", "pending-positive", "pending-free", "pending-zero"])
		cases[`candidates/${id}`] = call("replacementCandidates", id)
	for (const id of [
		"tie-a",
		"similar",
		"small",
		"opposite",
		"a-old-a",
		"pending-free",
		"other-account",
		"missing",
		"mask",
	])
		cases[`review/${id}`] = call("replacementReview", pending, id)
	cases["review/missing-pending"] = call("replacementReview", "missing", "tie-a")
	cases["review/confirmed-pending"] = call("replacementReview", "tie-a", "tie-b")
	cases["review/positive"] = call("replacementReview", "pending-positive", "positive-large")
	return cases
}

/** Full JSON preserves array and Set iteration order; undefined object fields follow JSON semantics. */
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
	for (const [key, { method, args }] of Object.entries(calls(data))) {
		let result: unknown
		try {
			const fn = reads[method] as (...args: unknown[]) => Promise<unknown>
			const value = await fn(...args)
			result = plain(value instanceof Set ? [...value] : value)
		} catch (error) {
			if (
				!(error instanceof Error) ||
				!["Statement not found.", "Choose a Pending Statement to replace."].includes(
					error.message,
				)
			)
				throw error
			result = {
				error: error.message,
				name: error.name,
				...("errors" in error ? { fields: error.errors } : {}),
			}
		}
		if (
			name.startsWith("dense") ||
			(["corpus", "generated"].includes(name) && key !== "candidates/default")
		)
			result = { sha256: createHash("sha256").update(JSON.stringify(result)).digest("hex") }
		output.push({ name: key, method, args, result })
	}
	return output
}

/** CommonJS cache is populated before evaluation to retain the original circular imports. */
export function modules(rev?: string) {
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
		...load("src/logic/statements.ts"),
		...load("src/logic/duplicates.ts"),
		...load("src/logic/replacements.ts"),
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
