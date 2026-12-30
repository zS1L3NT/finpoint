// Budget, Monthly Budget and Category reads and writes run twice here: by the app on IndexedDB, and by
// core on every row of the exported backup. They share the code, so the answers are also worked out by hand.
import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test"
import {
	type BudgetInput,
	budgetAttach,
	budgetCategorySpending,
	budgetCreate,
	budgetDelete,
	budgetDetach,
	budgetDetail,
	budgetList,
	budgetProgress,
	budgetUpdate,
} from "@/core/budgets"
import {
	type CategoryInput,
	categoryCreate,
	categoryDelete,
	categoryIcons,
	categoryList,
	categoryUpdate,
	recordCounts,
} from "@/core/categories"
import {
	type MonthlyBudgetInput,
	monthlyBudgetAmountSource,
	monthlyBudgetList,
	monthlyBudgetSave,
} from "@/core/monthly-budgets"
import { db } from "@/data/db"
import { setBaseCurrency } from "@/lib/currencies"
import {
	attachBudgetRecords,
	createBudget,
	deleteBudget,
	detachBudgetRecords,
	getBudget,
	listBudgets,
	updateBudget,
} from "@/logic/budgets"
import {
	createCategory,
	deleteCategory,
	listCategories,
	listCategoryIconNames,
	updateCategory,
} from "@/logic/categories"
import {
	getMonthlyBudgetAmountSource,
	listMonthlyBudgets,
	upsertMonthlyBudget,
} from "@/logic/monthly-budgets"
import { getSettings, updateSettings } from "@/logic/settings"
import { fixture, IDS } from "../fixtures"
import { backupRows, bothRead, redraws, writeParity } from "../support/core-parity"
import { NOW, seed, workspace } from "../support/database"
import { databaseWork } from "../support/database-work"

workspace("populated")
afterEach(() => {
	setBaseCurrency("SGD")
	spyOn(crypto, "randomUUID").mockRestore()
})

const { manual, automatic } = IDS.budgets
const { daily, recurring, travelArchived } = IDS.monthlyBudgets
const { dining, groceries, subcategory: dessert, rent } = IDS.categories
const october = { start_date: "2026-10-01", end_date: "2026-10-31" }

test("Core Budgets: the list, its search and what is spent are the same in both", async () => {
	const core = await backupRows()
	const search = async (query?: string | null) =>
		(
			await bothRead(
				() => listBudgets({ query }),
				() => budgetList(core, { query }),
			)
		).map(b => [b.id, b.used_amount])
	// Automatic: 84.20 + 60 + 14.50. Manual: 84.20 + 33.33.
	expect(await search()).toEqual([
		[automatic, 158.7],
		[manual, 117.53],
	])
	expect(await search(" BUFFER ")).toEqual([[manual, 117.53]])
	expect(await search("900")).toEqual([[automatic, 158.7]])
	expect(await search("nothing")).toEqual([])
})

test("Core Budgets: one Budget shows its Records, spending per Category and progress the same in both, in another base currency", async () => {
	await updateSettings({ ...(await getSettings()), base_currency: "KRW" })
	setBaseCurrency("KRW")
	const core = await backupRows()
	const budget = await bothRead(
		() => getBudget(automatic),
		() => budgetDetail(core, automatic, "KRW"),
	)
	expect(budget.used_amount).toBe(158.7)
	expect(budget.records.map(r => r.id)).toEqual([
		"t1-r-pending",
		"t1-r-partial",
		"t1-r-groceries",
	])
	expect(budget.records[1]?.incomplete_reasons).toEqual([
		{ label: "Mismatch", reason: "-₩25.00 of -₩60.00 allocated" },
	])
	const categories = categoryList(core, recordCounts(core.records))
	expect(
		budgetCategorySpending(budget.records, categories).map(c => [
			c.name,
			c.spending,
			c.records,
		]),
	).toEqual([
		["Dining Out", 74.5, 2],
		["Groceries", 84.2, 1],
	])
	expect(
		budgetProgress(budget.records, budget.start_date, budget.end_date, "2026-10-10"),
	).toMatchObject({ elapsedDays: 10, spent: 144.2, scheduled: 14.5, pace: 14.42 })
	await bothRead(
		() => getBudget("gone"),
		() => budgetDetail(core, "gone", "KRW"),
	)
	expect(() => budgetDetail(core, "gone", "KRW")).toThrow("Budget not found.")
})

