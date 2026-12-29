import { describe, expect, test } from "bun:test"
import Dexie, { liveQuery } from "dexie"
import { DateTime } from "luxon"
import { type AllocationRow, db, type RecordRow, type StatementRow } from "@/data/db"
import { exportData } from "@/data/export-import"
import { locationInputSuggestions } from "@/lib/locations"
import { listRecords } from "@/logic/records"
import { suggestedStatementRules } from "@/logic/rule-suggestions"
import { descriptionTokens } from "@/logic/similarity"
import { saveStatementRule } from "@/logic/statement-rules"
import { suggestionAccuracy } from "@/logic/suggestion-accuracy"
import { prepareSuggestions, recordSuggestions, similarStatements } from "@/logic/suggestions"
import { importWorkspace, loadDemoWorkspace } from "@/logic/workspace"
import { workspace } from "../support/database"
import { createMatchingRecords, createRecord } from "../support/record-writes"
import { record as recordAnswers, serialize } from "../support/suggestions-recording"
import recorded from "./suggestions.base.json"

// Today is 15 October 2026 (NOW). Each test starts from a workspace with one Account, four
// Categories and a Recurring Monthly Budget, and adds the history it learns from.
const category = (id: string, name: string, budget: string | null = null) => ({
	id,
	name,
	icon: "circle",
	color: "#000000",
	parent_category_id: null,
	analytics_treatment: "spending",
	default_monthly_budget_id: budget,
})
workspace("empty", {
	accounts: [{ id: "a", name: "DBS", opening_balance: 0, closed_at: null, bank: "DBS" }],
	categories: [
		category("transport", "Transport"),
		category("dining", "Dining"),
		category("groceries", "Groceries"),
		category("subscriptions", "Subscriptions"),
		category("bills", "Bills", "recurring"),
	],
	monthly_budgets: [
		{ id: "recurring", name: "Recurring", color: "#123456", display_order: 1, archived: false },
	],
})

let ids = 0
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
const record = (overrides: Partial<RecordRow> = {}): RecordRow => ({
	id: `r${++ids}`,
	title: "Grab Ride",
	people: [],
	location_id: null,
	to_location_id: null,
	description: null,
	datetime: "2026-10-01 12:00",
	amount: -15,
	category_id: "transport",
	treatment_choice: { kind: "category" },
	monthly_budget_choice: { kind: "category" },
	revision: 1,
	...overrides,
})
type Details = Partial<RecordRow> & { location?: string; to?: string }
const place = async (name: string) => {
	const id = `loc-${name}`
	await db.locations.put({ id, name, type: "place", parent_id: null })
	return id
}
/** A past Record's row, with its typed Location (and trip end) stored as top-level places. */
async function placed({ location, to, ...details }: Details): Promise<Partial<RecordRow>> {
	return {
		...details,
		...(location ? { location_id: await place(location) } : {}),
		...(to ? { to_location_id: await place(to) } : {}),
	}
}
/** History: a Statement and the Record the user made from it. */
async function decided(description: string, details: Details, at = "2026-10-01 12:00") {
	const s = statement(description, { datetime: at, amount: details.amount ?? -15 })
	const r = record({ datetime: at, ...(await placed(details)) })
	await db.statements.add(s)
	await db.records.add(r)
	await db.allocations.add({ statement_id: s.id, record_id: r.id, amount: s.amount })
	return { statement: s, record: r }
}
/** A new Statement the user is about to make a Record from. */
async function arrives(description: string, overrides: Partial<StatementRow> = {}) {
	const s = statement(description, overrides)
	await db.statements.add(s)
	return s.id
}
const chip = (chips: { field: string; value: unknown }[], field: string) =>
	chips.filter(c => c.field === field).map(c => c.value)

test("Suggestions: descriptions reduce to letter runs in any script, numbers drop out, and scripts without spaces compare by character pairs", () => {
	expect(descriptionTokens("Grab* A-AWBP8DAGWKCFAV Singapore SGP 25JAN")).toEqual([
		"grab",
		"singapore",
		"sgp",
		"jan",
	])
	expect(descriptionTokens("7ELEVEN 0412")).toEqual(["eleven"])
	expect(descriptionTokens("Café Ñandú")).toEqual(["café", "ñandú"])
	expect(descriptionTokens("麦当劳 中关村")).toEqual(["麦当", "当劳", "中关", "关村"])
})

test("Suggestions: a new merchant behind shared bank wording is not mistaken for a known one", async () => {
	for (let day = 1; day <= 4; day++)
		await decided(
			`NETS QR PAYMENT 61${day}, TO: NOODLE HOUSE`,
			{ title: "Noodles", category_id: "dining" },
			`2026-10-0${day} 12:00`,
		)
	for (let day = 5; day <= 8; day++)
		await decided(
			`NETS QR PAYMENT 61${day}, TO: CORNER GROCER`,
			{ title: "Groceries", category_id: "groceries" },
			`2026-10-0${day} 12:00`,
		)
	const known = await arrives("NETS QR PAYMENT 699, TO: NOODLE HOUSE")
	const fresh = await arrives("NETS QR PAYMENT 698, TO: BICYCLE WORKSHOP")

	expect(chip((await recordSuggestions({ statementIds: [known] })).chips, "title")).toEqual([
		"Noodles",
	])
	expect(chip((await recordSuggestions({ statementIds: [fresh] })).chips, "title")).toEqual([])
})

test("Suggestions: a new Statement gets the details past Records made from similar Statements, with the reason", async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`Grab* A-CODE${day} Singapore SGP`, {}, `2026-10-0${day} 12:00`)
	for (let day = 1; day <= 4; day++)
		await decided(
			"FAIRPRICE-QUEENSTOWN Singapore SGP",
			{ title: "FairPrice Run", category_id: "groceries", amount: -40 },
			`2026-10-0${day} 18:00`,
		)
	const grab = await arrives("Grab* A-AWBP8DAGWKCFAV Singapore SGP", { amount: -18.1 })

	const { chips, ranked } = await recordSuggestions({ statementIds: [grab] })

	expect(chip(chips, "title")).toEqual(["Grab Ride"])
	expect(chip(chips, "category_id")).toEqual(["transport"])
	expect(chips.find(c => c.field === "title")?.reason).toBe(
		"Learned from 4 past Records like “Grab Ride”",
	)
	expect(ranked.title[0]).toBe("Grab Ride")
	expect(ranked.title).not.toContain("FairPrice Run")
})

test("Suggestions: a chosen title leads the Category, while the bank text still leads the place", async () => {
	for (const day of ["01", "02", "03"]) {
		await decided(
			"CAMPUS CAFE",
			{ title: "Coffee", category_id: "dining", location: "Campus" },
			`2026-10-${day} 09:00`,
		)
		await decided(
			"CAMPUS CAFE",
			{ title: "Coffee", category_id: "dining", location: "Campus" },
			`2026-10-${day} 10:00`,
		)
		await decided(
			"CAMPUS CAFE",
			{ title: "Drink", category_id: "groceries", location: "Campus" },
			`2026-10-${day} 19:00`,
		)
		await decided(
			"JUICE STALL",
			{ title: "Drink", category_id: "groceries", location: "Library" },
			`2026-10-${day} 15:00`,
		)
	}
	const query = await arrives("CAMPUS CAFE")

	const { chips } = await recordSuggestions({ statementIds: [query], title: "Drink" })

	expect(chip(chips, "category_id")[0]).toBe("groceries")
	expect(chip(chips, "location")).toEqual([{ from: "Campus", to: null }])
	expect(chips.find(c => c.field === "category_id")?.reason).toBe(
		"Learned from 6 past Records titled “Drink”",
	)
})

