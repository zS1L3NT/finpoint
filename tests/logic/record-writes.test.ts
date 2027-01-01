// Record writes run twice here: by the app on IndexedDB, and by core on the exported JSON. Both
// must refuse the same drafts and leave the same workspace.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"
import { liveQuery } from "dexie"
import { applyWrite, type Write, type WriteContext } from "@/core/changes"
import { recordCreate, recordCreateMatching, recordDelete, recordUpdate } from "@/core/records"
import { type FinpointSettings, keyOf, TABLES, type Tables } from "@/core/rows"
import { db } from "@/data/db"
import { exportData } from "@/data/export-import"
import { baseCurrency, setBaseCurrency } from "@/lib/currencies"
import { deleteRecord, getRecord } from "@/logic/records"
import { getSettings, updateSettings } from "@/logic/settings"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { databaseWork } from "../support/database-work"
import {
	createMatchingRecords,
	createRecord,
	details,
	type RecordDetails,
	type TestRecord,
	toDraft,
	updateRecord,
} from "../support/record-writes"

workspace("populated")

type Workspace = Tables & { settings: FinpointSettings }

let ids = 0
const nextId = () => `id-${String(++ids).padStart(3, "0")}`
/** The workspace as core has left it, carried from step to step. */
let core: Workspace

beforeEach(async () => {
	ids = 0
	spyOn(crypto, "randomUUID").mockImplementation(nextId as never)
	const statement = (id: string, amount: number, extra: object = {}) => ({
		id,
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-12 09:30",
		description: id,
		amount,
		index: 0,
		is_pending: 0,
		...extra,
	})
	await db.statements.bulkAdd([
		statement("lunch", -30),
		statement("taxi", -12.5),
		statement("zero", 0),
		statement("yen", -9, { currency: "JPY", native_amount: -1000 }),
		statement("dollars", -13.5, { currency: "USD", native_amount: -10.25 }),
	] as never)
	core = await stored()
})
afterEach(() => {
	setBaseCurrency("SGD")
	spyOn(crypto, "randomUUID").mockRestore()
})

async function stored(): Promise<Workspace> {
	const { tables, settings } = JSON.parse(JSON.stringify(await exportData()))
	return { ...tables, settings }
}

function freeze<T>(value: T): T {
	if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze)
	return value
}

const refusal = (error: unknown) => {
	const { name, message, errors } = error as Error & { errors?: Record<string, string[]> }
	return { name, message, errors }
}

/** Runs one step both ways, expects the same refusal or workspace, and returns the refusal. */
async function step(app: () => Promise<unknown>, run: (context: WriteContext) => Write) {
	const first = ids
	const inApp = await app().then(() => undefined, refusal)

	ids = first
	freeze(core)
	let inCore: ReturnType<typeof refusal> | undefined
	try {
		const now = new Date().toISOString()
		const write = run({ base: baseCurrency(), now, newId: nextId })
		core = JSON.parse(JSON.stringify(applyWrite(core, write)))
	} catch (error) {
		inCore = refusal(error)
	}
	expect(inCore).toEqual(inApp)
	expect(core).toEqual(await stored())
	return inApp
}

const create = (record: TestRecord) =>
	step(
		() => createRecord(record),
		context => recordCreate(core, toDraft(record), context),
	)
const update = (id: string, record: TestRecord, revision: number) =>
	step(
		() => updateRecord(id, record, revision),
		context =>
			recordUpdate(
				core,
				id,
				toDraft(
					record,
					core.records.find(r => r.id === id),
				),
				revision,
				context,
			),
	)
const remove = (id: string) =>
	step(
		() => deleteRecord(id),
		() => recordDelete(core, id),
	)
const createMatching = (record: RecordDetails, statementIds: string[]) =>
	step(
		() => createMatchingRecords(record, statementIds),
		context => recordCreateMatching(core, details(record), statementIds, context),
	)

