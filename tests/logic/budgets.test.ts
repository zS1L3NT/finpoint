import { beforeEach, expect, test } from "bun:test"
import { liveQuery } from "dexie"
import { db } from "@/data/db"
import {
	attachBudgetRecords,
	budgetCategorySpending,
	budgetProgress,
	createBudget,
	deleteBudget,
	detachBudgetRecords,
	getBudget,
	listBudgets,
	updateBudget,
} from "@/logic/budgets"
import { createCategory, listCategories } from "@/logic/categories"
import { deleteRecord, listRecords } from "@/logic/records"
import { workspace } from "../support/database"
import { databaseWork } from "../support/database-work"
import { createRecord } from "../support/record-writes"
import { validationErrors } from "../support/validation-errors"
import { type RaceOutcome, writeRace } from "../support/write-race"

workspace("empty")

const october = { start_date: "2026-10-01", end_date: "2026-10-31" }
let food = ""

beforeEach(async () => {
	food = (await createCategory({ name: "Food", icon: "utensils", color: "#123456" })).id
})

const add = (title: string, amount: number, categoryId = food, day = "05") =>
	createRecord({ title, amount, datetime: `2026-10-${day}T12:00`, categoryId })
const manualBudget = (name = "Trip", amount = 500) =>
	createBudget({ name, amount, ...october, automatic: false })

test("Budget: spent sums its attached Records under the Dashboard treatment rule, refunds subtracting, equal on list and detail (D-090)", async () => {
	const transfer = await createCategory({
		name: "Transfer",
		icon: "x",
		color: "#123456",
		analytics_treatment: "neutral",
	})
	const shop = await createCategory({
		name: "Shop",
		icon: "x",
		color: "#123456",
		analytics_treatment: "spending",
	})
	const budget = await manualBudget("October", 2000)
	await attachBudgetRecords(budget.id, [
		await add("Groceries", -1500), // Automatic and negative: spending
		await add("Move", 300, transfer.id), // Transfer: never counts
		await add("Salary", 3000), // Automatic and positive: income, does not reduce spending
		await add("Kettle", -100, shop.id), // Spending
		await add("Kettle refund", 130, shop.id), // a Spending refund subtracts
	])
	expect((await getBudget(budget.id)).used_amount).toBe(1470)
	expect((await listBudgets()).find(b => b.id === budget.id)?.used_amount).toBe(1470)
})

const categorySpending = async (records: Awaited<ReturnType<typeof add>>[]) => {
	const budget = await manualBudget()
	await attachBudgetRecords(budget.id, records)
	return budgetCategorySpending((await getBudget(budget.id)).records, await listCategories())
}
const row = (id: string, name: string, spending: number, records: number) => ({
	id,
	name,
	icon: "x",
	color: "#123456",
	spending,
	outflow: spending,
	refunds: 0,
	records,
})

test("Budget Category spending: a Subcategory's Records count for its parent, and income and Transfers count for no Category", async () => {
	const home = await createCategory({ name: "Home", icon: "x", color: "#123456" })
	const lamp = await createCategory({
		name: "Lamps",
		icon: "x",
		color: "#123456",
		parent_category_id: home.id,
	})
	const transfer = await createCategory({
		name: "Transfer",
		icon: "x",
		color: "#123456",
		analytics_treatment: "neutral",
	})
	const rows = await categorySpending([
		await add("Rent", -800, home.id),
		await add("Lamp", -40, lamp.id),
		await add("Rent back from a flatmate", 0.5, home.id), // Automatic and positive: income
		await add("Move", -300, transfer.id),
	])
	expect(rows).toEqual([row(home.id, "Home", 840, 2)])
})

