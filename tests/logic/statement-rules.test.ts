import { expect, setSystemTime, test } from "bun:test"
import { db } from "@/data/db"
import { createCategory, listCategories, updateCategory } from "@/logic/categories"
import { listRecords } from "@/logic/records"
import {
	deleteStatementRule,
	listStatementRules,
	matchesStatement,
	previewStatementRule,
	previewStatements,
	type RuleInput,
	recommendationAutofill,
	saveStatementRule,
	setStatementRuleEnabled,
	statementRecommendations,
} from "@/logic/statement-rules"
import { updateStatement } from "@/logic/statements"
import { recordSuggestions } from "@/logic/suggestions"
import { NOW, workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { validationErrors } from "../support/validation-errors"

const ACCOUNT = "acc-dbs"
const FOOD = "food"
const statement = (
	id: string,
	description: string,
	datetime = "2026-10-10 12:00",
	pending = 0,
) => ({
	id,
	account_id: ACCOUNT,
	description,
	datetime,
	amount: -5,
	index: 0,
	is_pending: pending,
})

workspace("empty", {
	accounts: [{ id: ACCOUNT, name: "Coffee Card", balance: 0, bank: "DBS" }],
	categories: [
		{
			id: FOOD,
			name: "Food",
			icon: "circle",
			color: "#000000",
			parent_category_id: null,
			analytics_treatment: "spending",
			default_monthly_budget_id: null,
		},
	],
	monthly_budgets: [
		{ id: "mb-fun", name: "Fun", color: "#00ff00", display_order: 0, archived: false },
		{ id: "mb-old", name: "Old", color: "#999999", display_order: 1, archived: true },
	],
	statements: [
		statement("old", "Some coffee shop", "2020-01-01 00:00"),
		statement("new", "Some coffee shop"),
		statement("tea", "Tea house"),
		statement("pending", "Some coffee shop", "2026-10-14 08:00", 1),
	],
})

const coffee = (overrides: Partial<RuleInput> = {}): RuleInput => ({
	name: "Coffee",
	enabled: true,
	conditions: { mode: "all", items: [{ operator: "contains", value: "COFFEE" }] },
	actions: { title: { value: "Coffee" }, category_id: { value: FOOD } },
	...overrides,
})

const errorsOf = (promise: Promise<unknown>) => validationErrors(promise, { required: true })

test("Statement Rule: conditions compare the description as literal, case-insensitive text, with all or any of them", () => {
	const shop = { description: "Some coffee shop" }
	const one = (operator: "contains" | "equals" | "regex", value: string) =>
		matchesStatement(
			coffee({ conditions: { mode: "all", items: [{ operator, value }] } }),
			shop,
		)

	expect(one("contains", "COFFEE")).toBe(true)
	expect(one("contains", "tea")).toBe(false)
	expect(one("contains", ".*")).toBe(false)
	expect(one("contains", "   ")).toBe(false)
	expect(one("equals", "SOME COFFEE SHOP")).toBe(true)
	expect(one("equals", "coffee")).toBe(false)
	expect(one("regex", "^some\\s+coffee")).toBe(true)
	expect(one("regex", "^coffee")).toBe(false)
	expect(one("regex", "(tea|coffee) shop$")).toBe(true)
	expect(one("regex", "[unclosed")).toBe(false)
	expect(matchesStatement(coffee({ conditions: { mode: "any", items: [] } }), shop)).toBe(false)

	const both = (mode: "all" | "any") =>
		coffee({
			conditions: {
				mode,
				items: [
					{ operator: "contains", value: "coffee" },
					{ operator: "contains", value: "tea" },
				],
			},
		})
	expect(matchesStatement(both("all"), shop)).toBe(false)
	expect(matchesStatement(both("any"), shop)).toBe(true)
})

test("Statement Rules: list by name, ignoring case and reading numbers whole", async () => {
	for (const name of ["taxi", "Bus 10", "Bus 2", "Canteen"])
		await saveStatementRule(coffee({ name }))

	expect((await listStatementRules()).map(rule => rule.name)).toEqual([
		"Bus 2",
		"Bus 10",
		"Canteen",
		"taxi",
	])
})

test("Statement Rule: stores its condition and action text trimmed", async () => {
	const saved = await saveStatementRule(
		coffee({
			conditions: { mode: "all", items: [{ operator: "contains", value: " COFFEE " }] },
			actions: { title: { value: "  Coffee break " } },
		}),
	)

	const [listed] = await listStatementRules()
	expect(listed.id).toBe(saved.id)
	expect(listed.conditions.items[0].value).toBe("COFFEE")
	expect(listed.actions.title).toEqual({ value: "Coffee break" })
})

test("Statement Rule: applies to every matching Statement whatever its date, counts them, and creates no Record", async () => {
	const rule = await saveStatementRule(coffee())

	expect(
		previewStatementRule(rule, await previewStatements())
			.map(s => s.id)
			.sort(),
	).toEqual(["new", "old", "pending"])
	expect((await listStatementRules())[0].matches).toBe(3)
	const fills = { title: "Coffee", category_id: FOOD }
	expect(recommendationAutofill(await statementRecommendations(["old"]))).toEqual(fills)
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual(fills)
	expect(recommendationAutofill(await statementRecommendations(["tea", "new"]))).toEqual(fills)
	expect(await statementRecommendations(["tea"])).toEqual([])
	expect(await listRecords()).toEqual([])
})

test("Statement Rule: recommends nothing while paused or once its Statement no longer matches, and is gone once deleted", async () => {
	const rule = await saveStatementRule(coffee())
	const edit = (description: string) =>
		updateStatement("pending", {
			account_id: ACCOUNT,
			datetime: "2026-10-14T08:00",
			amount: -5,
			description,
		})

	await edit("Tea house")
	expect(await statementRecommendations(["pending"])).toEqual([])
	await edit("Coffee bar")
	await setStatementRuleEnabled(rule.id, false)
	expect(await statementRecommendations(["pending"])).toEqual([])
	await setStatementRuleEnabled(rule.id, true)
	expect(recommendationAutofill(await statementRecommendations(["pending"]))).toEqual({
		title: "Coffee",
		category_id: FOOD,
	})

	await deleteStatementRule(rule.id)
	expect(await listStatementRules()).toEqual([])
	expect(await statementRecommendations(["pending"])).toEqual([])
})

test("Statement Rule: fills People alongside the other fields, each person trimmed", async () => {
	await saveStatementRule(coffee({ actions: { people: { value: ["Alex", " Sam "] } } }))

	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		people: ["Alex", "Sam"],
	})
})

