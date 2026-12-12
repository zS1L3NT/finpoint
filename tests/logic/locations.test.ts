import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import {
	headlineParts,
	type LocationPart,
	locationInputSuggestions,
	locationLabel,
	partsText,
	shortParts,
} from "@/lib/locations"
import { listLocationTree, loadLocations } from "@/logic/locations"
import { deleteRecord, getRecord, recordCompletions } from "@/logic/records"
import { getSettings, updateSettings } from "@/logic/settings"
import { listStatementRules, saveStatementRule } from "@/logic/statement-rules"
import { recordSuggestions } from "@/logic/suggestions"
import { ValidationError } from "@/logic/validate"
import { workspace } from "../support/database"
import { createRecord, type TestRecord, updateRecord } from "../support/record-writes"

workspace("empty")

beforeEach(async () => {
	await db.accounts.add({ id: "dbs", name: "DBS", balance: 0, bank: "DBS" })
	await db.categories.add({
		id: "out",
		name: "Out",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

const save = (title: string, location: string, extra: Partial<TestRecord> = {}) =>
	createRecord({
		title,
		amount: -25,
		datetime: "2026-10-01T14:00",
		categoryId: "out",
		location,
		...extra,
	})
/** Each Location as `name (type) < parent`, so a test reads the tree at a glance. */
async function tree() {
	const { nodes } = await listLocationTree()
	const name = new Map(nodes.map(n => [n.id, n.name]))
	return nodes
		.map(n => `${n.name} (${n.type})${n.parent_id ? ` < ${name.get(n.parent_id)}` : ""}`)
		.sort()
}
async function refusal(run: Promise<unknown>) {
	try {
		await run
	} catch (error) {
		if (error instanceof ValidationError) return error.errors
		throw error
	}
	return {}
}

test("Location tree: typed parts become Place, Area, City and Country with parents, one name can sit under several parents, and the city list types Cities (D-069)", async () => {
	await save("Lunch", "McDonald's, East Coast Park")
	await save("Lunch", "McDonald's, Jurong")
	await save("Beach", "Phuket, Thailand")
	await save("Climbing", "Camp5, Paradigm Mall, Johor Bahru, Malaysia")

	expect(await tree()).toEqual([
		"Camp5 (place) < Paradigm Mall",
		"East Coast Park (area) < Singapore",
		"Johor Bahru (city) < Malaysia",
		"Jurong (area) < Singapore",
		"Malaysia (country)",
		"McDonald's (place) < East Coast Park",
		"McDonald's (place) < Jurong",
		"Paradigm Mall (area) < Johor Bahru",
		"Phuket (city) < Thailand",
		"Singapore (city) < Singapore",
		"Singapore (country)",
		"Thailand (country)",
	])
	// Four parts at most: there is no Region level.
	expect(await refusal(save("Deep", "A, B, C, Johor Bahru, Malaysia"))).toEqual({
		location: ["Use at most four parts: Place, Area, City and Country."],
	})
})

test("Location: typed parts match existing Locations by name from the outside in, and a Place becomes an Area once something is inside it", async () => {
	const climb = await getRecord(
		await save("Climbing", "Camp5,Paradigm Mall , Johor Bahru,malaysia"),
	)
	expect(climb.location).toBe("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(climb.location_parts.map(part => part.type)).toEqual([
		"place",
		"area",
		"city",
		"country",
	])
	expect(climb.subtitle).toBe("@ Camp5, Paradigm Mall")

	const taxi = await getRecord(
		await save("Grab Ride", "Home, Bukit Timah, Singapore", {
			toLocation: "Paradigm Mall, Johor Bahru, Malaysia",
		}),
	)
	expect(taxi).toMatchObject({
		location: "Home, Bukit Timah",
		to_location: "Paradigm Mall, Johor Bahru, Malaysia",
		subtitle: "@ Home, Bukit Timah → Paradigm Mall",
	})
	expect(taxi.to_location_parts[0]?.id).toBe(climb.location_parts[1]?.id)

	// A branch alone finds the Area that already exists.
	await save("Lunch", "McDonald's, East Coast Park")
	const park = await getRecord(await save("Walk", "East Coast Park"))
	expect(park.location_parts).toMatchObject([{ name: "East Coast Park", type: "area" }])

	// Typed alone, Serangoon is a Place; the preview of something inside it already shows it as
	// the Area, and saving makes it one, its own Records moving with it.
	const errand = await save("Errand", "Serangoon")
	expect(await tree()).toContain("Serangoon (place) < Singapore")
	const nex = (await loadLocations()).preview("NEX, Serangoon")
	expect(typeof nex === "string" ? nex : nex.levels.area).toEqual({
		name: "Serangoon",
		isNew: false,
		hidden: false,
	})
	await save("Shopping", "NEX, Serangoon")
	expect(await tree()).toContain("Serangoon (area) < Singapore")
	expect(await tree()).toContain("NEX (place) < Serangoon")
	expect((await getRecord(errand)).location_parts).toMatchObject([
		{ name: "Serangoon", type: "area" },
	])
})

test("Location preview: typed text finds its City on the city list and shows each level without storing anything", async () => {
	await save("Lunch", "McDonald's, Bedok")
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
	expect(await tree()).toEqual(before)

	await save("Beach", "Patong Beach, Phuket")
	await save("Mall", "Jungceylon, Patong, Phuket, Thailand")
	expect(
		(await tree()).filter(row => !row.includes("Singapore") && !row.includes("Bedok")),
	).toEqual([
		"Jungceylon (place) < Patong",
		"Patong (area) < Phuket",
		"Patong Beach (place) < Phuket",
		"Phuket (city) < Thailand",
		"Thailand (country)",
	])
})

test("Location display: a list row shows the first two or the last two levels, never the middle pair, and the preview leads with the innermost", () => {
	const part = (name: string, type: LocationPart["type"]): LocationPart => ({
		id: name,
		name,
		type,
	})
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
	expect(partsText(headlineParts(city))).toBe("Phuket")
	expect(partsText(headlineParts(mall))).toBe("Paradigm Mall")
	expect(partsText([])).toBeNull()
})

test("Location completions: every Location is offered as typed, and typing a shop continues into known outer Locations", async () => {
	await save("Climbing", "Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	await save("Grab Ride", "Home, Bukit Timah", {
		toLocation: "Paradigm Mall, Johor Bahru, Malaysia",
		datetime: "2026-10-01T13:30",
	})
	await save("Coffee", "Paradigm Mall, Petaling Jaya, Malaysia", { datetime: "2026-10-02T10:00" })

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

	// "Paradigm" puts the malls ahead of a venue inside one.
	expect(locationInputSuggestions("Paradigm", texts).slice(0, 2)).toEqual([
		"Paradigm Mall, Johor Bahru, Malaysia",
		"Paradigm Mall, Petaling Jaya, Malaysia",
	])
	// A new shop and a comma continue into outer Locations that start with the next part.
	const continuations = locationInputSuggestions("Din Tai Fung, Par", texts)
	expect(continuations[0]).toBe("Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia")
	expect(continuations).not.toContain("Din Tai Fung, Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(locationInputSuggestions("Din Tai Fung, Paradigm M", texts)).toEqual([
		"Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia",
		"Din Tai Fung, Paradigm Mall, Petaling Jaya, Malaysia",
	])

	// Same-day activity offers both the venue and its outer Location for another Record that day.
	const { ranked } = await recordSuggestions({ statementIds: [], datetime: "2026-10-01T17:00" })
	expect(ranked.location).toContain("Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	expect(ranked.location).toContain("Paradigm Mall, Johor Bahru, Malaysia")
})

test("Location suggestion: only ever one Location or a from-to pair, never a third (D-071)", async () => {
	const decided = async (day: string, location: string, toLocation?: string) => {
		const id = `grab-${day}`
		await db.statements.add({
			id,
			account_id: "dbs",
			description: "GRAB RIDE",
			datetime: `2026-10-${day} 09:00`,
			amount: -15,
			index: 0,
			is_pending: 0,
		})
		await createRecord({
			title: "Grab Ride",
			amount: -15,
			datetime: `2026-10-${day}T09:00`,
			categoryId: "out",
			location,
			...(toLocation ? { toLocation } : {}),
			allocations: [{ statementId: id, amount: -15 }],
		})
	}
	for (const day of ["01", "02", "03"]) await decided(day, "Home", "Office")
	await decided("04", "Home")
	await decided("05", "Gym", "Pool")
	await db.statements.add({
		id: "next",
		account_id: "dbs",
		description: "GRAB RIDE",
		datetime: "2026-10-06 09:00",
		amount: -15,
		index: 0,
		is_pending: 0,
	})

	const { chips } = await recordSuggestions({ statementIds: ["next"] })
	// What a chip does: the Record form puts `from` in Location and `to` in To Location, and the
	// chip reads `from → to`. Other fields on the value are not shown or applied.
	const applied = chips
		.filter(c => c.field === "location")
		.map(c => {
			const { from, to } = c.value as { from: string; to: string | null }
			return { location: from, to_location: to ?? "", label: locationLabel(from, to) }
		})
	expect(applied[0]).toEqual({ location: "Home", to_location: "Office", label: "Home → Office" })
	// Each chip is a place someone saved whole: one Location, or one from-to pair. Never a third
	// Location, and never the start of one trip with the end of another.
	const saved = [
		{ location: "Home", to_location: "Office", label: "Home → Office" },
		{ location: "Home", to_location: "", label: "Home" },
		{ location: "Gym", to_location: "Pool", label: "Gym → Pool" },
	]
	for (const chip of applied) expect(saved).toContainEqual(chip)
})

test("Location tree: counts each Record once at every level it reaches, lists parents first and busiest first, and hides the defaults", async () => {
	expect(await listLocationTree()).toEqual({ nodes: [], home: { country: null, city: null } })
	await save("Dinner", "Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia")
	await save("Movie", "GSV, Paradigm Mall, Johor Bahru, Malaysia")
	// Both ends inside one mall still count once for it.
	await save("Walk", "GSV, Paradigm Mall, Johor Bahru, Malaysia", {
		toLocation: "Din Tai Fung, Paradigm Mall, Johor Bahru, Malaysia",
	})
	await save("Lunch", "Bugis")
	await save("No place", "", {})

	const { nodes, home } = await listLocationTree()
	const row = (name: string, type?: string) => {
		const n = nodes.find(n => n.name === name && (!type || n.type === type))
		return n && { count: n.count, hidden: n.hidden, text: n.text }
	}
	expect(nodes.map(n => n.name)).toEqual([
		"Malaysia",
		"Johor Bahru",
		"Paradigm Mall",
		// Two Records each: a tie reads alphabetically.
		"Din Tai Fung",
		"GSV",
		"Singapore",
		"Singapore",
		"Bugis",
	])
	expect(row("Malaysia")).toEqual({ count: 3, hidden: false, text: "Malaysia" })
	expect(row("Paradigm Mall")).toEqual({
		count: 3,
		hidden: false,
		text: "Paradigm Mall, Johor Bahru, Malaysia",
	})
	expect(row("GSV")).toEqual({
		count: 2,
		hidden: false,
		text: "GSV, Paradigm Mall, Johor Bahru, Malaysia",
	})
	expect(row("Din Tai Fung")?.count).toBe(2)
	expect(row("Singapore", "country")).toEqual({ count: 1, hidden: true, text: "Singapore" })
	expect(row("Bugis")).toEqual({ count: 1, hidden: false, text: "Bugis" })
	expect(home.country).toBe(nodes.find(n => n.name === "Singapore" && n.type === "country")?.id)
	expect(home.city).toBe(nodes.find(n => n.name === "Singapore" && n.type === "city")?.id)
	expect(nodes.find(n => n.name === "Bugis")?.parent_id).toBe(home.city)
})

test("Location tree: a Location no Record uses and nothing sits inside goes, with any outer ones left empty", async () => {
	const names = async () => (await listLocationTree()).nodes.map(n => n.name).sort()
	const cafe = await save("Coffee", "Tiny Cafe, Paradigm Mall, Johor Bahru, Malaysia")
	const mall = await save("Shopping", "Paradigm Mall, Johor Bahru, Malaysia")
	const home = await save("Nap", "Home")
	// Moving the cafe Record away leaves the mall, which another Record uses.
	await updateRecord(cafe, {
		title: "Coffee",
		amount: -25,
		datetime: "2026-10-01T14:00",
		categoryId: "out",
		location: "Home",
	})
	expect(await names()).toEqual([
		"Home",
		"Johor Bahru",
		"Malaysia",
		"Paradigm Mall",
		"Singapore",
		"Singapore",
	])
	await deleteRecord(mall)
	expect(await names()).toEqual(["Home", "Singapore", "Singapore"])
	await deleteRecord(home)
	expect(await names()).toEqual(["Home", "Singapore", "Singapore"])
	await deleteRecord(cafe)
	expect(await names()).toEqual([])
})

test("Location tree: siblings with as many Records read alphabetically, whatever order they were made in", async () => {
	await save("Zoo", "Zoo, Mandai")
	await save("Aquarium", "Aquarium, Mandai")
	await save("Bird park", "Bird Park, Mandai")
	await save("Bird show", "Bird Park, Mandai")
	const { nodes } = await listLocationTree()
	const mandai = nodes.find(n => n.name === "Mandai")?.id
	expect(nodes.filter(n => n.parent_id === mandai).map(n => n.name)).toEqual([
		"Bird Park",
		"Aquarium",
		"Zoo",
	])
})

test("Location defaults: moving home rewrites each Statement Rule's places so they still name the same Locations", async () => {
	const lunch = await save("Lunch", "Bugis")
	await save("Climb", "Paradigm Mall, Johor Bahru, Malaysia")
	const rule = (name: string, actions: Parameters<typeof saveStatementRule>[0]["actions"]) =>
		saveStatementRule({
			name,
			enabled: true,
			conditions: { mode: "all", items: [{ operator: "contains", value: name }] },
			actions,
		})
	await rule("Trip", {
		location: { value: { from: "Bugis", to: "Paradigm Mall, Johor Bahru, Malaysia" } },
	})
	await rule("Mall", {
		location: { value: { from: "Paradigm Mall, Johor Bahru, Malaysia", to: null } },
	})
	await rule("Title only", { title: { value: "Coffee" } })
	await updateSettings({
		...(await getSettings()),
		default_location_country: "Malaysia",
		default_location_city: "Johor Bahru",
	})
	const actions = new Map((await listStatementRules()).map(r => [r.name, r.actions]))
	expect(actions.get("Trip")?.location?.value).toEqual({
		from: "Bugis, Singapore",
		to: "Paradigm Mall",
	})
	expect(actions.get("Mall")?.location?.value).toEqual({ from: "Paradigm Mall", to: null })
	expect(actions.get("Title only")).toEqual({ title: { value: "Coffee" } })
	expect((await getRecord(lunch)).location).toBe("Bugis, Singapore")
})