test("Suggestions: people named in the bank text come first, even someone only ever recorded in a group", async () => {
	await decided("HOTPOT HOUSE", { title: "Dinner", people: ["Team"] }, "2026-10-01 19:00")
	await decided("KOPITIAM", { title: "Coffee", people: ["Sam", "Alex"] }, "2026-10-02 10:00")
	await decided("KOPITIAM", { title: "Coffee", people: ["Alex"] }, "2026-10-03 10:00")
	const paid = await arrives("HOTPOT HOUSE", { amount: -30 })
	const back = await arrives("ICT Incoming PayNow Ref 1000001, From: TAN ALEX, OTHR", {
		amount: 10,
	})
	const also = await arrives("ICT Incoming PayNow Ref 1000002, From: LEE SAM, OTHR", {
		amount: 10,
	})

	const all = await recordSuggestions({ statementIds: [paid, back, also] })
	expect(all.chips.filter(c => c.field === "people").slice(0, 2)).toEqual([
		{ field: "people", value: "Sam", reason: "Named in the Statement" },
		{ field: "people", value: "Alex", reason: "Named in the Statement" },
	])

	const alone = await recordSuggestions({ statementIds: [back] })
	expect(alone.chips.find(c => c.field === "people")).toEqual({
		field: "people",
		value: "Alex",
		reason: "Named in the Statement",
	})
})

test("Suggestions: a name in the bank text stops leading People once it has proved misleading", async () => {
	for (const day of ["01", "02", "03", "04", "05"])
		await decided("KOPITIAM", { title: "Coffee", people: ["Alex"] }, `2026-01-${day} 10:00`)
	// A bakery that happens to carry the same name, never visited with Alex.
	for (let i = 0; i < 30; i++)
		await decided(
			"ALEX BAKERY",
			{ title: "Bread" },
			DateTime.fromISO("2026-02-01").plus({ days: i }).toFormat("yyyy-MM-dd 09:00"),
		)
	const next = await arrives("ALEX BAKERY", { datetime: "2026-04-01 09:00" })

	const { chips } = await recordSuggestions({ statementIds: [next] })

	expect(chips.filter(c => c.reason === "Named in the Statement")).toEqual([])
})

test("Suggestions: restoring a different workspace with the same counts learns again, so a name in the bank text stops leading People", async () => {
	for (let day = 1; day <= 12; day++)
		await decided(
			"TRANSFER ALICE",
			{ title: "Payment", people: ["Alice"], amount: -10 },
			`2026-09-${String(day).padStart(2, "0")} 12:00`,
		)
	const next = await arrives("NEW PAYMENT ALICE", { amount: -10, datetime: "2026-10-01 12:00" })
	const ask = () => recordSuggestions({ statementIds: [next], datetime: "2026-10-01 12:00" })
	expect(chip((await ask()).chips, "people")).toEqual(["Alice"])

	const backup = JSON.parse(JSON.stringify(await exportData()))
	backup.tables.records.forEach((row: { id: string; people: string[] }, index: number) => {
		row.people = index === 0 ? ["Alice"] : ["Bob"]
	})
	await importWorkspace(JSON.stringify(backup))

	expect((await ask()).chips.filter(c => c.reason === "Named in the Statement")).toEqual([])
})

test("Suggestions: Location leans on the bank text over the typed Title until history says otherwise", async () => {
	for (const [day, location] of [
		["01", "Canteen A"],
		["02", "Canteen A"],
		["03", "Canteen A"],
		["04", "Canteen A"],
		["05", "Canteen B"],
	])
		await decided(
			"FOODCOURT QR PAYMENT",
			{ title: "Chicken rice", location },
			`2026-10-${day} 12:00`,
		)
	for (const day of ["06", "07", "08"])
		await db.records.add(
			record(
				await placed({
					title: "Lunch",
					location: "Canteen B",
					datetime: `2026-10-${day} 12:00`,
				}),
			),
		)
	const next = await arrives("FOODCOURT QR PAYMENT", { datetime: "2026-10-09 12:00" })

	const { chips } = await recordSuggestions({ statementIds: [next], title: "Lunch" })

	expect(chips.find(c => c.field === "location")?.value).toEqual({ from: "Canteen A", to: null })
})

test("Suggestions: a place is only suggested whole, one Location or a trip's two ends together", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			"GRAB RIDE",
			{ title: "Grab Ride", location: "Home", to: "Office" },
			`2026-10-${day} 09:00`,
		)
	await decided("GRAB RIDE", { title: "Grab Ride", location: "Home" }, "2026-10-04 09:00")
	const next = await arrives("GRAB RIDE", { datetime: "2026-10-05 09:00" })

	const { chips, ranked } = await recordSuggestions({ statementIds: [next] })

	expect(chip(chips, "location")).toEqual([
		{ from: "Home", to: "Office" },
		{ from: "Home", to: null },
	])
	expect(ranked.location).toEqual(["Home", "Office"])
})

test("Suggestions: a place whose typed text holds a control character is still suggested whole", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			"KOPITIAM",
			{ title: "Kopi", location: "Stall\u0000 12" },
			`2026-10-${day} 09:00`,
		)
	const next = await arrives("KOPITIAM", { datetime: "2026-10-05 09:00" })

	const { chips } = await recordSuggestions({ statementIds: [next] })

	expect(chip(chips, "location")).toEqual([{ from: "Stall\u0000 12", to: null }])
})

