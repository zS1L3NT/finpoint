import { beforeEach, expect, test } from "bun:test"
import { liveQuery } from "dexie"
import { db } from "@/data/db"
import { type AnalyticsTreatment, treatmentLabel } from "@/lib/analytics"
import {
	createCategory,
	deleteCategory,
	listCategories,
	listCategoryIconNames,
	updateCategory,
} from "@/logic/categories"
import { upsertMonthlyBudget } from "@/logic/monthly-budgets"
import { deleteRecord, getRecord } from "@/logic/records"
import { listStatementRules, saveStatementRule } from "@/logic/statement-rules"
import { deleteFailureMessage, ValidationError } from "@/logic/validate"
import { fixture } from "../fixtures"
import { seed, workspace } from "../support/database"
import { createRecord, updateRecord } from "../support/record-writes"
import {
	validationErrors as messages,
	validationFields as refused,
} from "../support/validation-errors"
import { writeRace } from "../support/write-race"

workspace("empty")

const food = { name: "Food", icon: "utensils", color: "#123456" }
let daily = ""
let travel = ""

beforeEach(async () => {
	const monthly = (name: string, archived = false) =>
		upsertMonthlyBudget({
			name,
			color: "#123456",
			month: "2026-10-01",
			amount: 100,
			scope: "month",
			archived,
		})
	daily = (await monthly("Daily")).id
	travel = (await monthly("Travel")).id
	await upsertMonthlyBudget({
		id: travel,
		name: "Travel",
		color: "#123456",
		month: "2026-10-01",
		amount: 100,
		scope: "month",
		archived: true,
	})
})

const flat = async () => (await listCategories()).flatMap(c => [c, ...c.children])
const lunch = (categoryId: string) =>
	createRecord({ title: "Lunch", amount: -10, datetime: "2026-10-01T12:00", categoryId })

test("Treatment label: a Treatment the app does not know, as from a URL, has no label", () => {
	for (const unknown of ["constructor", "toString", "bogus"]) {
		expect(treatmentLabel(unknown as AnalyticsTreatment)).toBe("")
	}
})

test("Category treatment: Automatic is the default and is named Automatic; clearing a treatment returns to it (D-092)", async () => {
	const category = await createCategory(food)
	expect(category.analytics_treatment).toBe("automatic")
	expect(treatmentLabel(category.analytics_treatment)).toBe("Automatic")
	expect(treatmentLabel(null)).toBe("Automatic")
	expect(
		(await updateCategory(category.id, { ...food, analytics_treatment: "spending" }))
			.analytics_treatment,
	).toBe("spending")
	expect(
		(await updateCategory(category.id, { ...food, analytics_treatment: null }))
			.analytics_treatment,
	).toBe("automatic")
	expect(
		(await updateCategory(category.id, { ...food, analytics_treatment: "" }))
			.analytics_treatment,
	).toBe("automatic")
	expect((await getRecord(await lunch(category.id))).analytics_treatment).toBe("automatic")
})

test("Category: an unknown treatment is refused", async () => {
	expect(
		await refused(() => createCategory({ ...food, analytics_treatment: "gambling" })),
	).toEqual(["analytics_treatment"])
	expect(await listCategories()).toEqual([])
})

test("Category: cannot newly take an archived default Monthly Budget, and one that already has it keeps it", async () => {
	expect(
		await refused(() => createCategory({ ...food, default_monthly_budget_id: travel })),
	).toEqual(["default_monthly_budget_id"])
	const category = await createCategory({ ...food, default_monthly_budget_id: daily })
	expect(
		await refused(() =>
			updateCategory(category.id, { ...food, default_monthly_budget_id: travel }),
		),
	).toEqual(["default_monthly_budget_id"])
	expect(
		await refused(() =>
			updateCategory(category.id, { ...food, default_monthly_budget_id: "gone" }),
		),
	).toEqual(["default_monthly_budget_id"])

	// Archived while it was the default (seeded directly: archiving through the app is refused then).
	await db.monthly_budgets.update(daily, { archived: true })
	expect(
		await refused(() =>
			updateCategory(category.id, {
				...food,
				name: "Meals",
				default_monthly_budget_id: daily,
			}),
		),
	).toEqual([])
	expect((await flat()).find(c => c.name === "Meals")?.default_monthly_budget_id).toBe(daily)
})

