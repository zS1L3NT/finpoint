import { beforeEach, expect, test } from "bun:test"
import { db, type StatementRow } from "@/data/db"
import { createManualAccount, getAccount } from "@/logic/accounts"
import { listCurrencyLots, moneyQuotes } from "@/logic/currency-lots"
import { fixDuplicates } from "@/logic/duplicates"
import {
	keepValues,
	outdatedValues,
	ratePlan,
	rateSources,
	refundablePayments,
	setRate,
	updateValues,
} from "@/logic/foreign-values"
import { replacePendingStatement } from "@/logic/replacements"
import { createStatement, deleteStatement, getStatement, updateStatement } from "@/logic/statements"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

// Today is 15 October 2026.
workspace("empty")

let wallet: string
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
	wallet = (await createManualAccount({ name: "Wallet", balance: 0 })).id
})

/** Adds won as stored, whatever its value should be. */
const won = async (
	id: string,
	at: string,
	native_amount: number,
	amount: number,
	fields: Partial<StatementRow> = {},
) => {
	await db.statements.add({
		id,
		account_id: wallet,
		datetime: `2026-10-${at}`,
		description: id,
		amount,
		currency: "KRW",
		native_amount,
		index: 0,
		is_pending: 0,
		...fields,
	})
	return id
}

const exchanges = async () => {
	await won("first", "01 09:00", 100000, 100)
	await won("second", "05 09:00", 100000, 80)
}

const quote = async (datetime: string, native_amount: number, rate_from?: string) =>
	(await moneyQuotes())({
		account_id: wallet,
		datetime,
		currency: "KRW",
		native_amount,
		rate_from,
	})

const left = async () =>
	(await listCurrencyLots(wallet, "KRW")).map(lot => [lot.id, lot.remaining, lot.amount])

const changes = async () =>
	(await outdatedValues(wallet)).statements.map(({ id, amount, value }) => [id, amount, value])

const amountOf = async (id: string) => (await db.statements.get(id))?.amount

const record = async (title: string, amount: number, statements: Record<string, number>) =>
	createRecord({
		title,
		amount,
		datetime: "2026-10-10T12:00",
		categoryId: "food",
		allocations: Object.entries(statements).map(([statementId, amount]) => ({
			statementId,
			amount,
		})),
	})

const MOVED_ON = "These values changed while you were reviewing them."
const refusal = async (run: Promise<unknown>) =>
	run.then(
		() => "saved",
		(cause: Error) => cause.message,
	)

const allocations = async (id: string) =>
	(await db.allocations.where("statement_id").equals(id).toArray())
		.map(({ amount }) => amount)
		.sort((a, b) => a - b)

test("Foreign payment: costs the oldest money first and splits where one exchange runs out", async () => {
	await exchanges()
	await won("lunch", "06 12:00", -60000, -60)

	expect(await quote("2026-10-07T12:00", -40000)).toMatchObject({ amount: -40, uncovered: 0 })
	expect(await quote("2026-10-07T12:00", -60000)).toEqual({
		amount: -56,
		parts: [
			{
				lot: "first",
				currency: "KRW",
				amount: 40,
				native_amount: 40000,
				bought: { currency: "KRW", amount: 100, native_amount: 100000 },
			},
			{
				lot: "second",
				currency: "KRW",
				amount: 16,
				native_amount: 20000,
				bought: { currency: "KRW", amount: 80, native_amount: 100000 },
			},
		],
		uncovered: 0,
	})
	expect(await quote("2026-10-06T11:00", -60000)).toMatchObject({ amount: -60 })
	expect(await left()).toEqual([
		["first", 40000, 100],
		["second", 100000, 80],
	])
})

test("Foreign payment: the opening balance is the oldest money, and money owed from before comes out of the first exchange", async () => {
	await db.accounts.update(wallet, {
		opening_currencies: [{ currency: "KRW", amount: 12, native_amount: 10000 }],
	})
	await exchanges()
	expect(await quote("2026-10-07T12:00", -15000)).toMatchObject({ amount: -17 })
	expect((await left())[0]).toEqual(["opening", 10000, 12])

	await db.accounts.update(wallet, {
		opening_currencies: [{ currency: "KRW", amount: -12, native_amount: -10000 }],
	})
	expect((await left())[0]).toEqual(["first", 90000, 100])
})

test("Foreign payment: the last one out of an exchange takes its last cents, and a tiny one still costs a cent", async () => {
	await won("first", "01 09:00", 30000, 10)
	for (const day of ["02", "03"]) await won(day, `${day} 09:00`, -10000, -3.33)
	expect(await changes()).toEqual([])
	expect(await quote("2026-10-04T12:00", -10000)).toMatchObject({ amount: -3.34 })
	expect(await quote("2026-10-04T12:00", -5)).toMatchObject({ amount: -0.01 })
})