test("Suggestions: people usually recorded together are offered once one of them is chosen", async () => {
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

test("Suggestions: weekly purchases of one amount are not taken for a monthly charge", async () => {
	const today = DateTime.fromISO("2026-10-15")
	for (let week = 12; week >= 1; week--)
		await decided(
			"SWIM CLUB",
			{ title: "Swim", category_id: "bills", amount: -5 },
			today.minus({ weeks: week }).toFormat("yyyy-MM-dd 07:00"),
		)
	const next = await arrives("SWIM CLUB", { datetime: "2026-10-15 07:00", amount: -5 })

	const { chips } = await recordSuggestions({ statementIds: [next] })

	expect(chips.filter(c => c.reason === "Charged every month")).toEqual([])
})

test("Suggestions: a monthly charge suggests the Monthly Budget its Category learned, and nothing without that history", async () => {
	const history = async (categoryId: string) => {
		for (const back of [3, 2, 1])
			await decided(
				`SPOTIFY P${back}23 STOCKHOLM`,
				{ title: "Spotify", category_id: categoryId, amount: -11.98 },
				DateTime.fromISO("2026-10-15")
					.minus({ months: back, days: 8 })
					.toFormat("yyyy-MM-dd 10:00"),
			)
		return arrives("SPOTIFY P0123 STOCKHOLM", { datetime: "2026-10-15 10:00", amount: -11.98 })
	}
	const withBudget = await history("bills")
	expect((await recordSuggestions({ statementIds: [withBudget] })).chips).toContainEqual({
		field: "monthly_budget_id",
		value: "recurring",
		reason: "Charged every month",
	})

	await db.transaction("rw", [db.statements, db.records, db.allocations], async () => {
		for (const table of [db.statements, db.records, db.allocations]) await table.clear()
	})
	const without = await history("subscriptions")
	const { chips } = await recordSuggestions({ statementIds: [without] })
	expect(chips.filter(c => c.reason === "Charged every month")).toEqual([])
})

test("Suggestions: a Statement split across many Records counts less, and blank descriptions still match", async () => {
	const wallet = statement("WALLET TOP-UP", { amount: -100 })
	await db.statements.add(wallet)
	// One top-up paid for four bottles of water; two other top-ups were just top-ups.
	for (const i of [1, 2, 3, 4]) {
		const r = record({ id: `wallet-${i}`, title: "Water", category_id: "dining" })
		await db.records.add(r)
		await db.allocations.add({ statement_id: wallet.id, record_id: r.id, amount: -25 })
	}
	for (const day of ["05", "06"])
		await decided(
			"WALLET TOP-UP",
			{ title: "Travel wallet", category_id: "transport", amount: -100 },
			`2026-10-${day} 12:00`,
		)
	for (const day of ["01", "02"])
		await decided(
			"",
			{ title: "Interest", category_id: "groceries", amount: 0.3 },
			`2026-10-${day} 00:00`,
		)
	const next = await arrives("WALLET TOP-UP", { amount: -100 })
	const interest = await arrives("", { amount: 0.31 })

	expect(chip((await recordSuggestions({ statementIds: [next] })).chips, "title")[0]).toBe(
		"Travel wallet",
	)
	expect(chip((await recordSuggestions({ statementIds: [interest] })).chips, "title")).toEqual([
		"Interest",
	])
})

test("Suggestions: a typed title brings its usual Category, People and place without any Statement", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			`HAWKER ${day}`,
			{ title: "Lunch", category_id: "dining", people: ["Alex"], location: "Maxwell" },
			`2026-10-${day} 12:00`,
		)

	const { chips } = await recordSuggestions({ statementIds: [], title: " lunch " })

	expect(chip(chips, "title")).toEqual([])
	expect(chip(chips, "category_id")).toEqual(["dining"])
	expect(chip(chips, "people")).toEqual(["Alex"])
	expect(chip(chips, "location")).toEqual([{ from: "Maxwell", to: null }])
	expect(chips.find(c => c.field === "people")?.reason).toBe(
		"Learned from 3 past Records titled “Lunch”",
	)
})

test("Suggestions: a field the similar Records mostly left empty gets no chip", async () => {
	for (let day = 1; day <= 5; day++)
		await decided("MRT TOP-UP", { title: "MRT Top-up" }, `2026-10-0${day} 09:00`)
	await decided("MRT TOP-UP", { title: "MRT Top-up", people: ["Sam"] }, "2026-10-06 09:00")
	const query = await arrives("MRT TOP-UP")

	const { chips } = await recordSuggestions({ statementIds: [query] })

	expect(chip(chips, "people")).toEqual([])
	expect(chip(chips, "title")).toEqual(["MRT Top-up"])
})

test("Suggestions: recent decisions outweigh older ones, so a changed habit shows first", async () => {
	for (const month of ["01", "02", "03", "04"])
		await decided(
			"NETFLIX.COM",
			{ title: "Netflix", category_id: "dining" },
			`2025-${month}-01 10:00`,
		)
	for (const month of ["08", "09"])
		await decided(
			"NETFLIX.COM",
			{ title: "Netflix", category_id: "subscriptions" },
			`2026-${month}-01 10:00`,
		)
	const query = await arrives("NETFLIX.COM", { datetime: "2026-10-01 10:00" })

	expect(chip((await recordSuggestions({ statementIds: [query] })).chips, "category_id")[0]).toBe(
		"subscriptions",
	)
})

test("Suggestions: similar allocable Statements are offered and become one Record each", async () => {
	await decided("GRAB SINGAPORE", {}, "2026-10-01 08:00")
	const selected = await arrives("GRAB SINGAPORE", { datetime: "2026-10-02 08:00" })
	const other = await arrives("GRAB SINGAPORE", { datetime: "2026-10-03 21:15", amount: -22.5 })
	await arrives("GRAB SINGAPORE", { amount: 15 })
	await arrives("FAIRPRICE SINGAPORE")
	await arrives("FAIRPRICE SINGAPORE")

	const similar = await similarStatements([selected])
	expect(similar.map(s => s.id)).toEqual([other])

	expect(
		await createMatchingRecords(
			{ title: "Grab Food", categoryId: "dining" },
			similar.map(s => s.id),
		),
	).toBe(1)
	const made = (await listRecords()).filter(r => r.title === "Grab Food")
	expect(made.map(r => [r.amount, r.datetime])).toEqual([[-22.5, "2026-10-03 21:15"]])
	expect(await similarStatements([selected])).toEqual([])
})

test("Suggestions: repeated decisions propose a Statement Rule with its own dry run until a rule covers them, and shared words never form one", async () => {
	for (let day = 1; day <= 9; day++)
		await decided(`Grab* A-CODE${day} Singapore SGP`, {}, `2026-10-0${day} 12:00`)
	await decided("Grab* A-CODEX Singapore SGP", { title: "Grab Food", category_id: "dining" })
	for (let day = 1; day <= 3; day++)
		await decided(`HAWKER STALL ${day} Singapore SGP`, {
			title: "Lunch",
			category_id: "dining",
		})

	const [suggestion, ...rest] = await suggestedStatementRules()

	expect(suggestion).toMatchObject({
		name: "Grab Ride",
		conditions: { mode: "all", items: [{ operator: "contains", value: "Grab" }] },
		actions: { category_id: { value: "transport" }, title: { value: "Grab Ride" } },
		matches: 10,
		agreeing: 9,
	})
	expect(rest.filter(r => r.conditions.items[0]?.value.toLowerCase() === "singapore")).toEqual([])

	await saveStatementRule({
		name: "Grab",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "GRAB" }] },
		actions: { category_id: { value: "transport" } },
	})
	expect((await suggestedStatementRules()).filter(r => r.name === "Grab Ride")).toEqual([])
})

test("Suggestion accuracy: replaying history scores each Record against earlier Records only", async () => {
	await decided("GRAB SINGAPORE", {}, "2026-10-01 08:00")
	await decided("GRAB SINGAPORE", {}, "2026-10-02 08:00")
	await decided(
		"GRAB SINGAPORE",
		{ title: "Grab Food", category_id: "dining" },
		"2026-10-03 08:00",
	)

	const accuracy = await suggestionAccuracy()

	// The first has nothing earlier to learn from, the second follows the first, the third breaks the pattern.
	expect(accuracy.records).toBe(3)
	expect(accuracy.fields.find(f => f.field === "category_id")).toMatchObject({
		hits: 1,
		total: 3,
	})
})

test("Suggestion accuracy: reports a mix-up that keeps coming back", async () => {
	for (const day of ["01", "02", "03"])
		await decided("GRAB SINGAPORE", {}, `2026-10-${day} 08:00`)
	for (const day of ["04", "05", "06"])
		await decided("GRAB SINGAPORE", { category_id: "dining" }, `2026-10-${day} 08:00`)

	const category = (await suggestionAccuracy()).fields.find(f => f.field === "category_id")

	// One wrong guess is noise; the same wrong guess twice is worth showing.
	expect(category?.misses.map(({ offered, actual }) => ({ offered, actual }))).toEqual([
		{ offered: "transport", actual: "dining" },
	])
	expect(category?.misses[0]?.count).toBeGreaterThan(1)
})

test("Suggestion accuracy: a workspace with no Records to replay scores nothing", async () => {
	expect(await suggestionAccuracy()).toMatchObject({ records: 0 })
	await db.records.add(record())
	expect((await suggestionAccuracy()).records).toBe(0)
})