const meal = (extra: Partial<TestRecord> = {}): TestRecord => ({
	title: "Meal",
	amount: -10,
	datetime: "2026-10-14T12:00",
	categoryId: IDS.categories.dining,
	...extra,
})
const { datetime: _datetime, amount: _amount, ...shared } = meal()
const inYen = (native: number, allocated = native) => ({
	amount: -4.5,
	currency: "JPY" as const,
	native,
	allocations: [{ statementId: "yen", amount: -4.5, native: allocated }],
})

const made = (title = "Meal") => core.records.filter(r => r.title === title)
const place = (id: string | null | undefined) => core.locations.find(l => l.id === id)
const allocated = (id = made()[0]?.id) =>
	core.allocations.filter(a => a.record_id === id).map(a => [a.statement_id, a.amount])

test("Record writes: creating stores the same Record, Allocations and automatic Budget link in the app and in core", async () => {
	await create(
		meal({
			people: ["Sam", " Sam ", "Alex"],
			description: " Two mains ",
			treatment: "spending",
			monthlyBudget: { id: IDS.monthlyBudgets.recurring },
			allocations: [
				{ statementId: "lunch", amount: -7.5 },
				{ statementId: "taxi", amount: -2.5 },
				{ statementId: "zero", amount: 0 },
			],
		}),
	)
	const [record] = made()
	expect(record).toMatchObject({
		people: ["Sam", "Alex"],
		description: "Two mains",
		datetime: "2026-10-14 12:00",
		revision: 1,
	})
	expect(allocated()).toEqual([
		["lunch", -7.5],
		["taxi", -2.5],
		["zero", 0],
	])
	expect(core.budget_records.filter(b => b.record_id === record?.id)).toEqual([
		{ budget_id: "t1-b-auto", record_id: record?.id as string },
	])

	await create(meal({ title: "Later", datetime: "2026-11-01T00:00" }))
	const later = made("Later")[0]?.id
	expect(core.budget_records.some(b => b.record_id === later)).toBe(false)
})

test("Record writes: new, two-ended and retyped Locations are placed the same, and unused ones are removed the same", async () => {
	await create(meal({ location: "Tiny Cafe" }))
	expect(place(made()[0]?.location_id)).toMatchObject({ name: "Tiny Cafe", type: "place" })

	await create(meal({ title: "Ride", location: "Till 2, Tiny Cafe", toLocation: "Bedok" }))
	const [ride] = made("Ride")
	expect(place(ride?.location_id)).toMatchObject({ name: "Till 2", type: "place" })
	expect(place(made()[0]?.location_id)).toMatchObject({ name: "Tiny Cafe", type: "area" })
	expect(ride?.to_location_id).toBe("t1-l-bedok")

	await create(
		meal({
			title: "Trip",
			location: "Camp5, Paradigm Mall, Johor Bahru, Malaysia",
			toLocation: "Paradigm Mall, Johor Bahru, Malaysia",
		}),
	)
	const names = () => core.locations.map(l => l.name)
	expect(names()).toEqual(expect.arrayContaining(["Camp5", "Paradigm Mall", "Malaysia"]))
	await update(made("Trip")[0]?.id as string, meal({ title: "Trip", location: "Hill" }), 1)
	for (const name of ["Camp5", "Paradigm Mall", "Johor Bahru", "Malaysia"])
		expect(names()).not.toContain(name)
	expect(names()).toContain("Hill")

	await remove(ride?.id as string)
	expect(names()).not.toContain("Till 2")
	expect(names()).toContain("Tiny Cafe")
	await remove(made()[0]?.id as string)
	expect(names()).not.toContain("Tiny Cafe")
	expect(names()).toContain("Bedok")
})

