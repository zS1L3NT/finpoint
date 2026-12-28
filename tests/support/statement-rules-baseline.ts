// The baseline for Statement Rules on large, varied workspaces. `bun tests/support/statement-rules-baseline.ts
// --rev <sha>` writes `tests/logic/statement-rules.base.json` from that commit's sources, read from git;
// without `--rev` it records this checkout, and `--check` fails when the committed file differs.
import { setSystemTime } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database } from "@/data/db"
import type { suggestedStatementRules } from "@/logic/rule-suggestions"
import type { listStatementRules, statementRecommendations } from "@/logic/statement-rules"
import type { Row } from "../fixtures"
import { ROOT } from "./baseline"
import { type Conditions, modules, previewer, shown } from "./secondary-baseline"
import { PREVIEWS, rulesWorkspace } from "./statement-rules-workspace"

const FILE = "tests/logic/statement-rules.base.json"
const SHOWN = 50

export const WORKSPACES = {
	small: { seed: 3, merchants: 40, statements: 400, rules: 40 },
	scattered: { seed: 11, merchants: 900, statements: 1500, rules: 0 },
	large: { seed: 7, merchants: 700, statements: 5000, rules: 100 },
}

type Logic = {
	db: typeof database
	rules: Record<string, unknown>
	suggested: typeof suggestedStatementRules
}

const sha256 = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16)

export async function recordWorkspace(
	{ db, rules, suggested }: Logic,
	size: Parameters<typeof rulesWorkspace>[0],
) {
	const { stores } = rulesWorkspace(size)
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkPut(stores[table.name] ?? [])
		}
	})
	const saved = stores.statement_rules ?? []
	const withRules = async (rows: Row[]) => {
		await db.table("statement_rules").clear()
		await db.table("statement_rules").bulkPut(rows)
		return suggested()
	}
	const suggestions = {
		"every rule": await withRules(saved),
		"some rules": await withRules(saved.filter((_, i) => i % 4 === 0)),
		"no rules": await withRules([]),
	}
	await withRules(saved)

	const preview = previewer(rules)
	const previews = []
	for (const conditions of PREVIEWS as Conditions[]) {
		const rows = (await preview({ conditions })).map(shown)
		previews.push([JSON.stringify(conditions), rows.length, sha256(rows.slice(0, SHOWN))])
	}

	const list = rules.listStatementRules as typeof listStatementRules
	const recommend = rules.statementRecommendations as typeof statementRecommendations
	const ids = (stores.statements ?? []).map(s => String(s.id))
	const winners = []
	for (const [i, id] of ids.entries())
		if (i % Math.ceil(ids.length / 200) === 0)
			winners.push((await recommend([id])).map(r => [r.rule_id, r.field, r.value]))
	return {
		suggestions,
		matches: (await list()).map(rule => [rule.id, rule.name, rule.matches]),
		winners: [winners.flat().length, sha256(winners)],
		together: (await recommend(ids.slice(0, 30))).map(r => [r.rule_id, r.field]),
		previews,
	}
}

export async function generate(rev?: string) {
	setSystemTime(new Date("2026-10-15T04:00:00Z"))
	Dexie.dependencies.indexedDB = new IDBFactory()
	Dexie.dependencies.IDBKeyRange = IDBKeyRange
	const load = modules(rev)
	const logic = {
		db: load("src/data/db.ts").db,
		rules: load("src/logic/statement-rules.ts"),
		suggested: load("src/logic/rule-suggestions.ts").suggestedStatementRules,
	} as Logic
	const output: Record<string, unknown> = {}
	try {
		await logic.db.open()
		for (const [name, size] of Object.entries(WORKSPACES))
			output[name] = await recordWorkspace(logic, size)
		return output
	} finally {
		await logic.db.delete()
		setSystemTime()
	}
}

if (import.meta.main) {
	const args = process.argv.slice(2)
	const rev = args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined
	const text = `${JSON.stringify(await generate(rev), null, "\t")}\n`
	if (args.includes("--check")) {
		if (!existsSync(join(ROOT, FILE)) || readFileSync(join(ROOT, FILE), "utf8") !== text)
			throw new Error("Statement Rules baseline differs")
	} else writeFileSync(join(ROOT, FILE), text)
	console.log(`${FILE}: ${text.length} bytes`)
}