test("Budget Category spending: refunds net against their Category, a Category they cancel stays at zero, and rows follow the Categories' order", async () => {
	const shop = await createCategory({
		name: "Shop",
		icon: "x",
		color: "#123456",
		analytics_treatment: "spending",
	})
	const home = await createCategory({
		name: "Home",
		icon: "x",
		color: "#123456",
		analytics_treatment: "spending",
	})
	const rows = await categorySpending([
		await add("Buy", -100, shop.id),
		await add("Refund", 130, shop.id),
		await add("Chair", -50, home.id),
		await add("Chair returned", 50, home.id),
	])
	const order = (await listCategories()).map(category => category.id)
	expect(order.indexOf(home.id)).toBeLessThan(order.indexOf(shop.id))
	expect(rows).toEqual([row(home.id, "Home", 0, 2), row(shop.id, "Shop", -30, 2)])
})

test("Budget: a refund larger than the spending leaves spent negative", async () => {
	const shop = await createCategory({
		name: "Shop",
		icon: "x",
		color: "#123456",
		analytics_treatment: "spending",
	})
	const budget = await manualBudget()
	await attachBudgetRecords(budget.id, [
		await add("Buy", -100, shop.id),
		await add("Refund", 130, shop.id),
	])
	expect((await getBudget(budget.id)).used_amount).toBe(-30)
	expect((await listBudgets())[0]?.used_amount).toBe(-30)
})

test("Budget: spent adds cent amounts exactly", async () => {
	const shop = await createCategory({
		name: "Shop",
		icon: "x",
		color: "#123456",
		analytics_treatment: "spending",
	})
	const budget = await manualBudget()
	await attachBudgetRecords(budget.id, [
		await add("Bread", -0.1, shop.id),
		await add("Milk", -0.2, shop.id),
		await add("Eggs", -12.35, shop.id),
		await add("Deposit back", 1.05, shop.id),
	])
	// 0.10 + 0.20 + 12.35 - 1.05, with no floating-point drift.
	expect((await getBudget(budget.id)).used_amount).toBe(11.6)
})

test("Budgets list: newest start date first (D-089)", async () => {
	for (const [name, start_date] of [
		["September", "2026-09-01"],
		["November", "2026-11-01"],
		["Mid October", "2026-10-15"],
		["August", "2026-08-01"],
	] as const)
		await createBudget({ name, amount: 100, start_date, end_date: "2026-12-31" })
	expect((await listBudgets()).map(b => b.name)).toEqual([
		"November",
		"Mid October",
		"September",
		"August",
	])
})

test("Budget: a negative amount is refused on create and update, and the stored amount is kept", async () => {
	const input = { name: "Bad", amount: -500, ...october }

	expect(Object.keys(await validationErrors(createBudget(input)))).toEqual(["amount"])
	expect(await listBudgets()).toEqual([])
	const budget = await manualBudget("Good", 2000)
	expect(Object.keys(await validationErrors(updateBudget(budget.id, input)))).toEqual(["amount"])
	expect((await getBudget(budget.id)).amount).toBe(2000)
	expect((await updateBudget(budget.id, { ...input, amount: 0 })).amount).toBe(0)
})

test("Budget: an end date before the start date or an impossible date is refused", async () => {
	const errorsOf = (input: { start_date: string; end_date: string }) =>
		validationErrors(createBudget({ name: "Odd", amount: 10, ...input }))
	expect(
		Object.keys(await errorsOf({ start_date: "2026-10-10", end_date: "2026-10-09" })),
	).toEqual(["end_date"])
	expect(
		Object.keys(await errorsOf({ start_date: "2026-02-31", end_date: "2026-03-01" })),
	).toEqual(["start_date"])
	expect(await listBudgets()).toEqual([])
})

test("automatic Budget: takes the Records already dated inside its window, and only those", async () => {
	const inside = await add("Inside", -10, food, "01")
	const last = await add("Last day", -20, food, "31")
	await createRecord({
		title: "Before",
		amount: -40,
		datetime: "2026-09-30T23:59",
		categoryId: food,
	})
	const budget = await createBudget({ name: "Auto", amount: 100, ...october, automatic: true })
	expect((await getBudget(budget.id)).records.map(r => r.id).sort()).toEqual(
		[inside, last].sort(),
	)
	expect((await getBudget(budget.id)).used_amount).toBe(30)
})