test("Core Monthly Budgets: the list shows the amounts of the month today is in, archived ones too, the same in both", async () => {
	const core = await backupRows()
	const amounts = async (today: string) => {
		setSystemTime(new Date(`${today}T12:00:00`))
		const listed = await bothRead(listMonthlyBudgets, () => monthlyBudgetList(core, today))
		expect(listed.map(b => [b.id, b.archived])).toEqual([
			[daily, false],
			[recurring, false],
			[travelArchived, true],
		])
		return listed.map(b => b.amount)
	}
	try {
		expect(await amounts("2026-07-31")).toEqual([null, null, null])
		expect(await amounts("2026-08-31")).toEqual([950, 1800, null])
		expect(await amounts("2026-09-01")).toEqual([1000, 1800, 500])
		expect(await amounts("2026-10-15")).toEqual([null, 0, null])
		expect(await amounts("2026-11-30")).toEqual([950, 1800, null])
	} finally {
		setSystemTime(NOW)
	}
})

test("Core Monthly Budgets: where a month's amount comes from is the same in both", async () => {
	await db.monthly_budget_defaults.bulkAdd([
		{ monthly_budget_id: daily, effective_month: "2026-12-01", amount: 20 },
		{ monthly_budget_id: daily, effective_month: "2026-10-01", amount: 10 },
	])
	const core = await backupRows()
	const source = (id: string, month: string) =>
		bothRead(
			() => getMonthlyBudgetAmountSource(id, month),
			() => monthlyBudgetAmountSource(core, id, month),
		)
	const from = (effective_month: string, amount: number) => ({
		monthly_budget_id: daily,
		effective_month,
		amount,
	})
	expect(await source(daily, "2026-10-01")).toEqual({
		override: { monthly_budget_id: daily, month: "2026-10-01", amount: null },
		ownDefault: from("2026-10-01", 10),
		previousDefault: from("2026-08-01", 950),
		nextDefault: from("2026-12-01", 20),
	})
	expect(await source(daily, "2026-11-01")).toEqual({
		override: null,
		ownDefault: null,
		previousDefault: from("2026-10-01", 10),
		nextDefault: from("2026-12-01", 20),
	})
	expect(await source("gone", "2026-10-01")).toEqual({
		override: null,
		ownDefault: null,
		previousDefault: null,
		nextDefault: null,
	})
})

test("Core Categories: the list, usage counts and icons are the same in both, however the Records were counted", async () => {
	const core = await backupRows()
	const listed = await bothRead(listCategories, () =>
		categoryList(core, recordCounts(core.records)),
	)
	expect(listed.map(c => [c.name, c.records_count, c.can_delete])).toEqual([
		["Auto Direction", 2, false],
		["Dining Out", 2, false],
		["Groceries", 3, false],
		["Housing", 1, false],
		["Income", 1, false],
		["Savings & Investments", 1, false],
		["Shopping", 2, false],
		["Transfer", 1, false],
		["Untyped", 2, false],
	])
	expect(listed[1]).toMatchObject({
		children_count: 1,
		default_monthly_budget: { name: "Daily" },
		children: [
			{ id: dessert, records_count: 0, can_delete: true, default_monthly_budget: null },
		],
	})
	expect(await bothRead(listCategoryIconNames, () => categoryIcons(core))).toHaveLength(10)
})

test("Core planning reads: the dense workspace answers the same in both", async () => {
	await seed(fixture("dense"))
	const core = await backupRows()
	await bothRead(
		() => listBudgets(),
		() => budgetList(core),
	)
	for (const { id } of core.budgets)
		await bothRead(
			() => getBudget(id),
			() => budgetDetail(core, id, "SGD"),
		)
	await bothRead(listMonthlyBudgets, () => monthlyBudgetList(core, "2026-10-15"))
	for (const { id } of core.monthly_budgets)
		await bothRead(
			() => getMonthlyBudgetAmountSource(id, "2026-10-01"),
			() => monthlyBudgetAmountSource(core, id, "2026-10-01"),
		)
	await bothRead(listCategories, () => categoryList(core, recordCounts(core.records)))
	expect(core.budgets.length * core.monthly_budgets.length).toBeGreaterThan(0)
})