test("Suggestion accuracy: a Record never learns from itself, and one with no Statement is not scored", async () => {
	await decided("GRAB SINGAPORE", {}, "2026-10-01 08:00")
	await db.records.add(record({ datetime: "2026-10-02 08:00" }))

	const accuracy = await suggestionAccuracy()

	expect(accuracy.records).toBe(1)
	expect(accuracy.fields.find(f => f.field === "category_id")).toMatchObject({
		hits: 0,
		total: 1,
	})
})

test("Suggestion accuracy: the newest third is scored once there are enough Records, and every Record before that", async () => {
	const scored = async (count: number) => {
		await db.statements.clear()
		await db.records.clear()
		await db.allocations.clear()
		for (let i = 0; i < count; i++)
			await decided(
				"GRAB SINGAPORE",
				{},
				`2026-08-${String((i % 28) + 1).padStart(2, "0")} 0${i % 9}:00`,
			)
		return (await suggestionAccuracy()).records
	}

	expect(await scored(10)).toBe(10)
	expect(await scored(59)).toBe(59)
	expect(await scored(60)).toBe(20)
})

test("Suggestion accuracy: a chip for a field the Record left empty counts against it", async () => {
	for (const day of ["01", "02", "03"])
		await decided("GRAB SINGAPORE", { location: "Orchard" }, `2026-10-${day} 08:00`)
	await decided("GRAB SINGAPORE", {}, "2026-10-04 08:00")

	const location = (await suggestionAccuracy()).fields.find(f => f.field === "location")

	expect(location).toMatchObject({ total: 3, unwanted: 1 })
})

test("Suggestion accuracy: mix-ups are grouped by what was offered and what was chosen, and only the two most common repeated ones show", async () => {
	for (let day = 1; day <= 20; day++)
		await decided("GRAB SINGAPORE", {}, `2026-09-${String(day).padStart(2, "0")} 08:00`)
	const chosen = [
		"bills",
		"groceries",
		"dining",
		"bills",
		"groceries",
		"dining",
		"groceries",
		"dining",
		"dining",
	]
	for (const [index, category_id] of chosen.entries())
		await decided("GRAB SINGAPORE", { category_id }, `2026-10-${10 + index} 08:00`)

	const category = (await suggestionAccuracy()).fields.find(f => f.field === "category_id")

	// Bills went wrong twice, first; Dining and Groceries more often, so they lead and Bills drops.
	expect(category?.misses).toEqual([
		{ offered: "transport", actual: "dining", count: 4 },
		{ offered: "transport", actual: "groceries", count: 3 },
	])
})

test("Suggestion accuracy: a mix-up that happened once is not shown", async () => {
	for (const day of ["01", "02", "03", "04", "05", "06", "07", "08"])
		await decided("GRAB SINGAPORE", {}, `2026-10-${day} 08:00`)
	for (const [index, category_id] of ["dining", "dining", "dining", "bills"].entries())
		await decided("GRAB SINGAPORE", { category_id }, `2026-10-${10 + index} 08:00`)

	const category = (await suggestionAccuracy()).fields.find(f => f.field === "category_id")

	expect(category?.misses).toEqual([{ offered: "transport", actual: "dining", count: 3 }])
})

test("Suggestion accuracy: a mix-up over a group of people lists every person chosen", async () => {
	for (const day of ["01", "02", "03", "04", "05", "06"])
		await decided("HAWKER CENTRE", { people: ["Alex"] }, `2026-10-${day} 19:00`)
	for (const day of ["10", "11", "12"])
		await decided("HAWKER CENTRE", { people: ["Bo", "Cy"] }, `2026-10-${day} 19:00`)

	const people = (await suggestionAccuracy()).fields.find(f => f.field === "people")

	expect(people).toMatchObject({
		hits: 5,
		total: 9,
		misses: [{ offered: "Alex", actual: "Bo, Cy", count: 3 }],
	})
})

test("Suggestion accuracy: on the demo workspace the first title and Category chip is right more than 80% of the time", {
	timeout: 30_000,
}, async () => {
	await loadDemoWorkspace()

	const { records, fields } = await suggestionAccuracy()
	const rate = (field: string) => {
		const entry = fields.find(f => f.field === field)
		return (entry?.hits ?? 0) / (entry?.total || 1)
	}

	expect(records).toBeGreaterThan(100)
	expect(rate("category_id")).toBeGreaterThan(0.8)
	expect(rate("title")).toBeGreaterThan(0.8)
})

/**
 * Synthetic users with deliberately different habits. Each must get weights that fit their own
 * history: nothing in the learner may assume a particular user. Each replays a few hundred
 * Records, so each gets the benchmark's time budget.
 */
