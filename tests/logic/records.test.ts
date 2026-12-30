import { beforeEach, expect, test } from "bun:test"
import { liveQuery } from "dexie"
import { db } from "@/data/db"
import { exportData, importData, parseImportFile } from "@/data/export-import"
import { contribution } from "@/logic/analytics"
import { attachBudgetRecords, createBudget, getBudget } from "@/logic/budgets"
import { createCategory, updateCategory } from "@/logic/categories"
import { listLocationTree } from "@/logic/locations"
import { upsertMonthlyBudget } from "@/logic/monthly-budgets"
import {
	ConflictError,
	deleteRecord,
	enrichRecords,
	getRecord,
	listRecords,
	parseRecordFilters,
	recordCompletions,
} from "@/logic/records"
import { getStatement } from "@/logic/statements"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import {
	createMatchingRecords,
	createRecord,
	type TestRecord,
	updateRecord,
} from "../support/record-writes"
import { validationErrors as refused } from "../support/validation-errors"
import { writeRace } from "../support/write-race"

workspace("populated")

test("Records list: a row shows a Location's first two or last two levels, never the middle pair (D-070)", async () => {
	const at = (title: string, location: string) =>
		createRecord({
			title,
			amount: -10,
			datetime: "2026-10-14T12:00",
			categoryId: IDS.categories.dining,
			location,
		})
	await at("Climbing", "Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	await at("Beach day", "Phuket, Thailand")

	const subtitles = new Map((await listRecords()).map(r => [r.title, r.subtitle]))
	expect(subtitles.get("Climbing")).toBe("@ Camp5, Paradigm Mall")
	expect(subtitles.get("Beach day")).toBe("@ Phuket, Thailand")
})

const { daily, recurring } = IDS.monthlyBudgets
const food = { name: "Food", icon: "utensils", color: "#123456" }
let category = ""

beforeEach(async () => {
	category = (
		await createCategory({
			...food,
			analytics_treatment: "spending",
			default_monthly_budget_id: daily,
		})
	).id
	await db.accounts.add({
		id: "card",
		name: "Card",
		opening_balance: 0,
		closed_at: null,
		bank: "DBS",
	})
})

const lunch = (extra: Partial<TestRecord> = {}): TestRecord => ({
	title: "Lunch",
	amount: -10,
	datetime: "2026-10-01T12:00",
	categoryId: category,
	...extra,
})
const setFood = (treatment: string | null, monthlyBudget: string | null) =>
	updateCategory(category, {
		...food,
		analytics_treatment: treatment,
		default_monthly_budget_id: monthlyBudget,
	})
const bank = (id: string, amount: number, datetime = "2026-10-01 12:00", description = id) =>
	db.statements.add({
		id,
		account_id: "card",
		datetime,
		description,
		amount,
		index: 0,
		is_pending: 0,
	})

const mine = async (filters: Parameters<typeof listRecords>[0] = {}) =>
	(await listRecords({ category_ids: [category], ...filters })).map(r => r.title)

test("Record: a new one inherits its Category's choices; explicit choices stay when the Category default changes, inherited ones follow", async () => {
	const inherited = await createRecord(lunch())
	expect(await getRecord(inherited)).toMatchObject({
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		analytics_treatment: "spending",
		monthly_budget_id: daily,
	})
	const explicit = await createRecord(
		lunch({ title: "Explicit", treatment: "income", monthlyBudget: { id: recurring } }),
	)
	expect(await getRecord(explicit)).toMatchObject({
		analytics_treatment: "income",
		monthly_budget_id: null,
		monthly_budget_choice: { kind: "explicit", id: recurring },
	})

	await setFood("income", recurring)
	expect(await getRecord(inherited)).toMatchObject({
		analytics_treatment: "income",
		monthly_budget_id: null,
	})
	await setFood("spending", recurring)
	expect((await getRecord(inherited)).monthly_budget_id).toBe(recurring)
	expect(await getRecord(explicit)).toMatchObject({
		treatment_choice: { kind: "explicit", value: "income" },
		monthly_budget_choice: { kind: "explicit", id: recurring },
	})
})

test("Record: an explicit Unbudgeted choice survives Category default changes", async () => {
	const id = await createRecord(lunch({ monthlyBudget: "unbudgeted" }))
	expect(await getRecord(id)).toMatchObject({
		monthly_budget_choice: { kind: "unbudgeted" },
		monthly_budget_id: null,
	})
	await setFood("spending", recurring)
	expect(await getRecord(id)).toMatchObject({
		monthly_budget_choice: { kind: "unbudgeted" },
		monthly_budget_id: null,
	})
	expect(await mine({ show_unbudgeted: true })).toEqual(["Lunch"])
})

test("Record: Automatic spends a negative amount under a Monthly Budget, treats a positive one as income without, and a Spending refund keeps its Monthly Budget and reduces spending", async () => {
	await setFood("automatic", daily)
	const negative = await getRecord(await createRecord(lunch()))
	expect(negative).toMatchObject({ analytics_treatment: "automatic", monthly_budget_id: daily })
	expect(contribution(negative.analytics_treatment, negative.amount)).toMatchObject({
		spending: 1000,
		income: 0,
	})
	const positive = await getRecord(await createRecord(lunch({ title: "Cashback", amount: 10 })))
	expect(positive.monthly_budget_id).toBeNull()
	expect(contribution(positive.analytics_treatment, positive.amount)).toMatchObject({
		spending: 0,
		income: 1000,
	})
	expect(await mine({ effective_spending: true })).toEqual(["Lunch"])
	expect(await mine({ effective_income: true })).toEqual(["Cashback"])

	await setFood("spending", daily)
	const refund = await getRecord(await createRecord(lunch({ title: "Refund", amount: 20 })))
	expect(refund.monthly_budget_id).toBe(daily)
	expect(contribution(refund.analytics_treatment, refund.amount).spending).toBe(-2000)
	expect((await mine({ effective_spending: true })).sort()).toEqual([
		"Cashback",
		"Lunch",
		"Refund",
	])
	expect(await mine({ effective_income: true })).toEqual([])
})

test("Record: an edit that leaves the choices alone keeps them", async () => {
	const id = await createRecord(lunch())
	const before = await getRecord(id)
	await updateRecord(
		id,
		lunch({ treatment: "category", monthlyBudget: "category" }),
		before.revision,
	)
	await updateRecord(id, lunch({ title: "Brunch" }))
	expect(await getRecord(id)).toMatchObject({
		title: "Brunch",
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		monthly_budget_id: daily,
		revision: before.revision + 2,
	})
})

test("Record: made ineligible, its Monthly Budget hides but the choice stays, and returns when eligible again", async () => {
	const id = await createRecord(lunch())
	await updateRecord(id, lunch({ treatment: "neutral" }))
	expect(await getRecord(id)).toMatchObject({
		analytics_treatment: "neutral",
		monthly_budget_id: null,
		monthly_budget_choice: { kind: "category" },
	})
	await updateRecord(id, lunch({ treatment: "category" }))
	expect((await getRecord(id)).monthly_budget_id).toBe(daily)
})

test("Record: inherits Automatic from its Category, and picking Automatic explicitly makes the treatment its own", async () => {
	await setFood(null, null)
	const id = await createRecord(lunch())
	expect(await getRecord(id)).toMatchObject({
		analytics_treatment: "automatic",
		treatment_choice: { kind: "category" },
	})
	await updateRecord(id, lunch({ treatment: "automatic" }))
	expect(await getRecord(id)).toMatchObject({
		treatment_choice: { kind: "explicit", value: "automatic" },
	})
	await setFood("income", null)
	expect((await getRecord(id)).analytics_treatment).toBe("automatic")
	expect(await mine({ treatment: "automatic" })).toEqual(["Lunch"])
})

test("Record: one restored from an older backup with its Category's treatment copied in follows the Category's current treatment", async () => {
	await createCategory({
		name: "Taxi",
		icon: "car",
		color: "#AB47BD",
		analytics_treatment: "saving_investment",
	})
	const backup = await exportData()
	const legacy = JSON.parse(JSON.stringify(backup))
	legacy.version = 6
	legacy.tables.records = [
		{
			id: "taxi-1",
			title: "Taxi from AMQ Camp to Home",
			people: null,
			location: null,
			description: null,
			datetime: "2026-07-24 12:00",
			amount: -20,
			category_id: "taxi",
			analytics_treatment: "automatic",
			analytics_treatment_source: "category",
			monthly_budget_id: null,
			monthly_budget_source: null,
			revision: 1,
		},
	]
	legacy.tables.allocations = []
	legacy.tables.budget_records = []
	await importData(parseImportFile(JSON.stringify(legacy)))

	const detail = await getRecord("taxi-1")
	expect(detail.analytics_treatment).toBe("saving_investment")
	expect((await listRecords({ treatment: "saving_investment" })).map(r => r.id)).toEqual([
		"taxi-1",
	])
	expect((await listRecords({ treatment: "automatic" })).map(r => r.id)).not.toContain("taxi-1")
	expect(contribution(detail.analytics_treatment, detail.amount)).toMatchObject({
		spending: 0,
		contributions: 2000,
	})
})

test("Record: cannot allocate one Statement twice, on create or update, and nothing is written", async () => {
	await bank("s", -20)
	const twice = [
		{ statementId: "s", amount: -5 },
		{ statementId: "s", amount: -5 },
	]
	expect(Object.keys(await refused(createRecord(lunch({ allocations: twice }))))).toEqual([
		"statements.1.id",
	])
	expect(await mine()).toEqual([])
	const id = await createRecord(lunch({ allocations: [{ statementId: "s", amount: -10 }] }))
	expect(Object.keys(await refused(updateRecord(id, lunch({ allocations: twice }))))).toEqual([
		"statements.1.id",
	])
	expect((await getRecord(id)).statements.map(s => [s.id, s.pivot.amount])).toEqual([["s", -10]])
})

test("Record: an Allocation must name a Statement with something left and take an amount from it", async () => {
	await bank("pay", -20)
	await bank("refund", 15)
	const errors = (allocations: TestRecord["allocations"]) =>
		refused(createRecord(lunch({ allocations }))).then(Object.entries)
	expect(await errors([{ statementId: "gone", amount: -1 }])).toEqual([
		["statements.0.id", ["Invalid Statement."]],
	])
	expect(await errors([{ statementId: "pay", amount: 0 }])).toEqual([
		["statements.0.amount", ["Amount must not be zero."]],
	])
	expect(await errors([{ statementId: "refund", amount: 0.004 }])).toEqual([
		["statements.0.amount", ["Amount must not be zero."]],
	])
	expect(await errors([{ statementId: "pay", amount: Number.NaN }])).toEqual([
		["statements.0.amount", ["Enter a valid amount."]],
	])
	const id = await createRecord(lunch({ allocations: [{ statementId: "pay", amount: -12 }] }))
	await updateRecord(id, lunch({ allocations: [{ statementId: "pay", amount: -20 }] }))
	expect((await getStatement("pay")).allocable_amount).toBe(0)
	for (const amount of [-0.01, 5])
		expect(await errors([{ statementId: "pay", amount }])).toEqual([
			["statements.0.amount", ["This Statement has nothing left to allocate."]],
		])
	expect(await mine()).toEqual(["Lunch"])
})

test("Record: a fractional-cent Statement is over by whole cents", async () => {
	await bank("odd", 1.005)
	const id = await createRecord(lunch({ allocations: [{ statementId: "odd", amount: 0.08 }] }))
	await updateRecord(id, lunch({ allocations: [{ statementId: "odd", amount: 1.01 }] }))
	expect((await getStatement("odd")).allocable_amount).toBe(-0.01)
	await updateRecord(id, lunch({ allocations: [{ statementId: "odd", amount: 1 }] }))
	expect((await getRecord(id)).statements.map(s => s.pivot.amount)).toEqual([1])
})

const share = (title: string, amount: number, statementId = "putt") =>
	createRecord(lunch({ title, amount, allocations: [{ statementId, amount }] }))
const lines = async (id: string) =>
	(await getStatement(id)).records.map(r => [r.title, r.pivot.amount]).sort()

test("Netted repayment: a Statement takes Allocations in both directions, in any order, and is Unallocated until they add up to it (D-106)", async () => {
	const example: [string, number][] = [
		["Dinner", 12.65],
		["Luggage 1", 6.75],
		["Luggage 2", 1.49],
		["Showerhead", -1.36],
	]
	for (const [index, order] of [
		example,
		[...example].reverse(),
		[example[0], example[3], example[2], example[1]],
	].entries()) {
		const id = `putt-${index}`
		await bank(id, 19.53)
		let left = 19.53
		for (const [title, amount] of order as [string, number][]) {
			expect(await refused(share(title, amount, id))).toEqual({})
			left = Math.round((left - amount) * 100) / 100
			expect(await getStatement(id)).toMatchObject({
				allocable_amount: left,
				is_unallocated: left !== 0,
			})
		}
		expect(left).toBe(0)
		expect(await lines(id)).toEqual(example)
	}
	const [showerhead] = await listRecords({ query: "showerhead" })
	expect(showerhead).toMatchObject({
		amount: -1.36,
		allocated_amount: -1.36,
		is_incomplete: false,
	})
})

test("Netted repayment: paying a friend less for what they owe works the same the other way round", async () => {
	await bank("friend", -8.64)
	await share("Their dinner", -10, "friend")
	expect(await getStatement("friend")).toMatchObject({
		allocable_amount: 1.36,
		is_unallocated: true,
	})
	await share("Showerhead", 1.36, "friend")
	expect(await getStatement("friend")).toMatchObject({
		allocable_amount: 0,
		is_unallocated: false,
	})
})

test("Netted repayment: deleting the netted Record leaves the Statement over, and its other Records still save", async () => {
	await bank("putt", 19.53)
	const dinner = await share("Dinner", 20.89)
	const showerhead = await share("Showerhead", -1.36)
	await deleteRecord(showerhead)
	expect(await getStatement("putt")).toMatchObject({
		allocable_amount: -1.36,
		is_unallocated: true,
	})
	await updateRecord(
		dinner,
		lunch({
			title: "Supper",
			amount: 20.89,
			allocations: [{ statementId: "putt", amount: 20.89 }],
		}),
	)
	expect(await lines("putt")).toEqual([["Supper", 20.89]])
})

test("Record: one on a fully allocated Statement still saves, with its Allocation the same or changed", async () => {
	await bank("full", -20)
	const id = await share("Lunch", -20, "full")
	const save = (amount: number) =>
		refused(updateRecord(id, lunch({ allocations: [{ statementId: "full", amount }] })))
	expect(await save(-20)).toEqual({})
	expect(await save(-21)).toEqual({})
	expect((await getStatement("full")).allocable_amount).toBe(1)
})

test("Record: a $0.00 Statement takes $0.00 Allocations from several Records", async () => {
	await bank("zero", 0)
	expect(await refused(share("First", 0, "zero"))).toEqual({})
	expect(await refused(share("Second", 0, "zero"))).toEqual({})
	expect(await getStatement("zero")).toMatchObject({ allocation_count: 2, is_unallocated: false })
})

test("Netted repayment: the netted line counts as spending in its Budget", async () => {
	const budget = await createBudget({
		name: "Trip",
		amount: 100,
		start_date: "2026-10-01",
		end_date: "2026-10-31",
	})
	await bank("putt", 19.53)
	const showerhead = await share("Showerhead", -1.36)
	await attachBudgetRecords(budget.id, [showerhead])
	expect((await getBudget(budget.id)).used_amount).toBe(1.36)
})

test("Netted repayment: a backup brings back every line unchanged", async () => {
	await bank("putt", 19.53)
	await share("Dinner", 20.89)
	await share("Showerhead", -1.36)
	const file = JSON.stringify(await exportData())
	await db.allocations.clear()
	await importData(parseImportFile(file))
	expect(await lines("putt")).toEqual([
		["Dinner", 20.89],
		["Showerhead", -1.36],
	])
})

test("Matching Records: a Statement that is over gets none", async () => {
	await bank("putt", 19.53)
	await share("Dinner", 20.89)
	expect(await createMatchingRecords({ title: "Repaid", categoryId: category }, ["putt"])).toBe(0)
	expect(await lines("putt")).toEqual([["Dinner", 20.89]])
})

test("Record: needs a title, a real date and time, an amount and a Category that exists, and a known treatment", async () => {
	expect(
		await refused(createRecord(lunch({ title: " ", datetime: "2026-02-31T10:00" }))),
	).toMatchObject({
		title: expect.any(Array),
		datetime: expect.any(Array),
	})
	expect(
		Object.keys(await refused(createRecord(lunch({ datetime: "2026-01-01T25:00" })))),
	).toEqual(["datetime"])
	expect(
		Object.keys(await refused(createRecord(lunch({ datetime: "2026-13-45T10:00" })))),
	).toEqual(["datetime"])
	expect(await refused(createRecord(lunch({ categoryId: "gone" })))).toEqual({
		category_id: ["Select a Category."],
	})
	expect(
		Object.keys(await refused(createRecord(lunch({ treatment: "gambling" as never })))),
	).toEqual(["analytics_treatment"])
	expect(await mine()).toEqual([])
	const id = await createRecord(
		lunch({ datetime: "2028-02-29T23:59", title: "  Leap  ", description: "  " }),
	)
	expect(await getRecord(id)).toMatchObject({
		title: "Leap",
		datetime: "2028-02-29 23:59",
		description: null,
	})
	expect(
		Object.keys(await refused(updateRecord(id, lunch({ datetime: "2026-02-29T10:00" })))),
	).toEqual(["datetime"])
	const missing = (run: Promise<unknown>) =>
		run.then(
			() => "saved",
			(error: Error) => error.message,
		)
	expect(await missing(updateRecord("gone", lunch()))).toBe("Record not found.")
	expect(await missing(getRecord("gone"))).toBe("Record not found.")
})

test("Record: saves each person once and both ends of a trip, or one place; a blank end is refused; clearing removes unused Locations", async () => {
	expect(await refused(createRecord(lunch({ location: " ", toLocation: " " })))).toEqual({
		location: ["Enter where this started."],
		to_location: ["Enter where this ended."],
	})
	const trip = await createRecord(
		lunch({
			title: "Taxi",
			people: [" Sam ", "Alex", "Sam", ""],
			location: " Home ",
			toLocation: " Changi ",
		}),
	)
	expect(await getRecord(trip)).toMatchObject({
		people: ["Alex", "Sam"],
		location: "Home",
		to_location: "Changi",
		subtitle: "w/ Alex, Sam @ Home → Changi",
	})
	const names = async () => (await listLocationTree()).nodes.map(n => n.name)
	expect(await names()).toEqual(expect.arrayContaining(["Home", "Changi"]))

	await updateRecord(trip, lunch({ title: "Taxi", people: [], location: "", toLocation: null }))
	expect(await getRecord(trip)).toMatchObject({
		people: [],
		location: null,
		to_location: null,
		subtitle: null,
	})
	expect(await names()).not.toContain("Home")
	expect(await names()).not.toContain("Changi")
	expect(await names()).toContain("Bedok")
})

test("Record search and Location filter: reach a Record through either trip end and any outer Location; the tree counts and orders nodes", async () => {
	const at = (title: string, people: string[], location: string, toLocation?: string) =>
		createRecord(lunch({ title, people, location, ...(toLocation ? { toLocation } : {}) }))
	const trip = await at("Trip", ["Sam", "Alex"], "Home", "Changi")
	await at("Other", ["Jo"], "Bugis")
	const climb = await at("Climb", [], "Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	const taxi = await at("Taxi", [], "Home", "Paradigm Mall, Johor Bahru, Malaysia")
	expect((await listRecords({ query: "alex" })).map(r => r.id)).toEqual([trip])
	expect((await listRecords({ query: " CHANGI " })).map(r => r.id)).toEqual([trip])

	const { nodes, home } = await listLocationTree()
	const node = (name: string, type?: string) =>
		nodes.find(n => n.name === name && (!type || n.type === type))
	const within = async (name: string) =>
		(await listRecords({ location: node(name)?.id })).map(r => r.id).sort()
	expect(await within("Paradigm Mall")).toEqual([climb, taxi].sort())
	expect(await within("Home")).toEqual([taxi, trip].sort())
	expect<unknown>(home).toEqual({
		country: node("Singapore", "country")?.id,
		city: node("Singapore", "city")?.id,
	})
	expect(node("Singapore", "country")).toMatchObject({ count: 8, hidden: true })
	expect(node("Malaysia")).toMatchObject({ count: 2, hidden: false })
	expect(node("Paradigm Mall")).toMatchObject({
		count: 2,
		text: "Paradigm Mall, Johor Bahru, Malaysia",
	})
	// Parents come before their children, busiest first.
	const order = nodes.map(n => n.name)
	expect(order.indexOf("Johor Bahru")).toBeLessThan(order.indexOf("Camp5"))
	expect(order.indexOf("Singapore")).toBeLessThan(order.indexOf("Malaysia"))
})

test("People: listed and offered by how often the workspace names them, and a Record's subtitle orders them the same way", async () => {
	const dinner = await createRecord(lunch({ people: ["Sam", "Alex"] }))
	await createRecord(lunch({ people: ["Alex"] }))
	await createRecord(lunch({ people: ["Jo", "Alex"] }))
	await createRecord(lunch({ people: ["Jo", "Bea"] }))
	expect((await recordCompletions()).people).toEqual([
		"Alex",
		"Jia Le",
		"Jo",
		"Bea",
		"Rong Xin",
		"Sam",
	])
	expect(await getRecord(dinner)).toMatchObject({
		people: ["Alex", "Sam"],
		subtitle: "w/ Alex, Sam",
	})
	expect((await recordCompletions()).titles).toContain("Lunch")
})

test("Records list: filters by dates, amounts, Monthly Budget, description and Budget, and lists newest first", async () => {
	const early = await createRecord(
		lunch({ title: "Early", datetime: "2026-09-30T23:59", amount: -5 }),
	)
	await createRecord(
		lunch({
			title: "First",
			datetime: "2026-10-01T00:00",
			amount: -50,
			description: "Team lunch",
		}),
	)
	await createRecord(
		lunch({
			title: "Last",
			datetime: "2026-10-31T18:00",
			amount: 20,
			monthlyBudget: { id: recurring },
		}),
	)
	expect(await mine()).toEqual(["Last", "First", "Early"])
	expect(await mine({ start_date: "2026-10-01", end_date: "2026-10-31" })).toEqual([
		"Last",
		"First",
	])
	expect(await mine({ min_amount: -50, max_amount: -5 })).toEqual(["First", "Early"])
	expect(await mine({ monthly_budget_id: recurring })).toEqual(["Last"])
	expect(await mine({ monthly_budget_id: daily })).toEqual(["First", "Early"])
	expect(await mine({ query: "team" })).toEqual(["First"])
	const budget = await createBudget({
		name: "Sept",
		amount: 10,
		start_date: "2026-09-01",
		end_date: "2026-09-30",
		automatic: true,
	})
	expect((await getBudget(budget.id)).records.map(r => r.id)).toContain(early)
	expect(await mine({ exclude_budget_id: budget.id })).toEqual(["Last", "First"])
})

test("Record: a new one dated inside an automatic Budget joins it, and deleting it removes its Allocations and Budget links", async () => {
	const budget = await createBudget({
		name: "Oct",
		amount: 100,
		start_date: "2026-10-01",
		end_date: "2026-10-31",
		automatic: true,
	})
	await bank("s", -10)
	const id = await createRecord(
		lunch({ location: "Tiny Cafe", allocations: [{ statementId: "s", amount: -10 }] }),
	)
	await createRecord(lunch({ title: "Next month", datetime: "2026-11-01T00:00" }))
	const titles = async () => (await getBudget(budget.id)).records.map(r => r.title)
	expect(await titles()).toContain("Lunch")
	expect(await titles()).not.toContain("Next month")
	await deleteRecord(id)
	expect(await titles()).not.toContain("Lunch")
	expect((await getStatement("s")).allocation_count).toBe(0)
	expect((await listLocationTree()).nodes.map(n => n.name)).not.toContain("Tiny Cafe")
	await expect(getRecord(id)).rejects.toThrow("Record not found.")
})

test("Record: one per Statement, each for what is left of it and dated from it; a fully allocated Statement makes none", async () => {
	await bank("a", -30, "2026-10-02 09:15")
	await bank("b", -12.5, "2026-10-03 18:00", "SHOP 01/10/26")
	await bank("full", -8)
	await createRecord(
		lunch({ title: "Part", amount: -10, allocations: [{ statementId: "a", amount: -10 }] }),
	)
	await createRecord(
		lunch({ title: "Whole", amount: -8, allocations: [{ statementId: "full", amount: -8 }] }),
	)
	expect(
		await createMatchingRecords({ title: "Groceries", categoryId: category }, [
			"a",
			"b",
			"full",
			"gone",
		]),
	).toBe(2)
	const made = await listRecords({ query: "groceries", category_ids: [category] })
	expect(made.map(r => [r.amount, r.datetime, r.is_incomplete])).toEqual([
		[-20, "2026-10-02 09:15", false],
		[-12.5, "2026-10-01 00:00", false],
	])
})

test("Record: overlapping creates cannot over-allocate a Statement", async () => {
	await bank("s", -100)
	const create = () =>
		createRecord(lunch({ amount: -100, allocations: [{ statementId: "s", amount: -100 }] }))
	await writeRace(create, create)
	expect((await getStatement("s")).allocable_amount).toBe(0)
	expect((await getStatement("s")).allocation_count).toBe(1)
})

test("Record: two overlapping saves from one revision, one saves and the other gets a conflict", async () => {
	const id = await createRecord(lunch())
	const { revision } = await getRecord(id)
	const results = await Promise.allSettled([
		updateRecord(id, lunch({ title: "A" }), revision),
		updateRecord(id, lunch({ title: "B" }), revision),
	])
	expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1)
	const rejected = results.find(r => r.status === "rejected") as PromiseRejectedResult
	expect(rejected.reason).toBeInstanceOf(ConflictError)
	expect(["A", "B"]).toContain((await getRecord(id)).title)
	expect((await getRecord(id)).revision).toBe(revision + 1)
})

test("Record: a save that starts while Records are being read reports what it stored", async () => {
	const existing = await db.records.toArray()
	const { listing, saved, hydrating, savedAgain } = {
		listing: listRecords(),
		saved: createRecord(lunch({ title: "While listing" })),
		hydrating: enrichRecords(existing),
		savedAgain: createRecord(lunch({ title: "While hydrating" })),
	}
	const outcomes = await Promise.allSettled([saved, savedAgain, listing, hydrating])
	expect(outcomes.map(outcome => outcome.status)).toEqual(Array(4).fill("fulfilled"))
	expect((await listRecords()).filter(r => r.title.startsWith("While "))).toHaveLength(2)
})

test("Record: a save that fails at its last step while Records are being read leaves nothing behind", async () => {
	await bank("half", -10)
	const existing = await db.records.toArray()
	const before = { records: existing.length, allocations: await db.allocations.count() }
	const refuse = () => {
		throw new Error("The disk is full.")
	}
	db.allocations.hook("creating", refuse)
	try {
		for (const read of [() => listRecords(), () => enrichRecords(existing)]) {
			const reading = read()
			const saving = createRecord(
				lunch({ allocations: [{ statementId: "half", amount: -10 }] }),
			)
			expect((await Promise.allSettled([saving, reading])).map(o => o.status)).toEqual([
				"rejected",
				"fulfilled",
			])
			expect({
				records: await db.records.count(),
				allocations: await db.allocations.count(),
			}).toEqual(before)
		}
	} finally {
		db.allocations.hook("creating").unsubscribe(refuse)
	}
})

test("Records list URL: part of a date is compared as text with each Record's whole day", async () => {
	for (const day of ["2026-09-30", "2026-10-01", "2026-10-31"])
		await createRecord(lunch({ title: day, datetime: `${day}T12:00` }))
	expect(await mine({ start_date: "2026-10", end_date: "2026-10" })).toEqual([])
	expect(await mine({ end_date: "2026-10" })).toEqual(["2026-09-30"])
	expect((await mine({ start_date: "2026-10" })).sort()).toEqual(["2026-10-01", "2026-10-31"])
	expect(await mine({ end_date: "2026-09-30 01" })).toEqual(["2026-09-30"])
	expect(await mine({ start_date: "2026-10-31 01" })).toEqual([])
})

test("Records list URL: a shared link narrows by every filter it carries", async () => {
	await bank("s1", -10, "2026-09-02 12:00")
	await createRecord(
		lunch({
			title: "A",
			datetime: "2026-09-02T12:00",
			location: "Bedok, Singapore",
			allocations: [{ statementId: "s1", amount: -10 }],
		}),
	)
	await createRecord(
		lunch({
			title: "B",
			amount: -30,
			datetime: "2026-09-02T13:00",
			location: "Johor Bahru, Malaysia",
		}),
	)
	await createRecord(
		lunch({ title: "C", datetime: "2026-09-03T14:00", monthlyBudget: "unbudgeted" }),
	)
	await createRecord(
		lunch({ title: "D", amount: 4, datetime: "2026-09-03T15:00", treatment: "income" }),
	)
	await createRecord(lunch({ title: "early", datetime: "2026-09-01T23:00" }))
	await createRecord(lunch({ title: "late", datetime: "2026-09-04T00:30" }))
	const malaysia = (await listLocationTree()).nodes.find(n => n.name === "Malaysia")?.id
	const base = `category_ids=${category}&start_date=2026-09-02&end_date=2026-09-03`
	const titles = async (extra = "") =>
		(await listRecords(parseRecordFilters(new URLSearchParams(`${base}&${extra}`)))).map(
			r => r.title,
		)
	expect(await titles()).toEqual(["D", "C", "B", "A"])
	expect(await titles("min_amount=-20&max_amount=-1")).toEqual(["C", "A"])
	expect(await titles(`location=${malaysia}`)).toEqual(["B"])
	expect(await titles("is_allocated=1")).toEqual(["A"])
	expect(await titles("is_allocated=0")).toEqual(["D", "C", "B"])
	expect(await titles("status=mismatch")).toEqual(["D", "C", "B"])
	expect(await titles("status=pending")).toEqual([])
	expect(await titles(`monthly_budget_id=${daily}`)).toEqual(["B", "A"])
	expect(await titles("show_unbudgeted=1")).toEqual(["C"])
	expect(await titles("treatment=income")).toEqual(["D"])
	expect(await titles("effective_income=true")).toEqual(["D"])
	expect(await titles("effective_spending=true")).toEqual(["C", "B", "A"])
	expect(await titles("effective_contributions=true")).toEqual([])
	expect(await titles("effective_withdrawals=true")).toEqual([])
})

test("Record: a Monthly Budget archived after use stays on its Records and their edits, but no other Record may pick it", async () => {
	const trips = {
		name: "Trips",
		color: "#123456",
		month: "2026-10-01",
		amount: 100,
		scope: "month",
	}
	const { id } = await upsertMonthlyBudget(trips)
	const kept = await createRecord(lunch({ monthlyBudget: { id } }))
	await upsertMonthlyBudget({ ...trips, id, archived: true })
	await updateRecord(kept, lunch({ title: "Lunch again", monthlyBudget: { id } }))
	expect(await getRecord(kept)).toMatchObject({
		title: "Lunch again",
		monthly_budget_id: id,
	})
	expect(await refused(createRecord(lunch({ monthlyBudget: { id } })))).toEqual({
		monthly_budget_id: ["Select an active Monthly Budget."],
	})
	expect(await refused(createRecord(lunch({ monthlyBudget: { id: "gone" } })))).toEqual({
		monthly_budget_id: ["Monthly Budget not found."],
	})
})

test("Record: an archived Monthly Budget is kept only by the Record already on it, not by one moving from another", async () => {
	const trips = {
		name: "Trips",
		color: "#123456",
		month: "2026-10-01",
		amount: 100,
		scope: "month",
	}
	const { id: archived } = await upsertMonthlyBudget(trips)
	await upsertMonthlyBudget({ ...trips, id: archived, archived: true })
	const other = await createRecord(lunch({ monthlyBudget: { id: recurring } }))
	expect(await refused(updateRecord(other, lunch({ monthlyBudget: { id: archived } })))).toEqual({
		monthly_budget_id: ["Select an active Monthly Budget."],
	})
})

test("Record completions: titles are offered once each, alphabetically, without blanks", async () => {
	await createRecord(lunch({ title: "Zoo trip" }))
	await createRecord(lunch({ title: "Zoo trip" }))
	await createRecord(lunch({ title: "Aquarium" }))
	const titles = (await recordCompletions()).titles
	expect(titles.filter(t => t === "Zoo trip")).toHaveLength(1)
	expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)))
	expect(titles.indexOf("Aquarium")).toBeLessThan(titles.indexOf("Zoo trip"))
	expect(titles.every(t => t.trim() !== "")).toBe(true)
})

