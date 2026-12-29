// Records whole imports at f52fb93f: each step's counts or refusal, and every row it leaves behind.
// Run with --rev <sha> to read from git; --check compares bytes without rewriting the recording.
// Small cases keep their rows; random and large ones hash them. New ids come from a counter, so a
// row added in another order, or matched to another copy, changes the answer.
import { spyOn } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, normalize } from "node:path"
import Dexie from "dexie"
import { IDBFactory, IDBKeyRange } from "fake-indexeddb"
import * as XLSX from "xlsx"
import type { AllocationRow, db as database, StatementRow } from "@/data/db"
import type { Money } from "@/lib/currencies"
import { type Fixture, fixture } from "../fixtures"
import { assertLocalCompiler, js, ROOT, read } from "./baseline"
import type { importStatements, StatementFile } from "./import-statements"

const FILE = "tests/logic/importer.base.json"
const ACCOUNT = "revolut-1"
const TABLES = ["accounts", "statements", "allocations", "duplicate_dismissals"] as const

type Import = typeof importStatements
type Step = StatementFile | { allocate: number; seed: number }
type Case = { stores?: Fixture["stores"]; steps: Step[]; full?: boolean }

const sha256 = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32)

function random(seed: number) {
	let state = seed
	const next = () => {
		state = (state + 0x6d2b79f5) | 0
		let t = Math.imul(state ^ (state >>> 15), 1 | state)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
	const below = (count: number) => Math.floor(next() * count)
	const pick = <T>(items: readonly T[]) => items[below(items.length)] as T
	return { next, below, pick }
}
type Random = ReturnType<typeof random>

const shuffled = <T>(items: T[], { next }: Random) =>
	items
		.map(item => ({ item, at: next() }))
		.sort((a, b) => a.at - b.at)
		.map(({ item }) => item)

const csv = (name: string, lines: string[]) =>
	new File([lines.join("\n")], `${name}.csv`, { type: "text/csv" })

type Payment = {
	time: number
	seconds: string
	description: string
	amount: number
	fee?: number
	currency?: string
	state?: string
	exchange?: boolean
}

const START = Date.UTC(2026, 2, 1) / 60000
const stamp = (minutes: number) =>
	new Date(minutes * 60000).toISOString().slice(0, 16).replace("T", " ")

/** A Revolut export of `payments` from a phone whose clock is `shift` minutes ahead. */
const revolutFile = (payments: Payment[], shift = 0) =>
	csv("revolut", [
		"Type,Started Date,Description,Amount,Fee,Currency,State",
		...payments.map(p =>
			[
				p.exchange ? "Exchange" : "Card Payment",
				`${stamp(p.time + shift)}:${p.seconds}`,
				p.description,
				p.amount,
				p.fee ?? 0,
				p.currency ?? "SGD",
				p.state ?? "COMPLETED",
			].join(","),
		),
	])

const revolut = (file: File[], rates?: Money[]): StatementFile => ({
	bank: "Revolut",
	file,
	accountId: ACCOUNT,
	accountName: "Revolut",
	rates,
})

const RATES: Money[] = [
	{ currency: "KRW", amount: 100, native_amount: 100300 },
	{ currency: "USD", amount: 134.5, native_amount: 100 },
	{ currency: "JPY", amount: 9, native_amount: 1000 },
]

function exchangePair(r: Random, time: number): Payment[] {
	const seconds = r.pick(["00", "17"])
	const [currency, rate] = r.pick([
		["KRW", 1003],
		["KRW", 998],
		["USD", 0.74],
		["JPY", 111],
	] as const)
	const paid = 10 + r.below(90)
	const side = { time, seconds, description: `Exchanged to ${currency}`, exchange: true }
	const from =
		currency === "USD" && r.below(3) === 0
			? { amount: -paid * 1000, currency: "KRW" }
			: { amount: -paid, currency: "SGD", fee: r.pick([0, 0, 0.35]) }
	return [
		{ ...side, amount: Math.round(paid * rate * 100) / 100, currency },
		{ ...side, ...from },
	]
}

/** Few times, names and amounts, so identical payments and clock ties are common. */
function payments(r: Random, count: number, days: number): Payment[] {
	return Array.from({ length: count }, () => {
		const time = START + r.below(days) * 1440 + r.below(24) * 60 + r.pick([0, 0, 15, 20, 30])
		if (r.below(9) === 0) return exchangePair(r, time)
		const currency = r.pick(["SGD", "SGD", "SGD", "KRW", "USD", "JPY"])
		const amount = r.pick([-2, -2, -3, -4.5, 12, 0])
		return [
			{
				time,
				seconds: r.pick(["00", "05", "41"]),
				description: r.pick(["Bus", "Bus", "Deposit", "Top Up", "-", "", " Cafe "]),
				amount: currency === "SGD" || currency === "USD" ? amount : amount * 1000,
				currency,
				state: r.pick(["COMPLETED", "COMPLETED", "COMPLETED", "PENDING", "REVERTED"]),
			},
		]
	}).flat()
}

/** The same payments exported later: some missing, some repeated, some settled since. */
const laterExport = (r: Random, all: Payment[]) =>
	(r.below(2) ? all : shuffled(all, r)).flatMap(payment => {
		if (r.below(6) === 0) return []
		const settled =
			payment.state === "PENDING" && r.below(3)
				? { ...payment, state: r.pick(["COMPLETED", "COMPLETED", "REVERTED"]) }
				: payment
		return r.below(12) === 0 ? [settled, settled] : [settled]
	})

function randomRevolut(seed: number): Case {
	const r = random(seed)
	const all = payments(r, 6 + r.below(30), r.pick([1, 2, 5]))
	const shift = () => r.pick([0, 0, 0, 60, -90, 480, 7])
	const steps: Step[] = []
	for (let step = 0; step < 3; step++) {
		const files = Array.from({ length: 1 + r.below(3) }, () =>
			revolutFile(laterExport(r, all), shift()),
		)
		steps.push(revolut(files, r.below(5) ? RATES : undefined))
		steps.push({ allocate: r.below(6), seed: seed * 10 + step })
	}
	return { steps }
}

const DATES = ["1 Apr 2026", "2 April 2026", "03/04/26", "3/4/2026", "4 Apr 2026"]
const NAMES = ["Coffee", "Coffee", "Coffee #1", "-", "", "Tea ", "Coffee #2"]

function bankFile(bank: "DBS" | "UOB" | "OCBC", rows: string[][]): File {
	if (bank === "DBS")
		return csv("dbs", [
			"Account Details For:,DBS 123-456",
			"Transaction Date,Status,Supplementary Code,Client Reference,Additional Reference,Debit Amount,Credit Amount",
			...rows.map(([date, name, paid, received]) =>
				[date, "Settled", name, "", "-", paid, received].join(","),
			),
		])
	if (bank === "UOB")
		return csv("uob", [
			"Account Number:,123456",
			"Account Type:,Savings",
			"Transaction Date,Transaction Description,Withdrawal,Deposit",
			...rows.map(row => row.join(",")),
		])
	return csv("ocbc", [
		"Account details for:,OCBC FRANK Account 123-456",
		"Transaction date,Value date,Description,Withdrawals(SGD),Deposits(SGD)",
		...rows.map(([date, ...rest]) => [date, date, ...rest].join(",")),
	])
}

function randomBank(seed: number): Case {
	const r = random(seed)
	const bank = r.pick(["DBS", "UOB", "OCBC"] as const)
	const row = () => {
		const amount = r.pick(["4", "4", "5.50"])
		const date = r.below(150) ? r.pick(DATES) : "31 Feb 2026"
		return [date, r.pick(NAMES), ...(r.below(4) ? [amount, ""] : ["", amount])]
	}
	const all = Array.from({ length: 5 + r.below(20) }, row)
	const files = () =>
		Array.from({ length: 1 + r.below(2) }, () => {
			const kept = all.filter(() => r.below(5))
			return bankFile(bank, r.below(2) ? shuffled(kept, r) : [...kept, ...all.slice(0, 2)])
		})
	const stored = Array.from({ length: r.below(6) }, (_, index) => ({
		id: `stored-${index}`,
		account_id: "123456",
		datetime: r.pick(["2026-04-01 00:00", "2026-04-03 00:00"]),
		description: r.pick(NAMES),
		amount: r.pick([-4, -5.5, 4]),
		index: r.below(4),
		is_pending: r.below(5) ? 0 : 1,
	}))
	const account = {
		id: "123456",
		name: "Saved",
		opening_balance: 0,
		closed_at: null,
		bank,
		origin: "imported",
	}
	return {
		stores: { accounts: [account], statements: stored },
		steps: [
			{ bank, files: files() },
			{ bank, files: files() },
			{ bank, files: files() },
		],
	}
}

/** Two years of an ordinary Account, several payments a day, most of them told apart by name. */
function largePayments(r: Random, count: number, currency?: string): Payment[] {
	return Array.from({ length: count }, (_, index) => {
		const time = START - 700 * 1440 + Math.floor((index * 700 * 1440) / count)
		if (currency && index % 25 === 0) return exchangePair(r, time)
		const foreign = currency && r.below(2)
		return [
			{
				time,
				seconds: String(r.below(60)).padStart(2, "0"),
				description: r.below(4) ? `Shop ${r.below(300)}` : "Bus",
				amount: (foreign ? 1000 : 1) * -(1 + r.below(40)),
				currency: foreign ? currency : "SGD",
				state: index > count - 40 && index % 2 ? "PENDING" : "COMPLETED",
			},
		]
	}).flat()
}

function workbook(rows: number): File {
	const sheet = XLSX.utils.aoa_to_sheet([
		["Account Number:", "123456"],
		["Account Type:", "Savings"],
		["Transaction Date", "Transaction Description", "Withdrawal", "Deposit"],
		...Array.from({ length: rows }, (_, i) => [46000 + (i >> 2), `Shop ${i % 7}`, 1 + i, null]),
	])
	for (let row = 4; row < rows + 4; row++) sheet[`A${row}`].z = "dd/mm/yyyy"
	const book = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(book, sheet, "Statements")
	return new File([XLSX.write(book, { type: "array", bookType: "xlsx" })], "uob.xlsx")
}

export function cases(): Record<string, Case> {
	const at = (day: number, time: number, rest: Partial<Payment>): Payment => ({
		time: START + day * 1440 + time,
		seconds: "00",
		description: "Tram",
		amount: -3,
		...rest,
	})
	const settled = (payment: Payment) => ({ ...payment, state: "COMPLETED" })
	const trip = [
		at(0, 540, { description: "Top Up", amount: 450 }),
		at(1, 600, {
			description: "Exchanged to KRW",
			amount: 100000,
			currency: "KRW",
			exchange: true,
		}),
		at(1, 600, { description: "Exchanged to KRW", amount: -99, fee: 1, exchange: true }),
		at(1, 640, { description: "Bakery", amount: -10000, currency: "KRW", state: "PENDING" }),
		at(2, 480, { state: "PENDING" }),
		at(2, 480, {}),
		at(3, 900, { description: "Kiosk", amount: -4, currency: "KRW" }),
	]
	const day = [
		["1 Apr 2026", "Coffee", "4", ""],
		["1 Apr 2026", "Coffee", "4", ""],
		["1 Apr 2026", "Tea", "5.50", ""],
		["2 Apr 2026", "Salary", "", "1200"],
	]
	const r = random(7)
	const plain = largePayments(r, 1500)
	const abroad = largePayments(r, 1500, "KRW")
	const bankRows = Array.from({ length: 300 }, (_, i) => [
		new Date(Date.UTC(2024, 0, 1 + (i >> 2)))
			.toISOString()
			.slice(0, 10)
			.split("-")
			.reverse()
			.join("/"),
		`Shop ${i % 5}`,
		String(1 + (i % 3)),
		"",
	])
	const manual = {
		id: "123456",
		name: "Cash",
		opening_balance: 0,
		closed_at: null,
		bank: "Manual",
		origin: "manual",
	}
	const dbs = (...files: string[][][]): Step => ({
		bank: "DBS",
		files: files.map(rows => bankFile("DBS", rows)),
	})
	const travelled = (
		stored: [day: number, time: number][],
		moved: [day: number, time: number][],
	): Case => {
		const names = ["Apple", "Bread", "Cocoa", "Dates"]
		return {
			stores: {
				accounts: [{ ...manual, id: ACCOUNT, bank: "Revolut", origin: "imported" }],
				statements: stored.map(([days, time], i) => ({
					id: `stored-${i}`,
					account_id: ACCOUNT,
					datetime: stamp(START + days * 1440 + time),
					description: names[i],
					amount: -3,
					index: 0,
					is_pending: 0,
				})),
			},
			steps: [
				revolut([
					revolutFile(
						moved.map(([days, time], i) => at(days, time, { description: names[i] })),
					),
				]),
			],
		}
	}
	const impossible = [["31 Feb 2026", "Coffee", "4", ""]]
	const byHand: Record<string, Case> = {
		"bank/again-reordered-and-longer": {
			steps: [dbs(day), dbs(day), dbs([...day].reverse()), dbs([...day, ...day.slice(0, 1)])],
		},
		"bank/overlapping-files": { steps: [dbs(day.slice(0, 3), day.slice(1))] },
		"bank/second-file-refused": { steps: [dbs(day, impossible)] },
		"bank/manual-account-before-a-bad-date": {
			stores: { accounts: [manual] },
			steps: [dbs(impossible)],
		},
		"revolut/first-again-then-completed": {
			steps: [
				revolut([revolutFile(trip)]),
				revolut([revolutFile(trip)]),
				{ allocate: 3, seed: 5 },
				revolut([revolutFile(trip.map(settled), 60)]),
			],
		},
		"revolut/overlapping-files-on-two-clocks": {
			steps: [
				revolut([
					revolutFile(trip.slice(0, 2)),
					revolutFile(trip.slice(2)),
					revolutFile(trip.map(settled), -480),
				]),
			],
		},
		"revolut/no-rate-then-one": {
			steps: [
				revolut([revolutFile(trip.slice(3))]),
				revolut([revolutFile(trip.slice(3))], RATES),
			],
		},
		"revolut/two-clocks-with-as-many-votes": travelled(
			[
				[0, 600],
				[0, 660],
				[0, 720],
				[0, 780],
			],
			[
				[0, 660],
				[0, 720],
				[0, 840],
				[0, 900],
			],
		),
		"revolut/clock-moved-past-midnight": travelled(
			[
				[0, 1410],
				[1, 1420],
			],
			[
				[1, 30],
				[2, 40],
			],
		),
		"revolut/clock-moved-back-past-midnight": travelled(
			[
				[1, 30],
				[2, 40],
			],
			[
				[0, 1410],
				[1, 1420],
			],
		),
		"revolut/impossible-date-on-a-moved-clock": {
			steps: [
				revolut([revolutFile(trip)]),
				revolut([
					csv("revolut", [
						"Type,Started Date,Description,Amount,Fee,Currency,State",
						`Card Payment,${stamp(START + 600)}:00,Top Up,450,0,SGD,COMPLETED`,
						`Card Payment,${stamp(START + 2 * 1440 + 540)}:00,Tram,-3,0,SGD,COMPLETED`,
						"Card Payment,2026-02-31 08:00:00,Tram,-3,0,SGD,COMPLETED",
					]),
				]),
			],
		},
	}
	return {
		...Object.fromEntries(
			Object.entries(byHand).map(([name, value]) => [name, { ...value, full: true }]),
		),
		...Object.fromEntries(
			Array.from({ length: 120 }, (_, i) => [`random/revolut-${i}`, randomRevolut(i + 1)]),
		),
		...Object.fromEntries(
			Array.from({ length: 60 }, (_, i) => [`random/bank-${i}`, randomBank(i + 1)]),
		),
		"large/revolut": {
			steps: [
				revolut([revolutFile(plain)]),
				{ allocate: 200, seed: 1 },
				revolut([revolutFile(plain.map(settled), 60)]),
			],
		},
		"large/revolut-overlapping": {
			steps: [
				revolut([revolutFile(plain.slice(0, 1000)), revolutFile(plain.slice(400), 480)]),
			],
		},
		"large/revolut-foreign": {
			steps: [revolut([revolutFile(abroad)], RATES), revolut([revolutFile(abroad)], RATES)],
		},
		"large/bank": {
			steps: [dbs(bankRows), dbs(bankRows), dbs([...bankRows].reverse())],
		},
		"large/bank-workbook": { steps: [{ bank: "UOB", files: [workbook(400)] }] },
	}
}

/** Allocates `count` Statements and dismisses a Duplicate pair, as someone would between two imports. */
async function edit(db: typeof database, { allocate, seed }: { allocate: number; seed: number }) {
	const r = random(seed)
	const statements: StatementRow[] = await db.statements.orderBy("id").toArray()
	const chosen = shuffled(statements, r).slice(0, allocate)
	await db.allocations.bulkPut(
		chosen.map(
			({ id, amount }, index): AllocationRow => ({
				statement_id: id,
				record_id: `record-${seed}-${index}`,
				amount: r.below(3) ? amount : Math.round(amount * 50) / 100,
			}),
		),
	)
	const [first, second] = chosen.map(({ id }) => id).sort()
	if (first && second)
		await db.duplicate_dismissals.put({ statement_id: first, other_statement_id: second })
}

export async function recordCase(
	{ stores = {}, steps, full }: Case,
	db: typeof database,
	importStatements: Import,
): Promise<unknown[]> {
	const { stores: seeded } = fixture("empty", stores)
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkPut(seeded[table.name] ?? [])
		}
	})
	let ids = 0
	const uuid = spyOn(crypto, "randomUUID").mockImplementation(
		() => `${sha256(++ids).slice(0, 8)}-0000-4000-8000-000000000000`,
	)
	const answers: unknown[] = []
	try {
		for (const step of steps) {
			if ("allocate" in step) {
				await edit(db, step)
				continue
			}
			const result = await importStatements(step).catch((error: Error) => {
				if (!("errors" in error)) throw error
				return { refused: error.errors }
			})
			const rows = Object.fromEntries(
				await Promise.all(
					TABLES.map(async name => [name, await db.table(name).toArray()] as const),
				),
			)
			answers.push({ result, rows: full ? rows : sha256(rows) })
		}
		return JSON.parse(JSON.stringify(answers))
	} finally {
		uuid.mockRestore()
	}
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
				return load(`${normalize(join(dirname(path), specifier)).replaceAll("\\", "/")}.ts`)
			const outside = external(specifier)
			return outside.__esModule ? outside : { ...outside, default: outside }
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