describe("Suggestion weights: follow each user's own habits", () => {
	const seeded = (seed: number) => () => {
		seed = (seed * 1103515245 + 12345) % 2147483648
		return seed / 2147483648
	}
	type Habit = {
		description: string
		amount: number
		title: string
		category_id: string
		hour?: number
	}
	/** Stores a few hundred decisions, one Statement each, as `persona` makes them. */
	async function live(persona: (i: number, random: () => number) => Habit) {
		const random = seeded(7)
		const start = DateTime.fromISO("2026-01-01")
		const statements: StatementRow[] = []
		const records: RecordRow[] = []
		const allocations: AllocationRow[] = []
		for (let i = 0; i < 240; i++) {
			const p = persona(i, random)
			const at = start
				.plus({ days: Math.floor(i * 1.2) })
				.set({ hour: p.hour ?? 0 })
				.toFormat("yyyy-MM-dd HH:mm")
			const s = statement(`${p.description} ${Math.floor(random() * 90000) + 10000}`, {
				datetime: at,
				amount: p.amount,
			})
			const r = record({
				datetime: at,
				title: p.title,
				category_id: p.category_id,
				amount: p.amount,
			})
			statements.push(s)
			records.push(r)
			allocations.push({ statement_id: s.id, record_id: r.id, amount: s.amount })
		}
		await db.transaction("rw", [db.statements, db.records, db.allocations], async () => {
			for (const table of [db.statements, db.records, db.allocations]) await table.clear()
			await db.statements.bulkAdd(statements)
			await db.records.bulkAdd(records)
			await db.allocations.bulkAdd(allocations)
		})
		const { fields } = await suggestionAccuracy()
		return (name: string) => {
			const entry = fields.find(f => f.field === name)
			return { ...entry, rate: (entry?.hits ?? 0) / (entry?.total || 1) }
		}
	}

	test("Suggestion weights: prices that tell items apart earn titles a price boost", {
		timeout: 30_000,
	}, async () => {
		const items = [
			["Water", -1.0],
			["Coffee", -1.4],
			["Juice", -1.8],
		] as const
		const field = await live((_, random) => {
			const [title, amount] = items[Math.floor(random() * items.length)] ?? items[0]
			return { description: "SNACK MACHINE", amount, title, category_id: "dining" }
		})
		expect(field("title").weights?.price).toBeGreaterThan(1)
		expect(field("title").rate).toBeGreaterThan(0.9)
	})

	test("Suggestion weights: titles that follow the time of day earn an hour boost, and random hours earn none", {
		timeout: 30_000,
	}, async () => {
		const meals = [
			["Breakfast", 8],
			["Lunch", 12],
			["Dinner", 19],
		] as const
		const field = await live((_, random) => {
			const [title, hour] = meals[Math.floor(random() * meals.length)] ?? meals[0]
			return { description: "FOOD HALL", amount: -6, title, category_id: "dining", hour }
		})
		expect(field("title").weights?.hour).toBeGreaterThan(1)
		// The bank text has no time, so the entered time picks the meal.
		const next = await arrives("FOOD HALL 55555", {
			amount: -6,
			datetime: "2026-12-01 00:00",
			index: 1,
		})
		for (const [title, hour] of meals)
			expect(
				chip(
					(
						await recordSuggestions({
							statementIds: [next],
							datetime: `2026-12-01T${String(hour).padStart(2, "0")}:20`,
						})
					).chips,
					"title",
				)[0],
			).toBe(title)

		const random = await live((_, next) => {
			const [title] = meals[Math.floor(next() * meals.length)] ?? meals[0]
			return {
				description: "FOOD HALL",
				amount: -6,
				title,
				category_id: "dining",
				hour: 7 + Math.floor(next() * 14),
			}
		})
		expect(random("title").weights?.hour).toBe(1)
	})

	test("Suggestion weights: a user who changes habits gets a short memory and a steady user a long one", {
		timeout: 30_000,
	}, async () => {
		const shops = ["CORNER SHOP", "BOOK STORE", "CAFE ONE"]
		const changing = await live(i => ({
			description: shops[i % 3] ?? "CORNER SHOP",
			amount: -10,
			title: "Shopping",
			// Each merchant's Category changes every two months.
			category_id: Math.floor(i / 50) % 2 ? "groceries" : "dining",
		}))
		expect(changing("category_id").weights?.halfLife).toBeLessThanOrEqual(60)

		const steady = await live((i, random) => ({
			description: shops[i % 3] ?? "CORNER SHOP",
			amount: -10,
			title: "Shopping",
			category_id:
				random() < 0.7
					? (["groceries", "dining", "transport"][i % 3] ?? "dining")
					: "subscriptions",
		}))
		expect(steady("category_id").weights?.halfLife).toBeGreaterThanOrEqual(120)
	})

	test("Suggestion weights: whether the title or the bank text decides the Category is learned, not assumed", {
		timeout: 30_000,
	}, async () => {
		const reasons = [
			["Rent", "groceries"],
			["Lunch", "dining"],
			["Bus fare", "transport"],
		] as const
		const titleLed = await live((_, random) => {
			const [title, category_id] =
				reasons[Math.floor(random() * reasons.length)] ?? reasons[0]
			return { description: "FUNDS TRANSFER", amount: -20, title, category_id }
		})
		expect(titleLed("category_id").weights?.title).toBeGreaterThanOrEqual(1)
		expect(titleLed("category_id").rate).toBeGreaterThan(0.9)

		const merchants = [
			["CORNER GROCER", "groceries"],
			["NOODLE HOUSE", "dining"],
			["TRAIN TICKETS", "transport"],
		] as const
		const merchantLed = await live((_, random) => {
			const [description, category_id] =
				merchants[Math.floor(random() * merchants.length)] ?? merchants[0]
			return {
				description,
				amount: -12,
				title: random() < 0.5 ? "Stuff" : "Misc",
				category_id,
			}
		})
		expect(merchantLed("category_id").weights?.title).toBeLessThanOrEqual(1)
		expect(merchantLed("category_id").rate).toBeGreaterThan(0.9)
	})

	test("Suggestion weights: weights and first-chip hits stay as measured for habits led by the title, the bank text, or both", {
		timeout: 30_000,
	}, async () => {
		const summary = async (persona: Parameters<typeof live>[0]) => {
			const field = await live(persona)
			return ["title", "category_id"].map(name => {
				const { hits, total, weights } = field(name)
				return { name, hits, total, weights }
			})
		}
		const reasons = [
			["Rent", "groceries", "FUNDS TRANSFER"],
			["Lunch", "dining", "FUNDS TRANSFER"],
			["Bus fare", "transport", "FUNDS TRANSFER"],
		] as const
		const titleLed = await summary((_, random) => {
			const [title, category_id, description] =
				reasons[Math.floor(random() * reasons.length)] ?? reasons[0]
			return { description, amount: -20, title, category_id }
		})
		const merchants = [
			["CORNER GROCER", "groceries"],
			["NOODLE HOUSE", "dining"],
			["TRAIN TICKETS", "transport"],
		] as const
		const merchantLed = await summary((_, random) => {
			const [description, category_id] =
				merchants[Math.floor(random() * merchants.length)] ?? merchants[0]
			return {
				description,
				amount: -12,
				title: random() < 0.5 ? "Stuff" : "Misc",
				category_id,
			}
		})
		const noisy = await summary((_, random) => {
			const [description, category_id] =
				merchants[Math.floor(random() * merchants.length)] ?? merchants[0]
			return {
				description,
				amount: -12 - Math.floor(random() * 3),
				title: random() < 0.6 ? "Lunch" : "Dinner",
				category_id: random() < 0.75 ? category_id : "subscriptions",
				hour: random() < 0.5 ? 12 : 19,
			}
		})
		const neutral = { halfLife: 180, price: 1, hour: 1, title: 1, threshold: 0.5, shape: 0 }
		const row = (name: string, hits: number, weights = neutral) => ({
			name,
			hits,
			total: 80,
			weights,
		})

		expect(titleLed).toEqual([row("title", 21), row("category_id", 80)])
		expect(merchantLed).toEqual([
			row("title", 46, { ...neutral, halfLife: 14 }),
			row("category_id", 80),
		])
		expect(noisy).toEqual([row("title", 48), row("category_id", 61, { ...neutral, price: 8 })])
	})

	test("Suggestion weights: a habit that changed a week ago shortens the half-life to 30 days, even where a first chip scores exactly a quarter", {
		timeout: 30_000,
	}, async () => {
		const day = (d: number) => `2026-10-${String(d).padStart(2, "0")} 12:00`
		const categories = ["transport", "dining", "groceries", "subscriptions"]
		const rows = categories.flatMap(category_id =>
			Array.from({ length: 6 }, () =>
				record({ title: "Lunch", category_id, datetime: day(1) }),
			),
		)
		rows.push(
			...Array.from({ length: 12 }, () =>
				record({ title: "Lunch", category_id: "transport", datetime: day(8) }),
			),
		)
		const replayed = record({ title: "Other", category_id: "transport", datetime: day(14) })
		const bank = statement("BANK", { datetime: day(14) })
		await db.records.bulkAdd([...rows, replayed])
		await db.statements.add(bank)
		await db.allocations.add({
			statement_id: bank.id,
			record_id: replayed.id,
			amount: bank.amount,
		})

		const { fields } = await suggestionAccuracy()

		expect(fields.find(f => f.field === "category_id")?.weights.halfLife).toBe(30)
	})
})

test("Location suggestions: list only the Locations the typed text matches", () => {
	const known = ["McDonald's, Bedok", "Marina Bay Sands", "Bedok Mall", "Office", "Home"]

	expect(locationInputSuggestions("mc", known)).toEqual(["McDonald's, Bedok"])
	expect(locationInputSuggestions("bedok", known)).toEqual(["Bedok Mall", "McDonald's, Bedok"])
	expect(locationInputSuggestions("sands", known)).toEqual(["Marina Bay Sands"])
	expect(locationInputSuggestions("zoo", known)).toEqual([])
})

