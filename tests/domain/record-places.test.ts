import { indexedDB, IDBKeyRange } from "fake-indexeddb"
import Dexie from "dexie"
Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
import { beforeEach, expect, test } from "bun:test"
import type { RecordRow, StatementRow } from "../../src/data/db"
const { db } = await import("../../src/data/db")
const { exportData, importData, parseImportFile } = await import("../../src/data/export-import")
const { hashSnapshot } = await import("../../src/data/snapshot-hash")
const {
	createRecord,
	getRecord,
	listLocationFilterOptions,
	listLocationTree,
	listRecords,
	recordCompletions,
	updateRecord,
} = await import("../../src/logic/records")
const { locationInputSuggestions, locationLevels, locationMatches, shortLocationLabel } =
	await import("../../src/lib/locations")
const { saveStatementRule, statementRecommendations } = await import(
	"../../src/logic/statement-rules"
)
const { recordSuggestions } = await import("../../src/logic/suggestions")
const { ValidationError } = await import("../../src/logic/validate")

let ids = 0
const record = (overrides: Partial<RecordRow> = {}): RecordRow => ({
	id: `r${++ids}`,
	title: "Grab Ride",
	people: [],
	location: null,
	to_location: null,
	description: null,
	datetime: "2026-10-01 12:00",
	amount: -15,
	category_id: "c",
	treatment_choice: { kind: "category" },
	monthly_budget_choice: { kind: "category" },
	revision: 1,
	...overrides,
})
const statement = (description: string, overrides: Partial<StatementRow> = {}): StatementRow => ({
	id: `s${++ids}`,
	account_id: "a",
	description,
	datetime: "2026-10-01 12:00",
	amount: -15,
	is_pending: 0,
	index: 0,
	...overrides,
})
async function decided(description: string, details: Partial<RecordRow>, at: string) {
	const s = statement(description, { datetime: at })
	const r = record({ datetime: at, ...details })
	await db.statements.add(s)
	await db.records.add(r)
	await db.allocations.add({ statement_id: s.id, record_id: r.id, amount: s.amount })
}
const errorsOf = async (promise: Promise<unknown>) => {
	try {
		await promise
	} catch (cause) {
		if (cause instanceof ValidationError) return cause.errors
		throw cause
	}
	return {}
}

