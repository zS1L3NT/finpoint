import { beforeEach, expect, test } from "bun:test"
import { exportData, importData } from "@/data/export-import"
import { createCategory, updateCategory } from "@/logic/categories"
import {
	defaultAmountFor,
	getMonthlyBudgetAmountSource,
	listMonthlyBudgets,
	upsertMonthlyBudget,
} from "@/logic/monthly-budgets"
import { getRecord } from "@/logic/records"
import { deleteStatementRule, saveStatementRule } from "@/logic/statement-rules"
import { ValidationError } from "@/logic/validate"
import { workspace } from "../support/database"
import { createRecord, type TestRecord, updateRecord } from "../support/record-writes"
import { writeRace } from "../support/write-race"

workspace("empty")

const input = (name: string, extra: { id?: string; archived?: boolean } = {}) => ({
	name,
	color: "#123456",
	month: "2026-10-01",
	amount: 100,
	scope: "month",
	...extra,
})
let live = ""
let old = ""
let cafe = ""

beforeEach(async () => {
	live = (await upsertMonthlyBudget(input("Daily"))).id
	old = (await upsertMonthlyBudget(input("Holiday"))).id
	await upsertMonthlyBudget(input("Holiday", { id: old, archived: true }))
	cafe = (await createCategory({ name: "Cafe", icon: "x", color: "#000000" })).id
})

/** The fields a save was refused on, or [] when it saved. */
async function refused(run: () => Promise<unknown>) {
	try {
		await run()
	} catch (error) {
		if (error instanceof ValidationError) return Object.keys(error.errors)
		throw error
	}
	return []
}
const coffee = (monthlyBudget: TestRecord["monthlyBudget"], title = "Coffee"): TestRecord => ({
	title,
	amount: -10,
	datetime: "2026-10-03T12:00",
	categoryId: cafe,
	monthlyBudget,
})
const archive = (id: string, name: string) =>
	upsertMonthlyBudget(input(name, { id, archived: true }))
const archived = async (id: string) => (await listMonthlyBudgets()).find(b => b.id === id)?.archived

test("Record: naming a Monthly Budget that does not exist is refused on create and update", async () => {
	expect(await refused(() => createRecord(coffee({ id: "gone" })))).toEqual(["monthly_budget_id"])
	const id = await createRecord(coffee({ id: live }))
	expect(await refused(() => updateRecord(id, coffee({ id: "gone" })))).toEqual([
		"monthly_budget_id",
	])
	expect((await getRecord(id)).monthly_budget_id).toBe(live)
})

test("Record: cannot newly take an archived Monthly Budget on create or update", async () => {
	expect(await refused(() => createRecord(coffee({ id: old })))).toEqual(["monthly_budget_id"])
	const id = await createRecord(coffee({ id: live }))
	expect(await refused(() => updateRecord(id, coffee({ id: old })))).toEqual([
		"monthly_budget_id",
	])
	expect((await getRecord(id)).monthly_budget_id).toBe(live)
})

test("Record: one that already holds a since-archived Monthly Budget still saves", async () => {
	const id = await createRecord(coffee({ id: live }))
	await archive(live, "Daily")
	expect(await archived(live)).toBe(true)
	expect(await refused(() => updateRecord(id, coffee({ id: live }, "Tea")))).toEqual([])
	expect(await getRecord(id)).toMatchObject({ title: "Tea", monthly_budget_id: live })
})