test("automatic Budget: links every Record from the first day to the last, with or without a time, each once", async () => {
	const template = await db.records.get(await add("Template", -1))
	if (!template) throw new Error("The template Record is missing.")
	await db.records.clear()
	const dated = (id: string, datetime: string) => ({ ...template, id, datetime })
	await db.records.bulkAdd([
		dated("day-before", "2026-09-30"),
		dated("minute-before", "2026-09-30 23:59"),
		dated("first-untimed", "2026-10-01"),
		dated("first-midnight", "2026-10-01 00:00"),
		dated("same-minute-a", "2026-10-15 12:00"),
		dated("same-minute-b", "2026-10-15 12:00"),
		dated("last-untimed", "2026-10-31"),
		dated("last-minute", "2026-10-31 23:59"),
		dated("day-after", "2026-11-01"),
		dated("midnight-after", "2026-11-01 00:00"),
	])

	const budget = await createBudget({ name: "Auto", amount: 100, ...october, automatic: true })

	expect((await db.budget_records.toArray()).map(link => link.record_id).sort()).toEqual([
		"first-midnight",
		"first-untimed",
		"last-minute",
		"last-untimed",
		"same-minute-a",
		"same-minute-b",
	])
	expect((await getBudget(budget.id)).records).toHaveLength(6)
})

test("automatic Budget: a failed link leaves neither the Budget nor any link", async () => {
	await add("First", -10, food, "01")
	await add("Second", -20, food, "02")
	let links = 0
	const failSecond = () => {
		if (++links === 2) throw new Error("The link could not be written.")
	}
	db.budget_records.hook("creating", failSecond)
	try {
		await expect(
			createBudget({ name: "Auto", amount: 100, ...october, automatic: true }),
		).rejects.toThrow("The link could not be written.")
	} finally {
		db.budget_records.hook("creating").unsubscribe(failSecond)
	}
	expect(links).toBe(2)
	expect(await listBudgets()).toEqual([])
	expect(await db.budget_records.count()).toBe(0)
})

test("automatic Budget: creating one makes as many database requests for 40 Records as for 2, and reads none outside its window", async () => {
	const template = await db.records.get(await add("Template", -1))
	if (!template) throw new Error("The template Record is missing.")
	await db.records.clear()
	await db.records.bulkAdd(
		["2026-09-10 12:00", "2026-10-10 12:00", "2026-11-10 12:00"].flatMap((datetime, month) =>
			Array.from({ length: [60, 40, 2][month] ?? 0 }, (_, i) => ({
				...template,
				id: `${month}-${i}`,
				datetime,
			})),
		),
	)

	const create = async (start_date: string, end_date: string) => {
		const work = await databaseWork(() =>
			createBudget({ name: start_date, amount: 100, start_date, end_date, automatic: true }),
		)
		return { ...work, linked: (await getBudget(work.result.id)).records.length }
	}
	const many = await create("2026-10-01", "2026-10-31")
	const few = await create("2026-11-01", "2026-11-30")

	expect([many.linked, few.linked]).toEqual([40, 2])
	expect(many.requests).toBe(few.requests)
	expect(many.rows.records).toBeLessThanOrEqual(40)
	expect(few.rows.records).toBeLessThanOrEqual(2)
})

test("Budget: attaching and detaching several Records is all or nothing, ignores repeats and updates spent", async () => {
	const budget = await manualBudget()
	const first = await add("Flight", -120)
	const second = await add("Hotel", -200)

	await expect(attachBudgetRecords(budget.id, [first, "missing"])).rejects.toThrow(
		"Record not found.",
	)
	expect((await getBudget(budget.id)).records).toHaveLength(0)

	await attachBudgetRecords(budget.id, [first, second, first])
	expect((await getBudget(budget.id)).records.map(r => r.id).sort()).toEqual(
		[first, second].sort(),
	)
	expect((await getBudget(budget.id)).used_amount).toBe(320)

	await detachBudgetRecords(budget.id, [first, first])
	expect((await getBudget(budget.id)).records.map(r => r.id)).toEqual([second])
	expect((await getBudget(budget.id)).used_amount).toBe(200)
	await detachBudgetRecords(budget.id, [second])
	expect((await getBudget(budget.id)).used_amount).toBe(0)
})