test("Foreign payment: without enough money the rest uses the last rate, without any only the user knows", async () => {
	expect(await quote("2026-10-07T12:00", -5000)).toBeUndefined()
	expect(await quote("2026-10-07T12:00", 5000)).toBeUndefined()
	expect((await moneyQuotes())({ account_id: wallet, datetime: "2026-10-07T12:00" })).toBe(
		undefined,
	)

	await exchanges()
	expect(await quote("2026-10-07T12:00", -250000)).toMatchObject({
		amount: -220,
		uncovered: 50000,
	})
	await won("hotel", "08 12:00", -250000, -199)
	expect(await changes()).toEqual([])
})

test("Foreign payment: one entered after another in the same minute stays after it", async () => {
	await won("first", "01 09:00", 10000, 10)
	await won("second", "01 10:00", 100000, 80)
	const pay = async (native_amount: number) => {
		const datetime = "2026-10-02T00:00"
		const cost = await quote(datetime, native_amount)
		return createStatement({
			account_id: wallet,
			datetime,
			description: "Lunch",
			amount: cost?.amount ?? 0,
			currency: "KRW",
			native_amount,
		})
	}
	const paid = [await pay(-8000), await pay(-9000), await pay(-20000)]
	expect(paid.map(({ amount, index }) => [amount, index])).toEqual([
		[-8, 0],
		[-7.6, 1],
		[-16, 2],
	])
	expect(await changes()).toEqual([])
})

test("Foreign payment: editing it does not count it twice", async () => {
	await exchanges()
	await won("lunch", "06 12:00", -60000, -60)
	const quotes = await moneyQuotes()
	const edited = { account_id: wallet, datetime: "2026-10-06T12:00", currency: "KRW" as const }
	expect(quotes({ id: "lunch", ...edited, native_amount: -100000 })?.amount).toBe(-100)
})

test("Foreign money: what is left at each rate always adds up to the balance, Pending Statements included", async () => {
	await exchanges()
	await won("placeholder", "06 12:00", -60000, -56, { is_pending: 1 })
	await won("copy", "06 12:00", -60000, -60)
	await won("shoes", "07 12:00", -30000, -24)
	await won("refund", "08 12:00", 7000, 5.6, { rate_from: "shoes" })
	expect(await changes()).toEqual([])
	const lots = await listCurrencyLots(wallet, "KRW")
	expect(lots.reduce((sum, lot) => sum + lot.remaining, 0)).toBe(57000)
	expect((await getAccount(wallet)).currencies).toMatchObject([{ native_amount: 57000 }])
})

test("Saved values: an older payment added later offers the changes it causes and saves them only when approved", async () => {
	await exchanges()
	await won("dinner", "07 12:00", -50000, -50)
	await record("Dinner", -50, { dinner: -50 })
	expect(await changes()).toEqual([])

	await won("lunch", "06 12:00", -80000, -80)
	const plan = await outdatedValues(wallet)
	expect(plan).toEqual({
		statements: [
			{
				id: "dinner",
				datetime: "2026-10-07 12:00",
				description: "dinner",
				amount: -50,
				currency: "KRW",
				native_amount: -50000,
				value: -44,
			},
		],
		records: [{ id: expect.any(String), title: "Dinner", amount: -50, value: -44 }],
	})
	expect(await amountOf("dinner")).toBe(-50)

	await updateValues(wallet, plan)
	expect(await amountOf("dinner")).toBe(-44)
	expect(await allocations("dinner")).toEqual([-44])
	expect(await db.records.toArray()).toMatchObject([{ amount: -44, revision: 2 }])
	expect(await changes()).toEqual([])
	expect((await getAccount(wallet)).balance).toBe(56)
})

test("Saved values: a split Statement keeps its shares, and a Record for only part of the price keeps its amount", async () => {
	await exchanges()
	await won("dinner", "07 12:00", -60000, -60)
	await record("My share", -20, { dinner: -40 })
	await record("Drinks", -20, { dinner: -20 })
	await won("lunch", "06 12:00", -100000, -100)

	await updateValues(wallet, await outdatedValues(wallet))
	expect(await amountOf("dinner")).toBe(-48)
	expect(await allocations("dinner")).toEqual([-32, -16])
	const records = await db.records.toArray()
	expect(new Map(records.map(r => [r.title, r.amount]))).toEqual(
		new Map([
			["My share", -20],
			["Drinks", -16],
		]),
	)
	expect(records.find(r => r.title === "My share")?.revision).toBe(1)
})