test("Record writes: a changed default Location decides where new text lands, the same in both", async () => {
	await updateSettings({
		...(await getSettings()),
		default_location_country: "Malaysia",
		default_location_city: null,
	})
	core = await stored()
	await create(meal({ location: "Corner Shop" }))
	const shop = place(made()[0]?.location_id)
	expect(place(shop?.parent_id)).toMatchObject({ name: "Malaysia", type: "country" })
})

test("Record writes: an edit replaces, adds and drops Allocations and raises the revision, the same in both", async () => {
	await create(meal({ allocations: [{ statementId: "lunch", amount: -10 }] }))
	const id = made()[0]?.id as string
	await update(id, meal({ allocations: [{ statementId: "lunch", amount: -10 }] }), 1)
	await update(
		id,
		meal({
			title: "Meal",
			allocations: [
				{ statementId: "lunch", amount: -6 },
				{ statementId: "taxi", amount: -4 },
			],
		}),
		2,
	)
	expect(allocated()).toEqual([
		["lunch", -6],
		["taxi", -4],
	])
	await update(id, meal({ allocations: [{ statementId: "taxi", amount: -4 }] }), 3)
	expect(allocated()).toEqual([["taxi", -4]])
	expect(made()[0]?.revision).toBe(4)
})

test("Record writes: moving a Record into another currency and back stores the same money in both", async () => {
	await create(meal({ allocations: [{ statementId: "yen", amount: -4.5 }] }))
	const id = made()[0]?.id as string
	await update(id, meal(inYen(-500.4, -499.6)), 1)
	expect(made()[0]).toMatchObject({ currency: "JPY", native_amount: -500 })
	expect(core.allocations.find(a => a.record_id === id)).toEqual({
		statement_id: "yen",
		record_id: id,
		amount: -4.5,
		currency: "JPY",
		native_amount: -500,
	})
	await update(id, meal(inYen(-600)), 2)
	expect(core.allocations.find(a => a.record_id === id)?.native_amount).toBe(-600)
	await update(id, meal({ allocations: [{ statementId: "yen", amount: -4.5 }] }), 3)
	expect(made()[0]).not.toHaveProperty("currency")
	expect(made()[0]).not.toHaveProperty("native_amount")
})

test("Record writes: with another base currency, the same currencies are refused and the same decimals kept in both", async () => {
	await updateSettings({ ...(await getSettings()), base_currency: "KRW" })
	setBaseCurrency("KRW")
	core = await stored()
	await create(meal(inYen(-500.4)))
	expect(made()[0]?.native_amount).toBe(-500)
	expect((await create(meal({ currency: "KRW", native: -10 })))?.errors).toEqual({
		currency: ["Select a currency."],
	})
	expect((await create(meal({ amount: 0, currency: "USD", native: -10 })))?.errors).toEqual({
		amount: ["Enter the KRW value."],
	})
	await createMatching({ ...shared, title: "Rest" }, ["yen", "dollars"])
	expect(made("Rest").map(r => [r.amount, r.currency, r.native_amount])).toEqual([
		[-4.5, "JPY", -500],
		[-13.5, "USD", -10.25],
	])
})

test("Record writes: matching Records each take what is left of their Statement and share one new Location, the same in both", async () => {
	await create(meal({ allocations: [{ statementId: "lunch", amount: -10 }] }))
	await create(meal({ title: "Full", allocations: [{ statementId: "taxi", amount: -12.5 }] }))
	await createMatching({ ...shared, title: "Match", location: "Stall 1, New Hall" }, [
		"yen",
		"lunch",
		"taxi",
		"zero",
		"gone",
	])
	const matches = made("Match")
	expect(matches.map(r => [r.amount, r.currency, r.datetime])).toEqual([
		[-9, "JPY", "2026-10-12 09:30"],
		[-20, undefined, "2026-10-12 09:30"],
	])
	expect(new Set(matches.map(r => r.location_id)).size).toBe(1)
	expect(place(matches[0]?.location_id)?.name).toBe("Stall 1")
	expect(core.budget_records.filter(b => matches.some(r => r.id === b.record_id))).toHaveLength(2)

	await createMatching({ ...shared, title: "None" }, ["lunch", "taxi"])
	expect(made("None")).toEqual([])
})