test("Core Budget writes: create, edit and delete leave the same workspace, and an automatic one takes only the Records in its window", async () => {
	const { rows, step } = await writeParity()
	const create = (input: BudgetInput) =>
		step(
			() => createBudget(input),
			(all, context) => budgetCreate(all, input, context),
		)
	const update = (id: string, input: BudgetInput) =>
		step(
			() => updateBudget(id, input),
			(all, context) => budgetUpdate(all, id, input, context),
		)
	const linked = (id: string) =>
		rows()
			.budget_records.filter(l => l.budget_id === id)
			.map(l => l.record_id)

	await create({ name: " Plain ", amount: 10.456, ...october })
	expect(rows().budgets.find(b => b.id === "id-001")).toEqual({
		id: "id-001",
		name: "Plain",
		amount: 10.46,
		...october,
		automatic: false,
	})
	expect(linked("id-001")).toEqual([])
	const early = { start_date: "2026-08-15", end_date: "2026-10-01" }
	await create({ name: "Early", amount: 0, ...early, automatic: true })
	expect(linked("id-002")).toEqual(["t1-r-excluded", "t1-r-rent-prior", "t1-r-salary"])

	await update("id-002", { name: "Later", amount: 5, ...october })
	expect(rows().budgets.find(b => b.id === "id-002")).toMatchObject({
		name: "Later",
		automatic: false,
		...october,
	})
	expect(linked("id-002")).toHaveLength(3)

	await step(
		() => deleteBudget("id-002"),
		all => budgetDelete(all, "id-002"),
	)
	expect(linked("id-002")).toEqual([])
	expect(rows().budgets.map(b => b.id)).toEqual(["id-001", automatic, manual])
	expect([linked(manual).length, linked(automatic).length]).toEqual([2, 3])

	const day = { start_date: "2026-10-05", end_date: "2026-10-05" }
	await create({ name: "One day", amount: 1, ...day, automatic: true })
	expect(linked("id-003")).toEqual(["t1-r-groceries", "t1-r-saving"])

	expect((await update("gone", { name: "X", amount: 1, ...october }))?.message).toBe(
		"Budget not found.",
	)
	const bad = { name: " ", amount: -1, start_date: "2026-02-30", end_date: "x" }
	const errors = {
		name: ["The name field is required."],
		amount: ["Amount must be zero or more."],
		start_date: ["Enter a valid start date."],
		end_date: ["Enter a valid end date."],
	}
	expect((await create(bad))?.errors).toEqual(errors)
	expect((await update("gone", bad))?.errors).toEqual(errors)
	expect(
		(await create({ name: "X", amount: Number.NaN, ...october, end_date: "2026-09-30" }))
			?.errors,
	).toEqual({
		amount: ["Enter a valid amount."],
		end_date: ["The end date must be on or after the start date."],
	})
})

test("Core Budget writes: attaching is all or none and detaching ignores what is not attached, the same in both", async () => {
	const { rows, step } = await writeParity()
	const attach = (id: string, records: string[]) =>
		step(
			() => attachBudgetRecords(id, records),
			all => budgetAttach(all, id, records),
		)
	const detach = (id: string, records: string[]) =>
		step(
			() => detachBudgetRecords(id, records),
			() => budgetDetach(id, records),
		)
	const linked = () =>
		rows()
			.budget_records.filter(l => l.budget_id === manual)
			.map(l => l.record_id)
	const { split, zero } = IDS.records
	await attach(manual, [split, zero, split, IDS.records.groceries])
	expect(linked()).toEqual(["t1-r-groceries", split, "t1-r-unicode", zero])
	expect((await attach(manual, [IDS.records.nulls, "gone"]))?.message).toBe("Record not found.")
	expect((await attach("gone", ["gone"]))?.message).toBe("Budget not found.")
	expect(await attach("gone", [])).toBeUndefined()
	expect(linked()).toHaveLength(4)

	const { partiallyAllocated } = IDS.records
	expect(rows().budget_records).toContainEqual({
		budget_id: automatic,
		record_id: partiallyAllocated,
	})
	await attach(manual, [partiallyAllocated])
	expect(linked()).toContain(partiallyAllocated)
	await detach(manual, [partiallyAllocated])

	await detach(manual, [split, split, "gone"])
	await detach("gone", [zero])
	await detach(manual, [])
	expect(linked()).toEqual(["t1-r-groceries", "t1-r-unicode", zero])
	expect(budgetAttach(rows(), manual, [zero, split]).put.budget_records).toEqual([
		{ budget_id: manual, record_id: split },
	])
})