test("Saved values: a part left unallocated stays unallocated in proportion", async () => {
	await exchanges()
	await won("dinner", "07 12:00", -60000, -60)
	await record("Part", -30, { dinner: -30 })
	await won("lunch", "06 12:00", -100000, -100)
	await updateValues(wallet, await outdatedValues(wallet))
	expect(await allocations("dinner")).toEqual([-24])
})

test("Saved values: anything changed since they were shown saves none of them", async () => {
	await exchanges()
	await won("dinner", "07 12:00", -50000, -50)
	await won("lunch", "06 12:00", -80000, -80)
	const plan = await outdatedValues(wallet)
	await won("breakfast", "06 08:00", -10000, -10)

	expect(await refusal(updateValues(wallet, plan))).toBe(MOVED_ON)
	expect(await amountOf("dinner")).toBe(-50)
})

test("Saved values: ones the user keeps or typed are never offered again", async () => {
	await exchanges()
	await won("dinner", "07 12:00", -50000, -50)
	await won("snack", "08 12:00", -1000, -5, { rate_from: "entered" })
	await won("lunch", "06 12:00", -80000, -80)
	expect(await changes()).toEqual([["dinner", -50, -44]])
	await keepValues(await outdatedValues(wallet))
	expect(await changes()).toEqual([])
	expect(await amountOf("dinner")).toBe(-50)
})

test("Change exchange: a payment can come from a later exchange, and the payments after it are offered their change", async () => {
	await exchanges()
	await won("card", "06 12:00", -50000, -50)
	await won("cash", "07 12:00", -60000, -58)
	expect(await changes()).toEqual([])
	expect((await getStatement("cash")).rate?.parts.map(part => part.amount)).toEqual([50, 8])

	const sources = await rateSources("card")
	expect(sources.map(source => "lot" in source && source.lot.id)).toEqual(["first", "second"])
	const plan = await ratePlan("card", "second")
	expect(plan.statements.map(({ amount, value }) => [amount, value])).toEqual([[-50, -40]])
	await setRate("card", "second", plan)
	expect(await amountOf("card")).toBe(-40)
	expect(await changes()).toEqual([["cash", -58, -60]])

	await setRate("card", undefined, await ratePlan("card"))
	expect(await amountOf("card")).toBe(-50)
	expect((await db.statements.get("card"))?.rate_from).toBeUndefined()
})

test("Change exchange: refuses an exchange that is not there and values that have moved on", async () => {
	await exchanges()
	await won("card", "06 12:00", -50000, -50)
	const plan = await ratePlan("card", "second")
	expect(await refusal(setRate("card", "missing", plan))).toBe("Select another Statement.")
	await db.statements.update("second", { amount: 90 })
	expect(await refusal(setRate("card", "second", plan))).toBe(MOVED_ON)
	expect(await amountOf("card")).toBe(-50)
	expect(await rateSources("missing")).toEqual([])
})

test("Change exchange: is offered only when there is another one to use", async () => {
	await won("first", "01 09:00", 100000, 100)
	await won("card", "02 12:00", -50000, -50)
	expect((await getStatement("card")).rate?.can_choose).toBe(false)
	await won("second", "02 09:00", 100000, 80)
	expect((await getStatement("card")).rate?.can_choose).toBe(true)
	await won("later", "03 09:00", 100000, 70)
	expect(await rateSources("card")).toHaveLength(2)
	expect((await getStatement("first")).rate?.can_choose).toBe(false)
})

test("Refund: comes back at the rate its payment cost, and goes back to the exchange it was spent from", async () => {
	await exchanges()
	await won("shoes", "02 12:00", -100000, -100)
	await won("bag", "06 12:00", -50000, -40)
	const refunds = await refundablePayments(
		wallet,
		{ amount: 0, currency: "KRW", native_amount: 60000 },
		"2026-10-07T12:00",
	)
	expect(refunds.map(({ id }) => id)).toEqual(["shoes"])
	expect(await quote("2026-10-07T12:00", 60000, "shoes")).toMatchObject({ amount: 60 })

	await won("refund", "07 12:00", 60000, 48)
	await setRate("refund", "shoes", await ratePlan("refund", "shoes"))
	expect(await amountOf("refund")).toBe(60)
	expect((await getStatement("refund")).rate?.refund_of).toBe("shoes")
	expect(await quote("2026-10-08T12:00", -70000)).toMatchObject({ amount: -68 })
	expect(await left()).toEqual([
		["first", 60000, 100],
		["second", 50000, 80],
	])
})

