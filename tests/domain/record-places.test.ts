import { indexedDB, IDBKeyRange } from "fake-indexeddb"
import Dexie from "dexie"
Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
import { beforeEach, expect, test } from "bun:test"
import type { RecordRow, StatementRow } from "../../src/data/db"
const { db } = await import("../../src/data/db")
const { exportData, importData, parseImportFile } = await import("../../src/data/export-import")
const { legacyLocation } = await import("../../src/data/record-places")
const { hashSnapshot } = await import("../../src/data/snapshot-hash")
const { createRecord, getRecord, listRecords, recordCompletions, updateRecord } = await import(
	"../../src/logic/records"
)
const {
	changeLocationType,
	listLocationTree,
	loadLocations,
	mergeLocation,
	moveLocation,
	placeLocation,
	renameLocation,
} = await import("../../src/logic/locations")
const { getSettings, updateSettings } = await import("../../src/logic/settings")
const { headlineParts, locationInputSuggestions, partsText, shortParts } = await import(
	"../../src/lib/locations"
)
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
	location_id: null,
	to_location_id: null,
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
/** The Location some typed text means, stored the way saving a Record stores it. */
const at = (text: string) =>
	db.transaction("rw", db.locations, db.settings, async () =>
		placeLocation(await loadLocations(), text, "location"),
	)