test("Core Monthly Budget writes: a save sets one amount rule for the month and leaves the same workspace", async () => {
	const { rows, step } = await writeParity()
	const save = (extra: Partial<MonthlyBudgetInput>) => {
		const input = {
			name: "Pets",
			color: "#123456",
			month: "2026-10-01",
			amount: 100,
			scope: "month",
			...extra,
		}
		return step(
			() => upsertMonthlyBudget(input),
			(all, context) => monthlyBudgetSave(all, input, context),
		)
	}
	const rules = (id: string) => ({
		months: rows()
			.monthly_budget_amounts.filter(a => a.monthly_budget_id === id)
			.map(a => [a.month, a.amount]),
		defaults: rows()
			.monthly_budget_defaults.filter(d => d.monthly_budget_id === id)
			.map(d => [d.effective_month, d.amount]),
	})
	const row = (id: string) => rows().monthly_budgets.find(b => b.id === id)

	await save({ name: " Pets ", archived: true })
	const pets = "id-001"
	expect(row(pets)).toEqual({
		id: pets,
		name: "Pets",
		color: "#123456",
		display_order: 50,
		archived: false,
	})
	expect(rules(pets)).toEqual({ months: [["2026-10-01", 100]], defaults: [] })
	await save({ id: pets, scope: "default", amount: "45.555" })
	expect(rules(pets)).toEqual({ months: [], defaults: [["2026-10-01", 45.56]] })
	await save({ id: pets, scope: "default", amount: "" })
	expect(rules(pets).defaults).toEqual([["2026-10-01", null]])
	await save({ id: pets, month: "2026-11-01", amount: 0 })
	await save({ id: pets, scope: "inherit", amount: 7 })
	expect(rules(pets)).toEqual({ months: [["2026-11-01", 0]], defaults: [] })
	await save({ name: "Gifts", scope: "inherit" })
	expect(row("id-002")?.display_order).toBe(60)

	await save({ id: pets, archived: true })
	expect(row(pets)?.archived).toBe(true)
	await save({ id: pets, name: "Animals", archived: true })
	expect(row(pets)).toMatchObject({ name: "Animals", archived: true, display_order: 50 })
	await save({ id: pets, name: "Animals" })
	expect(row(pets)?.archived).toBe(false)

	const errors = async (extra: Partial<MonthlyBudgetInput>) => (await save(extra))?.errors
	const taken = { name: ["This Monthly Budget name is already taken."] }
	expect(await errors({ name: "Travel" })).toEqual(taken)
	expect(await errors({ id: pets, name: "Travel" })).toEqual(taken)
	expect(await errors({ id: daily, name: "Daily", archived: true })).toEqual({
		archived: [
			"This Monthly Budget is still used by the default of the Category Dining Out, the default of the Category Groceries. Change them first.",
		],
	})
	expect(await errors({ id: recurring, name: "Recurring", archived: true })).toEqual({
		archived: [
			"This Monthly Budget is still used by the default of the Category Housing, the Statement Rule Groceries. Change them first.",
		],
	})
	// Already archived, so the Statement Rule that still names it does not stop another save.
	expect(await errors({ id: travelArchived, name: "Trips", archived: true })).toBeUndefined()
	expect(await errors({ id: travelArchived, name: "Trips" })).toBeUndefined()
	expect(await errors({ id: travelArchived, name: "Trips", archived: true })).toEqual({
		archived: [
			"This Monthly Budget is still used by the Statement Rule Archived travel. Change it first.",
		],
	})
	expect((await save({ id: "gone" }))?.message).toBe("Monthly Budget not found.")
	expect(
		await errors({ name: "", color: "", month: "2026-10-02", amount: "x", scope: "always" }),
	).toEqual({
		name: ["The name field is required."],
		color: ["The Colour field is required."],
		month: ["Choose the first day of a valid month."],
		scope: ["Invalid scope."],
		amount: ["Amount must be zero or more."],
	})
	expect(await errors({ month: "2026-13-01", amount: -1 })).toEqual({
		month: ["Invalid month.", "Choose the first day of a valid month."],
		amount: ["Amount must be zero or more."],
	})
})

const category = (extra: Partial<CategoryInput> = {}): CategoryInput => ({
	name: "Pets",
	icon: "paw",
	color: "#123456",
	...extra,
})