beforeEach(async () => {
	for (const table of db.tables) await table.clear()
	await db.categories.add({
		id: "c",
		name: "Transport",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

test("upgrading keeps each People value whole as the first person and preserves Drive baselines", async () => {
	for (const clean of [true, false]) {
		const backup = await exportData()
		const tables = {
			...backup.tables,
			records: [
				{ ...record({ id: "group" }), people: "Sam & Alex", location: "Bugis" },
				{ ...record({ id: "nobody" }), people: null },
			].map(({ to_location: _, ...row }) => row),
			statement_rules: [
				{
					id: "rule",
					name: "Rule",
					enabled: true,
					conditions: { mode: "all", items: [{ operator: "contains", value: "x" }] },
					actions: { people: { value: "Alex" }, location: { value: "Home" } },
					created_at: "2026-10-01T00:00:00.000Z",
					updated_at: "2026-10-01T00:00:00.000Z",
				},
			],
		}
		const baseline = clean ? await hashSnapshot({ settings: backup.settings, tables }) : "dirty"
		const schema = Object.fromEntries(
			db.tables.map(t => [
				t.name,
				[t.schema.primKey.src, ...t.schema.indexes.map(i => i.src)].join(","),
			]),
		)
		await db.delete()
		const old = new Dexie("finpoint")
		old.version(10).stores(schema)
		for (const [name, rows] of Object.entries(tables))
			if ((rows as unknown[]).length) await old.table(name).bulkAdd(rows as never[])
		await old.table("meta").put({ key: "drive_last_hash", value: baseline })
		old.close()
		await db.open()

		expect(db.verno).toBe(11)
		expect(await db.records.get("group")).toMatchObject({
			people: ["Sam & Alex"],
			location: "Bugis",
			to_location: null,
		})
		expect(await db.records.get("nobody")).toMatchObject({ people: [], to_location: null })
		expect((await db.statement_rules.get("rule"))?.actions).toEqual({
			people: { value: ["Alex"] },
			location: { value: { from: "Home", to: null } },
		})
		expect((await db.meta.get("drive_last_hash"))?.value).toBe(
			clean ? await hashSnapshot(await exportData()) : baseline,
		)
		await db.statement_rules.clear()
		await db.records.clear()
	}
})

test("an older backup converts People and Location, and a current one must hold both ends", async () => {
	await db.records.add(record({ id: "trip", people: ["Sam"], location: "Home", to_location: "Changi" }))
	const backup = await exportData()
	const old = JSON.parse(JSON.stringify(backup))
	old.version = 8
	old.tables.records = old.tables.records.map(({ to_location: _, ...row }: RecordRow) => ({
		...row,
		people: "Sam & Alex",
	}))
	expect(parseImportFile(JSON.stringify(old)).tables.records).toMatchObject([
		{ id: "trip", people: ["Sam & Alex"], location: "Home", to_location: null },
	])

	await importData(backup)
	expect(await db.records.get("trip")).toMatchObject({ location: "Home", to_location: "Changi" })
	const broken = JSON.parse(JSON.stringify(backup))
	broken.tables.records[0].location = null
	expect(() => parseImportFile(JSON.stringify(broken))).toThrow("invalid Record People or Location")
})

test("a Record saves its people once each and both ends of a trip, or one place", async () => {
	const base = { title: "Taxi", amount: -20, datetime: "2026-10-01T09:00", category_id: "c" }
	expect(
		await errorsOf(createRecord({ ...base, location: " ", to_location: " " })),
	).toEqual({
		location: ["Enter where this started."],
		to_location: ["Enter where this ended."],
	})

	const trip = await createRecord({
		...base,
		people: [" Sam ", "Alex", "Sam", ""],
		location: " Home ",
		to_location: " Changi ",
	})
	expect(trip).toMatchObject({ people: ["Sam", "Alex"], location: "Home", to_location: "Changi" })
	expect((await getRecord(trip.id)).subtitle).toBe("w/ Alex, Sam @ Home → Changi")

	// Turning the switch off sends no "to", and the place stays optional.
	await updateRecord(trip.id, { ...base, people: [], location: "", to_location: null })
	expect(await db.records.get(trip.id)).toMatchObject({
		people: [],
		location: null,
		to_location: null,
	})
})

test("search finds a Record by any one person or either end of its trip", async () => {
	await db.records.bulkAdd([
		record({ id: "trip", people: ["Sam", "Alex"], location: "Home", to_location: "Changi" }),
		record({ id: "other", people: ["Jo"], location: "Bugis" }),
	])
	expect((await listRecords({ query: "alex" })).map(r => r.id)).toEqual(["trip"])
	expect((await listRecords({ query: "changi" })).map(r => r.id)).toEqual(["trip"])
	expect(await recordCompletions()).toMatchObject({
		people: ["Alex", "Jo", "Sam"],
		locations: ["Bugis", "Changi", "Home"],
	})
})

test("people are listed and offered by how often the whole workspace names them", async () => {
	await db.records.bulkAdd([
		record({ id: "dinner", people: ["Sam", "Alex"] }),
		record({ people: ["Alex"] }),
		record({ people: ["Jo", "Alex"] }),
		record({ people: ["Jo", "Bea"] }),
	])
	expect((await recordCompletions()).people).toEqual(["Alex", "Jo", "Bea", "Sam"])
	const dinner = await getRecord("dinner")
	expect(dinner.people).toEqual(["Alex", "Sam"])
	expect(dinner.subtitle).toBe("w/ Alex, Sam")
})

test("a place is only ever suggested whole: one location, or from and to together", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			"GRAB RIDE",
			{ title: "Grab Ride", location: "Home", to_location: "Office" },
			`2026-10-${day} 09:00`,
		)
	await decided("GRAB RIDE", { title: "Grab Ride", location: "Home" }, "2026-10-04 09:00")
	const next = statement("GRAB RIDE", { datetime: "2026-10-05 09:00" })
	await db.statements.add(next)

	const { chips, ranked } = await recordSuggestions({ statementIds: [next.id] })

	expect(chips.filter(c => c.field === "location").map(c => c.value)).toEqual([
		{ from: "Home", to: "Office" },
		{ from: "Home", to: null },
	])
	expect(ranked.location).toEqual(["Home", "Office"])
})

test("people usually recorded together are offered once one of them is chosen", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			`HAWKER ${day}`,
			{ title: "Dinner", people: ["Sam", "Alex"] },
			`2026-10-${day} 19:00`,
		)
	await decided("HAWKER 04", { title: "Dinner", people: ["Sam", "Jo"] }, "2026-10-04 19:00")

	const { chips } = await recordSuggestions({ statementIds: [], people: ["Sam"] })

	expect(chips.find(c => c.field === "people")).toEqual({
		field: "people",
		value: "Alex",
		reason: "Often with Sam",
	})
})

test("a rule fills a whole place and every person it names", async () => {
	await db.statements.add(statement("GRAB RIDE", { id: "s" }))
	const rule = {
		name: "Commute",
		enabled: true,
		conditions: { mode: "all" as const, items: [{ operator: "contains" as const, value: "grab" }] },
	}
	expect(
		await errorsOf(
			saveStatementRule({ ...rule, actions: { location: { value: { from: "Home", to: " " } } } }),
		),
	).toEqual({ "actions.location.value": ["Enter where this ended."] })

	await saveStatementRule({
		...rule,
		actions: {
			people: { value: [" Sam ", "Alex"] },
			location: { value: { from: " Home ", to: " Office " } },
		},
	})
	expect(
		(await statementRecommendations(["s"])).map(({ field, value }) => ({ field, value })),
	).toEqual([
		{ field: "people", value: ["Sam", "Alex"] },
		{ field: "location", value: { from: "Home", to: "Office" } },
	])
})

