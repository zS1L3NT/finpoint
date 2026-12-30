// The MCP server's tools for Budgets, Monthly Budgets and Categories, with the app on the same Drive: their
// figures are the app's, and what they change reaches the app or is refused with the reason.
import { expect, test } from "bun:test"
import { budgetCategorySpending, budgetProgress } from "@/core/budgets"
import { db } from "@/data/db"
import {
	attachBudgetRecords,
	createBudget,
	deleteBudget,
	getBudget,
	listBudgets,
	updateBudget,
} from "@/logic/budgets"
import { createCategory, deleteCategory, listCategories, updateCategory } from "@/logic/categories"
import { pushDrive } from "@/logic/drive-sync"
import { getMonthlyBudgetAmountSource, upsertMonthlyBudget } from "@/logic/monthly-budgets"
import { listRecords } from "@/logic/records"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { mcpWithApp } from "../support/mcp-app"
import { updateRecord } from "../support/record-writes"

workspace("populated")
const { app, sync, connect } = mcpWithApp()

type Client = Awaited<ReturnType<typeof connect>>
type Shown = Record<string, any>

const { manual, automatic } = IDS.budgets
const { daily, recurring, travelArchived } = IDS.monthlyBudgets
const trip = { name: "Trip", amount: 300, start_date: "2026-10-05", end_date: "2026-10-12" }
const KEPT =
	"What this change was based on was changed in Finpoint first, so Finpoint's version was kept."
const refusals = async ({ ask }: Client) =>
	(await ask("workspace_info")).all_refused_changes.map((row: Shown) => row.message)
const linked = async (id: string) =>
	(await db.budget_records.where("budget_id").equals(id).toArray()).map(l => l.record_id).sort()

test("MCP Budgets: the list is the app's, searched and in pages", async () => {
	await createBudget({ ...trip, start_date: "2026-11-01", end_date: "2026-11-09" })
	await pushDrive()
	const { ask } = await connect()
	for (const query of [undefined, "october", "900", "nothing"]) {
		const inApp = await listBudgets({ query })
		const { currency, total, next_offset, rows } = await ask("list_budgets", { query })
		expect([currency, total, next_offset]).toEqual(["SGD", inApp.length, null])
		expect(rows).toEqual(inApp)
	}
	const second = await ask("list_budgets", { limit: 1, offset: 1 })
	expect([second.total, second.next_offset, second.rows.length]).toEqual([3, 2, 1])
	expect(second.rows[0].id).toBe((await listBudgets())[1]?.id)
})

test("MCP Budgets: progress, spending by Category and Records are the app's", async () => {
	const { id: later } = await createBudget({ ...trip, automatic: true, end_date: "2026-10-20" })
	await updateRecord(IDS.records.unicode, {
		title: "Later",
		amount: -33.33,
		datetime: "2026-10-18T10:00",
		categoryId: IDS.categories.dining,
	})
	await pushDrive()
	const { ask, refused } = await connect()
	for (const id of [manual, automatic, later]) {
		const { records, ...budget } = await getBudget(id)
		const answer = await ask("get_budget", { id })
		expect(answer.budget).toEqual(budget)
		const progress = budgetProgress(records, budget.start_date, budget.end_date, "2026-10-15")
		expect(answer.progress).toEqual({
			days: progress.dayCount,
			elapsed_days: progress.elapsedDays,
			remaining_days: progress.remainingDays,
			spent: progress.spent,
			scheduled: progress.scheduled,
			pace: progress.pace,
			projected: progress.projected,
		})
		expect(answer.spending_by_category).toEqual(
			budgetCategorySpending(records, await listCategories()).map(
				({ id, name, spending, records }) => ({ id, name, spending, records }),
			),
		)
		expect(answer.records.rows.map((row: Shown) => row.id)).toEqual(records.map(r => r.id))
		expect([answer.currency, answer.records.total]).toEqual(["SGD", records.length])
	}
	const page = (await ask("get_budget", { id: automatic, limit: 1, offset: 1 })).records
	expect([page.rows.length, page.total, page.next_offset]).toEqual([1, 3, 2])
	expect(await refused("get_budget", { id: "gone" })).toBe(
		"No Budget has this id. It may have been deleted.",
	)
})