test("Suggestions: a proposed rule fills every field its Records agree on, and takes the matched text as its name when titles differ", async () => {
	for (let day = 1; day <= 10; day++)
		await decided(
			`SPOTIFY STOCKHOLM ${day}`,
			{
				title: day % 2 ? "Music" : "Spotify",
				category_id: "subscriptions",
				people: ["Sam"],
				location: "Home",
				monthly_budget_choice: { kind: "explicit", id: "recurring" },
			},
			`2026-10-${String(day).padStart(2, "0")} 12:00`,
		)

	expect(await suggestedStatementRules()).toEqual([
		{
			key: "spotify stockholm",
			name: "Spotify Stockholm",
			conditions: {
				mode: "all",
				items: [{ operator: "contains", value: "SPOTIFY STOCKHOLM" }],
			},
			actions: {
				category_id: { value: "subscriptions" },
				people: { value: ["Sam"] },
				location: { value: { from: "Home", to: null } },
				monthly_budget_id: { value: "recurring" },
			},
			matches: 10,
			agreeing: 10,
		},
	])
})

test("Suggestions: a longer phrase replaces a word inside it when it keeps nine in ten of its Records, and not below that", async () => {
	for (let n = 0; n < 10; n++) {
		const day = String(n + 10)
		const music = { title: "Music", category_id: "subscriptions" }
		await decided(n < 9 ? "SPOTIFY STOCKHOLM" : "SPOTIFY", music, `2026-10-${day} 12:00`)
		await decided(n < 8 ? "GOJEK JAKARTA" : "GOJEK", {}, `2026-10-${day} 13:00`)
	}

	expect((await suggestedStatementRules()).map(rule => [rule.key, rule.agreeing])).toEqual([
		["gojek", 10],
		["spotify stockholm", 9],
	])
})

test("Suggestions: a Treatment is suggested from the Records' own exceptions, never from Category defaults", async () => {
	for (let n = 1; n <= 5; n++) {
		await decided(
			`INVESTCO ${n}`,
			{
				title: "Invest",
				category_id: "bills",
				treatment_choice: { kind: "explicit", value: "saving_investment" },
			},
			`2026-09-${String(n).padStart(2, "0")} 12:00`,
		)
		await decided(
			`PLAINCO ${n}`,
			{ title: "Plain", category_id: "bills" },
			`2026-09-${String(n).padStart(2, "0")} 13:00`,
		)
	}
	const invest = await arrives("INVESTCO 6")
	const plain = await arrives("PLAINCO 6")

	expect(
		chip((await recordSuggestions({ statementIds: [invest] })).chips, "analytics_treatment"),
	).toEqual(["saving_investment"])
	expect(
		chip((await recordSuggestions({ statementIds: [plain] })).chips, "analytics_treatment"),
	).toEqual([])
})

test("Suggestions: someone usually with the chosen people leads the People chips once, not again among the learned guesses", async () => {
	for (const day of ["01", "02", "03"])
		await decided(
			`HAWKER ${day}`,
			{ title: "Dinner", people: ["Sam", "Alex"] },
			`2026-10-${day} 19:00`,
		)
	const next = await arrives("HAWKER 04")

	const { chips } = await recordSuggestions({ statementIds: [next], people: ["Sam"] })

	expect(chip(chips, "people")).toEqual(["Alex", "Sam"])
})

test("Suggestions: a rule is proposed when nine in ten matching Records agree and at least three do, and an Unbudgeted habit fills no budget", async () => {
	const history = async (word: string, agreeing: number, others: number, details: Details) => {
		for (let n = 0; n < agreeing + others; n++)
			await decided(
				`${word} ${n}`,
				n < agreeing ? details : { title: "Other", category_id: "dining" },
				`2026-09-${String(n + 1).padStart(2, "0")} 12:00`,
			)
	}
	await history("ACMEPOWER", 9, 1, {
		title: "Power",
		category_id: "bills",
		monthly_budget_choice: { kind: "unbudgeted" },
	})
	await history("ZETAGYM", 8, 2, { title: "Gym", category_id: "subscriptions" })
	await history("OMEGACINEMA", 2, 0, { title: "Cinema", category_id: "groceries" })

	expect(await suggestedStatementRules()).toEqual([
		{
			key: "acmepower",
			name: "Power",
			conditions: { mode: "all", items: [{ operator: "contains", value: "ACMEPOWER" }] },
			actions: {
				category_id: { value: "bills" },
				title: { value: "Power" },
				monthly_budget_id: { value: null },
			},
			matches: 10,
			agreeing: 9,
		},
	])
})

test("Suggestions: at most six rules are proposed, those with the most agreeing Statements first", async () => {
	const merchants = ["ALPHA", "BRAVO", "CHARLIE", "DELTA", "ECHO", "FOXTROT", "HOTEL"]
	for (const [i, merchant] of merchants.entries())
		for (let n = 0; n < i + 3; n++)
			await decided(
				merchant,
				{ title: merchant, category_id: "groceries" },
				`2026-09-0${n + 1} 12:00`,
			)

	expect((await suggestedStatementRules()).map(rule => [rule.key, rule.agreeing])).toEqual([
		["hotel", 9],
		["foxtrot", 8],
		["echo", 7],
		["delta", 6],
		["charlie", 5],
		["bravo", 4],
	])
})

test("Suggestions: a companion needs two shared Records and a quarter of the chosen people's Records", async () => {
	const dinner = (people: string[], day: number) =>
		db.records.add(
			record({
				title: "Dinner",
				people,
				datetime: `2026-10-${String(day).padStart(2, "0")} 19:00`,
			}),
		)
	for (const day of [1, 2, 3]) await dinner(["Sam", "Alex"], day)
	await dinner(["Sam", "Bea"], 4)
	for (const day of [5, 6]) await dinner(["Sam", "Cy"], day)
	for (const day of [7, 8, 9, 10]) await dinner(["Sam"], day)
	// Of Sam's ten dinners, Alex shared three, Cy two (a fifth) and Bea one.

	const people = async (chosen: string[]) =>
		(await recordSuggestions({ statementIds: [], people: chosen })).chips.filter(
			c => c.field === "people",
		)
	expect(await people(["Sam"])).toEqual([
		{ field: "people", value: "Alex", reason: "Often with Sam" },
	])
	expect(await people(["Sam", "Bea"])).toEqual([
		{ field: "people", value: "Alex", reason: "Often with Sam, Bea" },
	])
	// Both of Cy's dinners were with Sam.
	expect(await people(["Cy"])).toEqual([
		{ field: "people", value: "Sam", reason: "Often with Cy" },
	])
	expect(await people([])).toEqual([])
})

test("Suggestions: a charge counts as monthly only while recent, steady and outgoing", async () => {
	const charged = (reason: string) =>
		recordSuggestions({ statementIds: [reason] }).then(({ chips }) =>
			chips.filter(c => c.reason === "Charged every month").map(c => c.value),
		)
	const history = async (word: string, amounts: number[], last: DateTime, gapDays = 30) => {
		for (const [i, amount] of amounts.entries())
			await decided(
				word,
				{ title: word, category_id: "bills", amount },
				last.minus({ days: gapDays * (amounts.length - i) }).toFormat("yyyy-MM-dd 10:00"),
			)
		return arrives(word, {
			datetime: last.toFormat("yyyy-MM-dd 10:00"),
			amount: amounts.at(-1) ?? 0,
		})
	}
	const today = DateTime.fromISO("2026-10-15")

	expect(await charged(await history("POWERCO", [-80, -95, -70], today))).toEqual(["recurring"])
	expect(
		await charged(await history("WATERCO", [-30, -30, -30], today.minus({ days: 71 }))),
	).toEqual([])
	expect(await charged(await history("GASCO", [-20, -20, -40], today))).toEqual([])
	expect(await charged(await history("PAYCO", [30, 30, 30], today))).toEqual([])
	expect(await charged(await history("PHONECO", [-25, -25, -25], today, 45))).toEqual([])
	expect(await charged(await history("NETCO", [-25, -25, -25], today, 20))).toEqual(["recurring"])
})