test("Statement Rule: fills a whole place and every person it names, and a trip without its end is a field error", async () => {
	const commute = coffee({ name: "Commute" })
	expect(
		await errorsOf(
			saveStatementRule({
				...commute,
				actions: { location: { value: { from: "Home", to: " " } } },
			}),
		),
	).toEqual({
		"actions.location.value": expect.any(Array),
	})

	await saveStatementRule({
		...commute,
		actions: {
			people: { value: [" Sam ", "Alex"] },
			location: { value: { from: " Home ", to: " Office " } },
		},
	})
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		people: ["Sam", "Alex"],
		location: { from: "Home", to: "Office" },
	})
})

test("Statement Rule: refuses bad operators, blank text, no actions, an invalid regex and a missing Category, and stores nothing", async () => {
	const blank = await errorsOf(
		saveStatementRule(
			coffee({
				name: " ",
				conditions: { mode: "all", items: [{ operator: "gte" as "contains", value: " " }] },
				actions: {},
			}),
		),
	)
	expect(Object.keys(blank).sort()).toEqual(
		["actions", "conditions.items.0.operator", "conditions.items.0.value", "name"].sort(),
	)
	expect(
		await errorsOf(
			saveStatementRule(
				coffee({
					conditions: { mode: "all", items: [{ operator: "regex", value: "(GRAB" }] },
				}),
			),
		),
	).toEqual({ "conditions.items.0.value": ["Enter a valid regular expression."] })
	expect(
		await errorsOf(
			saveStatementRule(coffee({ actions: { category_id: { value: "missing" } } })),
		),
	).toEqual({
		"actions.category_id.value": expect.any(Array),
	})
	expect(await listStatementRules()).toEqual([])
})

test("Statement Rule: renaming the Category it fills keeps the rule filling that Category", async () => {
	await saveStatementRule(coffee())
	await updateCategory(FOOD, { name: "Dining", icon: "utensils", color: "#ff0000" })

	const dining = (await listCategories()).find(c => c.name === "Dining")
	expect(dining).toBeDefined()
	expect(recommendationAutofill(await statementRecommendations(["new"])).category_id).toBe(
		dining?.id,
	)
})