test("Budget detail: orders same-minute Records like the Records list", async () => {
	const budget = await manualBudget()
	const ids = [
		await add("Zed", -5),
		await add("Alpha", -5),
		await add("Big", -50),
		await add("Early", -1, food, "04"),
	]
	await attachBudgetRecords(budget.id, ids)
	const detail = (await getBudget(budget.id)).records.map(r => r.title)
	expect(detail).toEqual((await listRecords()).map(r => r.title))
	expect(detail.at(-1)).toBe("Early")
})

test("Budget: attaching a Record to a deleted Budget, or to a Record being deleted, stores nothing", async () => {
	const linksOf = async (recordId: string) =>
		db.budget_records.where("record_id").equals(recordId).count()
	const reason = (outcome: RaceOutcome) =>
		outcome.status === "rejected" ? (outcome.reason as Error).message : "saved"

	const record = await add("Lunch", -10)
	const deleted = await manualBudget("Deleted")
	await deleteBudget(deleted.id)
	expect(await db.budgets.get(deleted.id)).toBeUndefined()
	await expect(attachBudgetRecords(deleted.id, [record])).rejects.toThrow("Budget not found.")
	expect(await linksOf(record)).toBe(0)

	// A Budget deleted while the attach is held: the delete wins and the attach finds no Budget.
	const racing = await manualBudget("Racing")
	const [attachedFirst, deletedSecond] = await writeRace(
		() => attachBudgetRecords(racing.id, [record]),
		() => deleteBudget(racing.id),
	)
	expect(reason(deletedSecond)).toBe("saved")
	expect(reason(attachedFirst)).toBe("Budget not found.")
	expect(await db.budgets.get(racing.id)).toBeUndefined()
	expect(await linksOf(record)).toBe(0)

	// A Record deleted while the attach is held: the delete wins and the attach finds no Record.
	const budget = await manualBudget()
	const doomed = await add("Dinner", -20)
	const [attach, remove] = await writeRace(
		() => attachBudgetRecords(budget.id, [doomed]),
		() => deleteRecord(doomed),
	)
	expect(reason(remove)).toBe("saved")
	expect(reason(attach)).toBe("Record not found.")
	expect(await db.records.get(doomed)).toBeUndefined()
	expect(await linksOf(doomed)).toBe(0)
	expect((await getBudget(budget.id)).records).toEqual([])
})

const spend = (day: string, amount: number) => ({
	datetime: `${day} 12:00`,
	amount,
	analytics_treatment: "spending" as const,
})

test("Budget progress: Records outside the window keep their own points and never set the pace", () => {
	const progress = budgetProgress(
		[spend("2026-09-20", -100), spend("2026-10-02", -30), spend("2026-10-12", -50)],
		"2026-10-01",
		"2026-10-10",
		"2026-10-05",
	)
	expect(progress.points.map(p => p.key)).toEqual([
		"before",
		"2026-10-01",
		"2026-10-02",
		"2026-10-03",
		"2026-10-04",
		"2026-10-05",
		"2026-10-06",
		"2026-10-07",
		"2026-10-08",
		"2026-10-09",
		"2026-10-10",
		"after",
	])
	expect(progress.points[0]?.usage).toBe(100)
	expect(progress.points[5]?.usage).toBe(130)
	expect(progress.points[6]?.usage).toBeNull()
	expect(progress.pace).toBe(6)
	expect(progress).toMatchObject({ dayCount: 10, elapsedDays: 5, remainingDays: 5, spent: 130 })
	expect(progress.scheduled).toBe(50)
	expect(progress.points.at(-1)).toMatchObject({ projection: 210, scheduled: 50 })
	expect(progress.projected).toBe(210)
})