test("Suggestions: an archived Monthly Budget or a deleted Category is never offered", async () => {
	await db.monthly_budgets.put({
		id: "old",
		name: "Old",
		color: "#000000",
		display_order: 2,
		archived: true,
	})
	for (const day of [1, 2, 3, 4])
		await decided(
			"NETFLIX SG",
			{
				title: "Netflix",
				category_id: "subscriptions",
				monthly_budget_choice: { kind: "explicit", id: "old" },
			},
			`2026-10-0${day} 21:00`,
		)
	const next = await arrives("NETFLIX SG", { datetime: "2026-10-05 21:00" })
	const offered = async () => {
		const { chips } = await recordSuggestions({ statementIds: [next] })
		return [chip(chips, "category_id"), chip(chips, "monthly_budget_id")]
	}

	expect(await offered()).toEqual([["subscriptions"], []])
	await db.monthly_budgets.update("old", { archived: false })
	expect(await offered()).toEqual([["subscriptions"], ["old"]])
	await db.categories.delete("subscriptions")
	expect(await offered()).toEqual([[], ["old"]])
})

test("Suggestions: places from Records made the same day help fill the Location, outer areas included", async () => {
	await db.locations.bulkPut([
		{ id: "loc-sg", name: "Singapore", type: "city", parent_id: null },
		{ id: "loc-bugis", name: "Bugis", type: "place", parent_id: "loc-sg" },
	])
	await db.records.add(
		record({ title: "Gym", location_id: "loc-bugis", datetime: "2026-10-15 07:00" }),
	)

	const location = async (datetime: string) =>
		(await recordSuggestions({ statementIds: [], datetime })).ranked.location
	expect(await location("2026-10-15 19:00")).toEqual(["Bugis, Singapore", "Singapore"])
	expect(await location("2026-10-16 19:00")).toEqual([])
})

test("Suggestions: similar Statements need a selection and never include money coming back", async () => {
	expect(await similarStatements([])).toEqual([])
	const refund = await arrives("GRAB SINGAPORE", { amount: 15 })
	await arrives("GRAB SINGAPORE", { amount: 9 })
	const spend = await arrives("GRAB SINGAPORE", { amount: -15 })

	expect((await similarStatements([refund])).map(s => s.amount)).toEqual([9])
	expect(await similarStatements([spend])).toEqual([])
})

test("Suggestions: a Statement that is over has no similar Statements and is never one", async () => {
	const over = await arrives("GRAB SINGAPORE", { amount: 15 })
	const other = await arrives("GRAB SINGAPORE", { amount: 9 })
	expect((await similarStatements([other])).map(s => s.id)).toEqual([over])
	await createRecord({
		title: "Dinner",
		amount: 16,
		datetime: "2026-10-01T12:00",
		categoryId: "dining",
		allocations: [{ statementId: over, amount: 16 }],
	})
	expect(await similarStatements([other])).toEqual([])
	expect(await similarStatements([over])).toEqual([])
})

const settled = async (done: () => boolean) => {
	for (let waited = 0; waited < 1000 && !done(); waited += 10)
		await new Promise(resolve => setTimeout(resolve, 10))
	return done()
}

test("Suggestions: a Record saved after an answer is learned from in the next one", async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })
	expect(chip((await recordSuggestions({ statementIds: [next] })).chips, "title")).toEqual([
		"Noodles",
	])

	for (let day = 1; day <= 9; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Ramen" }, `2026-10-0${day} 12:00`)

	expect(chip((await recordSuggestions({ statementIds: [next] })).chips, "title")[0]).toBe(
		"Ramen",
	)
})

test("Suggestions: a Record saved while the first answer is being worked out is in the next one", async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })

	const preparing = prepareSuggestions()
	for (let day = 1; day <= 9; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Ramen" }, `2026-10-0${day} 12:00`)
	await preparing

	expect(chip((await recordSuggestions({ statementIds: [next] })).chips, "title")[0]).toBe(
		"Ramen",
	)
})

test("Suggestions: questions asked together get the answer asked alone", async () => {
	for (let day = 1; day <= 6; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })

	const [first, second] = await Promise.all([
		recordSuggestions({ statementIds: [next] }),
		recordSuggestions({ statementIds: [next], title: "Noodles" }),
		prepareSuggestions(),
	])

	expect(first).toEqual(await recordSuggestions({ statementIds: [next] }))
	expect(second).toEqual(await recordSuggestions({ statementIds: [next], title: "Noodles" }))
})

test("Suggestions: an answer is worked out again only after a table it reads changes", async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })
	let read = 0
	const count = (row: unknown) => {
		read++
		return row
	}
	db.records.hook("reading", count)
	try {
		await recordSuggestions({ statementIds: [next] })
		expect(read).toBeGreaterThan(0)

		read = 0
		await recordSuggestions({ statementIds: [next], title: "Noodles" })
		await db.accounts.update("a", { name: "Renamed" })
		await recordSuggestions({ statementIds: [next] })
		expect(read).toBe(0)

		await db.records.update((await db.records.toCollection().first())?.id ?? "", {
			title: "Ramen",
		})
		read = 0
		await recordSuggestions({ statementIds: [next] })
		expect(read).toBeGreaterThan(0)
	} finally {
		db.records.hook("reading").unsubscribe(count)
	}
})

test("Suggestions: a Record saved while a long build is under way is in its answer", {
	timeout: 30_000,
}, async () => {
	const statements = Array.from({ length: 700 }, (_, i) =>
		statement(`NOODLE HOUSE ${i}`, { datetime: "2026-05-01 12:00" }),
	)
	const records = statements.map(s => record({ title: "Noodles", datetime: s.datetime }))
	await db.statements.bulkAdd(statements)
	await db.records.bulkAdd(records)
	await db.allocations.bulkAdd(
		records.map((r, i) => ({
			statement_id: statements[i]?.id ?? "",
			record_id: r.id,
			amount: -15,
		})),
	)
	const next = await arrives("NOODLE HOUSE 9999", { datetime: "2026-10-09 12:00" })
	let yields = 0
	const scheduler = {
		yield: async () => {
			if (!yields++) await db.records.toCollection().modify({ title: "Ramen" })
		},
	}
	Object.assign(globalThis, { scheduler })
	try {
		const answer = await recordSuggestions({ statementIds: [next] })

		expect(yields).toBeGreaterThan(1)
		expect(chip(answer.chips, "title")[0]).toBe("Ramen")
	} finally {
		Reflect.deleteProperty(globalThis, "scheduler")
	}
})