test("Record writes: when one matching Record is refused, neither the app nor core keeps any", async () => {
	expect(
		(await createMatching({ ...shared, title: "Twice" }, ["lunch", "lunch"]))?.errors,
	).toEqual({ "statements.0.amount": ["This Statement has nothing left to allocate."] })
	expect(made("Twice")).toEqual([])
	expect((await createMatching({ ...shared, title: "" }, ["lunch"]))?.errors).toEqual({
		title: ["The title field is required."],
	})
})

test("Record writes: deleting removes the Record, its Allocations and its Budget links alone, the same in both", async () => {
	await create(meal({ allocations: [{ statementId: "lunch", amount: -10 }] }))
	await create(meal({ title: "Kept", allocations: [{ statementId: "lunch", amount: -5 }] }))
	const id = made()[0]?.id as string
	const before = core
	await remove(id)
	expect(made()).toEqual([])
	expect(allocated(id)).toEqual([])
	expect(core.budget_records.some(b => b.record_id === id)).toBe(false)
	expect(allocated(made("Kept")[0]?.id)).toEqual([["lunch", -5]])
	expect(core.records).toHaveLength(before.records.length - 1)
	expect(core.budget_records).toHaveLength(before.budget_records.length - 1)

	const after = core
	await remove(id)
	expect(core).toEqual(after)
})

test("Record writes: a stale revision and a missing Record are refused the same way, before anything else is checked", async () => {
	await create(meal())
	const id = made()[0]?.id as string
	await update(id, meal({ title: "Second" }), 1)
	expect(await update(id, meal({ title: "Third", categoryId: "gone" }), 1)).toMatchObject({
		name: "ConflictError",
		message: "This Record changed while you were editing it.",
	})
	expect(await update("gone", meal({ treatment: "category" }), 1)).toMatchObject({
		message: "Record not found.",
	})
	expect(made("Second")).toHaveLength(1)
})