test("Budget progress: a scheduled Record steps the projection up on its day", () => {
	const { points } = budgetProgress(
		[spend("2026-10-01", -40), spend("2026-10-04", -200)],
		"2026-10-01",
		"2026-10-05",
		"2026-10-02",
	)
	expect(points.map(p => p.projection)).toEqual([null, 40, 60, 280, 300])
	expect(points.map(p => p.scheduled)).toEqual([0, 0, 0, 200, 0])
	expect(points.map(p => p.usage)).toEqual([40, 40, null, null, null])
})

test("Budget progress: a Budget not yet started projects its scheduled Records from what is already spent", () => {
	const progress = budgetProgress(
		[spend("2026-09-01", -500), spend("2026-10-02", -120)],
		"2026-10-01",
		"2026-10-03",
		"2026-09-15",
	)
	expect(progress.points.map(p => p.usage)).toEqual([500, null, null, null])
	expect(progress.points.map(p => p.projection)).toEqual([500, 500, 620, 620])
	expect(progress.elapsedDays).toBe(0)
	expect(progress.pace).toBe(0)
})

test("Budget progress: a finished Budget with nothing scheduled has no projection", () => {
	const progress = budgetProgress(
		[spend("2026-10-01", -40), spend("2026-10-09", -10)],
		"2026-10-01",
		"2026-10-03",
		"2026-10-20",
	)
	expect(progress.points.every(p => p.projection === null)).toBe(true)
	expect(progress.points.at(-1)).toMatchObject({ key: "after", usage: 50 })
	expect(progress.remainingDays).toBe(0)
})

test("Budgets: live queries refresh when Records, Categories, Allocations or links change", async () => {
	const budget = await manualBudget("Live", 200)
	await db.accounts.put({
		id: "acc",
		name: "Card",
		opening_balance: 0,
		closed_at: null,
		bank: "DBS",
	})

	const listSeen: Awaited<ReturnType<typeof listBudgets>>[] = []
	const detailSeen: Awaited<ReturnType<typeof getBudget>>[] = []
	const wakes: Array<() => boolean> = []
	const notify = () => {
		for (let i = wakes.length - 1; i >= 0; i--) {
			const wake = wakes[i]
			if (wake?.()) wakes.splice(i, 1)
		}
	}
	const waitFor = <T>(history: T[], predicate: (value: T) => boolean, label: string) =>
		new Promise<void>((resolve, reject) => {
			const check = () => {
				const latest = history.at(-1)
				if (latest === undefined || !predicate(latest)) return false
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
	const listSub = liveQuery(() => listBudgets()).subscribe(v => {
		listSeen.push(v)
		notify()
	})
	const detailSub = liveQuery(() => getBudget(budget.id)).subscribe(v => {
		detailSeen.push(v)
		notify()
	})
	try {
		await Promise.all([
			waitFor(listSeen, rows => rows[0]?.used_amount === 0, "initial list"),
			waitFor(
				detailSeen,
				b => b.used_amount === 0 && b.records.length === 0,
				"initial detail",
			),
		])

		const rec = await add("Dinner", -40)
		await attachBudgetRecords(budget.id, [rec])
		await Promise.all([
			waitFor(listSeen, rows => rows[0]?.used_amount === 40, "list after attach"),
			waitFor(
				detailSeen,
				b => b.used_amount === 40 && b.records[0]?.is_incomplete === true,
				"detail after attach",
			),
		])

		await db.statements.put({
			id: "s-b",
			account_id: "acc",
			description: "Dinner",
			datetime: "2026-10-05 12:00",
			amount: -40,
			index: 0,
			is_pending: 0,
		})
		await db.allocations.put({ statement_id: "s-b", record_id: rec, amount: -40 })
		await waitFor(
			detailSeen,
			b => b.records[0]?.is_incomplete === false,
			"detail after allocation",
		)

		await db.categories.update(food, { analytics_treatment: "neutral" })
		await Promise.all([
			waitFor(listSeen, rows => rows[0]?.used_amount === 0, "list after category change"),
			waitFor(detailSeen, b => b.used_amount === 0, "detail after category change"),
		])
	} finally {
		listSub.unsubscribe()
		detailSub.unsubscribe()
	}
})