type Typed = Partial<RecordRow> & { location?: string; to_location?: string }
async function placed({ location, to_location, ...row }: Typed) {
	return record({
		...row,
		location_id: location ? await at(location) : null,
		to_location_id: to_location ? await at(to_location) : null,
	})
}
async function decided(description: string, details: Typed, at: string) {
	const s = statement(description, { datetime: at })
	const r = await placed({ datetime: at, ...details })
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
/** Each Location as `name (type) < parent`, so a test reads the tree at a glance. */
const tree = async () => {
	const rows = await db.locations.toArray()
	const name = new Map(rows.map(row => [row.id, row.name]))
	return rows
		.map(row => `${row.name} (${row.type})${row.parent_id ? ` < ${name.get(row.parent_id)}` : ""}`)
		.sort()
}
const idOf = async (name: string, type?: string) =>
	(await db.locations.filter(row => row.name === name && (!type || row.type === type)).first())?.id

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

test("upgrading turns Location text into a tree under the Singapore defaults and preserves Drive baselines", async () => {
	for (const clean of [true, false]) {
		const backup = await exportData()
		const { locations: _, ...current } = backup.tables
		const tables = {
			...current,
			records: [
				{ ...record({ id: "group" }), people: "Sam & Alex", location: "Bugis" },
				{ ...record({ id: "nobody" }), people: null },
				{ ...record({ id: "climb" }), people: null, location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia" },
				{ ...record({ id: "deep" }), people: null, location: "Gate 3, Hall 2, Expo, Tampines, Singapore" },
			].map(({ location_id: _id, to_location_id: _to, ...row }) => row),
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
			db.tables
				.filter(t => t.name !== "locations")
				.map(t => [t.name, [t.schema.primKey.src, ...t.schema.indexes.map(i => i.src)].join(",")]),
		)
		await db.delete()
		const old = new Dexie("finpoint")
		old.version(10).stores(schema)
		for (const [name, rows] of Object.entries(tables))
			if ((rows as unknown[]).length) await old.table(name).bulkAdd(rows as never[])
		await old.table("meta").put({ key: "drive_last_hash", value: baseline })
		old.close()
		await db.open()

		expect(db.verno).toBe(12)
		// Only a plain Country or City (the city list knows Johor Bahru, not Tampines) is taken
		// out; the rest stays one Place, as typed.
		expect(await tree()).toEqual([
			"Bugis (place) < Singapore",
			"Camp5, Paradigm Mall (place) < Johor Bahru",
			"Gate 3, Hall 2, Expo, Tampines (place) < Singapore",
			"Johor Bahru (city) < Malaysia",
			"Malaysia (country)",
			"Singapore (city) < Singapore",
			"Singapore (country)",
		])
		const group = await db.records.get("group")
		expect(group).toMatchObject({ people: ["Sam & Alex"], to_location_id: null })
		expect(group).not.toHaveProperty("location")
		expect(await getRecord("group")).toMatchObject({ location: "Bugis", to_location: null })
		expect(await db.records.get("nobody")).toMatchObject({ people: [], location_id: null })
		expect((await getRecord("climb")).location).toBe("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
		expect((await getRecord("deep")).location).toBe("Gate 3, Hall 2, Expo, Tampines")
		// Saving the same text again finds the upgraded Place instead of splitting it.
		const before = await tree()
		expect(await at("Camp5, Paradigm Mall, Johor Bahru, Malaysia")).toBe(
			(await db.records.get("climb"))?.location_id,
		)
		expect(await at("Gate 3, Hall 2, Expo, Tampines")).toBe(
			(await db.records.get("deep"))?.location_id,
		)
		expect(await tree()).toEqual(before)
		// Statement Rules keep the text they were saved with.
		expect((await db.statement_rules.get("rule"))?.actions).toEqual({
			people: { value: ["Alex"] },
			location: { value: { from: "Home", to: null } },
		})
		expect((await db.meta.get("drive_last_hash"))?.value).toBe(
			clean ? await hashSnapshot(await exportData()) : baseline,
		)
		for (const table of [db.statement_rules, db.records, db.locations]) await table.clear()
	}
})

test("an older backup converts Location text, and a current one must name Locations it holds", async () => {
	await db.records.add(await placed({ id: "trip", people: ["Sam"], location: "Home", to_location: "Changi" }))
	const backup = await exportData()
	expect(backup.version).toBe(10)
	const old = JSON.parse(JSON.stringify(backup))
	old.version = 8
	old.tables.locations = undefined
	old.tables.records = old.tables.records.map(
		({ location_id: _, to_location_id: _to, ...row }: RecordRow) => ({
			...row,
			people: "Sam & Alex",
			location: "Home",
		}),
	)
	const parsed = parseImportFile(JSON.stringify(old))
	const home = (parsed.tables.locations as { id: string; name: string }[]).find(
		row => row.name === "Home",
	)
	expect(parsed.tables.records).toMatchObject([
		{ id: "trip", people: ["Sam & Alex"], location_id: home?.id, to_location_id: null },
	])
	// Text the upgrade cannot split stays one Place, commas and all, and still restores.
	old.tables.records[0].location = "Din Tai Fung, Paradigm Mall"
	const kept = parseImportFile(JSON.stringify(old))
	expect(kept.tables.locations).toContainEqual(
		expect.objectContaining({ name: "Din Tai Fung, Paradigm Mall", type: "place" }),
	)

	await importData(backup)
	expect(await getRecord("trip")).toMatchObject({ location: "Home", to_location: "Changi" })
	const missing = JSON.parse(JSON.stringify(backup))
	missing.tables.locations = []
	expect(() => parseImportFile(JSON.stringify(missing))).toThrow("missing Location")
	const text = JSON.parse(JSON.stringify(backup))
	text.tables.records[0].location = "Home"
	expect(() => parseImportFile(JSON.stringify(text))).toThrow("invalid Record People or Location")
})

test("a Record saves its people once each and both ends of a trip, or one place", async () => {
	const base = { title: "Taxi", amount: -20, datetime: "2026-10-01T09:00", category_id: "c" }
	expect(await errorsOf(createRecord({ ...base, location: " ", to_location: " " }))).toEqual({
		location: ["Enter where this started."],
		to_location: ["Enter where this ended."],
	})

	const trip = await createRecord({
		...base,
		people: [" Sam ", "Alex", "Sam", ""],
		location: " Home ",
		to_location: " Changi ",
	})
	expect(await getRecord(trip.id)).toMatchObject({
		people: ["Alex", "Sam"],
		location: "Home",
		to_location: "Changi",
		subtitle: "w/ Alex, Sam @ Home → Changi",
	})
	expect(trip.people).toEqual(["Sam", "Alex"])
	expect(await tree()).toEqual([
		"Changi (place) < Singapore",
		"Home (place) < Singapore",
		"Singapore (city) < Singapore",
		"Singapore (country)",
	])

	// Turning the switch off sends no "to", the place stays optional, and unused Locations go.
	await updateRecord(trip.id, { ...base, people: [], location: "", to_location: null })
	expect(await db.records.get(trip.id)).toMatchObject({
		people: [],
		location_id: null,
		to_location_id: null,
	})
	expect(await db.locations.count()).toBe(0)
})

test("typed parts match the Locations that exist, by name and from the outside in", async () => {
	const base = { amount: -25, datetime: "2026-10-01T14:00", category_id: "c" }
	const climb = await getRecord(
		(
			await createRecord({
				...base,
				title: "Climbing",
				location: "Camp5,Paradigm Mall , Johor Bahru,malaysia",
			})
		).id,
	)
	expect(climb.location).toBe("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(climb.location_parts.map(part => part.type)).toEqual(["place", "area", "city", "country"])
	expect(climb.subtitle).toBe("@ Camp5, Paradigm Mall")

	const taxi = await createRecord({
		...base,
		title: "Grab Ride",
		location: "Home, Bukit Timah, Singapore",
		to_location: "Paradigm Mall, Johor Bahru, Malaysia",
	})
	expect(await getRecord(taxi.id)).toMatchObject({
		location: "Home, Bukit Timah",
		to_location: "Paradigm Mall, Johor Bahru, Malaysia",
		subtitle: "@ Home, Bukit Timah → Paradigm Mall",
	})

	// The same shop at two branches is two Locations; a branch alone finds the one nearby.
	await createRecord({ ...base, title: "Lunch", location: "McDonald's, East Coast Park" })
	await createRecord({ ...base, title: "Lunch", location: "McDonald's, Bedok" })
	const park = await createRecord({ ...base, title: "Walk", location: "East Coast Park" })
	expect((await getRecord(park.id)).location_parts).toMatchObject([{ name: "East Coast Park", type: "area" }])
	expect((await tree()).filter(row => row.startsWith("McDonald's"))).toEqual([
		"McDonald's (place) < Bedok",
		"McDonald's (place) < East Coast Park",
	])

	// A place that something is put inside becomes an Area.
	await createRecord({ ...base, title: "Shopping", location: "Jewel" })
	await createRecord({ ...base, title: "Burger", location: "Shake Shack, Jewel" })
	expect(await tree()).toContain("Jewel (area) < Singapore")

	expect(
		await errorsOf(createRecord({ ...base, title: "Deep", location: "A, B, C, Johor Bahru, Malaysia" })),
	).toEqual({ location: ["Use at most four parts: Place, Area, City and Country."] })
})

test("search and the Location filter reach a Record through either end and any outer Location", async () => {
	await db.records.bulkAdd([
		await placed({ id: "trip", people: ["Sam", "Alex"], location: "Home", to_location: "Changi" }),
		await placed({ id: "other", people: ["Jo"], location: "Bugis" }),
		await placed({ id: "climb", location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia" }),
		await placed({
			id: "taxi",
			location: "Home",
			to_location: "Paradigm Mall, Johor Bahru, Malaysia",
		}),
	])
	expect((await listRecords({ query: "alex" })).map(r => r.id)).toEqual(["trip"])
	expect((await listRecords({ query: "changi" })).map(r => r.id)).toEqual(["trip"])
	expect((await listRecords({ location: await idOf("Paradigm Mall") })).map(r => r.id).sort()).toEqual([
		"climb",
		"taxi",
	])
	expect((await listRecords({ location: await idOf("Home") })).map(r => r.id).sort()).toEqual([
		"taxi",
		"trip",
	])
	expect((await recordCompletions()).people).toEqual(["Alex", "Jo", "Sam"])

	const { nodes, home } = await listLocationTree()
	const node = (name: string) => nodes.find(n => n.name === name && !(name === "Singapore" && n.type === "city"))
	expect(home).toEqual({
		country: await idOf("Singapore", "country"),
		city: await idOf("Singapore", "city"),
	})
	expect(node("Singapore")).toMatchObject({ type: "country", count: 3, hidden: true })
	expect(node("Malaysia")).toMatchObject({ count: 2, hidden: false })
	expect(node("Paradigm Mall")).toMatchObject({
		count: 2,
		text: "Paradigm Mall, Johor Bahru, Malaysia",
	})
	// Parents come before their children, busiest first.
	expect(nodes.map(n => n.name).indexOf("Johor Bahru")).toBeLessThan(
		nodes.map(n => n.name).indexOf("Camp5"),
	)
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
		await decided(`HAWKER ${day}`, { title: "Dinner", people: ["Sam", "Alex"] }, `2026-10-${day} 19:00`)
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

test("every Location is offered as typed, and a typed shop continues into known outer Locations", async () => {
	await db.records.bulkAdd([
		await placed({
			id: "climb",
			title: "Climbing",
			location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia",
			datetime: "2026-10-01 14:00",
		}),
		await placed({
			id: "taxi",
			title: "Grab Ride",
			location: "Home, Bukit Timah",
			to_location: "Paradigm Mall, Johor Bahru, Malaysia",
			datetime: "2026-10-01 13:30",
		}),
		await placed({
			id: "other-mall",
			title: "Coffee",
			location: "Paradigm Mall, Petaling Jaya, Malaysia",
			datetime: "2026-10-02 10:00",
		}),
	])

	const { locations } = await recordCompletions()
	const texts = locations.map(option => option.text)
	for (const text of [
		"Camp5, Paradigm Mall, Johor Bahru, Malaysia",
		"Paradigm Mall, Johor Bahru, Malaysia",
		"Johor Bahru, Malaysia",
		"Malaysia",
		"Home, Bukit Timah",
		"Bukit Timah",
	])
		expect(texts).toContain(text)
	expect(locations.find(option => option.text === "Bukit Timah")?.parts).toMatchObject([
		{ name: "Bukit Timah", type: "area" },
	])

	// Typing "Paradigm" puts the mall itself ahead of a venue inside it.
	expect(locationInputSuggestions("Paradigm", texts).slice(0, 2)).toEqual([
		"Paradigm Mall, Johor Bahru, Malaysia",
		"Paradigm Mall, Petaling Jaya, Malaysia",
	])
	// A new shop and a comma continue into outer Locations that start with the next part only.
	const continuations = locationInputSuggestions("Din Tai Fung, Par", texts)
	expect(continuations[0]).toBe("Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia")
	expect(continuations).not.toContain("Din Tai Fung, Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	// A next part of several words still matches from its start.
	expect(locationInputSuggestions("Din Tai Fung, Paradigm M", texts)).toEqual([
		"Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia",
		"Din Tai Fung, Paradigm Mall, Petaling Jaya, Malaysia",
	])

	// Same-day activity surfaces both the venue and its outer Location for another Record that day.
	const { ranked } = await recordSuggestions({ statementIds: [], datetime: "2026-10-01T17:00" })
	expect(ranked.location).toContain("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(ranked.location).toContain("Paradigm Mall, Johor Bahru, Malaysia")
})

test("the Locations editor renames, retypes, moves and merges, carrying Records and Statement Rules", async () => {
	await db.records.bulkAdd([
		await placed({ id: "climb", location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia" }),
		await placed({ id: "flight", location: "Bugis", to_location: "Changi" }),
		await placed({ id: "coffee", location: "Starbucks, Changi Airport" }),
		await placed({ id: "latte", location: "Starbucks, Changi" }),
		await placed({ id: "walk", location: "Bukit Timah" }),
	])
	const rule = (from: string, to: string | null) => ({
		name: from,
		enabled: true,
		conditions: { mode: "all" as const, items: [{ operator: "contains" as const, value: from }] },
		actions: { location: { value: { from, to } } },
	})
	await saveStatementRule(rule("Paradigm Mall, Johor Bahru, Malaysia", null))
	await saveStatementRule(rule("Bugis", "Changi"))
	const rules = async () =>
		(await db.statement_rules.toArray()).map(r => r.actions.location?.value).sort((a, b) => (a?.from ?? "").localeCompare(b?.from ?? ""))
	const id = async (name: string) => (await idOf(name)) ?? ""

	await renameLocation(await id("Paradigm Mall"), " Paradigm JB ")
	expect((await getRecord("climb")).location).toBe("Camp5, Paradigm JB, Johor Bahru, Malaysia")
	expect(await errorsOf(renameLocation(await id("Bugis"), "bukit timah"))).toEqual({
		name: ["Bukit Timah is already there. Merge them instead."],
	})
	// Only a Place keeps commas, as upgraded text the app could not split does.
	expect(await errorsOf(renameLocation(await id("Paradigm JB"), "Paradigm, JB"))).toEqual({
		name: ["Leave commas out of a name."],
	})
	await renameLocation(await id("Bugis"), "Bugis, Exit B")
	expect(await idOf("Bugis, Exit B", "place")).toBeTruthy()
	await renameLocation(await id("Bugis, Exit B"), "Bugis")

	await changeLocationType(await id("Bukit Timah"), "area")
	expect((await getRecord("walk")).location_parts).toMatchObject([{ type: "area" }])
	expect(await errorsOf(changeLocationType(await id("Paradigm JB"), "country"))).toEqual({
		type: ["A country cannot sit inside a city."],
	})
	expect(await errorsOf(changeLocationType(await id("Paradigm JB"), "place"))).toEqual({
		type: ["What sits inside Paradigm JB must be smaller than a place."],
	})

	await moveLocation(await id("Bugis"), await id("Bukit Timah"))
	expect((await getRecord("flight")).location).toBe("Bugis, Bukit Timah")
	expect(await errorsOf(moveLocation(await id("Bukit Timah"), await id("Bugis")))).toEqual({
		parent_id: ["Choose a Location outside this one."],
	})

	// Two spellings of one place: Records, same-named shops and rules all follow the merge.
	await mergeLocation(await id("Changi"), await id("Changi Airport"))
	expect(await idOf("Changi")).toBeUndefined()
	expect(await getRecord("flight")).toMatchObject({ to_location: "Changi Airport" })
	expect((await getRecord("latte")).location_id).toBe((await getRecord("coffee")).location_id)
	expect((await tree()).filter(row => row.startsWith("Starbucks"))).toEqual([
		"Starbucks (place) < Changi Airport",
	])
	expect(await rules()).toEqual([
		{ from: "Bugis, Bukit Timah", to: "Changi Airport" },
		{ from: "Paradigm JB, Johor Bahru, Malaysia", to: null },
	])
	expect(await errorsOf(mergeLocation(await id("Johor Bahru"), await id("Camp5")))).toEqual({
		target_id: ["Choose a Location outside this one."],
	})
})

test("the default country and city stay hidden, and changing them keeps Records and rules in place", async () => {
	expect(await getSettings()).toMatchObject({
		default_location_country: "Singapore",
		default_location_city: "Singapore",
	})
	await db.records.bulkAdd([
		await placed({ id: "climb", location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia" }),
		await placed({ id: "bugis", location: "Bugis" }),
	])
	await saveStatementRule({
		name: "Climb",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "camp" }] },
		actions: { location: { value: { from: "Camp5, Paradigm Mall, Johor Bahru, Malaysia", to: null } } },
	})
	const settings = await getSettings()

	expect(
		await errorsOf(updateSettings({ ...settings, default_location_country: "Narnia" })),
	).toEqual({ default_location_country: ["Choose a country from the list."] })

	await updateSettings({ ...settings, default_location_country: "malaysia", default_location_city: "Johor Bahru" })
	expect(await getSettings()).toMatchObject({
		default_location_country: "Malaysia",
		default_location_city: "Johor Bahru",
	})
	expect((await getRecord("climb")).location).toBe("Camp5, Paradigm Mall")
	// Singapore's city shares its country's name, so it stays hidden away from home too.
	expect((await getRecord("bugis")).location).toBe("Bugis, Singapore")
	expect((await db.statement_rules.toArray())[0]?.actions.location?.value).toEqual({
		from: "Camp5, Paradigm Mall",
		to: null,
	})
	// New text now lands under the new defaults.
	const mall = await createRecord({
		title: "Dinner",
		amount: -30,
		datetime: "2026-10-02T19:00",
		category_id: "c",
		location: "Din Tai Fung, Paradigm Mall",
	})
	expect((await getRecord(mall.id)).location_parts.map(part => part.name)).toEqual(["Din Tai Fung", "Paradigm Mall"])
	expect((await db.records.get(mall.id))?.location_id).toBe(await idOf("Din Tai Fung"))
	expect((await tree()).filter(row => row.startsWith("Paradigm"))).toEqual([
		"Paradigm Mall (area) < Johor Bahru",
	])
})

test("a list row shows the first two levels or the last two, never the middle pair", () => {
	const part = (name: string, type: "place" | "area" | "city" | "country") => ({ id: name, name, type })
	const full = [
		part("Camp5", "place"),
		part("Paradigm Mall", "area"),
		part("Johor Bahru", "city"),
		part("Malaysia", "country"),
	]
	const mall = full.slice(1)
	const city = [part("Phuket", "city"), part("Thailand", "country")]
	expect(partsText(shortParts(full))).toBe("Camp5, Paradigm Mall")
	expect(partsText(shortParts(mall))).toBe("Paradigm Mall")
	expect(partsText(shortParts(city))).toBe("Phuket, Thailand")
	expect(partsText(shortParts([part("Thailand", "country")]))).toBe("Thailand")
	// The preview still leads with the innermost part and lists the rest beneath it.
	expect(partsText(headlineParts(city))).toBe("Phuket")
	expect(partsText(headlineParts(mall))).toBe("Paradigm Mall")
})

test("old Location text loses only a plain Country or City, whatever order or separator it used", () => {
	const sg = { country: "Singapore", city: "Singapore" }
	const read = (text: string, defaults = sg) => legacyLocation(text, defaults)
	expect(read("McDonald's, Bedok")).toEqual({ place: "McDonald's, Bedok", city: null, country: null })
	expect(read("Bedok, Singapore")).toEqual({ place: "Bedok", city: null, country: "Singapore" })
	expect(read("Singapore, Singapore")).toEqual({ place: null, city: "Singapore", country: "Singapore" })
	expect(read("Phuket, Thailand")).toEqual({ place: null, city: "Phuket", country: "Thailand" })
	// A city the list puts in one country brings that country along.
	expect(read("Patong Beach, Phuket")).toEqual({
		place: "Patong Beach",
		city: "Phuket",
		country: "Thailand",
	})
	// Singapore keeps only its capital on the list, so its estates stay in the Place.
	expect(read("Kopitiam, Bukit Timah")).toEqual({
		place: "Kopitiam, Bukit Timah",
		city: null,
		country: null,
	})
	// Written outer to inner, or with other separators, the rest is still kept exactly as typed.
	expect(read("Malaysia, Johor Bahru, Camp5")).toEqual({
		place: "Camp5",
		city: "Johor Bahru",
		country: "Malaysia",
	})
	expect(read("japan | Tokyo  |  Shibuya Sky")).toEqual({
		place: "Shibuya Sky",
		city: "Tokyo",
		country: "Japan",
	})
	expect(read("Home - Bukit Timah")).toEqual({ place: "Home - Bukit Timah", city: null, country: null })
	expect(read("Thailand")).toEqual({ place: null, city: null, country: "Thailand" })
	// A default city that is not a country name is plain too.
	expect(read("Bangsar, Kuala Lumpur", { country: "Malaysia", city: "Kuala Lumpur" })).toEqual({
		place: "Bangsar",
		city: "Kuala Lumpur",
		country: null,
	})
})

test("typed text finds its City on the city list, and a preview shows each level without storing it", async () => {
	await at("McDonald's, Bedok")
	const index = await loadLocations()
	const before = await tree()
	const levels = (text: string) => {
		const result = index.preview(text)
		if (typeof result === "string") return result
		return Object.fromEntries(
			Object.entries(result.levels).map(([type, level]) => [
				type,
				`${level?.name}${level?.isNew ? " (new)" : ""}${level?.hidden ? " (hidden)" : ""}`,
			]),
		)
	}
	expect(levels("Phuket, Thailand")).toEqual({ city: "Phuket (new)", country: "Thailand (new)" })
	expect(levels("Bangkok Airport, Thailand")).toEqual({
		place: "Bangkok Airport (new)",
		country: "Thailand (new)",
	})
	expect(levels("Patong Beach, Phuket")).toEqual({
		place: "Patong Beach (new)",
		city: "Phuket (new)",
		country: "Thailand (new)",
	})
	expect(levels("McDonald's, Bedok")).toEqual({
		place: "McDonald's",
		area: "Bedok",
		city: "Singapore (hidden)",
		country: "Singapore (hidden)",
	})
	expect(levels("Kopitiam, Bedok")).toEqual({
		place: "Kopitiam (new)",
		area: "Bedok",
		city: "Singapore (hidden)",
		country: "Singapore (hidden)",
	})
	expect(levels("A, B, C, D, E")).toBe("Use at most four parts: Place, Area, City and Country.")
	// Previewing stores nothing and leaves every type as it was.
	expect(await tree()).toEqual(before)

	await at("Patong Beach, Phuket")
	await at("Jungceylon, Patong, Phuket, Thailand")
	expect((await tree()).filter(row => !row.includes("Singapore") && !row.includes("Bedok"))).toEqual([
		"Jungceylon (place) < Patong",
		"Patong (area) < Phuket",
		"Patong Beach (place) < Phuket",
		"Phuket (city) < Thailand",
		"Thailand (country)",
	])
})