test("Record writes: every invalid draft is refused with the same message under the same field in both", async () => {
	const errors = async (extra: Partial<TestRecord>) => (await create(meal(extra)))?.errors
	const on = (statementId: string, amount: number, native?: number) => ({
		allocations: [{ statementId, amount, native }],
	})
	expect(await errors({ title: " ", datetime: "2026-02-30T10:00", categoryId: "" })).toEqual({
		title: ["The title field is required."],
		datetime: ["Enter a valid date and time."],
		category_id: ["Select a Category."],
	})
	expect(await errors({ amount: Number.NaN })).toEqual({ amount: ["Enter a valid amount."] })
	expect(await errors({ amount: Number.NaN, currency: "USD", native: -1 })).toEqual({
		amount: ["Enter a valid amount."],
	})
	expect(await errors({ currency: "USD", native: Number.NaN })).toEqual({
		native_amount: ["Enter a valid amount."],
	})
	expect(await errors({ currency: "SGD", native: -10 })).toEqual({
		currency: ["Select a currency."],
	})
	expect(await errors({ amount: 0, currency: "USD", native: -10 })).toEqual({
		amount: ["Enter the SGD value."],
	})
	expect(await errors({ categoryId: "gone" })).toEqual({ category_id: ["Select a Category."] })
	expect(await errors({ treatment: "gambling" as never })).toEqual({
		analytics_treatment: ["Invalid Treatment."],
	})
	expect(await errors({ location: "", toLocation: "" })).toEqual({
		location: ["Enter where this started."],
		to_location: ["Enter where this ended."],
	})
	expect(await errors({ location: ",", toLocation: " , " })).toEqual({
		location: ["Enter where this started."],
		to_location: ["Enter where this ended."],
	})
	const deep = ["Use at most four parts: Place, Area, City and Country."]
	expect(await errors({ location: "A, B, C, D, E" })).toEqual({ location: deep })
	expect(await errors({ location: "Bedok", toLocation: "A, B, C, D, E" })).toEqual({
		to_location: deep,
	})
	expect(await errors({ monthlyBudget: { id: IDS.monthlyBudgets.travelArchived } })).toEqual({
		monthly_budget_id: ["Select an active Monthly Budget."],
	})
	expect(await errors({ monthlyBudget: { id: "gone" } })).toEqual({
		monthly_budget_id: ["Monthly Budget not found."],
	})
	expect(await errors(on("gone", -1))).toEqual({ "statements.0.id": ["Invalid Statement."] })
	expect(await errors(on("lunch", Number.NaN))).toEqual({
		"statements.0.amount": ["Enter a valid amount."],
	})
	expect(await errors(on("lunch", 0))).toEqual({
		"statements.0.amount": ["Amount must not be zero."],
	})
	expect(
		await errors({
			allocations: [
				{ statementId: "lunch", amount: -1 },
				{ statementId: "lunch", amount: -1 },
			],
		}),
	).toEqual({
		"statements.1.id": ["This Statement is already allocated to this Record."],
	})
	expect(await errors({ currency: "JPY", native: -1, ...on("yen", -1) })).toEqual({
		"statements.0.native_amount": ["Enter the JPY amount."],
	})
	expect(await errors({ currency: "JPY", native: -1, ...on("yen", -1, 5) })).toEqual({
		"statements.0.native_amount": ["Enter a negative JPY amount."],
	})
	expect(await errors({ currency: "JPY", native: 1, ...on("yen", 1, -5) })).toEqual({
		"statements.0.native_amount": ["Enter a positive JPY amount."],
	})
	await create(meal({ title: "All", ...on("taxi", -12.5) }))
	expect(await errors(on("taxi", -1))).toEqual({
		"statements.0.amount": ["This Statement has nothing left to allocate."],
	})
	expect(made()).toEqual([])
	expect(await errors({ amount: 0 })).toBeUndefined()
})

test("Record writes: a write names only the rows that change, whole tables given or not", async () => {
	const context = { base: baseCurrency(), now: "", newId: nextId }
	const lunch = [{ statementId: "lunch", amount: -10 }]
	await create(meal({ title: "Other", allocations: lunch }))
	await create(meal({ allocations: [{ statementId: "taxi", amount: -10 }] }))
	const id = made()[0]?.id as string
	const budget = core.budget_records.filter(b => b.record_id === id)
	expect(budget).toHaveLength(1)

	const draft = (extra: Partial<TestRecord>) => toDraft(meal(extra))
	const moved = recordUpdate(core, id, draft({ allocations: lunch }), 1, context)
	expect(moved.put.allocations).toEqual([{ statement_id: "lunch", record_id: id, amount: -10 }])
	expect(moved.put.locations).toEqual([])
	expect(moved.remove).toEqual({ locations: [], allocations: [["taxi", id]] })

	const { remove: gone } = recordDelete(core, id)
	expect(gone).toEqual({
		records: [id],
		allocations: [["taxi", id]],
		budget_records: [["t1-b-auto", id]],
		locations: [],
	})

	const at = { ...details({ ...shared, location: "Stall 1, New Hall" }) }
	const matching = recordCreateMatching(core, at, ["lunch", "yen"], context)
	expect(matching.put.locations.map(l => l.name).sort()).toEqual(["New Hall", "Stall 1"])
	expect(matching.created).toBe(2)
})

test("Record writes: an Allocation with the same figures in another currency is saved again", async () => {
	const on = (currency: "USD" | "EUR") =>
		meal({
			currency,
			native: -10,
			allocations: [{ statementId: "lunch", amount: -10, native: -10 }],
		})
	await create(on("USD"))
	const id = made()[0]?.id as string
	await update(id, on("EUR"), 1)
	expect(core.allocations.find(a => a.record_id === id)?.currency).toBe("EUR")
})