test("MCP Budgets: one is created, edited field by field and deleted, and its Records stay", async () => {
	const { ask, refused } = await connect()
	const plainOne = await ask("create_budget", trip)
	expect(plainOne).toMatchObject({ budget: { ...trip, automatic: false }, attached_records: 0 })
	const made = await ask("create_budget", { ...trip, automatic: true })
	const inside = (await listRecords(trip)).map(record => record.id).sort()
	expect(inside.length).toBeGreaterThan(2)
	expect(made.attached_records).toBe(inside.length)
	const { id } = made.budget
	for (const [field, value] of [
		["name", "Tokyo"],
		["amount", 450],
		["start_date", "2026-10-06"],
		["end_date", "2026-10-08"],
		["automatic", false],
	] as const) {
		const { budget } = await ask("update_budget", { id, [field]: value })
		expect(budget[field]).toBe(value)
	}
	await sync()
	expect(await db.budgets.get(id)).toEqual({
		id,
		name: "Tokyo",
		amount: 450,
		start_date: "2026-10-06",
		end_date: "2026-10-08",
		automatic: false,
	})
	expect(await linked(id)).toEqual(inside)

	expect(await ask("delete_item", { type: "budget", id })).toMatchObject({
		deleted_budget_id: id,
	})
	await sync()
	expect([await db.budgets.get(id), await linked(id)]).toEqual([undefined, []])
	expect(await db.records.bulkGet(inside)).not.toContain(undefined)
	const gone = "No Budget has this id. It may have been deleted."
	expect(await refused("delete_item", { type: "budget", id })).toBe(gone)
	expect(await refused("update_budget", { id, name: "x" })).toBe(gone)
	expect(await refused("update_budget", { id: manual })).toBe(
		"Give at least one field to change.",
	)
	expect(await refused("create_budget", { ...trip, end_date: "2026-10-01" })).toBe(
		"end_date: The end date must be on or after the start date.",
	)
})

test("MCP Budgets: Records are attached and detached once, and the answer names those already so", async () => {
	const { ask, refused } = await connect()
	const { groceries, unicode, split } = IDS.records
	const change = (action: string, record_ids: string[], id: string = manual) => ({
		id,
		action,
		record_ids,
	})
	const attached = await ask("change_budget_records", change("attach", [split, split, groceries]))
	expect(attached).toMatchObject({
		attached_record_ids: [split],
		unchanged_record_ids: [groceries],
		budget: { id: manual },
	})
	const detached = await ask("change_budget_records", change("detach", [groceries, "t1-r-zero"]))
	expect(detached).toMatchObject({
		detached_record_ids: [groceries],
		unchanged_record_ids: ["t1-r-zero"],
	})
	await sync()
	expect(await linked(manual)).toEqual([split, unicode].sort())
	expect(detached.budget.used_amount).toBe((await getBudget(manual)).used_amount)
	const refuse = (action: string, ids: string[], id?: string) =>
		refused("change_budget_records", change(action, ids, id))
	expect(await refuse("attach", [split])).toBe("record_ids: All of these are attached already.")
	expect(await refuse("detach", [groceries])).toBe(
		"record_ids: None of these is attached to this Budget.",
	)
	expect(await refuse("attach", ["no", split, "none"])).toBe(
		"record_ids: No Record has the id no, none.",
	)
	expect(await refuse("attach", [split], "gone")).toBe(
		"No Budget has this id. It may have been deleted.",
	)
})

/** The amount the app has for a month. */
async function month(id: string, day: string) {
	const { override, ownDefault, previousDefault } = await getMonthlyBudgetAmountSource(id, day)
	return override ? override.amount : ((ownDefault ?? previousDefault)?.amount ?? null)
}

