// Records which Statements were Bank copies at d5fd647a, on generated workspaces and through every
// read that shows one. --rev <sha> reads the sources from git; --check compares with the recording.
import { setSystemTime } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import type { db as database, StatementRow } from "@/data/db"
import type { getRecord } from "@/logic/records"
import type { replacementCandidates, replacementReview } from "@/logic/replacements"
import type { getStatement, listStatements } from "@/logic/statements"
import { type Fixture, fixture } from "../fixtures"
import { ROOT } from "./baseline"
import { modules } from "./statements-baseline"

export const BASE_FILE = "tests/logic/pending-copies.base.json"
export type Reads = {
	listStatements: typeof listStatements
	getStatement: typeof getStatement
	getRecord: typeof getRecord
	replacementCandidates: typeof replacementCandidates
	replacementReview: typeof replacementReview
}
export type Recording = {
	/** `[pending, copy]` ids of every pair in the workspace, in id order. */
	pairs: string[][]
	/** `[statement, pending_pair]` as each single read answers it. */
	previews: [string, string | null][]
	picked: [string, string | null][]
	attached: [string, string | null][]
	/** `[pending, statement, removes_allocations, can_replace]`. */
	reviews: [string, string, boolean, boolean][]
	leading: [string, string[]][]
}

const TEXTS = [
	[
		"GRAB RIDE SINGAPORE",
		"Grab ride",
		"GRAB RIDE SINGAPORE CONTACTLESS PURCHASE BUGIS JUNCTION",
		"GRAB RIDE 7712 SINGAPORE",
	],
	[
		"FAST PAYMENT OTHR via PayNow-UEN to DSE MOBILE SERVICE PTE.",
		"FAST PAYMENT OTHR via PayNow-UEN to DSE SERVICE PTE.",
		"FAST PAYMENT OTHR (QXvia PayNow-UEN) to DSE PTE.",
		"FAST PAYMENT OTHR",
	],
	["ORCHID COFFEE BUGIS", "ORCHID COFFEE TAMPINES", "ORCHID COFFEE", "COFFEE BUGIS ORCHID BAR"],
	["MARIGOLD BOOKSHOP REF 1204", "MARIGOLD BOOKSHOP REF 1205", "MARIGOLD BOOKSHOP"],
	["東京 café 茶", "茶 café", "東京 café"],
	["POS 4111-2222-3333-4444 SUNFLOWER BAKERY", "SUNFLOWER BAKERY 4444", "SUNFLOWER BAKERY PTE"],
]
const TIMES = ["00:00", "09:00", "12:00", "23:59"]

/** Deterministic, with few amounts and days so equally close pairs and long chains are common. */
export function pairingWorkspace(
	seed: number,
	size: number,
	amounts: number,
	days: number,
): Fixture {
	let state = seed
	const pick = (n: number) => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0
		return (state >>> 8) % n
	}
	const oneOf = <T>(items: T[]) => items[pick(items.length)] as T
	const accounts = ["card", "savings", "travel", "cash"]
	const data = fixture("empty")
	const id = (i: number) => `s-${pick(1000).toString(36)}-${i}`
	const at = (day: number) =>
		`${new Date(Date.UTC(2026, 0, 1) + day * 86400000).toISOString().slice(0, 10)} ${oneOf(TIMES)}`
	const text = (family: string[]) =>
		`${oneOf(family)}${pick(8) ? "" : ` branch${oneOf([..."abcdefghijklmnop"])}${oneOf([..."qrstuvwxyz"])}`}`
	const statements: StatementRow[] = []
	const separate: string[][] = []
	while (statements.length < size) {
		const family = oneOf(TEXTS)
		const day = pick(days)
		const amount = -(1 + pick(amounts))
		const currency = pick(5) ? undefined : oneOf(["USD", "JPY"] as const)
		const row: StatementRow = {
			id: id(statements.length),
			account_id: oneOf(accounts),
			datetime: at(day),
			index: pick(3),
			description: text(family),
			amount: currency ? amount * (1 + pick(3) / 10) : amount,
			is_pending: pick(5) ? 0 : 1,
			...(currency ? { currency, native_amount: amount } : {}),
		}
		statements.push(row)
		if (row.is_pending === 0) continue
		for (let copies = pick(4); copies > 0; copies--) {
			const copy = {
				...row,
				id: id(statements.length),
				datetime: at(day + pick(8) - 1),
				description: text(family),
				amount: currency ? amount * (1 + pick(3) / 10) : amount,
				is_pending: 0,
			}
			statements.push(copy)
			if (!pick(6)) separate.push([row.id, copy.id].sort())
		}
	}
	const records = Array.from({ length: Math.ceil(size / 10) }, (_, i) => `r-${i}`)
	data.stores.accounts = accounts.map(id => ({
		id,
		name: id,
		bank: "",
		opening_balance: 0,
		closed_at: null,
		...(id === "cash" ? { origin: "manual" } : {}),
	}))
	data.stores.statements = statements
	data.stores.duplicate_dismissals = separate.map(([statement_id, other_statement_id]) => ({
		statement_id,
		other_statement_id,
	}))
	data.stores.records = records.map(id => ({
		id,
		title: id,
		people: [],
		location_id: null,
		to_location_id: null,
		description: null,
		datetime: "2026-01-03 12:00",
		amount: -1,
		category_id: "absent",
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "unbudgeted" },
		revision: 1,
	}))
	data.stores.allocations = statements
		.filter((_, i) => i % 3 === 0)
		.map((s, i) => ({
			statement_id: s.id,
			record_id: records[i % records.length],
			amount: -1,
		}))
	return data
}