test("Monthly Budget: archiving is refused while a Category default or a Statement Rule uses it, and allowed once unused", async () => {
	await updateCategory(cafe, {
		name: "Cafe",
		icon: "x",
		color: "#000000",
		default_monthly_budget_id: live,
	})
	expect(await refused(() => archive(live, "Daily"))).toEqual(["archived"])
	expect(await archived(live)).toBe(false)

	await updateCategory(cafe, {
		name: "Cafe",
		icon: "x",
		color: "#000000",
		default_monthly_budget_id: null,
	})
	const rule = {
		name: "Coffee",
		enabled: true,
		conditions: {
			mode: "all" as const,
			items: [{ operator: "contains" as const, value: "COFFEE" }],
		},
		actions: { monthly_budget_id: { value: live } },
	}
	const saved = await saveStatementRule(rule)
	expect(await refused(() => archive(live, "Daily"))).toEqual(["archived"])
	expect(await archived(live)).toBe(false)

	await deleteStatementRule(saved.id)
	expect(await refused(() => archive(live, "Daily"))).toEqual([])
	expect(await archived(live)).toBe(true)
})

test("Monthly Budget: a name already taken is refused, on create and on rename", async () => {
	expect(await refused(() => upsertMonthlyBudget(input("Daily")))).toEqual(["name"])
	expect(await refused(() => upsertMonthlyBudget(input("Daily", { id: old })))).toEqual(["name"])
	expect((await listMonthlyBudgets()).map(b => b.name)).toEqual(["Daily", "Holiday"])
})

test("Monthly Budget: overlapping creates with one name leave one row", async () => {
	await writeRace(
		() => upsertMonthlyBudget(input("Travel")),
		() => upsertMonthlyBudget(input("Travel")),
	)
	expect((await listMonthlyBudgets()).filter(b => b.name === "Travel")).toHaveLength(1)
})

test("Monthly Budget: has no group, whether created, edited or restored from an older backup (D-091)", async () => {
	const travel = await upsertMonthlyBudget(input("Travel"))
	expect(travel).toEqual({
		id: travel.id,
		name: "Travel",
		color: "#123456",
		display_order: travel.display_order,
		archived: false,
	})
	await upsertMonthlyBudget(input("Trips", { id: travel.id }))

	const backup = await exportData()
	await importData({
		...backup,
		version: 8,
		tables: {
			...backup.tables,
			monthly_budgets: (backup.tables.monthly_budgets as object[]).map(row => ({
				...row,
				group: "core",
			})),
		},
	})
	const listed = await listMonthlyBudgets()
	expect(listed.map(b => b.name)).toEqual(["Daily", "Holiday", "Trips"])
	for (const budget of listed) expect(budget).not.toHaveProperty("group")
	for (const row of (await exportData()).tables.monthly_budgets)
		expect(row).not.toHaveProperty("group")
})

/** Saves Daily's amount for a month as the editor does. */
const plan = (month: string, amount: unknown, scope: string) =>
	upsertMonthlyBudget({ id: live, name: "Daily", color: "#123456", month, amount, scope })
const amountNow = async () => (await listMonthlyBudgets()).find(b => b.id === live)?.amount

test("Monthly Budget amount: a month amount covers only its month, a default carries forward until the next, and inherit clears both", async () => {
	// The beforeEach saved 100 for October only.
	expect(await amountNow()).toBe(100)
	await plan("2026-08-01", 300, "default")
	await plan("2026-10-01", null, "inherit")
	// October now inherits August's default.
	expect(await amountNow()).toBe(300)
	await plan("2026-09-01", 250, "month")
	expect(await amountNow()).toBe(300)
	await plan("2026-10-01", 0, "month")
	expect(await amountNow()).toBe(0)
	await plan("2026-10-01", "45.5", "default")
	expect(await amountNow()).toBe(45.5)
	await plan("2026-11-01", 500, "default")
	expect(await getMonthlyBudgetAmountSource(live, "2026-10-01")).toMatchObject({
		override: null,
		ownDefault: { effective_month: "2026-10-01", amount: 45.5 },
		previousDefault: { effective_month: "2026-08-01", amount: 300 },
		nextDefault: { effective_month: "2026-11-01", amount: 500 },
	})
	expect(await getMonthlyBudgetAmountSource(live, "2026-09-01")).toMatchObject({
		override: { month: "2026-09-01", amount: 250 },
		ownDefault: null,
		previousDefault: { effective_month: "2026-08-01" },
		nextDefault: { effective_month: "2026-10-01" },
	})
	// An empty amount with a default scope stores no amount for the month.
	await plan("2026-10-01", "", "default")
	expect(await amountNow()).toBeNull()
})