test("Statement Rule: matches on the description only and only autofills, while Record suggestions come from past Records (D-094)", async () => {
	await saveStatementRule(
		coffee({
			name: "Card",
			conditions: {
				mode: "any",
				items: [
					{ operator: "contains", value: "card" },
					{ operator: "contains", value: "5" },
				],
			},
		}),
	)
	await saveStatementRule(coffee({ actions: { title: { value: "Coffee from the rule" } } }))

	expect((await listStatementRules()).map(rule => [rule.name, rule.matches])).toEqual([
		["Card", 0],
		["Coffee", 3],
	])
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		title: "Coffee from the rule",
	})
	expect(await listRecords()).toEqual([])
	const { chips } = await recordSuggestions({ statementIds: ["new"] })
	expect(chips.filter(chip => chip.value === "Coffee from the rule")).toEqual([])

	const drinks = await createCategory({ name: "Drinks", icon: "circle", color: "#0000ff" })
	for (const day of [1, 2, 3]) {
		const id = `past-${day}`
		await db.statements.add(statement(id, "Some coffee shop", `2026-10-0${day} 08:00`))
		await createRecord({
			title: "Morning latte",
			amount: -5,
			datetime: `2026-10-0${day}T08:00`,
			categoryId: drinks.id,
			allocations: [{ statementId: id, amount: -5 }],
		})
	}
	const learned = (await recordSuggestions({ statementIds: ["new"] })).chips
	const values = (field: string) => learned.filter(c => c.field === field).map(c => c.value)
	expect(values("title")).toEqual(["Morning latte"])
	expect(values("category_id")[0]).toBe(drinks.id)
	expect(learned.filter(chip => chip.value === "Coffee from the rule")).toEqual([])
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		title: "Coffee from the rule",
	})
})

test("Statement Rule: names each field it refuses with the message the form shows", async () => {
	const refused = (input: RuleInput) => errorsOf(saveStatementRule(input))

	expect(
		await refused({
			...coffee({ name: "" }),
			enabled: "yes" as unknown as boolean,
			conditions: { mode: "some" as "all", items: [] },
		}),
	).toEqual({
		name: ["Name this Statement Rule."],
		enabled: ["Choose whether this Statement Rule is on."],
		"conditions.mode": expect.any(Array),
		conditions: ["Add at least one condition."],
	})
	expect(
		await refused(
			coffee({
				conditions: { mode: "any", items: [{ operator: "contains", value: "" }] },
				actions: {},
			}),
		),
	).toEqual({
		"conditions.items.0.value": ["Enter text to look for."],
		actions: ["Fill in at least one Record field."],
	})
	expect(
		await refused(
			coffee({
				actions: {
					title: { value: " " },
					analytics_treatment: { value: "bogus" as "spending" },
					people: { value: [" ", ""] },
				},
			}),
		),
	).toEqual({
		"actions.title.value": ["Enter a value."],
		"actions.analytics_treatment.value": expect.any(Array),
		"actions.people.value": ["Add at least one person."],
	})
	expect(
		await refused(coffee({ actions: { people: { value: "Sam" as unknown as string[] } } })),
	).toEqual({ "actions.people.value": ["Add at least one person."] })
	expect(
		await refused(coffee({ actions: { location: { value: { from: " , ", to: null } } } })),
	).toEqual({ "actions.location.value": ["Enter a Location."] })
	expect(
		await refused(coffee({ actions: { location: { value: { from: "", to: null } } } })),
	).toEqual({ "actions.location.value": ["Enter a Location."] })
	expect(
		await refused(coffee({ actions: { location: { value: { from: "Home", to: " , " } } } })),
	).toEqual({ "actions.location.value": ["Enter where this ended."] })
	expect(
		await refused(
			coffee({
				actions: { unknown: { value: "x" } } as unknown as RuleInput["actions"],
			}),
		),
	).toEqual({ actions: expect.any(Array) })
	expect(await listStatementRules()).toEqual([])
})

test("Statement Rule: fills a Monthly Budget only while it is active, and can clear the budget", async () => {
	expect(
		await errorsOf(
			saveStatementRule(coffee({ actions: { monthly_budget_id: { value: "mb-old" } } })),
		),
	).toEqual({ "actions.monthly_budget_id.value": ["Select an active Monthly Budget."] })
	expect(
		await errorsOf(
			saveStatementRule(coffee({ actions: { monthly_budget_id: { value: "mb-gone" } } })),
		),
	).toEqual({ "actions.monthly_budget_id.value": ["Select an active Monthly Budget."] })

	await saveStatementRule(
		coffee({
			actions: {
				monthly_budget_id: { value: "mb-fun" },
				analytics_treatment: { value: "saving_investment" },
				location: { value: { from: " Home ,Bedok ", to: null } },
			},
		}),
	)
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		monthly_budget_id: "mb-fun",
		analytics_treatment: "saving_investment",
		location: { from: "Home, Bedok", to: null },
	})

	await db.monthly_budgets.update("mb-fun", { archived: true })
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		analytics_treatment: "saving_investment",
		location: { from: "Home, Bedok", to: null },
	})

	await deleteAll()
	await saveStatementRule(coffee({ actions: { monthly_budget_id: { value: null } } }))
	expect(await statementRecommendations(["new"])).toEqual([
		expect.objectContaining({ field: "monthly_budget_id", value: null }),
	])
})