test("Suggestions: warming them up waits for an idle browser, and an answer being waited for does not", {
	timeout: 30_000,
}, async () => {
	const statements = Array.from({ length: 700 }, (_, i) =>
		statement(`NOODLE HOUSE ${i}`, { datetime: "2026-05-01 12:00" }),
	)
	const records = statements.map(s => record({ title: "Noodles", datetime: s.datetime }))
	await db.statements.bulkAdd(statements)
	await db.records.bulkAdd(records)
	await db.allocations.bulkAdd(
		records.map((r, i) => ({
			statement_id: statements[i]?.id ?? "",
			record_id: r.id,
			amount: -15,
		})),
	)
	const calls = { idle: 0, next: 0 }
	Object.assign(globalThis, {
		scheduler: { yield: () => Promise.resolve(calls.next++) },
		requestIdleCallback: (run: (idle: { timeRemaining: () => number }) => void) => {
			calls.idle++
			setTimeout(() => run({ timeRemaining: () => 8 }))
		},
	})
	try {
		await prepareSuggestions()
		expect(calls.idle).toBeGreaterThan(0)
		expect(calls.next).toBe(0)

		await db.records.update(records[0]?.id ?? "", { title: "Ramen" })
		await Promise.all([prepareSuggestions(), recordSuggestions({ statementIds: [] })])
		expect(calls.next).toBeGreaterThan(0)
	} finally {
		Reflect.deleteProperty(globalThis, "scheduler")
		Reflect.deleteProperty(globalThis, "requestIdleCallback")
	}
})

test("Suggestions: an answer asked for during a warm-up does not wait for the browser to be idle", {
	timeout: 30_000,
}, async () => {
	await db.statements.bulkAdd(
		Array.from({ length: 700 }, (_, i) =>
			statement(`NOODLE HOUSE ${i}`, { datetime: "2026-05-01 12:00" }),
		),
	)
	const { promise: waitsForIdle, resolve: asleep } = Promise.withResolvers<void>()
	// A browser that is never idle.
	Object.assign(globalThis, { requestIdleCallback: () => asleep() })
	Object.assign(globalThis.navigator, { scheduling: { isInputPending: () => true } })
	try {
		void prepareSuggestions()
		await waitsForIdle
		const outcome = await Promise.race([
			recordSuggestions({ statementIds: [] }).then(() => "answered"),
			new Promise(resolve => setTimeout(resolve, 10_000, "still waiting for idle time")),
		])
		expect(outcome).toBe("answered")
	} finally {
		Reflect.deleteProperty(globalThis, "requestIdleCallback")
		Reflect.deleteProperty(globalThis.navigator, "scheduling")
	}
})

test("Suggestions: after a read of the database fails once, the next request answers", async () => {
	const read = db.categories.toArray
	db.categories.toArray = () => {
		db.categories.toArray = read
		return Dexie.Promise.reject(new Error("The disk did not answer."))
	}
	try {
		await expect(recordSuggestions({ statementIds: [] })).rejects.toThrow("did not answer")
		await expect(recordSuggestions({ statementIds: [] })).resolves.toBeDefined()
	} finally {
		db.categories.toArray = read
	}
})

test("Suggestions: an idle warm-up slice yields immediately when user input is pending", {
	timeout: 30_000,
}, async () => {
	const statements = Array.from({ length: 80 }, (_, i) =>
		statement(`NOODLE HOUSE ${i}`, { datetime: "2026-05-01 12:00" }),
	)
	const records = statements.map(s => record({ title: "Noodles", datetime: s.datetime }))
	await db.statements.bulkAdd(statements)
	await db.records.bulkAdd(records)
	await db.allocations.bulkAdd(
		records.map((r, i) => ({
			statement_id: statements[i]?.id ?? "",
			record_id: r.id,
			amount: -15,
		})),
	)
	let idleCalls = 0
	let pendingRemaining = 3
	const optionsSeen: Array<{ includeContinuous?: boolean } | undefined> = []
	Object.assign(globalThis, {
		requestIdleCallback: (run: (idle: { timeRemaining: () => number }) => void) => {
			idleCalls++
			setTimeout(() => run({ timeRemaining: () => 20 }))
		},
	})
	Object.assign(globalThis.navigator, {
		scheduling: {
			isInputPending: (options?: { includeContinuous?: boolean }) => {
				optionsSeen.push(options)
				if (pendingRemaining > 0) {
					pendingRemaining--
					return true
				}
				return false
			},
		},
	})
	try {
		await prepareSuggestions()
		expect(idleCalls).toBeGreaterThanOrEqual(3)
		expect(optionsSeen.some(o => o?.includeContinuous === true)).toBe(true)
	} finally {
		Reflect.deleteProperty(globalThis, "requestIdleCallback")
		Reflect.deleteProperty(globalThis.navigator, "scheduling")
	}
})

test("Suggestions: a live query over them shows a Record saved after its first answer", {
	timeout: 15_000,
}, async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })
	const titles: unknown[] = []
	const watching = liveQuery(
		async () => chip((await recordSuggestions({ statementIds: [next] })).chips, "title")[0],
	).subscribe({
		next: title => titles.push(title),
	})
	expect(await settled(() => titles.at(-1) === "Noodles")).toBe(true)

	for (let day = 1; day <= 9; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Ramen" }, `2026-10-0${day} 12:00`)

	expect(await settled(() => titles.at(-1) === "Ramen")).toBe(true)
	watching.unsubscribe()
})

test("Suggestions: a live query that finds them ready still runs again after a write to any table they read", {
	timeout: 15_000,
}, async () => {
	for (let day = 1; day <= 4; day++)
		await decided(`NOODLE HOUSE ${day}`, { title: "Noodles" }, `2026-09-0${day} 12:00`)
	const next = await arrives("NOODLE HOUSE 9", { datetime: "2026-10-09 12:00" })
	const writes: Record<string, () => Promise<unknown>> = {
		statements: () => arrives("ANOTHER SHOP"),
		records: () => db.records.add(record({ title: "Loose" })),
		allocations: () =>
			db.allocations.add({ statement_id: next, record_id: "none", amount: -1 }),
		categories: () => db.categories.update("transport", { name: "Getting around" }),
		monthly_budgets: () => db.monthly_budgets.update("recurring", { archived: true }),
		locations: () => place("Elsewhere"),
		settings: () => db.settings.put({ key: "default_location_country", value: "Japan" }),
	}
	await recordSuggestions({ statementIds: [next] })
	const answers: unknown[] = []
	const watching = liveQuery(() => recordSuggestions({ statementIds: [next] })).subscribe({
		next: answer => answers.push(answer),
	})
	expect(await settled(() => answers.length === 1)).toBe(true)

	const reran: Record<string, boolean> = {}
	for (const [table, write] of Object.entries(writes)) {
		const before = answers.length
		await write()
		reran[table] = await settled(() => answers.length > before)
	}
	watching.unsubscribe()

	expect(reran).toEqual(Object.fromEntries(Object.keys(writes).map(table => [table, true])))
})

/**
 * Every answer the learned suggestions gave at dfc4e416, recorded by
 * tests/support/suggestions-baseline.ts: the Record chips and ranked titles and Locations, the
 * similar Statements, the proposed rules and the accuracy readout, in values, order, reasons and ties.
 */
async function answersAsRecorded(name: keyof typeof recorded) {
	const want = recorded[name]
	const got = JSON.parse(serialize(await recordAnswers([name])))[name]

	expect(got.records).toBe(want.records)
	expect(got.statements).toBe(want.statements)
	expect(got.suggestions).toEqual(want.suggestions)
	expect(got.similar).toEqual(want.similar)
	expect(got.rules).toEqual(want.rules)
	expect(got.accuracy).toEqual(want.accuracy)
}

test("Suggestions: the empty workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("empty"),
)

test("Suggestions: the edge workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("edge"),
)

test("Suggestions: the fuzz-small workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("fuzz-small"),
)

test("Suggestions: the fuzz-medium workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("fuzz-medium"),
)

test("Suggestions: the fuzz-large workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("fuzz-large"),
)

test("Suggestions: the fuzz-dst workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("fuzz-dst"),
)
