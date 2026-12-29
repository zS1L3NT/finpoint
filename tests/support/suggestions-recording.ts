// What the learned Record suggestions answered, for tests/support/suggestions-baseline.ts to
// record from the old sources and tests/logic/suggestions.test.ts to hold the new ones to.
//
// It seeds a set of workspaces (seeded random ones with habits that move the learned weights, the
// dense scenario, and hand-built edge cases: ties, blank and CJK descriptions, split
// Statements, DST-hour times) and asks the four public readers the same fixed questions of each.
// The calendar is pinned (NOW), and each workspace names the time zone its datetimes read in.
import { setSystemTime } from "bun:test"
import { db } from "@/data/db"
import { suggestedStatementRules } from "@/logic/rule-suggestions"
import { suggestionAccuracy } from "@/logic/suggestion-accuracy"
import { recordSuggestions, similarStatements } from "@/logic/suggestions"
import { fixture, type Row } from "../fixtures"

export const BASE_FILE = "tests/logic/suggestions.base.json"
export const NOW = new Date("2026-10-15T12:00:00+08:00")

type Query = { statementIds: string[]; title?: string; datetime?: string; people?: string[] }
export type WorkspaceRecording = {
	zone: string
	records: number
	statements: number
	suggestions: [input: Query, output: unknown][]
	similar: [ids: string[], output: string[]][]
	rules: unknown
	accuracy: unknown
}
export type Recording = Record<string, WorkspaceRecording>

type Stores = Record<string, Row[]>
type Workspace = {
	zone: string
	/** Writes the workspace's rows, or returns them for the recorder to write. */
	build: () => Promise<Stores | undefined> | Stores | undefined
	/** Reads that cost seconds in the old code (similar Statements, accuracy) are left out. */
	light?: boolean
}

const SINGAPORE = "Asia/Singapore"
const NEW_YORK = "America/New_York"