test("Refund: only a payment made before it, for at least as much, can be refunded", async () => {
	await exchanges()
	await won("shoes", "06 12:00", -50000, -50)
	const refundable = async (native_amount: number, datetime: string) =>
		(await refundablePayments(wallet, { amount: 0, currency: "KRW", native_amount }, datetime))
			.length
	expect(await refundable(50000, "2026-10-06T12:00")).toBe(1)
	expect(await refundable(50001, "2026-10-06T12:00")).toBe(0)
	expect(await refundable(50000, "2026-10-06T00:00")).toBe(1)
	expect(await refundable(50000, "2026-10-05T23:59")).toBe(0)
	expect(await refundable(-5, "2026-10-06T12:00")).toBe(0)
	expect(await refundablePayments(wallet, { amount: 5 }, "2026-10-06T12:00")).toEqual([])
})

test("Refund: follows its payment when that is replaced by the import, and stands alone when it is deleted", async () => {
	await exchanges()
	await won("placeholder", "06 12:00", -50000, -40, { is_pending: 1, rate_from: "second" })
	await won("refund", "07 12:00", 50000, 40, { rate_from: "placeholder" })
	await won("import", "06 13:00", -50000, -50)
	await replacePendingStatement("import", "placeholder")
	expect(await db.statements.get("refund")).toMatchObject({ rate_from: "import" })
	expect(await db.statements.get("import")).toMatchObject({ rate_from: "second" })
	expect(await changes()).toEqual([["import", -50, -40]])

	await deleteStatement("import")
	expect(await db.statements.get("refund")).toMatchObject({ amount: 40 })
	expect((await db.statements.get("refund"))?.rate_from).toBeUndefined()
	expect(await changes()).toEqual([])
})

test("Exchange: fixing a duplicate of it moves its payments onto the one kept", async () => {
	await exchanges()
	await db.accounts.update(wallet, { origin: "imported" })
	await won("copy", "05 09:00", 100000, 80, { description: "second" })
	await won("card", "06 12:00", -50000, -40, { rate_from: "copy" })
	await fixDuplicates({ keep_id: "second", delete_ids: ["copy"] })
	expect(await db.statements.get("card")).toMatchObject({ rate_from: "second" })
	expect(await changes()).toEqual([])
})

test("Statement: a value the user typed is saved as theirs, and base currency money has no rate", async () => {
	await exchanges()
	const input = {
		account_id: wallet,
		datetime: "2026-10-06T12:00",
		description: "Lunch",
		amount: -45,
		currency: "KRW" as const,
		native_amount: -50000,
		rate_from: "entered",
	}
	const { id } = await createStatement(input)
	expect(await db.statements.get(id)).toMatchObject({ amount: -45, rate_from: "entered" })
	expect(await changes()).toEqual([])
	await updateStatement(id, {
		...input,
		currency: undefined,
		native_amount: undefined,
	})
	expect((await db.statements.get(id))?.rate_from).toBeUndefined()
	expect((await getStatement(id)).rate).toBeUndefined()
})

test("Foreign payment: money in another currency or another Account is never used", async () => {
	const other = (await createManualAccount({ name: "Other", balance: 0 })).id
	await db.accounts.update(wallet, {
		opening_currencies: [
			{ currency: "JPY", amount: 50, native_amount: 5000 },
			{ currency: "KRW", amount: 12, native_amount: 10000 },
		],
	})
	await db.accounts.update(other, {
		opening_currencies: [{ currency: "KRW", amount: 90, native_amount: 10000 }],
	})
	await won("yen", "01 08:00", 5000, 40, { currency: "JPY" })
	await won("elsewhere", "01 08:00", 100000, 500, { account_id: other })
	await exchanges()

	expect(await quote("2026-10-07T12:00", -15000)).toMatchObject({ amount: -17 })
	expect((await left()).map(([id]) => id)).toEqual(["opening", "first", "second"])
	expect((await listCurrencyLots(wallet, "JPY")).map(({ id }) => id)).toEqual(["opening", "yen"])
})

test("Refund: of a payment across two exchanges goes back to both in proportion, to the cent", async () => {
	await exchanges()
	await won("hotel", "06 12:00", -150000, -140)
	await won("refund", "07 12:00", 50000, 46.67, { rate_from: "hotel" })
	expect(await changes()).toEqual([])
	expect(await left()).toEqual([
		["first", 33333, 100],
		["second", 66667, 80],
	])
	expect(await quote("2026-10-08T12:00", -100000)).toMatchObject({ amount: -86.67 })
	expect(await quote("2026-10-08T12:00", 100000, "hotel")).toMatchObject({ amount: 93.33 })
	expect(await quote("2026-10-08T12:00", 100001, "hotel")).toMatchObject({ amount: 93.33 })
})