test("MCP Monthly Budgets: the rule each month follows is shown, and each of the three can be set", async () => {
	const { ask } = await connect()
	const rules = async (on: string) =>
		(await ask("list_monthly_budgets", { month: on })).monthly_budgets.map((row: Shown) => [
			row.id,
			row.amount_rule,
			row.amount,
		])
	expect(await rules("2026-08")).toEqual([
		[daily, "override_default", 950],
		[recurring, "override_default", 1800],
		[travelArchived, "default", null],
	])
	expect((await rules("2026-09"))[0]).toEqual([daily, "override_one_month", 1000])

	const save = async (input: object) => (await ask("save_monthly_budget", input)).monthly_budget
	const one = { id: daily, month: "2026-11" }
	expect(await save({ ...one, amount_rule: "override_default", amount: 700 })).toMatchObject({
		name: "Daily",
		amount: 700,
		amount_rule: "override_default",
	})
	// Without a month, this one.
	const now = await ask("save_monthly_budget", {
		id: daily,
		amount_rule: "override_one_month",
		amount: 0,
	})
	expect(now).toMatchObject({ month: "2026-10", currency: "SGD", monthly_budget: { amount: 0 } })
	await sync()
	const amounts = async () =>
		Promise.all(["2026-10-01", "2026-11-01", "2026-12-01"].map(day => month(daily, day)))
	expect(await amounts()).toEqual([0, 700, 700])
	expect(await save({ ...one, amount_rule: "default" })).toMatchObject({
		amount: 950,
		amount_rule: "default",
	})
	expect(
		await save({ id: daily, amount_rule: "override_one_month", amount: null }),
	).toMatchObject({ amount: null, amount_rule: "override_one_month" })
	await sync()
	expect(await amounts()).toEqual([null, 950, 950])
})

test("MCP Monthly Budgets: a rename, a colour or archiving leaves every month's rule and amount alone", async () => {
	const { ask, refused } = await connect()
	// In October, one is overridden with none, and one follows no default; from August, one sets it.
	await upsertMonthlyBudget({
		id: recurring,
		name: "Recurring",
		color: "#a78bfa",
		month: "2026-10-01",
		amount: 1750,
		scope: "default",
	})
	await pushDrive()
	const sources = () =>
		Promise.all(
			[daily, recurring, travelArchived].map(id =>
				getMonthlyBudgetAmountSource(id, "2026-10-01"),
			),
		)
	const before = await sources()
	for (const [id, name] of [
		[daily, "Each day"],
		[recurring, "Bills"],
		[travelArchived, "Trips"],
	]) {
		const { monthly_budget } = await ask("save_monthly_budget", { id, name })
		expect(monthly_budget).toMatchObject({ id, name, archived: id === travelArchived })
	}
	await ask("save_monthly_budget", { id: daily, color: "#112233" })
	await ask("save_monthly_budget", { id: travelArchived, archived: false })
	await sync()
	expect(await sources()).toEqual(before)
	expect(await db.monthly_budgets.get(daily)).toMatchObject({
		name: "Each day",
		color: "#112233",
	})
	expect(await db.monthly_budgets.get(travelArchived)).toMatchObject({
		name: "Trips",
		color: "#fb7185",
		archived: false,
	})
	expect(await refused("save_monthly_budget", { id: daily, archived: true })).toStartWith(
		"archived: This Monthly Budget is still used by the default of the Category Dining Out, the default of the Category Groceries.",
	)
})