test("Records list: filtering by a Category also lists its Subcategories' Records, and no sibling's or parent's", async () => {
	const child = (await createCategory({ ...food, name: "Snacks", parent_category_id: category }))
		.id
	const sibling = (await createCategory({ ...food, name: "Taxis" })).id
	const at = (title: string, categoryId: string) => createRecord(lunch({ title, categoryId }))
	await at("Parent", category)
	await at("Child", child)
	await at("Sibling", sibling)

	const titles = async (ids: string[]) =>
		(await listRecords({ category_ids: ids })).map(r => r.title).sort()
	expect(await titles([category])).toEqual(["Child", "Parent"])
	expect(await titles([child])).toEqual(["Child"])
	expect(await titles([child, sibling])).toEqual(["Child", "Sibling"])
})

test("Records and a Budget's Records: a Record shows its Category and Monthly Budget rows, and a deleted Category lists under its id", async () => {
	const id = await createRecord(lunch())
	const budgeted = (await getRecord(id)).monthly_budget
	expect(budgeted).toMatchObject({ id: daily })
	const withDefault = (await listRecords({ category_ids: [category] }))[0]?.category
	expect(withDefault).toMatchObject({
		id: category,
		name: "Food",
		can_delete: false,
		records_count: 0,
		default_monthly_budget: { id: daily },
	})
	expect((await getRecord(id)).category.default_monthly_budget?.id).toBe(daily)

	await db.categories.delete(category)
	const orphan = (await listRecords()).find(r => r.id === id)
	expect(orphan).toMatchObject({
		analytics_treatment: "automatic",
		category: {
			id: category,
			name: category,
			icon: "circle-question-mark",
			color: "#9E9E9E",
			parent_category_id: null,
			analytics_treatment: "automatic",
			default_monthly_budget_id: null,
			can_delete: false,
			records_count: 0,
			default_monthly_budget: null,
		},
		monthly_budget: null,
	})
	const budget = await createBudget({
		name: "October",
		amount: 100,
		start_date: "2026-10-01",
		end_date: "2026-10-31",
	})
	await db.budget_records.put({ budget_id: budget.id, record_id: id })
	expect((await getBudget(budget.id)).records[0]?.category.name).toBe(category)
})

