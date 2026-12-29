// Records the preview and snapshot answers from main; --rev reads transitive sources from git.
import { setSystemTime } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, normalize } from "node:path"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database } from "@/data/db"
import type { hashSnapshot } from "@/data/snapshot-hash"
import type { RuleCondition } from "@/types"
import type { Fixture } from "../fixtures"
import { assertLocalCompiler, js, ROOT, read } from "./baseline"
import { workspaces } from "./statements-baseline"

const FILE = "tests/logic/secondary.base.json"

export type Conditions = { mode: "all" | "any"; items: RuleCondition[] }
export type PreviewRow = {
	id: string
	datetime: string
	description: string
	amount: number
	account: { name: string }
}
type Preview = (rule: { conditions: Conditions }) => Promise<PreviewRow[]>

/** Asks the rule preview at any revision: it read the Statements itself until they were passed in. */
export const previewer =
	(rules: Record<string, unknown>): Preview =>
	async rule => {
		const { previewStatements, previewStatementRule } = rules as {
			previewStatements?: () => Promise<unknown>
			previewStatementRule: (...args: unknown[]) => PreviewRow[] | Promise<PreviewRow[]>
		}
		return previewStatementRule(rule, await previewStatements?.())
	}

/** What the rule editor shows of a Statement. */
export const shown = ({ id, datetime, description, amount, account }: PreviewRow) => ({
	id,
	datetime,
	description,
	amount,
	account: account.name,
})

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

export async function recordWorkspace(
	data: Fixture,
	db: typeof database,
	preview: Preview,
	hash: typeof hashSnapshot,
) {
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkPut(data.stores[table.name] ?? [])
		}
	})
	const answers = []
	for (const conditions of [
		{ mode: "all", items: [] },
		{ mode: "all", items: [{ operator: "contains", value: " COFFEE " }] },
		{
			mode: "any",
			items: [
				{ operator: "regex", value: "coffee|Dense" },
				{ operator: "equals", value: "Marigold bookshop" },
			],
		},
		{
			mode: "all",
			items: [
				{ operator: "contains", value: "Dense" },
				{ operator: "regex", value: "1" },
			],
		},
		{ mode: "all", items: [{ operator: "regex", value: "[" }] },
		{ mode: "all", items: [{ operator: "contains", value: "4111-2222" }] },
		{ mode: "all", items: [{ operator: "contains", value: "XXXX-XXXX" }] },
	] as Conditions[]) {
		const rows = (await preview({ conditions })).map(shown)
		answers.push(
			rows.length > 20
				? {
						sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
					}
				: rows,
		)
	}
	return {
		previews: answers,
		hash: await hash({
			tables: data.stores,
			settings: {
				default_filter_start_date: null,
				default_filter_end_date_today: false,
			},
		}),
	}
}

export async function generate(rev?: string) {
	setSystemTime(new Date("2026-10-15T04:00:00Z"))
	Dexie.dependencies.indexedDB = new IDBFactory()
	Dexie.dependencies.IDBKeyRange = IDBKeyRange
	const load = modules(rev)
	const db = load("src/data/db.ts").db as typeof database
	const preview = previewer(load("src/logic/statement-rules.ts"))
	const hash = load("src/data/snapshot-hash.ts").hashSnapshot as typeof hashSnapshot
	const output: Record<string, unknown> = {}
	try {
		await db.open()
		for (const [name, data] of Object.entries(workspaces()))
			output[name] = await recordWorkspace(data, db, preview, hash)
		return output
	} finally {
		await db.delete()
		setSystemTime()
	}
}

if (import.meta.main) {
	const args = process.argv.slice(2)
	const rev = args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined
	const text = JSON.stringify(await generate(rev), null, "\t") + "\n"
	if (args.includes("--check")) {
		if (!existsSync(join(ROOT, FILE)) || readFileSync(join(ROOT, FILE), "utf8") !== text)
			throw new Error("Secondary baseline differs")
	} else writeFileSync(join(ROOT, FILE), text)
	console.log("8 workspaces, 56 preview cases and 8 snapshot hashes")
}