test("Category: an ineligible Category keeps its hidden default Monthly Budget, which reappears when eligible", async () => {
	const category = await createCategory({
		...food,
		analytics_treatment: "spending",
		default_monthly_budget_id: daily,
	})
	const transfer = await updateCategory(category.id, {
		...food,
		analytics_treatment: "neutral",
		default_monthly_budget_id: daily,
	})
	expect(transfer.default_monthly_budget_id).toBe(daily)
	const id = await lunch(category.id)
	expect((await getRecord(id)).monthly_budget_id).toBeNull()

	await updateCategory(category.id, {
		...food,
		analytics_treatment: "spending",
		default_monthly_budget_id: daily,
	})
	expect((await getRecord(id)).monthly_budget_id).toBe(daily)
})

test("Category: one that a Statement Rule fills cannot be deleted and shows it cannot", async () => {
	const gym = await createCategory({ name: "Gym", icon: "dumbbell", color: "#111111" })
	const spare = await createCategory({ name: "Spare", icon: "x", color: "#111111" })
	await saveStatementRule({
		name: "Gym",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "GYM" }] },
		actions: { category_id: { value: gym.id }, title: { value: "Gym" } },
	})
	const listed = await flat()
	expect(listed.find(c => c.id === gym.id)?.can_delete).toBe(false)
	expect(listed.find(c => c.id === spare.id)?.can_delete).toBe(true)
	await expect(deleteCategory(gym.id)).rejects.toBeInstanceOf(ValidationError)
	await deleteCategory(spare.id)
	expect((await flat()).map(c => c.id)).toEqual([gym.id])
})

test("Category: one holding a Record or a child Category cannot be deleted", async () => {
	const parent = await createCategory(food)
	const child = await createCategory({
		name: "Snacks",
		icon: "x",
		color: "#111111",
		parent_category_id: parent.id,
	})
	const used = await createCategory({ name: "Used", icon: "x", color: "#111111" })
	await lunch(used.id)
	const listed = await flat()
	expect(listed.find(c => c.id === parent.id)).toMatchObject({
		can_delete: false,
		children_count: 1,
	})
	expect(listed.find(c => c.id === used.id)).toMatchObject({
		can_delete: false,
		records_count: 1,
	})
	expect(listed.find(c => c.id === child.id)?.can_delete).toBe(true)
	expect(await refused(() => deleteCategory(parent.id))).toEqual(["category"])
	expect(await refused(() => deleteCategory(used.id))).toEqual(["category"])
	expect((await flat()).map(c => c.id).sort()).toEqual([child.id, parent.id, used.id].sort())
})

test("Category: a child cannot have children, and renaming one moves its Records and children with it", async () => {
	const parent = await createCategory(food)
	const child = await createCategory({
		name: "Snacks",
		icon: "x",
		color: "#111111",
		parent_category_id: parent.id,
	})
	expect(
		await refused(() =>
			createCategory({
				name: "Crisps",
				icon: "x",
				color: "#111111",
				parent_category_id: child.id,
			}),
		),
	).toEqual(["parent_category_id"])
	const id = await lunch(parent.id)
	const renamed = await updateCategory(parent.id, { ...food, name: "Meals" })
	expect((await getRecord(id)).category.id).toBe(renamed.id)
	expect((await listCategories()).map(c => [c.name, c.children.map(k => k.name)])).toEqual([
		["Meals", ["Snacks"]],
	])
	expect(await refused(() => createCategory({ ...food, name: "meals" }))).toEqual(["name"])
})

test("Category: deleting one while a Record is created in it, or a child is created or moved under it, leaves no orphan", async () => {
	const reset = async () => {
		await seed(fixture("empty"))
		await createCategory(food)
		await createCategory({ name: "Other", icon: "x", color: "#111111" })
	}
	const child = (parent: string) => ({
		name: "Snacks",
		icon: "x",
		color: "#111111",
		parent_category_id: parent,
	})
	const noOrphans = async () => {
		const ids = new Set((await db.categories.toArray()).map(c => c.id))
		for (const c of await db.categories.toArray())
			if (c.parent_category_id) expect(ids.has(c.parent_category_id)).toBe(true)
		for (const r of await db.records.toArray()) expect(ids.has(r.category_id)).toBe(true)
	}
	let kept = 0
	for (const [first, second] of [
		[() => lunch("food"), () => deleteCategory("food")],
		[() => deleteCategory("food"), () => lunch("food")],
		[() => createCategory(child("food")), () => deleteCategory("food")],
	] as const) {
		await reset()
		await writeRace(first, second)
		await noOrphans()
		kept += await db.records.count()
	}
	// One of the two wins: a Record kept in its Category in at least one order.
	expect(kept).toBeGreaterThan(0)

	await reset()
	const snack = await createCategory(child("other"))
	await writeRace(
		() => updateCategory(snack.id, child("food")),
		() => deleteCategory("food"),
	)
	await noOrphans()
})

