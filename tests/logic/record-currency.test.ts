import { beforeEach, expect, test } from "bun:test"
import { db, type StatementRow } from "@/data/db"
import { exportData } from "@/data/export-import"
import { getDashboardView } from "@/logic/dashboard"
import { baseAtRate } from "@/logic/expected-entry"
import {
	allocationIn,
	baseShare,
	comparedMoney,
	moneyLeft,
	payRest,
	positiveMoney,
	subtractMoney,
	sumMoney,
	usualRecordCurrency,
} from "@/logic/record-currency"
import { getRecord, listRecords } from "@/logic/records"
import { getSettings, updateSettings } from "@/logic/settings"
import { createManualRecord, getStatement, listStatements } from "@/logic/statements"
import { importWorkspace } from "@/logic/workspace"
import { workspace } from "../support/database"
import {
	createMatchingRecords,
	createRecord,
	type TestRecord,
	updateRecord,
} from "../support/record-writes"
import { validationErrors } from "../support/validation-errors"

workspace("empty")

beforeEach(async () => {
	await db.categories.add({
		id: "food",
		name: "Food",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
	await db.accounts.add({
		id: "card",
		name: "Card",
		opening_balance: 0,
		closed_at: null,
		origin: "imported",
		bank: "Revolut",
	})
	// ₩1,000 for each dollar, but for what the bank charged in SGD at its own rate.
	await statement("bought", 300000, 300)
	await statement("paid", undefined, -300)
	await statement("dinner", -30000, -30)
	await statement("alex", 11500, 11.5)
	await statement("sam", 10000, 10)
	await statement("lockers", undefined, -20.4)
})

const statement = (id: string, native_amount: number | undefined, amount: number) =>
	db.statements.add({
		id,
		account_id: "card",
		datetime: id === "bought" || id === "paid" ? "2026-10-01 09:00" : "2026-10-02 12:00",
		description: id,
		amount,
		...(native_amount && { currency: "KRW" as const, native_amount }),
		index: 0,
		is_pending: 0,
	} satisfies StatementRow)

const record = (
	title: string,
	amount: number,
	native: number,
	allocations: Record<string, [amount: number, native: number]>,
	more: Partial<TestRecord> = {},
): TestRecord => ({
	title,
	amount,
	currency: "KRW",
	native,
	datetime: "2026-10-02T12:00",
	categoryId: "food",
	allocations: Object.entries(allocations).map(([statementId, [amount, native]]) => ({
		statementId,
		amount,
		native,
	})),
	...more,
})

const dinner = () =>
	record("Dinner", -10, -10000, {
		dinner: [-30, -30000],
		alex: [10, 10000],
		sam: [10, 10000],
	})

const enriched = async (id: string) => {
	const found = (await listStatements()).find(s => s.id === id)
	if (!found) throw new Error(`No Statement ${id}.`)
	return found
}

test("Record in won: keeps every amount as typed beside its base value, and is complete", async () => {
	const id = await createRecord(dinner())
	const saved = await getRecord(id)
	expect(saved).toMatchObject({
		amount: -10,
		currency: "KRW",
		native_amount: -10000,
		allocated_amount: -10,
		allocated_native_amount: -10000,
		is_incomplete: false,
	})
	expect(saved.incomplete_reasons).toEqual([])
	expect(new Map(saved.statements.map(s => [s.id, s.pivot]))).toEqual(
		new Map([
			["dinner", { amount: -30, currency: "KRW", native_amount: -30000 }],
			["alex", { amount: 10, currency: "KRW", native_amount: 10000 }],
			["sam", { amount: 10, currency: "KRW", native_amount: 10000 }],
		]),
	)
	expect((await getStatement("alex")).records[0]?.pivot).toEqual({
		amount: 10,
		currency: "KRW",
		native_amount: 10000,
	})
	expect(await enriched("alex")).toMatchObject({
		allocable_amount: 1.5,
		allocable_native_amount: 1500,
	})
})

test("Record in won: one saved in SGD can be switched, and back, without moving its base values", async () => {
	const inBase: TestRecord = {
		title: "Lockers",
		amount: -6.8,
		datetime: "2026-10-02T12:00",
		categoryId: "food",
		allocations: [
			{ statementId: "lockers", amount: -20.4 },
			{ statementId: "alex", amount: 6.8 },
			{ statementId: "sam", amount: 6.8 },
		],
	}
	const id = await createRecord(inBase)
	expect((await getRecord(id)).currency).toBeUndefined()

	await updateRecord(
		id,
		record("Lockers", -6.8, -6900, {
			lockers: [-20.4, -20700],
			alex: [6.8, 6900],
			sam: [6.8, 6900],
		}),
	)
	expect(await getRecord(id)).toMatchObject({ amount: -6.8, native_amount: -6900 })
	expect(await db.allocations.get(["lockers", id])).toMatchObject({
		amount: -20.4,
		currency: "KRW",
		native_amount: -20700,
	})

	await updateRecord(id, inBase)
	const back = await getRecord(id)
	expect(back.currency).toBeUndefined()
	expect(back.native_amount).toBeUndefined()
	expect(await db.allocations.get(["alex", id])).toEqual({
		statement_id: "alex",
		record_id: id,
		amount: 6.8,
	})
})

test("Record in won: refuses a split without its won, or with its won and its base value on different sides of zero", async () => {
	const refused = (allocations: Parameters<typeof record>[3]) =>
		validationErrors(createRecord(record("Dinner", -10, -10000, allocations)))
	expect(await refused({ lockers: [-20.4, 0], sam: [10, -10000] })).toEqual({
		"statements.0.native_amount": ["Enter the KRW amount."],
		"statements.1.native_amount": ["Enter a positive KRW amount."],
	})
	expect(await refused({ lockers: [-20.4, 20700] })).toEqual({
		"statements.0.native_amount": ["Enter a negative KRW amount."],
	})
	expect(
		await validationErrors(createRecord({ ...dinner(), currency: "XYZ" as unknown as "KRW" })),
	).toMatchObject({ currency: ["Select a currency."] })
	expect(await db.records.count()).toBe(0)
})

test("Record in won: beside an older SGD Allocation, whose won are only known to the cent, the exact share fits", async () => {
	await statement("transfer", 14533, 14.14)
	await createRecord({
		title: "Dinner",
		amount: 12.65,
		datetime: "2026-10-02T12:00",
		categoryId: "food",
		allocations: [{ statementId: "transfer", amount: 12.65 }],
	})
	const left = moneyLeft(await enriched("transfer"))
	expect(left).toEqual({ amount: 1.49, currency: "KRW", native_amount: 1531 })
	const share = baseShare(1533, await enriched("transfer"), left)
	expect(share).toBe(1.49)
	await createRecord(record("Lockers", share, 1533, { transfer: [share, 1533] }))
	expect((await enriched("transfer")).is_unallocated).toBe(false)
})

test("Record in won: money a friend took off runs against their transfer, which is over until it is there", async () => {
	await createRecord(record("Dinner", 10, 10000, { sam: [10, 10000] }))
	const refused = createRecord(record("Late", 1, 1000, { sam: [1, 1000] }))
	expect(await validationErrors(refused)).toEqual({
		"statements.0.amount": ["This Statement has nothing left to allocate."],
	})

	await createRecord(record("Dinner", 13, 13000, { alex: [13, 13000] }))
	expect(await enriched("alex")).toMatchObject({
		allocable_amount: -1.5,
		allocable_native_amount: -1500,
		is_unallocated: true,
	})
	const { title, categoryId } = dinner()
	expect(await createMatchingRecords({ title, categoryId }, ["alex"])).toBe(0)

	const id = await createRecord(record("Snacks", -1.5, -1500, { alex: [-1.5, -1500] }))
	expect((await getRecord(id)).statements[0]?.pivot).toEqual({
		amount: -1.5,
		currency: "KRW",
		native_amount: -1500,
	})
	expect(await enriched("alex")).toMatchObject({
		allocable_amount: 0,
		allocable_native_amount: 0,
		is_unallocated: false,
	})
})

test("Record in won: what is left of a Statement counts the won as typed, not at its rate", async () => {
	await createRecord(record("Snacks", 10, 10040, { alex: [10, 10040] }))
	expect(await enriched("alex")).toMatchObject({
		allocable_amount: 1.5,
		allocable_native_amount: 1460,
	})
})

test("Record in won: editing one sees its own share as still available", async () => {
	const id = await createRecord(dinner())
	const alex = (await getRecord(id)).statements.find(s => s.id === "alex")
	expect(alex && moneyLeft(alex, alex.pivot)).toEqual({
		amount: 11.5,
		currency: "KRW",
		native_amount: 11500,
	})
	await updateRecord(id, {
		...record("Dinner", -8.5, -8500, {
			dinner: [-30, -30000],
			alex: [11.5, 11500],
			sam: [10, 10000],
		}),
	})
	expect(await enriched("alex")).toMatchObject({
		allocable_amount: 0,
		allocable_native_amount: 0,
	})
})

test("Record in won: a Mismatch reads in won, or in SGD when only that differs", async () => {
	const id = await createRecord({ ...dinner(), amount: -12, native: -12000 })
	expect((await getRecord(id)).incomplete_reasons).toEqual([
		{ label: "Mismatch", reason: "-₩10,000 of -₩12,000 allocated" },
	])
	await updateRecord(id, { ...dinner(), amount: -10.01 })
	expect((await getRecord(id)).incomplete_reasons).toEqual([
		{ label: "Mismatch", reason: "-$10.00 of -$10.01 allocated" },
	])
})

test("Record in won: similar ones each take their Statement's own currency", async () => {
	const { title, categoryId } = dinner()
	expect(await createMatchingRecords({ title, categoryId }, ["sam", "lockers"])).toBe(2)
	const records = await listRecords()
	expect(new Set(records.map(r => `${r.amount} ${r.currency} ${r.native_amount}`))).toEqual(
		new Set(["10 KRW 10000", "-20.4 undefined undefined"]),
	)
})

test("Record in won: one entered on a Manual Account is in the currency it was paid in", async () => {
	await db.accounts.update("card", { origin: "manual" })
	await createManualRecord("card", {
		title: "Waffle",
		people: [],
		location: null,
		to_location: null,
		description: null,
		datetime: "2026-10-03T12:00",
		amount: -2,
		currency: "KRW",
		native_amount: -2000,
		category_id: "food",
		treatment: { kind: "category" },
		monthly_budget: { kind: "category" },
	})
	expect(await listRecords()).toMatchObject([
		{ amount: -2, currency: "KRW", native_amount: -2000, is_incomplete: false },
	])
})

test("Record in won: survives a backup, which refuses a Record or an Allocation with half its money", async () => {
	await createRecord(dinner())
	const backup = JSON.parse(JSON.stringify(await exportData()))
	const before = await listRecords()
	await importWorkspace(JSON.stringify(backup))
	expect(await listRecords()).toEqual(before)
	for (const row of await db.statements.toArray())
		await db.statements.update(row.id, { currency: undefined, native_amount: undefined })
	const settings = { ...(await getSettings()), base_currency: "KRW" as const }
	expect(Object.keys(await validationErrors(updateSettings(settings)))).toEqual(["base_currency"])

	for (const [table, label] of [
		["records", "Record"],
		["allocations", "Allocation"],
	] as const) {
		const broken = structuredClone(backup)
		delete broken.tables[table][0].native_amount
		expect(
			await importWorkspace(JSON.stringify(broken)).then(
				() => "restored",
				(cause: Error) => cause.message,
			),
		).toBe(`This backup contains an invalid ${label}.`)
	}
	const base = structuredClone(backup)
	for (const row of base.tables.statements) {
		delete row.currency
		delete row.native_amount
	}
	base.settings.base_currency = "KRW"
	expect(
		await importWorkspace(JSON.stringify(base)).then(
			() => "restored",
			(cause: Error) => cause.message,
		),
	).toBe("This backup contains an invalid Record.")
})

test("Record without its SGD value: saves the won as typed, stays a Mismatch and survives a backup, until the value is typed", async () => {
	const id = await createRecord(record("Dinner", 0, -45000, {}))
	expect(await getRecord(id)).toMatchObject({
		amount: 0,
		currency: "KRW",
		native_amount: -45000,
		incomplete_reasons: [{ label: "Mismatch", reason: "No Statements allocated yet" }],
	})
	const before = await listRecords({ status: "mismatch" })
	expect(before.map(r => r.id)).toEqual([id])

	await importWorkspace(JSON.stringify(await exportData()))
	expect(await listRecords({ status: "mismatch" })).toEqual(before)

	await updateRecord(id, record("Dinner", -43.5, -45000, { lockers: [-20.4, -21000] }))
	expect(await getRecord(id)).toMatchObject({
		amount: -43.5,
		native_amount: -45000,
		incomplete_reasons: [{ label: "Mismatch", reason: "-₩21,000 of -₩45,000 allocated" }],
	})
})

test("Record without its SGD value: counts as $0.00 in totals, and keeps its Monthly Budget by the sign of its won", async () => {
	await db.monthly_budgets.add({
		id: "meals",
		name: "Meals",
		color: "#123456",
		display_order: 0,
		archived: false,
	})
	await db.categories.update("food", {
		analytics_treatment: "automatic",
		default_monthly_budget_id: "meals",
	})
	const spent = await createRecord(record("Dinner", 0, -45000, {}))
	const received = await createRecord(record("Refund", 0, 45000, {}))
	await createRecord(record("Snacks", -5, -5000, {}))
	expect((await getRecord(spent)).monthly_budget_id).toBe("meals")
	expect((await getRecord(received)).monthly_budget_id).toBeNull()

	const { dashboard } = await getDashboardView({ month: "October", year: 2026, scope: "all" })
	expect(dashboard.summary).toMatchObject({ spending: 5, income: 0 })
	expect(dashboard.review.incomplete_records).toBe(3)
})

test("Record without its SGD value: refuses Expected Payments and a Manual Account, which need it", async () => {
	const payments = [{ id: "alex", person: "Alex", amount: 0, native_amount: 15000 }]
	expect(
		await validationErrors(
			createRecord(record("Dinner", 0, -45000, {}, { expectedPayments: payments })),
		),
	).toEqual({ amount: ["Enter the SGD value to save Expected Payments."] })

	await db.accounts.update("card", { origin: "manual" })
	expect(
		await validationErrors(
			createManualRecord("card", {
				title: "Dinner",
				people: [],
				location: null,
				to_location: null,
				description: null,
				datetime: "2026-10-03T12:00",
				amount: 0,
				currency: "KRW",
				native_amount: -45000,
				category_id: "food",
				treatment: { kind: "category" },
				monthly_budget: { kind: "category" },
			}),
		),
	).toEqual({ amount: ["Enter a negative SGD value."] })
	expect(await db.records.count()).toBe(0)
})

test("Record without its SGD value: Allocations that come to $0.00 complete it only when their won tally too", async () => {
	const open = await createRecord(
		record("Dinner", 0, -45000, { dinner: [-10, -10000], sam: [10, 10000] }),
	)
	expect((await getRecord(open)).incomplete_reasons).toEqual([
		{ label: "Mismatch", reason: "₩0 of -₩45,000 allocated" },
	])
	const netted = await createRecord(
		record("Snacks", 0, -3, { dinner: [-11.5, -11503], alex: [11.5, 11500] }),
	)
	expect((await getRecord(netted)).is_incomplete).toBe(false)
	const priced = await createRecord(
		record("Lockers", -20.4, -21000, { lockers: [-20.4, -20700] }),
	)
	expect((await getRecord(priced)).is_incomplete).toBe(false)
	expect((await listRecords({ is_allocated: false })).map(r => r.id)).toEqual([open])
})

test("Record without its SGD value: a Statement fills it in at its own rate, and one charged in SGD pays the rest", async () => {
	const dinner = { amount: 0, currency: "KRW" as const, native_amount: -45000 }
	const won = (amount: number, native_amount: number) => ({
		amount,
		currency: "KRW" as const,
		native_amount,
	})
	const charged = { amount: -20.4, currency: "KRW" as const }
	const unpriced = { amount: 0, currency: "KRW" as const }
	expect(baseAtRate(-45000, unpriced, [])).toBe(0)
	expect(baseAtRate(-45000, unpriced, [won(-43.21, -45000)])).toBe(-43.21)
	expect(baseAtRate(-45000, unpriced, [won(-30, -30000)])).toBe(-45)

	expect(payRest(dinner, [charged])).toEqual([won(-20.4, -45000)])
	expect(payRest(dinner, [won(-30, -30000), charged])).toEqual([
		won(-30, -30000),
		won(-20.4, -15000),
	])
	for (const kept of [
		[charged, charged],
		[won(-45, -45000), charged],
		[{ ...charged, amount: 20.4 }],
		[won(-30, -30000)],
	])
		expect(payRest(dinner, kept)).toEqual(kept)
	expect(payRest({ amount: -5 }, [{ amount: -5 }])).toEqual([{ amount: -5 }])
})

test("Record currency: starts in the one foreign currency its Statements use, and in SGD for an exchange", () => {
	const won = (amount: number) => ({ amount, currency: "KRW" as const, native_amount: amount })
	expect(usualRecordCurrency([won(-3), { amount: 1 }])).toBe("KRW")
	expect(usualRecordCurrency([{ amount: -3 }, won(1)])).toBe("KRW")
	expect(usualRecordCurrency([{ amount: -3 }, won(3)])).toBeUndefined()
	expect(
		usualRecordCurrency([won(-3), { amount: -1, currency: "JPY", native_amount: -100 }]),
	).toBeUndefined()
	expect(usualRecordCurrency([{ amount: -3 }])).toBeUndefined()
})

test("Record currency: switching fills in what the Statement knows and leaves the rest to the user", async () => {
	const sam = await enriched("sam")
	const lockers = await enriched("lockers")
	expect(allocationIn("KRW", sam, moneyLeft(sam))).toEqual(moneyLeft(sam))
	expect(allocationIn("KRW", sam, moneyLeft(sam), 2.5)).toEqual({
		amount: 2.5,
		currency: "KRW",
		native_amount: 2500,
	})
	expect(allocationIn("KRW", lockers, moneyLeft(lockers))).toEqual({
		amount: -20.4,
		currency: "KRW",
	})
	expect(allocationIn(undefined, sam, moneyLeft(sam))).toEqual({ amount: 10 })
})

test("Record currency: shares of a payment add up to its last cent, and a few won still cost one", () => {
	const third = { amount: -10, currency: "KRW" as const, native_amount: -30000 }
	expect(baseShare(-10000, third, third)).toBe(-3.33)
	expect(baseShare(-10000, third, { ...third, amount: -3.34, native_amount: -10000 })).toBe(-3.34)
	expect(baseShare(-9999, third, { ...third, amount: -3.32, native_amount: -10000 })).toBe(-3.32)
	expect(baseShare(-40000, third, third)).toBe(-13.33)
	expect(baseShare(-5, third, third)).toBe(-0.01)
	expect(baseShare(0, third, third)).toBe(0)
	expect(baseShare(30030, third, third)).toBe(10.01)
})

test("Record currency: totals and differences stay in won only between amounts in won", () => {
	const won = (amount: number, native_amount: number) => ({
		amount,
		currency: "KRW" as const,
		native_amount,
	})
	expect(sumMoney([won(-1.1, -1000), won(0.2, 300)], "KRW")).toEqual(won(-0.9, -700))
	expect(sumMoney([won(-1.1, -1000), { amount: 0.2 }])).toEqual({ amount: -0.9 })
	expect(subtractMoney(won(5, 5000), won(2, 1500))).toEqual(won(3, 3500))
	expect(subtractMoney(won(5, 5000), { amount: 2 })).toEqual({ amount: 3 })
	expect(comparedMoney(won(5, 5000), { amount: 2 })).toEqual(["$5.00", "$2.00"])
	expect(positiveMoney(won(-5, -5000))).toEqual(won(5, 5000))
	expect(positiveMoney(won(5, 5000))).toEqual(won(5, 5000))
	expect(positiveMoney(won(0, -5000)).native_amount).toBe(5000)
})