test("MCP Monthly Budgets: a new one starts with the amount given or none, and unclear input is refused", async () => {
	const { ask, refused } = await connect()
	const bare = (await ask("save_monthly_budget", { name: "Gifts" })).monthly_budget
	expect(bare).toMatchObject({ archived: false, amount: null, amount_rule: "default" })
	const pets = (
		await ask("save_monthly_budget", {
			name: "Pets",
			amount_rule: "override_default",
			amount: 80,
			color: "#445566",
		})
	).monthly_budget
	await sync()
	expect(await db.monthly_budgets.get(bare.id)).toMatchObject({ color: "#64748b" })
	expect(await db.monthly_budgets.get(pets.id)).toMatchObject({ color: "#445566" })
	expect(await month(pets.id, "2027-01-01")).toBe(80)

	const refuse = (input: object) => refused("save_monthly_budget", input)
	expect(await refuse({ amount_rule: "default" })).toBe(
		"name: Name the new Monthly Budget, or give the id of the one to edit.",
	)
	expect(await refuse({ name: "x", archived: true })).toBe(
		"archived: A new one cannot be archived.",
	)
	expect(await refuse({ name: "Pets" })).toBe("name: This Monthly Budget name is already taken.")
	expect(await refuse({ id: "gone", name: "x" })).toBe(
		"No Monthly Budget has this id. It may have been deleted.",
	)
	expect(await refuse({ id: daily })).toBe("Give at least one field to change.")
	for (const unclear of [{ amount: 5 }, { amount: null }, { month: "2026-11" }])
		expect(await refuse({ id: daily, ...unclear })).toBe(
			"amount_rule: Say whether the amount is for one month (override_one_month) or from that month onward (override_default).",
		)
	expect(await refuse({ id: daily, amount_rule: "default", amount: 5 })).toBe(
		"amount: The default rule takes no amount of its own.",
	)
	expect(await refuse({ id: daily, amount_rule: "override_one_month" })).toBe(
		"amount: Give the amount, or null for none.",
	)
})

test("MCP Categories: a new one has what it is given, and a Subcategory starts from its Category", async () => {
	const { ask, refused } = await connect()
	const save = async (input: object) => (await ask("save_category", input)).category
	const hobbies = await save({
		name: "Hobbies",
		icon: "puzzle",
		color: "#123456",
		analytics_treatment: "spending",
		default_monthly_budget_id: daily,
	})
	expect(hobbies).toMatchObject({
		id: "hobbies",
		analytics_treatment: "spending",
		default_monthly_budget: { id: daily, name: "Daily" },
		children: [],
	})
	const crafts = await save({ name: "Crafts", parent_category_id: "hobbies" })
	expect(crafts).toMatchObject({ id: "crafts", default_monthly_budget: { id: daily } })
	const plain = await save({ name: "Plain" })
	expect(plain).toMatchObject({ analytics_treatment: "automatic", default_monthly_budget: null })
	await save({ name: "Own", parent_category_id: "hobbies", default_monthly_budget_id: null })
	await sync()
	const stored = async (id: string) => db.categories.get(id)
	expect(await stored("crafts")).toEqual({
		id: "crafts",
		name: "Crafts",
		icon: "puzzle",
		color: "#123456",
		parent_category_id: "hobbies",
		analytics_treatment: "spending",
		default_monthly_budget_id: daily,
	})
	expect(await stored("plain")).toMatchObject({
		icon: "tag",
		color: "#64748b",
		parent_category_id: null,
		default_monthly_budget_id: null,
	})
	expect((await stored("own"))?.default_monthly_budget_id).toBeNull()

	const refuse = (input: object) => refused("save_category", input)
	expect(await refuse({ icon: "tag" })).toBe(
		"name: Name the new Category, or give the id of the one to edit.",
	)
	expect(await refuse({ name: "Hobbies" })).toBe(
		"name: A Category with a similar name already exists.",
	)
	expect(await refuse({ id: "gone", name: "x" })).toBe(
		"No Category has this id. It may have been deleted.",
	)
	expect(await refuse({ id: "hobbies" })).toBe("Give at least one field to change.")
	expect(await refuse({ id: "hobbies", parent_category_id: "plain" })).toBe(
		"parent_category_id: A top-level Category cannot become a Subcategory.",
	)
	expect(await refuse({ name: "x", default_monthly_budget_id: travelArchived })).toBe(
		"default_monthly_budget_id: Select an active Monthly Budget.",
	)
})