test("Records list: live queries with a date filter refresh when Records, Allocations or People change", async () => {
	const seen: Awaited<ReturnType<typeof listRecords>>[] = []
	const wakes: Array<() => boolean> = []
	const waitFor = (
		predicate: (rows: Awaited<ReturnType<typeof listRecords>>) => boolean,
		label: string,
	) =>
		new Promise<void>((resolve, reject) => {
			const check = () => {
				const latest = seen.at(-1)
				if (!latest || !predicate(latest)) return false
				clearTimeout(timer)
				resolve()
				return true
			}
			const timer = setTimeout(
				() => reject(new Error(`timed out waiting for ${label}`)),
				1000,
			)
			if (!check()) wakes.push(check)
		})
	const sub = liveQuery(() =>
		listRecords({ start_date: "2026-10-01", end_date: "2026-10-05", category_ids: [category] }),
	).subscribe(rows => {
		seen.push(rows)
		for (let i = wakes.length - 1; i >= 0; i--) {
			const wake = wakes[i]
			if (wake?.()) wakes.splice(i, 1)
		}
	})
	try {
		await waitFor(rows => rows.length === 0, "initial empty range")

		const id = await createRecord(
			lunch({ title: "Meal", datetime: "2026-10-02T12:00", people: ["Sam", "Alex"] }),
		)
		await waitFor(
			rows =>
				rows.length === 1 &&
				rows[0]?.is_incomplete === true &&
				rows[0]?.people.join(",") === "Alex,Sam",
			"record added in range",
		)

		await bank("s-live-r", -10, "2026-10-02 12:00")
		await db.allocations.put({ statement_id: "s-live-r", record_id: id, amount: -10 })
		await waitFor(rows => rows[0]?.is_incomplete === false, "allocation completed")

		await createRecord(
			lunch({ title: "Earlier", datetime: "2026-09-10T12:00", people: ["Sam"] }),
		)
		await waitFor(
			rows => rows[0]?.people.join(",") === "Sam,Alex",
			"global people frequency updated from outside date range",
		)
	} finally {
		sub.unsubscribe()
	}
})