export const workspaces = (): Record<string, Fixture> => ({
	sparse: pairingWorkspace(11, 300, 40, 60),
	crowded: pairingWorkspace(23, 300, 2, 9),
	repeated: pairingWorkspace(37, 600, 3, 90),
	large: pairingWorkspace(41, 2500, 15, 160),
})

export async function recordWorkspace(
	data: Fixture,
	db: typeof database,
	reads: Reads,
): Promise<Recording> {
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkPut(data.stores[table.name] ?? [])
		}
	})
	const list = await reads.listStatements()
	const byId = [...list].sort((a, b) => (a.id < b.id ? -1 : 1))
	const pairs = byId
		.filter(s => s.pending_pair && s.pending_pair !== s.id)
		.map(s => [s.pending_pair as string, s.id])
	const every = <T>(rows: T[], count: number) =>
		rows.filter((_, i) => i % Math.ceil(rows.length / count) === 0)
	const sample = [
		...every(pairs, 4).flat(),
		...every(
			byId.filter(s => !s.pending_pair),
			8,
		).map(s => s.id),
	]
	const previews: Recording["previews"] = []
	for (const id of sample) previews.push([id, (await reads.getStatement(id)).pending_pair])
	const picked = (await reads.listStatements({ ids: sample })).map(
		(s): [string, string | null] => [s.id, s.pending_pair],
	)
	const attached: Recording["attached"] = []
	for (const id of ["r-0", "r-7", "r-19"])
		for (const s of (await reads.getRecord(id)).statements)
			attached.push([s.id, s.pending_pair])
	const reviews: Recording["reviews"] = []
	const leading: Recording["leading"] = []
	for (const [pending = "", copy = ""] of every(pairs, 4)) {
		const review = await reads.replacementReview(pending, copy)
		reviews.push([pending, copy, review.removes_allocations, review.can_replace])
		const { data } = await reads.replacementCandidates(pending)
		leading.push([pending, data.filter(s => s.is_bank_copy).map(s => s.id)])
	}
	return { pairs, previews, picked, attached, reviews, leading }
}

export async function generate(rev?: string) {
	setSystemTime(new Date("2026-10-15T04:00:00Z"))
	Dexie.dependencies.indexedDB = new IDBFactory()
	Dexie.dependencies.IDBKeyRange = IDBKeyRange
	const load = modules(rev)
	const db = load("src/data/db.ts").db as typeof database
	const reads = {
		...load("src/logic/statements.ts"),
		...load("src/logic/records.ts"),
		...load("src/logic/replacements.ts"),
	} as unknown as Reads
	try {
		await db.open()
		const output: Record<string, Recording> = {}
		for (const [name, data] of Object.entries(workspaces()))
			output[name] = await recordWorkspace(data, db, reads)
		return output
	} finally {
		await db.delete()
		setSystemTime()
	}
}

export function serialize(base: Record<string, Recording>) {
	const spaces = Object.entries(base).map(([name, recording]) => {
		const parts = Object.entries(recording).map(
			([key, rows]) => `\t\t${JSON.stringify(key)}: ${JSON.stringify(rows)}`,
		)
		return `\t${JSON.stringify(name)}: {\n${parts.join(",\n")}\n\t}`
	})
	return `{\n${spaces.join(",\n")}\n}\n`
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
	for (const [name, { pairs, previews }] of Object.entries(base))
		console.log(`${name}: ${pairs.length} pairs, ${previews.length} previews`)
}