async function generate(rev?: string) {
	Dexie.dependencies.indexedDB = new IDBFactory()
	Dexie.dependencies.IDBKeyRange = IDBKeyRange
	const load = modules(rev)
	const db = load("src/data/db.ts").db as typeof database
	const importStatements = load("tests/support/import-statements.ts").importStatements as Import
	const output: Record<string, unknown[]> = {}
	await db.open()
	for (const [name, value] of Object.entries(cases()))
		output[name] = await recordCase(value, db, importStatements)
	await db.delete()
	return output
}

if (import.meta.main) {
	const args = process.argv.slice(2)
	const base = await generate(
		args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined,
	)
	const lines = Object.entries(base).map(
		([name, answers]) => `\t${JSON.stringify(name)}: ${JSON.stringify(answers)}`,
	)
	const text = `{\n${lines.join(",\n")}\n}\n`
	if (!args.includes("--check")) writeFileSync(join(ROOT, FILE), text)
	else if (!existsSync(join(ROOT, FILE)) || readFileSync(join(ROOT, FILE), "utf8") !== text)
		throw new Error("Importer baseline differs")
	const answers = Object.values(base).flat() as { result: object }[]
	const refused = answers.filter(({ result }) => "refused" in result).length
	console.log(`${lines.length} cases, ${answers.length} imports, ${refused} refused`)
}