async function categorySteps() {
	const { rows, step } = await writeParity()
	return {
		rows,
		create: (extra: Partial<CategoryInput> = {}) =>
			step(
				() => createCategory(category(extra)),
				(all, context) => categoryCreate(all, category(extra), context),
			),
		update: (id: string, extra: Partial<CategoryInput>) =>
			step(
				() => updateCategory(id, category(extra)),
				(all, context) => categoryUpdate(all, id, category(extra), context),
			),
		remove: (id: string) =>
			step(
				() => deleteCategory(id),
				all => categoryDelete(all, recordCounts(all.records), id),
			),
		find: (id: string) => rows().categories.find(c => c.id === id),
	}
}

test("Core Category writes: a renamed Category moves its Subcategories, Records and Statement Rules to its new id, the same in both", async () => {
	const { rows, update, find } = await categorySteps()
	const before = rows()
	await update(dining, { name: "Eating Out!", default_monthly_budget_id: daily })
	expect(find(dining)).toBeUndefined()
	expect(find("eating-out")).toEqual({
		id: "eating-out",
		name: "Eating Out!",
		icon: "paw",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "automatic",
		default_monthly_budget_id: daily,
	})
	expect(find(dessert)?.parent_category_id).toBe("eating-out")
	const moved = rows().records.filter(r => r.category_id === "eating-out")
	expect(moved.map(r => [r.id, r.revision])).toEqual([
		["t1-r-partial", 1],
		["t1-r-pending", 1],
	])
	const rule = (id: string) => rows().statement_rules.find(r => r.id === id)
	expect(rule("t1-rule-starbucks")?.actions).toEqual({
		title: { value: "Morning coffee" },
		category_id: { value: "eating-out" },
	})
	expect(rule("t1-rule-raffles")).toEqual(
		before.statement_rules.find(r => r.id === "t1-rule-raffles") as never,
	)
	await update("eating-out", { name: "Eating out" })
	expect(find("eating-out")).toMatchObject({
		name: "Eating out",
		default_monthly_budget_id: null,
	})
	expect(rows().categories).toHaveLength(before.categories.length)
})

test("Core Category writes: creating, moving and deleting, and each refusal, are the same in both", async () => {
	const { rows, create, update, remove, find } = await categorySteps()
	const errors = async (step: ReturnType<typeof create>) => (await step)?.errors
	await create({ analytics_treatment: "spending", default_monthly_budget_id: recurring })
	expect(find("pets")).toMatchObject({
		analytics_treatment: "spending",
		default_monthly_budget_id: recurring,
	})
	await create({ name: "Vet", parent_category_id: "pets", analytics_treatment: "" })
	expect(find("vet")).toMatchObject({
		parent_category_id: "pets",
		analytics_treatment: "automatic",
	})
	await update("vet", { name: "Vet", parent_category_id: rent })
	expect(find("vet")?.parent_category_id).toBe(rent)
	await update("pets", { parent_category_id: rent })
	expect(find("pets")?.parent_category_id).toBeNull()

	const similar = { name: ["A Category with a similar name already exists."] }
	expect(await errors(create({ name: "PETS" }))).toEqual(similar)
	expect(await errors(update("vet", { name: "pets" }))).toEqual(similar)
	const own = { parent_category_id: ["A Category cannot be its own parent."] }
	expect(await errors(create({ name: "Toys", parent_category_id: "toys" }))).toEqual(own)
	expect(await errors(update("vet", { name: "Clinic", parent_category_id: "vet" }))).toEqual(own)
	expect(await errors(update("vet", { name: "Clinic", parent_category_id: "clinic" }))).toEqual(
		own,
	)
	const parent = { parent_category_id: ["Invalid parent Category."] }
	expect(await errors(create({ name: "Toys", parent_category_id: "gone" }))).toEqual(parent)
	expect(await errors(create({ name: "Toys", parent_category_id: "vet" }))).toEqual(parent)
	expect(await errors(create({ name: "Toys", default_monthly_budget_id: "gone" }))).toEqual({
		default_monthly_budget_id: ["Monthly Budget not found."],
	})
	expect(
		await errors(create({ name: "Toys", default_monthly_budget_id: travelArchived })),
	).toEqual({ default_monthly_budget_id: ["Select an active Monthly Budget."] })
	expect(
		await errors(create({ name: "!", icon: "", color: " ", analytics_treatment: "x" })),
	).toEqual({
		name: ["The name must contain letters or numbers."],
		icon: ["The icon field is required."],
		color: ["The Colour field is required."],
		analytics_treatment: ["Invalid Treatment."],
	})
	expect((await update("gone", { name: "Pets" }))?.message).toBe("Category not found.")
	// The fixture's ids are not its names' slugs, so keeping this name would leave two rows with it.
	expect((await update(groceries, { name: "Groceries" }))?.message).toBe(
		"Another Category id already has this name.",
	)

	const used = { category: ["This Category is still in use."] }
	expect(await errors(remove(rent))).toEqual(used)
	expect(await errors(remove(dining))).toEqual(used)
	await remove("vet")
	await remove(dessert)
	await remove("gone")
	expect(rows().categories.map(c => c.id)).not.toContain("vet")
	expect(rows().categories).toHaveLength(10)
})