test("MCP Categories: a rename gives a new id, which the answer names, and everything in it follows", async () => {
	const { ask, refused } = await connect()
	await ask("save_category", { name: "Hobbies", icon: "puzzle", analytics_treatment: "spending" })
	await ask("save_category", { name: "Crafts", parent_category_id: "hobbies" })
	const { record } = await ask("create_record", {
		title: "Yarn",
		amount: -8,
		datetime: "2026-10-14T09:30",
		category_id: "hobbies",
	})
	const renamed = await ask("save_category", { id: "hobbies", name: "Pastimes" })
	expect(renamed.id_change).toBe(
		"Its id was hobbies and is now pastimes, because a Category's id comes from its name. Use the new one from here on.",
	)
	expect(renamed.category).toMatchObject({
		id: "pastimes",
		analytics_treatment: "spending",
		records_count: 1,
		children: [{ id: "crafts" }],
	})
	expect((await ask("get_record", { id: record.id })).record.category.id).toBe("pastimes")
	expect(await refused("save_category", { id: "hobbies", icon: "tag" })).toBe(
		"No Category has this id. It may have been deleted.",
	)
	const recoloured = await ask("save_category", { id: "pastimes", color: "#abcdef" })
	expect(recoloured.id_change).toBeUndefined()
	const moved = await ask("save_category", { id: "crafts", parent_category_id: null })
	expect(moved.category).toMatchObject({ id: "crafts", children: [] })
	await sync()
	expect(await db.categories.get("hobbies")).toBeUndefined()
	expect(await db.categories.get("pastimes")).toMatchObject({ icon: "puzzle", color: "#abcdef" })
	expect((await db.categories.get("crafts"))?.parent_category_id).toBeNull()
	expect((await db.records.get(record.id))?.category_id).toBe("pastimes")

	expect(await refused("delete_item", { type: "category", id: "pastimes" })).toBe(
		"category: This Category is still in use.",
	)
	expect(await ask("delete_item", { type: "category", id: "crafts" })).toMatchObject({
		deleted_category_id: "crafts",
	})
	expect(await refused("delete_item", { type: "category", id: "crafts" })).toBe(
		"No Category has this id. It may have been deleted.",
	)
	await sync()
	expect(await db.categories.get("crafts")).toBeUndefined()
})

test("MCP changes: a Budget, Monthly Budget or Category the device changed first keeps the device's version", async () => {
	await createCategory({ name: "Hobbies", icon: "tag", color: "#123456" })
	await pushDrive()
	const client = await connect()
	const { ask } = client
	await ask("update_budget", { id: manual, name: "Assistant" })
	await ask("change_budget_records", {
		id: automatic,
		action: "attach",
		record_ids: [IDS.records.split],
	})
	await ask("save_monthly_budget", { id: daily, amount_rule: "override_one_month", amount: 5 })
	await ask("save_category", { id: "hobbies", icon: "puzzle" })

	await updateBudget(manual, { ...trip, name: "Device" })
	await attachBudgetRecords(automatic, [IDS.records.split])
	const own = { id: daily, name: "Daily", color: "#38bdf8", month: "2026-10-01" }
	await upsertMonthlyBudget({ ...own, amount: 20, scope: "month" })
	await updateCategory("hobbies", { name: "Pastimes", icon: "tag", color: "#123456" })
	await sync()
	expect((await db.budgets.get(manual))?.name).toBe("Device")
	expect(await month(daily, "2026-10-01")).toBe(20)
	expect(await db.categories.toArray()).toContainEqual(
		expect.objectContaining({ id: "pastimes", icon: "tag" }),
	)
	await sync()
	expect(await refusals(client)).toEqual([KEPT, KEPT, KEPT, KEPT])

	// Already deleted on the device: a delete has nothing to refuse.
	await ask("delete_item", { type: "budget", id: manual })
	await ask("delete_item", { type: "category", id: "pastimes" })
	await deleteBudget(manual)
	await deleteCategory("pastimes")
	await sync()
	await sync()
	expect((await refusals(client)).length).toBe(4)
	expect(app.changes).toEqual([])
})