test("Statement Rule: editing keeps its id and creation time, and an edit of a deleted rule is refused", async () => {
	const rule = await saveStatementRule(coffee())
	setSystemTime(new Date(NOW.getTime() + 60_000))
	const edited = await saveStatementRule(
		coffee({ name: "Morning coffee", actions: { title: { value: "Latte" } } }),
		rule.id,
	)

	expect(edited.id).toBe(rule.id)
	expect(edited.created_at).toBe(rule.created_at)
	expect(edited.updated_at).not.toBe(rule.created_at)
	expect((await listStatementRules()).map(r => [r.id, r.name])).toEqual([
		[rule.id, "Morning coffee"],
	])

	await deleteStatementRule(rule.id)
	expect(await errorsOf(saveStatementRule(coffee(), rule.id))).toEqual({
		name: ["This Statement Rule no longer exists."],
	})
	expect(await listStatementRules()).toEqual([])
})

test("Statement Rule: the earliest rule wins a field two rules fill, and a rule whose Category is gone still fills its other fields", async () => {
	const later = new Date(NOW.getTime() + 60_000)
	await saveStatementRule(coffee({ name: "B first", actions: { title: { value: "First" } } }))
	setSystemTime(later)
	await saveStatementRule(
		coffee({
			name: "A second",
			actions: { title: { value: "Second" }, category_id: { value: FOOD } },
		}),
	)

	const recommended = await statementRecommendations(["new", "missing-statement"])
	expect(recommended.map(r => [r.rule_name, r.field, r.value])).toEqual([
		["B first", "title", "First"],
		["A second", "title", "Second"],
		["A second", "category_id", FOOD],
	])
	expect(recommendationAutofill(recommended)).toEqual({ title: "First", category_id: FOOD })
	expect(await statementRecommendations([])).toEqual([])
	expect(await statementRecommendations(["missing-statement"])).toEqual([])

	await db.categories.delete(FOOD)
	expect(recommendationAutofill(await statementRecommendations(["new"]))).toEqual({
		title: "First",
	})
})

test("Statement Rules: rules of the same name list in the order they were made", async () => {
	await saveStatementRule(coffee({ actions: { title: { value: "made first" } } }))
	setSystemTime(new Date(NOW.getTime() + 60_000))
	await saveStatementRule(coffee({ actions: { title: { value: "made second" } } }))
	setSystemTime(NOW)
	await saveStatementRule(coffee({ name: "coffee", actions: { title: { value: "same time" } } }))

	const listed = await listStatementRules()
	expect(listed.slice(0, 2).map(r => r.actions.title?.value)).not.toContain("made second")
	expect(listed[2].actions.title?.value).toBe("made second")
})

test("Statement Rules: counting and previewing matches compile a rule's patterns once, however many Statements there are", async () => {
	await saveStatementRule(
		coffee({
			conditions: {
				mode: "any",
				items: [
					{ operator: "contains", value: "coffee" },
					{ operator: "regex", value: "tea$" },
				],
			},
		}),
	)
	await db.statements.bulkAdd(
		Array.from({ length: 40 }, (_, i) => statement(`more-${i}`, `Tea stall ${i}`)),
	)
	const statements = await previewStatements()
	const native = globalThis.RegExp
	const compiled: string[] = []
	globalThis.RegExp = new Proxy(native, {
		construct(target, args) {
			compiled.push(String(args[0]))
			return Reflect.construct(target, args)
		},
	})
	try {
		const [rule] = await listStatementRules()
		expect(rule.matches).toBe(3)
		expect(compiled.filter(source => ["coffee", "tea$"].includes(source))).toHaveLength(2)
		compiled.length = 0
		expect(previewStatementRule(rule, statements)).toHaveLength(3)
		expect(compiled).toHaveLength(2)
	} finally {
		globalThis.RegExp = native
	}
})

const deleteAll = async () => {
	for (const rule of await listStatementRules()) await deleteStatementRule(rule.id)
}