test("Core Category writes: a Category keeps a default Monthly Budget archived since, the same in both", async () => {
	await db.categories.update(dessert, { default_monthly_budget_id: travelArchived })
	const { update, find } = await categorySteps()
	const kept = { parent_category_id: dining, default_monthly_budget_id: travelArchived }
	await update(dessert, { name: "Cakes", ...kept })
	expect(find("cakes")?.default_monthly_budget_id).toBe(travelArchived)
	expect((await update(groceries, { ...kept, name: "Food" }))?.errors).toEqual({
		default_monthly_budget_id: ["Select an active Monthly Budget."],
	})
})

test("Core Category writes: one that only a Subcategory or only a Statement Rule uses cannot be deleted", async () => {
	const rows = await backupRows()
	const alone = { ...rows, statement_rules: [] }
	expect(() => categoryDelete(alone, new Map(), dining)).toThrow("still in use")
	expect(() => categoryDelete(rows, new Map(), groceries)).toThrow("still in use")
	expect(() => categoryDelete(alone, new Map([[groceries, 1]]), groceries)).toThrow(
		"still in use",
	)
	expect(categoryDelete(alone, new Map(), groceries).remove).toEqual({ categories: [groceries] })
})

test("Planning saves: input invalid on its own asks nothing of the database, and a list reads only the amounts it shows", async () => {
	const requests = async (run: () => Promise<unknown>) =>
		(await databaseWork(() => run().catch(() => undefined))).requests
	const bad = { name: "", amount: 1, ...october }
	expect(await requests(() => createBudget(bad))).toBe(0)
	expect(await requests(() => updateBudget(manual, bad))).toBe(0)
	expect(await requests(() => attachBudgetRecords("gone", []))).toBe(0)
	expect(await requests(() => createCategory(category({ icon: "" })))).toBe(0)
	expect(
		await requests(() => updateCategory(dining, category({ parent_category_id: dining }))),
	).toBe(0)
	const amount = { name: "", color: "x", month: "2026-10-01", amount: 1, scope: "month" }
	expect(await requests(() => upsertMonthlyBudget(amount))).toBe(0)

	const { rows } = await databaseWork(listMonthlyBudgets)
	expect(rows).toEqual({
		monthly_budgets: 3,
		monthly_budget_amounts: 3,
		monthly_budget_defaults: 0,
	})
	const renamed = await databaseWork(() => updateCategory(rent, category({ name: "Home" })))
	expect(renamed.rows.records).toBeLessThanOrEqual(2)
	const recoloured = await databaseWork(() => updateCategory("home", category({ name: "Home" })))
	expect(recoloured.rows.records ?? 0).toBe(0)
})

test("Planning saves: a save that changes nothing redraws nothing, and one amount or rename redraws only what shows it", async () => {
	const auto = await db.budgets.get(automatic)
	if (!auto) throw new Error("The automatic Budget is missing.")
	expect(
		await redraws(
			() => listBudgets(),
			() => updateBudget(automatic, auto),
		),
	).toBe(0)
	const attached = () => attachBudgetRecords(manual, [IDS.records.groceries])
	expect(await redraws(() => listBudgets(), attached)).toBe(0)

	const recurringIn = (month: string, amount: number) => () =>
		upsertMonthlyBudget({
			id: recurring,
			name: "Recurring",
			color: "#a78bfa",
			month,
			amount,
			scope: "month",
		})
	expect(await redraws(listMonthlyBudgets, recurringIn("2026-09-01", 5))).toBe(0)
	expect(await redraws(listMonthlyBudgets, recurringIn("2026-10-01", 5))).toBeGreaterThan(0)

	const count = (id: string) => () => db.records.where("category_id").equals(id).count()
	const rename = (id: string, name: string) => () => updateCategory(id, category({ name }))
	expect(await redraws(count(groceries), rename(rent, "Home"))).toBe(0)
	expect(await redraws(count("home"), rename("home", "House"))).toBeGreaterThan(0)
})