test("Category: needs a name with letters or numbers, an icon and a colour, and its id follows the name", async () => {
	expect(await messages(() => createCategory({ name: " ", icon: "", color: " " }))).toEqual({
		name: ["The name field is required.", "The name must contain letters or numbers."],
		icon: ["The icon field is required."],
		color: ["The Colour field is required."],
	})
	expect(await messages(() => createCategory({ name: "!!!", icon: "x", color: "#1" }))).toEqual({
		name: ["The name must contain letters or numbers."],
	})
	expect((await createCategory({ name: "  Café Crème & Co ", icon: "x", color: "#1" })).id).toBe(
		"cafe-creme-co",
	)
	expect(
		await messages(() => createCategory({ name: "cafe creme co", icon: "x", color: "#1" })),
	).toEqual({
		name: ["A Category with a similar name already exists."],
	})
	expect((await createCategory({ name: "...Snacks!", icon: "x", color: "#1" })).id).toBe("snacks")
	expect(await listCategories()).toHaveLength(2)
})

test("Categories list: top level then children, each by name, with the default Monthly Budget, and every icon in use offered once", async () => {
	const zoo = await createCategory({
		name: "Zoo",
		icon: "paw",
		color: "#1",
		default_monthly_budget_id: daily,
	})
	const art = await createCategory({ name: "Art", icon: "brush", color: "#1" })
	await createCategory({ name: "Tickets", icon: "paw", color: "#1", parent_category_id: zoo.id })
	await createCategory({ name: "Food", icon: "brush", color: "#1", parent_category_id: zoo.id })
	const listed = await listCategories()
	expect(listed.map(c => [c.name, c.children.map(k => k.name)])).toEqual([
		["Art", []],
		["Zoo", ["Food", "Tickets"]],
	])
	expect(listed[1]?.default_monthly_budget).toMatchObject({ id: daily, name: "Daily" })
	expect(listed[0]?.default_monthly_budget).toBeNull()
	expect(listed[0]).toMatchObject({
		id: art.id,
		records_count: 0,
		children_count: 0,
		can_delete: true,
	})
	expect((await listCategoryIconNames()).sort()).toEqual(["brush", "paw"])
})

test("Category: a parent stays top level, a Category cannot be its own parent, and saving a missing one fails", async () => {
	const top = await createCategory(food)
	const other = await createCategory({ name: "Other", icon: "x", color: "#1" })
	expect(
		(await updateCategory(top.id, { ...food, parent_category_id: other.id }))
			.parent_category_id,
	).toBeNull()
	expect(
		await messages(() => updateCategory(top.id, { ...food, parent_category_id: top.id })),
	).toEqual({
		parent_category_id: ["A Category cannot be its own parent."],
	})
	expect(
		await messages(() => createCategory({ ...food, name: "Self", parent_category_id: "self" })),
	).toEqual({
		parent_category_id: ["A Category cannot be its own parent."],
	})
	expect(
		await messages(() =>
			createCategory({ name: "Orphan", icon: "x", color: "#1", parent_category_id: "gone" }),
		),
	).toEqual({
		parent_category_id: ["Invalid parent Category."],
	})
	const child = await createCategory({
		name: "Snacks",
		icon: "x",
		color: "#1",
		parent_category_id: top.id,
	})
	expect(
		(
			await updateCategory(child.id, {
				name: "Snacks",
				icon: "x",
				color: "#1",
				parent_category_id: other.id,
			})
		).parent_category_id,
	).toBe(other.id)
	expect(
		await messages(() =>
			updateCategory(child.id, {
				name: "Food",
				icon: "x",
				color: "#1",
				parent_category_id: other.id,
			}),
		),
	).toEqual({
		name: ["A Category with a similar name already exists."],
	})
	const missing = updateCategory("gone", food)
	expect(
		await missing.then(
			() => "saved",
			(error: Error) => error.message,
		),
	).toBe("Category not found.")
})