test("Monthly Budget amount: the default in force is the latest one on or before the month, for that Monthly Budget only", () => {
	const defaults = [
		{ monthly_budget_id: "a", effective_month: "2026-01-01", amount: 10 },
		{ monthly_budget_id: "a", effective_month: "2026-06-01", amount: 60 },
		{ monthly_budget_id: "a", effective_month: "2026-12-01", amount: 120 },
		{ monthly_budget_id: "b", effective_month: "2026-07-01", amount: 999 },
	]
	expect(defaultAmountFor(defaults, "a", "2025-12-01")).toBeNull()
	expect(defaultAmountFor(defaults, "a", "2026-01-01")).toBe(10)
	expect(defaultAmountFor(defaults, "a", "2026-10-01")).toBe(60)
	expect(defaultAmountFor(defaults, "a", "2026-12-01")).toBe(120)
	expect(defaultAmountFor(defaults, "b", "2026-06-01")).toBeNull()
})

test("Monthly Budget: a missing colour is refused as Colour, the name on screen, not as the stored key", async () => {
	const errors = await upsertMonthlyBudget({
		name: "Holiday",
		color: " ",
		month: "2026-10-01",
		amount: 1,
		scope: "month",
	}).then(
		() => ({}),
		(error: unknown) =>
			error instanceof ValidationError ? error.errors : { thrown: [String(error)] },
	)
	expect(errors).toEqual({ color: ["The Colour field is required."] })
})

test("Monthly Budget amount: needs the first day of a real month, a known scope and an amount of zero or more", async () => {
	expect(await refused(() => plan("2026-10-15", 10, "month"))).toEqual(["month"])
	expect(await refused(() => plan("2026-13-01", 10, "month"))).toEqual(["month"])
	expect(await refused(() => plan("2026-10-01", -1, "month"))).toEqual(["amount"])
	expect(await refused(() => plan("2026-10-01", "abc", "default"))).toEqual(["amount"])
	expect(await refused(() => plan("2026-10-01", 10, "forever"))).toEqual(["scope"])
	expect(
		await refused(() =>
			upsertMonthlyBudget({
				name: " ",
				color: "",
				month: "2026-10-01",
				amount: 1,
				scope: "month",
			}),
		),
	).toEqual(["name", "color"])
	expect(await amountNow()).toBe(100)
	expect((await listMonthlyBudgets()).map(b => b.name)).toEqual(["Daily", "Holiday"])
	const ghost = upsertMonthlyBudget({ ...input("Ghost"), id: "gone" })
	expect(
		await ghost.then(
			() => "saved",
			(error: Error) => error.message,
		),
	).toBe("Monthly Budget not found.")
})

test("Monthly Budgets list: in the order they were made, each new one after the last, with this month's amount", async () => {
	const later = await upsertMonthlyBudget({ ...input("Later"), amount: null, scope: "inherit" })
	const listed = await listMonthlyBudgets()
	expect(listed.map(b => b.name)).toEqual(["Daily", "Holiday", "Later"])
	const orders = listed.map(b => b.display_order)
	expect(orders).toEqual([...orders].sort((a, b) => a - b))
	expect(new Set(orders).size).toBe(3)
	expect(listed.find(b => b.id === later.id)?.amount).toBeNull()
	// Renaming keeps its place, colour changes are saved, and its own name is not a clash.
	await upsertMonthlyBudget({
		id: live,
		name: "Daily",
		color: "#abcdef",
		month: "2026-10-01",
		amount: 100,
		scope: "month",
	})
	const after = await listMonthlyBudgets()
	expect(after.map(b => b.name)).toEqual(["Daily", "Holiday", "Later"])
	expect(after[0]).toMatchObject({ color: "#abcdef", display_order: orders[0] })
})