const travelCard = async () => {
	await db.accounts.update(wallet, { origin: "imported" })
	await exchanges()
	for (const [at, amount] of [
		["01 09:00", -100],
		["05 09:00", -80],
	] as const)
		await won(`paid ${at}`, at, 0, amount, { currency: undefined, native_amount: undefined })
}

test("Paid back: money a friend sends to an Imported Account goes back to the exchange last spent from", async () => {
	await travelCard()
	await won("lunch", "02 12:00", -90000, -90)
	await won("dinner", "06 12:00", -30000, -26)
	await won("friend", "07 12:00", 15000, 13)
	expect(await changes()).toEqual([])
	expect(await left()).toEqual([
		["first", 5000, 100],
		["second", 90000, 80],
	])
	await won("another", "08 12:00", 20000, 18)
	expect(await changes()).toEqual([])
	expect(await left()).toEqual([
		["first", 15000, 100],
		["second", 100000, 80],
	])
	expect(await quote("2026-10-09T12:00", 9000)).toMatchObject({ amount: 9 })
})

test("Exchange rate: a payment and money paid back show the rate of their exchange, not one worked back from rounded cents", async () => {
	await db.accounts.update(wallet, { origin: "imported" })
	await won("paid", "01 09:00", 0, -300, { currency: undefined, native_amount: undefined })
	await won("bought", "01 09:00", 310000, 300)
	await won("burger", "02 12:00", -9100, -8.81)
	await won("snack", "02 13:00", -500, -0.48)
	await won("friend", "03 12:00", 3000, 2.9)
	expect(await changes()).toEqual([])
	const bought = { currency: "KRW", amount: 300, native_amount: 310000 }
	for (const id of ["burger", "friend"])
		expect((await getStatement(id)).rate?.parts).toMatchObject([{ lot: "bought", bought }])
	expect((await getStatement("friend")).rate?.parts).toMatchObject([
		{ amount: 2.9, native_amount: 3000 },
	])
	await db.statements.update("burger", { amount: -9, rate_from: "entered" })
	expect((await getStatement("burger")).rate?.parts).toEqual([])
})

test("Paid back: more than was ever spent, or before any exchange, is new money at the value it was saved with", async () => {
	await travelCard()
	await won("early", "01 08:00", 5000, 4)
	await won("lunch", "02 12:00", -10000, -9)
	await won("gift", "03 12:00", 50000, 45)
	expect(await changes()).toEqual([])
	expect(await left()).toEqual([
		["early", 0, 4],
		["first", 95000, 100],
		["gift", 50000, 45],
		["second", 100000, 80],
	])
})

test("Paid back: with no exchange at all, money in keeps the value it was saved with", async () => {
	await db.accounts.update(wallet, { origin: "imported" })
	await won("friend", "01 08:00", 5000, 4)
	await won("snack", "01 07:00", -1000, -0.8)
	expect(await changes()).toEqual([])
	expect(await left()).toEqual([["friend", 4000, 4]])
})

test("Paid back: covers what was spent beyond every exchange before anything is left again", async () => {
	await travelCard()
	await won("hotel", "06 12:00", -210000, -188)
	await won("friend", "07 12:00", 10000, 8)
	expect(await changes()).toEqual([])
	expect((await left()).map(([, remaining]) => remaining)).toEqual([0, 0])
})

test("Paid back: on a Manual Account money in is an exchange until it is marked as a refund", async () => {
	await exchanges()
	await won("lunch", "06 12:00", -30000, -30)
	await won("bought", "07 12:00", 10000, 9)
	expect((await left()).map(([id]) => id)).toEqual(["first", "second", "bought"])
})

test("Refund: of a payment the user priced, or one without enough money, uses the value it was saved with", async () => {
	await exchanges()
	await won("shoes", "02 12:00", -20000, -30, { rate_from: "entered" })
	expect(await quote("2026-10-07T12:00", 10000, "shoes")).toMatchObject({
		amount: 15,
		parts: [],
	})
	await won("hotel", "06 12:00", -400000, -500)
	expect(await quote("2026-10-07T12:00", 40000, "hotel")).toMatchObject({ amount: 50 })
})

test("Statement: deleting one leaves the rates others chose alone", async () => {
	await exchanges()
	await won("card", "06 12:00", -10000, -8, { rate_from: "second" })
	await won("snack", "06 13:00", -1000, -1)
	await deleteStatement("snack")
	expect(await db.statements.get("card")).toMatchObject({ rate_from: "second" })
})