test("Workspace tables: core names every table a backup lists, under the key IndexedDB stores it by", async () => {
	const { tables } = await exportData()
	expect(Object.keys(tables)).toEqual([...TABLES])
	for (const name of TABLES) {
		const rows = tables[name] as never[]
		expect(rows.length).toBeGreaterThan(0)
		expect(rows.map(row => keyOf(name, row))).toEqual(
			(await db.table(name).toCollection().primaryKeys()) as never,
		)
	}
})

test("Applied write: only the tables given are answered, untouched ones as they were", async () => {
	const { records, budgets } = core
	const next = applyWrite({ records, budgets }, recordDelete(core, IDS.records.groceries))
	expect(Object.keys(next).sort()).toEqual(["budgets", "records"])
	expect(next.budgets).toBe(budgets)
	expect(next.records.map(r => r.id)).toEqual(
		records.map(r => r.id).filter(id => id !== IDS.records.groceries),
	)
})

test("Record saves: a draft invalid on its own asks nothing of the database, a stale edit reads one row, and creating reads no Records", async () => {
	const id = await createRecord(meal())
	const invalid = await databaseWork(() => createRecord(meal({ title: "" })).catch(refusal))
	expect(invalid.requests).toBe(0)
	const stale = await databaseWork(() => updateRecord(id, meal(), 9).catch(refusal))
	const { rows: opened } = await databaseWork(() => getRecord(id))
	expect(stale.rows).toEqual({ ...opened, records: Number(opened.records) + 1 })

	const creating = await databaseWork(() =>
		createRecord(meal({ allocations: [{ statementId: "lunch", amount: -10 }] })),
	)
	expect(creating.rows).toEqual({
		categories: 1,
		locations: core.locations.length,
		settings: 6,
		statements: 1,
		allocations: 0,
		budgets: core.budgets.length,
	})
})

/** How many times a live query answers again while `write` runs. */
async function redraws(query: () => Promise<unknown>, write: () => Promise<unknown>) {
	let answers = 0
	const settle = () => new Promise(resolve => setTimeout(resolve, 30))
	const live = liveQuery(query).subscribe(() => answers++)
	try {
		await settle()
		const before = answers
		await write()
		await settle()
		return answers - before
	} finally {
		live.unsubscribe()
	}
}

test("Record saves: an edit that leaves the Allocations and Location alone redraws neither, and one that keeps the Category does not recount it", async () => {
	const at = { location: "Tiny Cafe", allocations: [{ statementId: "lunch", amount: -10 }] }
	const id = await createRecord(meal(at))
	const edit = (title: string) => () => updateRecord(id, meal({ ...at, title }))
	const count = () => db.records.where("category_id").equals(IDS.categories.dining).count()
	expect(await redraws(() => db.allocations.toArray(), edit("A"))).toBe(0)
	expect(await redraws(() => db.locations.toArray(), edit("B"))).toBe(0)
	expect(await redraws(count, edit("C"))).toBe(0)
	expect(await redraws(() => db.records.toArray(), edit("D"))).toBeGreaterThan(0)
})

test("Record saves: creating many matching Records at once redraws no list they are not in", async () => {
	const many = Array.from({ length: 60 }, (_, i) => `many-${i}`)
	await db.statements.bulkAdd(
		many.map(id => ({
			id,
			account_id: IDS.accounts.dbs,
			datetime: "2026-10-12 09:30",
			description: id,
			amount: -1,
			index: 0,
			is_pending: 0,
		})),
	)
	const september = () => db.records.where("datetime").between("2026-09", "2026-10").toArray()
	expect(await redraws(september, () => createMatchingRecords(shared, many))).toBe(0)
	expect((await stored()).records.filter(r => r.title === "Meal")).toHaveLength(60)
})