test("Category: renaming it keeps the Statement Rules that fill it pointing at it, and a refused delete says why", async () => {
	const gym = await createCategory({ name: "Gym", icon: "x", color: "#1" })
	await saveStatementRule({
		name: "Gym",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "GYM" }] },
		actions: { category_id: { value: gym.id } },
	})
	const fitness = await updateCategory(gym.id, { name: "Fitness", icon: "x", color: "#1" })
	expect((await listStatementRules())[0]?.actions.category_id).toEqual({ value: fitness.id })
	expect((await flat()).map(c => c.id)).toEqual([fitness.id])
	const failure = await deleteCategory(fitness.id).then(
		() => null,
		(error: unknown) => error,
	)
	expect(deleteFailureMessage(failure, "Could not delete.")).toBe(
		"This Category is still in use.",
	)
	expect(deleteFailureMessage(new Error("disk"), "Could not delete.")).toBe("Could not delete.")
})

/** Runs `read` as a live query and counts its runs. */
function watch<T>(read: () => Promise<T>) {
	let reads = 0
	let latest: T | undefined
	let check: (() => void) | undefined
	const subscription = liveQuery(() => {
		reads++
		return read()
	}).subscribe(value => {
		latest = value
		check?.()
	})

	return {
		reads: () => reads,
		stop: () => subscription.unsubscribe(),
		/** The first result that passes, or the latest one after a second without. */
		until: (passes: (value: T) => boolean) =>
			new Promise<T | undefined>(resolve => {
				const timer = setTimeout(() => resolve(latest), 1000)
				check = () => {
					if (latest === undefined || !passes(latest)) return
					clearTimeout(timer)
					resolve(latest)
				}
				check()
			}),
	}
}

test("Categories list: a live list follows Records created, moved, deleted, restored and cleared", async () => {
	const meals = await createCategory(food)
	const other = await createCategory({ name: "Other", icon: "x", color: "#1" })
	const list = watch(listCategories)
	const expectUsage = async (mealsCount: number, otherCount: number) => {
		const usage = (listed: Awaited<ReturnType<typeof listCategories>> = []) =>
			listed.map(c => [c.id, c.records_count, c.can_delete])
		const expected = [
			[meals.id, mealsCount, mealsCount === 0],
			[other.id, otherCount, otherCount === 0],
		]
		const listed = await list.until(
			value => JSON.stringify(usage(value)) === JSON.stringify(expected),
		)
		expect(usage(listed)).toEqual(expected)
	}
	try {
		await expectUsage(0, 0)
		const id = await lunch(meals.id)
		await expectUsage(1, 0)
		await updateRecord(id, {
			title: "Lunch",
			amount: -10,
			datetime: "2026-10-01T12:00",
			categoryId: other.id,
		})
		await expectUsage(0, 1)
		await deleteRecord(id)
		await expectUsage(0, 0)

		const row = await db.records.get(await lunch(meals.id))
		if (!row) throw new Error("The Record was not saved.")
		await expectUsage(1, 0)
		await db.transaction("rw", db.records, async () => {
			await db.records.clear()
			await db.records.bulkPut(
				Array.from({ length: 60 }, (_, i) => ({
					...row,
					id: `restored-${i}`,
					category_id: i < 20 ? meals.id : other.id,
				})),
			)
		})
		await expectUsage(20, 40)
		await db.records.clear()
		await expectUsage(0, 0)
	} finally {
		list.stop()
	}
})

test("Categories list: a live list is not read again when a saved Record stays in its Category", async () => {
	const meals = await createCategory(food)
	const other = await createCategory({ name: "Other", icon: "x", color: "#1" })
	const id = await lunch(meals.id)
	const save = (title: string, categoryId: string) =>
		updateRecord(id, { title, amount: -25, datetime: "2026-10-02T13:00", categoryId })
	const list = watch(listCategories)
	const record = watch(() => db.records.get(id))
	try {
		expect(await list.until(listed => listed.length === 2)).toHaveLength(2)
		expect((await record.until(row => row?.title === "Lunch"))?.title).toBe("Lunch")
		const before = list.reads()

		await save("Dinner", meals.id)
		expect((await record.until(row => row?.title === "Dinner"))?.title).toBe("Dinner")
		expect(list.reads()).toBe(before)

		await save("Dinner", other.id)
		const count = (listed: Awaited<ReturnType<typeof listCategories>> = []) =>
			listed.find(c => c.id === other.id)?.records_count
		expect(count(await list.until(listed => count(listed) === 1))).toBe(1)
		expect(list.reads()).toBeGreaterThan(before)
	} finally {
		list.stop()
		record.stop()
	}
})