function mulberry32(seed: number) {
	let state = seed
	return () => {
		state = (state + 0x6d2b79f5) | 0
		let t = Math.imul(state ^ (state >>> 15), 1 | state)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

const at = <T>(list: T[], i: number) => list[i % list.length] as T
const evenly = <T>(list: T[], n: number) =>
	list.length <= n
		? list
		: Array.from({ length: n }, (_, k) => at(list, Math.floor((k * list.length) / n)))
const two = (n: number) => String(n).padStart(2, "0")

const CATEGORIES = ["dining", "transport", "groceries", "bills", "fun", "health", "travel"].map(
	id => ({
		id,
		name: id,
		icon: "circle",
		color: "#000000",
		parent_category_id: null,
		analytics_treatment: id === "bills" ? "automatic" : "spending",
		default_monthly_budget_id: id === "bills" ? "recurring" : null,
	}),
)
const MONTHLY_BUDGETS = [
	{ id: "daily", name: "Daily", color: "#111111", display_order: 1, archived: false },
	{ id: "recurring", name: "Recurring", color: "#222222", display_order: 2, archived: false },
	{ id: "old", name: "Old", color: "#333333", display_order: 3, archived: true },
]
const PLACES = ["Home", "Office", "Orchard", "Changi Airport", "Bangkok", "Sentosa", "Tampines"]
const PEOPLE = ["Alex", "Bo", "Cy", "Dee", "Eli"]

const placeId = (name: string | null | undefined) => (name ? `loc-${name}` : null)

/** Rows a workspace is made of; `locations` and the fixed lookups are added on write. */
type Rows = { statements: Row[]; records: Row[]; allocations: Row[] }

const RULES = [
	{ id: "rule-choices", phrase: "choices", category: "fun" },
	{ id: "rule-paynow", phrase: "paynow", category: "dining" },
].map(({ id, phrase, category }) => ({
	id,
	name: phrase,
	enabled: true,
	conditions: { mode: "all", items: [{ operator: "contains", value: phrase }] },
	actions: { category_id: { value: category } },
	created_at: "2026-10-01T00:01:00.000Z",
	updated_at: "2026-10-01T00:01:00.000Z",
}))

function stores({ statements, records, allocations }: Rows): Stores {
	const base = fixture("empty").stores
	return {
		...base,
		accounts: [{ id: "a", name: "DBS", balance: 0, bank: "DBS" }],
		categories: CATEGORIES,
		monthly_budgets: MONTHLY_BUDGETS,
		statement_rules: RULES,
		locations: PLACES.map(name => ({
			id: placeId(name),
			name,
			type: "place",
			parent_id: null,
		})),
		statements,
		records,
		allocations,
	}
}

let serial = 0
const statementRow = (
	description: string,
	datetime: string,
	amount: number,
	extra: Row = {},
): Row => ({
	id: `s${String(++serial).padStart(5, "0")}`,
	account_id: "a",
	description,
	datetime,
	amount,
	is_pending: 0,
	index: serial,
	...extra,
})
const recordRow = (title: string, datetime: string, amount: number, extra: Row = {}): Row => ({
	id: `r${String(++serial).padStart(5, "0")}`,
	title,
	people: [],
	location_id: null,
	to_location_id: null,
	description: null,
	datetime,
	amount,
	category_id: "dining",
	treatment_choice: { kind: "category" },
	monthly_budget_choice: { kind: "category" },
	revision: 1,
	...extra,
})
const link = (statement: Row, record: Row, amount = Number(statement.amount)): Row => ({
	statement_id: statement.id,
	record_id: record.id,
	amount,
})

const WORDS = [
	"kopi",
	"uncle",
	"fairprice",
	"grab",
	"gojek",
	"shell",
	"caltex",
	"sushi",
	"tei",
	"noodle",
	"house",
	"corner",
	"grocer",
	"bicycle",
	"workshop",
	"pharmacy",
	"guardian",
	"watsons",
	"cinema",
	"golden",
	"village",
	"yoga",
	"studio",
	"netflix",
	"spotify",
	"scoot",
	"hotel",
	"agoda",
	"bakery",
	"toast",
	"box",
	"bread",
	"talk",
	"hawker",
	"centre",
	"market",
	"clinic",
	"dental",
	"tuition",
	"coffee",
	"bean",
	"leaf",
	"tea",
	"bubble",
	"salon",
	"barber",
	"gym",
	"fitness",
	"parking",
	"taxi",
	"comfort",
	"delgro",
	"utility",
	"power",
	"water",
	"telco",
	"singtel",
	"starhub",
]
const BOILERPLATE = [
	"nets qr payment",
	"visa contactless",
	"paynow transfer to",
	"fast payment",
	"card txn sgd",
	"debit purchase singapore sgp",
]
const TREATMENTS = ["spending", "saving_investment", "neutral", "income"]
const MODES = ["fixed", "price", "hour", "drift", "noisy"] as const

/**
 * A seeded workspace whose merchants have habits the learner can find: one title, a title by price,
 * by hour of day, a title that changes over time, or a noisy choice. Some Statements are split in
 * two Records, some Records share a datetime, some arrive with no Record yet.
 */
function fuzz(seed: number, size: { merchants: number; records: number }, dates?: string[]): Rows {
	const random = mulberry32(seed)
	const int = (n: number) => Math.floor(random() * n)
	const choose = <T>(list: T[]) => at(list, int(list.length))
	const merchants = Array.from({ length: size.merchants }, (_, m) => {
		const named = random() < 0.2
		const people =
			random() < 0.5 ? [choose(PEOPLE)] : random() < 0.4 ? PEOPLE.slice(0, 2 + int(2)) : []
		return {
			text: [
				random() < 0.8 ? choose(BOILERPLATE) : "",
				String(1000 + int(9000)),
				choose(WORDS),
				random() < 0.6 ? choose(WORDS) : "",
				named && people[0] ? people[0] : "",
			]
				.filter(Boolean)
				.join(" "),
			mode: at([...MODES], m + seed),
			titles: [
				`${choose(WORDS)} ${choose(WORDS)}`,
				`${choose(WORDS)} run`,
				`${choose(WORDS)} stop`,
			],
			category: choose(CATEGORIES).id,
			people,
			place: random() < 0.6 ? choose(PLACES) : null,
			to: random() < 0.15 ? choose(PLACES) : null,
			treatment: random() < 0.25 ? choose(TREATMENTS) : null,
			budget: random() < 0.3 ? choose(["daily", "recurring", "old", "unbudgeted"]) : null,
			prices: [5 + int(40), 50 + int(150)],
			hours: [8 + int(3), 18 + int(4)],
		}
	})
	const statements: Row[] = []
	const records: Row[] = []
	const allocations: Row[] = []
	const day0 = Date.UTC(2026, 0, 1)
	for (let i = 0; i < size.records; i++) {
		const merchant = at(merchants, int(merchants.length) * (random() < 0.5 ? 1 : int(3)))
		const late = i / size.records
		const level = random() < 0.5 ? 0 : 1
		const hour = at(merchant.hours, random() < 0.5 ? 0 : 1)
		const title =
			merchant.mode === "price"
				? at(merchant.titles, level)
				: merchant.mode === "hour"
					? at(merchant.titles, hour < 12 ? 0 : 1)
					: merchant.mode === "drift"
						? at(merchant.titles, late < 0.6 ? 0 : 1)
						: merchant.mode === "noisy"
							? choose(merchant.titles)
							: at(merchant.titles, 0)
		const day = dates
			? at(dates, i)
			: new Date(day0 + Math.floor(late * 280) * 86_400_000).toISOString().slice(0, 10)
		const datetime = `${day} ${two(dates ? int(4) : hour)}:${two(int(60))}`
		const refund = random() < 0.05
		const amount =
			(refund ? 1 : -1) *
			(merchant.mode === "price" ? at(merchant.prices, level) : at(merchant.prices, 0)) *
			(random() < 0.7 ? 1 : 1.04)
		const statement = statementRow(merchant.text, datetime, amount)
		const record = (suffix = "", extra: Row = {}) =>
			recordRow(title + suffix, datetime, amount, {
				people: merchant.people,
				location_id: placeId(merchant.place),
				to_location_id: placeId(merchant.to),
				category_id: random() < 0.04 ? "gone" : merchant.category,
				treatment_choice: merchant.treatment
					? { kind: "explicit", value: merchant.treatment }
					: { kind: "category" },
				monthly_budget_choice:
					merchant.budget === "unbudgeted"
						? { kind: "unbudgeted" }
						: merchant.budget
							? { kind: "explicit", id: merchant.budget }
							: { kind: "category" },
				...extra,
			})
		statements.push(statement)
		const first = record()
		records.push(first)
		const shape = random()
		if (shape < 0.06) {
			const second = record(" two", { people: [] })
			records.push(second)
			allocations.push(
				link(statement, first, amount / 2),
				link(statement, second, amount / 2),
			)
		} else if (shape < 0.12) {
			const second = record(" tied", { title: at(merchant.titles, 2) })
			records.push(second)
			const other = statementRow(merchant.text, datetime, amount)
			statements.push(other)
			allocations.push(link(statement, first), link(other, second))
		} else if (shape < 0.15) statements.pop()
		else allocations.push(link(statement, first))
	}
	for (let k = 0; k < 10; k++) {
		const merchant = at(merchants, (k >> 1) * 3 + seed)
		statements.push(
			statementRow(
				`${merchant.text} ${k}`,
				`2026-10-${two(8 + k)} ${two(8 + k)}:${two(k * 7)}`,
				-(5 + (k >> 1) * 9) * (k % 2 ? 1 : 1.01),
			),
		)
	}
	return { statements, records, allocations }
}

/** Hand-built cases: each pair of rows is a choice the old code made and the new must repeat. */
function edge(): Rows {
	const statements: Row[] = []
	const records: Row[] = []
	const allocations: Row[] = []
	const decided = (description: string, details: Row, at: string, amount = -15) => {
		const s = statementRow(description, at, amount)
		const r = recordRow(String(details.title ?? "Grab Ride"), at, amount, details)
		statements.push(s)
		records.push(r)
		allocations.push(link(s, r))
		return { s, r }
	}
	const day = (d: number, time = "12:00") => `2026-09-${two(d)} ${time}`
	for (let d = 1; d <= 6; d++) decided(`Grab* A-CODE${d} Singapore SGP`, {}, day(d))
	// Same datetime, different titles: the first Record met wins ties.
	decided("TIE MERCHANT ALPHA", { title: "Alpha", category_id: "fun" }, day(10, "09:00"))
	decided("TIE MERCHANT ALPHA", { title: "Beta", category_id: "health" }, day(10, "09:00"))
	decided("TIE MERCHANT ALPHA", { title: "Beta", category_id: "health" }, day(11, "09:00"))
	decided("TIE MERCHANT ALPHA", { title: "Alpha", category_id: "fun" }, day(11, "09:00"))
	// Blank, number-only and non-Latin descriptions.
	decided("", { title: "Blank" }, day(12))
	decided("   ", { title: "Blank" }, day(13))
	decided("1234 5678", { title: "Numbers" }, day(14))
	decided("麦当劳 中关村", { title: "McDonald's", category_id: "dining" }, day(15))
	decided("麦当劳 国贸", { title: "McDonald's", category_id: "dining" }, day(16))
	decided("中关村 书店", { title: "Books", category_id: "fun" }, day(17))
	// The same description paid and refunded.
	decided("REFUNDABLE STORE", { title: "Shirt" }, day(18), -60)
	decided("REFUNDABLE STORE", { title: "Shirt refund", category_id: "fun" }, day(19), 60)
	decided("REFUNDABLE STORE", { title: "Shirt" }, day(20), -60.004)
	decided("REFUNDABLE STORE", { title: "Socks" }, day(21), -61)
	// A Record with an empty title, a deleted Category and explicit choices.
	decided("UNTITLED SHOP", { title: "", category_id: "gone" }, day(22))
	decided("UNTITLED SHOP", { title: "", category_id: "gone" }, day(23))
	decided("UNTITLED SHOP", { title: "", category_id: "gone" }, day(24))
	for (let d = 1; d <= 5; d++)
		decided(
			"CHOICES CAFE",
			{
				title: "Choices",
				treatment_choice: { kind: "explicit", value: d % 2 ? "spending" : "neutral" },
				monthly_budget_choice: [
					{ kind: "explicit", id: "daily" },
					{ kind: "unbudgeted" },
					{ kind: "explicit", id: "old" },
					{ kind: "category" },
					{ kind: "explicit", id: "daily" },
				][d - 1],
			},
			day(d, "07:30"),
		)
	// Times that are not on the calendar: Records the old code could place in no day.
	decided("BROKEN CLOCK SHOP", { title: "Clocked", category_id: "fun" }, "2026-02-30 10:00")
	decided("BROKEN CLOCK SHOP", { title: "Clocked", category_id: "fun" }, "2026-09-31 09:00")
	decided("BROKEN CLOCK SHOP", { title: "Wound", category_id: "health" }, "2026-09-10 25:00")
	decided("BROKEN CLOCK SHOP", { title: "Wound", category_id: "health" }, day(9, "10:15"))
	// Companions and a person named in the bank text.
	for (let d = 1; d <= 6; d++)
		decided(
			`PAYNOW TO ALEX TAN ${d}`,
			{
				title: "Dinner",
				people: d % 3 ? ["Alex", "Bo"] : ["Alex", "Bo", "Cy"],
				location_id: placeId("Orchard"),
			},
			day(d, "20:00"),
		)
	for (let d = 1; d <= 4; d++)
		decided(
			`SHARED RIDE ${d} CITY`,
			{
				title: "Ride",
				people: ["Bo"],
				location_id: placeId("Home"),
				to_location_id: placeId("Office"),
			},
			day(d + 20, "08:00"),
		)
	// A Statement split across two Records and two Statements merged into one Record.
	const split = statementRow("SPLIT SUPPERMARKET", day(25), -80)
	const left = recordRow("Supper food", day(25), -50, { category_id: "groceries" })
	const right = recordRow("Supper drinks", day(25), -30, { category_id: "dining" })
	statements.push(split)
	records.push(left, right)
	allocations.push(link(split, left, -50), link(split, right, -30))
	const partA = statementRow("MERGED HOTEL DEPOSIT", day(26), -100)
	const partB = statementRow("MERGED HOTEL BALANCE", day(27), -200)
	const stay = recordRow("Hotel stay", day(27), -300, { category_id: "travel" })
	statements.push(partA, partB)
	records.push(stay)
	allocations.push(link(partA, stay), link(partB, stay))
	// Monthly charges, steady and recent, and the Budget they were put in.
	for (const [i, at] of [
		"2026-06-20 09:00",
		"2026-07-20 09:00",
		"2026-08-19 09:00",
		"2026-09-18 09:00",
	].entries())
		decided(
			`STREAMING PLUS MONTHLY ${i}`,
			{
				title: "Streaming",
				category_id: "fun",
				monthly_budget_choice: { kind: "explicit", id: "recurring" },
			},
			at,
			-17.9,
		)
	// Records made without a Statement, on the day the trip suggestions read.
	records.push(
		recordRow("Walk", "2026-10-14 10:00", 0, {
			location_id: placeId("Sentosa"),
			to_location_id: placeId("Tampines"),
		}),
		recordRow("Lunch", "2026-10-14 13:00", -9, { location_id: placeId("Sentosa") }),
	)
	// Arrivals the questions are asked of.
	statements.push(
		statementRow("Grab* A-CODE9 Singapore SGP", "2026-10-14 18:00", -15),
		statementRow("TIE MERCHANT ALPHA", "2026-10-14 18:00", -15),
		statementRow("STREAMING PLUS MONTHLY 9", "2026-10-17 09:00", -17.9),
		statementRow("PAYNOW TO ALEX TAN 9", "2026-10-14 20:00", -40),
		statementRow("麦当劳 三里屯", "2026-10-14 12:00", -22),
		statementRow("", "2026-10-14 12:00", -22),
		statementRow("UNTITLED SHOP", "garbage", -15),
		statementRow("REFUNDABLE STORE", "2026-10-14 12:00", 60),
		statementRow("BRAND NEW MERCHANT", "2026-10-14 12:00", -15),
		statementRow("BROKEN CLOCK SHOP", "2026-10-14 10:00", -15),
		statementRow("SIMILAR CAFE 1", "2026-10-12 09:00", -6),
		statementRow("SIMILAR CAFE 2", "2026-10-13 09:00", -6.5),
		statementRow("SIMILAR CAFE 3", "2026-10-13 09:00", 6),
		statementRow("SIMILAR CAFE 4", "2026-10-14 19:00", -6),
	)
	return { statements, records, allocations }
}

function scaledDense(copies: number): Stores {
	const ID_FIELDS: Record<string, string[]> = {
		records: ["id"],
		statements: ["id"],
		allocations: ["statement_id", "record_id"],
		budget_records: ["record_id"],
		duplicate_dismissals: ["statement_id", "other_statement_id"],
	}
	const { stores } = fixture("dense")
	for (const [store, fields] of Object.entries(ID_FIELDS))
		stores[store] = Array.from({ length: copies }, (_, k) =>
			(stores[store] ?? []).map(row =>
				k
					? { ...row, ...Object.fromEntries(fields.map(f => [f, `${row[f]}-x${k}`])) }
					: row,
			),
		).flat()
	return stores
}

const WORKSPACES: Record<string, Workspace> = {
	empty: {
		zone: SINGAPORE,
		build: () => stores({ statements: [], records: [], allocations: [] }),
	},
	edge: { zone: SINGAPORE, build: () => stores(edge()) },
	"fuzz-small": {
		zone: SINGAPORE,
		build: () => stores(fuzz(11, { merchants: 10, records: 120 })),
	},
	"fuzz-medium": {
		zone: SINGAPORE,
		build: () => stores(fuzz(23, { merchants: 28, records: 320 })),
	},
	"fuzz-large": {
		zone: SINGAPORE,
		build: () => stores(fuzz(37, { merchants: 70, records: 520 })),
	},
	"fuzz-dst": {
		zone: NEW_YORK,
		build: () =>
			stores(
				fuzz(41, { merchants: 14, records: 160 }, [
					"2025-11-01",
					"2025-11-02",
					"2025-11-03",
					"2026-03-07",
					"2026-03-08",
					"2026-03-09",
				]),
			),
	},
	"fuzz-wide": {
		zone: SINGAPORE,
		build: () => stores(fuzz(53, { merchants: 120, records: 1500 })),
	},
	"dense-10": { zone: SINGAPORE, build: () => scaledDense(10) },
	"dense-80": { zone: SINGAPORE, light: true, build: () => scaledDense(80) },
}

function questions(statements: Row[], records: Row[], allocations: Row[]): Query[] {
	const allocated = new Set(allocations.map(a => a.statement_id))
	const ids = (rows: Row[]) => rows.map(s => String(s.id)).sort()
	const arrivals = ids(statements.filter(s => !allocated.has(s.id)))
	const past = ids(statements.filter(s => allocated.has(s.id)))
	const titles = [...new Set(records.map(r => String(r.title)))].sort()
	const people = [...new Set(records.flatMap(r => r.people as string[]))].sort()
	const nth = (i: number) => (titles.length ? at(titles, i) : "Lunch")
	const single = [...evenly(arrivals, 7), ...evenly(past, 4)].map(id => ({ statementIds: [id] }))
	const [one = "", two2 = "", three = ""] = evenly(arrivals, 3)
	const [pastA = "", pastB = "", pastC = ""] = evenly(past, 3)
	return [
		{ statementIds: [] },
		{ statementIds: ["missing"] },
		...single,
		{ statementIds: [one, two2] },
		{ statementIds: [one, two2, three] },
		{ statementIds: [pastA, pastB, pastC] },
		...evenly(titles, 4).map(title => ({ statementIds: [], title })),
		{ statementIds: [], title: `  ${nth(1).toUpperCase()} ` },
		{ statementIds: [], title: nth(2), datetime: "2026-10-14T19:30" },
		{
			statementIds: [one],
			title: nth(3),
			datetime: "2026-10-14T19:30",
			people: people.slice(0, 2),
		},
		{ statementIds: [two2], datetime: "2026-10-14T08:15", people: people.slice(1, 3) },
		{ statementIds: [three], datetime: "2026-10-14 12:00", people: people.slice(0, 1) },
		{ statementIds: [pastA], title: nth(5), datetime: "2026-10-13T00:00" },
	]
}

async function writeStores(rows: Stores) {
	await db.transaction("rw", db.tables, async () => {
		for (const [name, list] of Object.entries(rows)) {
			await db.table(name).clear()
			await db.table(name).bulkPut(list)
		}
	})
}

async function recordWorkspace({ zone, build, light }: Workspace): Promise<WorkspaceRecording> {
	process.env.TZ = zone
	serial = 0
	await db.delete()
	await db.open()
	const rows = await build()
	if (rows) await writeStores(rows)
	const [statements, records, allocations] = await Promise.all([
		db.statements.toArray(),
		db.records.toArray(),
		db.allocations.toArray(),
	])
	const asked = questions(statements, records, allocations)
	const suggestions: WorkspaceRecording["suggestions"] = []
	for (const query of light ? evenly(asked, 8) : asked)
		suggestions.push([query, await recordSuggestions(query)])

	const similar: WorkspaceRecording["similar"] = []
	if (!light)
		for (const query of asked.filter(q => q.statementIds.length && !q.title).slice(0, 8)) {
			const found = await similarStatements(query.statementIds)
			similar.push([query.statementIds, found.map(s => s.id)])
		}
	return {
		zone,
		records: records.length,
		statements: statements.length,
		suggestions,
		similar,
		rules: await suggestedStatementRules(),
		accuracy: light ? null : await suggestionAccuracy(),
	}
}

export async function record(only?: string[]): Promise<Recording> {
	setSystemTime(NOW)
	const zone = process.env.TZ
	try {
		const result: Recording = {}
		for (const [name, workspace] of Object.entries(WORKSPACES))
			if (!only || only.includes(name)) result[name] = await recordWorkspace(workspace)
		return result
	} finally {
		if (zone === undefined) delete process.env.TZ
		else process.env.TZ = zone
		setSystemTime()
	}
}

/** One line per recorded question, so a changed answer shows as a changed line. */
export function serialize(recording: Recording): string {
	const lines = (items: unknown[]) =>
		items.map(item => `\t\t\t${JSON.stringify(item)}`).join(",\n")
	const sections = Object.entries(recording).map(([name, w]) => {
		const head = `\t\t"zone": ${JSON.stringify(w.zone)},\n\t\t"records": ${w.records},\n\t\t"statements": ${w.statements}`
		return `\t${JSON.stringify(name)}: {\n${head},\n\t\t"suggestions": [\n${lines(w.suggestions)}\n\t\t],\n\t\t"similar": [\n${lines(w.similar)}\n\t\t],\n\t\t"rules": ${JSON.stringify(w.rules)},\n\t\t"accuracy": ${JSON.stringify(w.accuracy)}\n\t}`
	})
	return `{\n${sections.join(",\n")}\n}\n`
}