test("multi-part inner-to-outer locations shorten for display and normalize comma spacing", async () => {
	const base = { amount: -25, datetime: "2026-10-01T14:00", category_id: "c" }
	const climb = await createRecord({
		...base,
		title: "Climbing",
		location: "Camp5,Paradigm Mall , Johor Bahru,Malaysia",
	})
	expect(climb.location).toBe("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect((await getRecord(climb.id)).subtitle).toBe("@ Camp5, Paradigm Mall")

	const taxi = await createRecord({
		...base,
		title: "Grab Ride",
		location: "Home, Bukit Timah, Singapore",
		to_location: "Paradigm Mall, Johor Bahru, Malaysia",
	})
	expect((await getRecord(taxi.id)).subtitle).toBe("@ Home, Bukit Timah → Paradigm Mall, Johor Bahru")
	expect(shortLocationLabel("Bugis", null)).toBe("Bugis")
	expect(locationLevels(climb.location)).toEqual([
		{ label: "Camp5", place: "Camp5, Paradigm Mall, Johor Bahru, Malaysia" },
		{ label: "Paradigm Mall", place: "Paradigm Mall, Johor Bahru, Malaysia" },
		{ label: "Johor Bahru", place: "Johor Bahru, Malaysia" },
		{ label: "Malaysia", place: "Malaysia" },
	])
})

test("inner places and outer trips connect through completions, continuations, filtering and same-day suggestions", async () => {
	await db.records.bulkAdd([
		record({
			id: "climb",
			title: "Climbing",
			location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia",
			datetime: "2026-10-01 14:00",
		}),
		record({
			id: "taxi",
			title: "Grab Ride",
			location: "Home, Bukit Timah, Singapore",
			to_location: "Paradigm Mall, Johor Bahru, Malaysia",
			datetime: "2026-10-01 13:30",
		}),
		record({
			id: "other-mall",
			title: "Coffee",
			location: "Paradigm Mall, Petaling Jaya, Malaysia",
			datetime: "2026-10-02 10:00",
		}),
	])

	const { locations } = await recordCompletions()
	expect(locations).toContain("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(locations).toContain("Paradigm Mall, Johor Bahru, Malaysia")
	expect(locations).toContain("Johor Bahru, Malaysia")
	expect(locations).toContain("Malaysia")

	// Typing "Paradigm" puts the mall itself ahead of a venue inside it.
	expect(locationInputSuggestions("Paradigm", locations).slice(0, 2)).toEqual([
		"Paradigm Mall, Johor Bahru, Malaysia",
		"Paradigm Mall, Petaling Jaya, Malaysia",
	])
	// Typing an inner venue + comma suggests outer continuations matching the next segment start
	// only (never inventing containment inside another venue like Camp5).
	const parSuggestions = locationInputSuggestions("Din Tai Fung, Par", locations)
	expect(parSuggestions[0]).toBe("Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia")
	expect(parSuggestions).not.toContain("Din Tai Fung, Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(locationInputSuggestions("Din Tai Fung, Paradigm Mall, ", locations)[0]).toBe(
		"Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia",
	)

	// Filtering by Paradigm Mall, Johor Bahru connects both Camp5 and the taxi to Paradigm Mall.
	expect(
		(await listRecords({ location: "Paradigm Mall, Johor Bahru, Malaysia" })).map(r => r.id),
	).toEqual(["climb", "taxi"])
	expect(
		locationMatches("Paradigm Mall, Petaling Jaya, Malaysia", "Paradigm Mall, Johor Bahru, Malaysia"),
	).toBe(false)

	// Browse tree collapses single-child chains (Johor Bahru -> Paradigm Mall) and tracks direct hits,
	// while flat search options retain every collapsed ancestor.
	const tree = await listLocationTree()
	expect(tree.find(node => node.place === "Malaysia")).toMatchObject({
		depth: 0,
		count: 3,
		directCount: 0,
	})
	expect(tree.find(node => node.place === "Paradigm Mall, Johor Bahru, Malaysia")).toMatchObject({
		depth: 1,
		context: "Johor Bahru",
		count: 2,
		directCount: 1,
	})
	expect(
		tree.find(node => node.place === "Camp5, Paradigm Mall, Johor Bahru, Malaysia"),
	).toMatchObject({ depth: 2, count: 1, directCount: 1 })
	const { all } = await listLocationFilterOptions()
	expect(all.find(node => node.place === "Johor Bahru, Malaysia")).toMatchObject({
		label: "Johor Bahru",
		context: "Malaysia",
		count: 2,
	})

	// Same-day activity surfaces both the venue and its outer parent for another Record that day.
	const { ranked } = await recordSuggestions({
		statementIds: [],
		datetime: "2026-10-01T17:00",
	})
	expect(ranked.location).toContain("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(ranked.location).toContain("Paradigm Mall, Johor Bahru, Malaysia")
})
