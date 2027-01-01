import { beforeEach, expect, test } from "bun:test"
import { db, type RecordRow, type StatementRow } from "@/data/db"
import type { Money } from "@/lib/currencies"
import {
	expectedPaymentsByPerson,
	fitSettlement,
	listExpectedPayments,
	settleExpectedPayments,
	settlementNet,
	statementsAgainst,
} from "@/logic/expected-payments"
import { ConflictError, getRecord } from "@/logic/records"
import { listStatements } from "@/logic/statements"
import type { ExpectedPayment } from "@/types"
import { workspace } from "../support/database"
import { validationErrors } from "../support/validation-errors"

workspace("empty")

beforeEach(async () => {
	await db.accounts.add({
		id: "bank",
		name: "Bank",
		opening_balance: 0,
		closed_at: null,
		origin: "imported",
		bank: "DBS",
	})
})

const statement = (id: string, amount: number, native_amount?: number) =>
	db.statements.add({
		id,
		account_id: "bank",
		datetime: "2026-10-05 12:00",
		description: id,
		amount,
		...(native_amount && { currency: "KRW" as const, native_amount }),
		index: 0,
		is_pending: 0,
	} satisfies StatementRow)

const record = (id: string, expected_payments: ExpectedPayment[], more: Partial<RecordRow> = {}) =>
	db.records.add({
		id,
		title: id,
		people: [],
		location_id: null,
		to_location_id: null,
		description: null,
		datetime: "2026-10-01 12:00",
		amount: -10,
		category_id: "food",
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
		expected_payments,
		...more,
	})

const owed = (id: string, person: string, amount: number, native_amount?: number) => ({
	id,
	person,
	amount,
	...(native_amount && { native_amount }),
})

/** What the sheet submits: the named payments as listed now, each with its share or in full. */
async function settle(
	statementId: string,
	shares: Record<string, Money | null>,
	people?: Awaited<ReturnType<typeof listExpectedPayments>>,
) {
	const listed = (people ?? (await listExpectedPayments())).flatMap(({ payments }) => payments)
	return settleExpectedPayments(
		statementId,
		Object.entries(shares).map(([paymentId, share]) => {
			const payment = listed.find(({ payment_id }) => payment_id === paymentId)
			if (!payment) throw new Error(`No Expected Payment ${paymentId}.`)
			const { payment_id, record_id, revision, amount, currency, native_amount } = payment
			return {
				payment_id,
				record_id,
				revision,
				...(share ?? { amount, currency, native_amount }),
			}
		}),
	)
}

const left = async (id: string) => (await db.records.get(id))?.expected_payments
const allocations = async () =>
	(await db.allocations.toArray())
		.map(({ statement_id, record_id, amount }) => [statement_id, record_id, amount])
		.sort()
const everything = async () => [
	await db.records.toArray(),
	await db.allocations.toArray(),
	await db.statements.toArray(),
]

async function refused(run: () => Promise<unknown>) {
	const before = await everything()
	const errors = await validationErrors(run, { required: true })
	expect(await everything()).toEqual(before)
	return errors
}

test("Expected Payments: group by person with both directions, net and soonest due first", async () => {
	await record("dinner", [
		{ ...owed("a", "Alex", 30), due_date: "2026-11-01" },
		owed("s", "Sam", 5),
	])
	await record("taxi", [{ ...owed("b", "Alex", -12.5), due_date: "2026-10-20" }], {
		datetime: "2026-08-01 09:00",
	})
	await record("gift", [owed("c", "Alex", 0.1)], { datetime: "2025-01-01 09:00" })
	await record("settled", [])

	const people = await listExpectedPayments()
	expect(people.map(({ payments, ...totals }) => totals)).toEqual([
		{ person: "Alex", owed_to_me: 30.1, i_owe: 12.5, net: 17.6 },
		{ person: "Sam", owed_to_me: 5, i_owe: 0, net: 5 },
	])
	expect(people[0]?.payments.map(({ id }) => id)).toEqual(["taxi:b", "dinner:a", "gift:c"])
})

test("Expected Payments: a Budget counts only the Records it is given", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await record("taxi", [owed("b", "Alex", 8)])
	const attached = await db.records.where("id").equals("taxi").toArray()
	expect(expectedPaymentsByPerson(attached)).toMatchObject([{ person: "Alex", net: 8 }])
})

test("Settlement: in full, the payment becomes an Allocation and the revision moves on", async () => {
	await record("dinner", [owed("a", "Alex", 30), owed("s", "Sam", 5)])
	await statement("transfer", 30)
	await settle("transfer", { a: null })

	expect(await allocations()).toEqual([["transfer", "dinner", 30]])
	expect(await left("dinner")).toEqual([owed("s", "Sam", 5)])
	expect((await db.records.get("dinner"))?.revision).toBe(2)
})

test("Settlement: a Record that tallied still does, and is Expected only until it is all settled", async () => {
	await record("dinner", [owed("a", "Alex", 12), owed("b", "Sam", 8)], { amount: -10 })
	await statement("meal", -30)
	await statement("transfer", 20)
	await db.allocations.add({ statement_id: "meal", record_id: "dinner", amount: -30 })
	const badges = async () =>
		(await getRecord("dinner")).incomplete_reasons.map(({ label }) => label)
	expect(await badges()).toEqual(["Expected"])
	await settle("transfer", { a: { amount: 7 } })
	expect(await badges()).toEqual(["Expected"])
	await settle("transfer", { a: null, b: null })
	expect(await badges()).toEqual([])
})

test("Settlement: in part, the rest stays outstanding and adds to the same Allocation later", async () => {
	await record("dinner", [{ ...owed("a", "Alex", 30), due_date: "2026-11-01", notes: "Cash" }])
	await statement("transfer", 40)
	await settle("transfer", { a: { amount: 10.1 } })
	expect(await left("dinner")).toEqual([
		{ ...owed("a", "Alex", 19.9), due_date: "2026-11-01", notes: "Cash" },
	])

	await settle("transfer", { a: null })
	expect(await allocations()).toEqual([["transfer", "dinner", 30]])
	expect(await left("dinner")).toBeUndefined()
	expect((await db.records.get("dinner"))?.revision).toBe(3)
})

test("Settlement: several Records net against one Statement, each keeping its own direction", async () => {
	await record("dinner", [owed("a", "Alex", 30), owed("b", "Alex", 10)])
	await record("taxi", [owed("c", "Alex", -12)])
	await statement("transfer", 28)
	await settle("transfer", { a: null, b: null, c: null })

	expect(await allocations()).toEqual([
		["transfer", "dinner", 40],
		["transfer", "taxi", -12],
	])
	expect(await listExpectedPayments()).toEqual([])
	expect((await listStatements())[0]?.is_unallocated).toBe(false)
	expect((await db.records.get("dinner"))?.revision).toBe(2)
})

test("Settlement: money out settles what I owe", async () => {
	await record("dinner", [owed("a", "Alex", 5)])
	await record("taxi", [owed("b", "Alex", -12)])
	await statement("paid", -7)
	await settle("paid", { a: null, b: null })
	expect(await allocations()).toEqual([
		["paid", "dinner", 5],
		["paid", "taxi", -12],
	])
})

test("Settlement: a zero share leaves its payment and Record alone", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await record("taxi", [owed("b", "Alex", 8)])
	await statement("transfer", 30)
	await settle("transfer", { a: null, b: { amount: 0 } })
	expect(await db.records.get("taxi")).toMatchObject({
		revision: 1,
		expected_payments: [owed("b", "Alex", 8)],
	})
	expect(await refused(() => settle("transfer", { b: { amount: 0 } }))).toHaveProperty("items")
})

test("Settlement: never takes more than is outstanding or runs against the payment", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await statement("transfer", 100)
	expect(await refused(() => settle("transfer", { a: { amount: 30.01 } }))).toEqual({
		"items.0.amount": ["Only $30.00 is outstanding."],
	})
	expect(await refused(() => settle("transfer", { a: { amount: -1 } }))).toHaveProperty([
		"items.0.amount",
	])
	expect(await refused(() => settle("transfer", { a: { amount: Number.NaN } }))).toHaveProperty([
		"items.0.amount",
	])
})

test("Settlement: never takes more than the Statement has left, and changes nothing when refused", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await record("taxi", [owed("b", "Alex", 8)])
	await statement("transfer", 35)
	expect(await refused(() => settle("transfer", { a: null, b: null }))).toEqual({
		statement: ["This Statement has only $35.00 left."],
	})
	await settle("transfer", { a: null })
	expect(await refused(() => settle("transfer", { b: null }))).toEqual({
		statement: ["This Statement has only $5.00 left."],
	})
	await settle("transfer", { b: { amount: 5 } })
	expect(await refused(() => settle("transfer", { b: null }))).toEqual({
		statement: ["This Statement has nothing left to allocate."],
	})
})

test("Settlement: refuses a Statement that runs the other way, is gone, or a net of nothing", async () => {
	await record("dinner", [owed("a", "Alex", 10)])
	await record("taxi", [owed("b", "Alex", -10)])
	await statement("paid", -10)
	expect(await refused(() => settle("paid", { a: null }))).toEqual({
		statement: ["This Statement runs the other way."],
	})
	expect(await refused(() => settle("paid", { a: null, b: null }))).toHaveProperty("items")
	expect(await refused(() => settle("gone", { a: null }))).toHaveProperty("statement")
})

test("Settlement: refuses amounts that cancel out within one Record", async () => {
	await record("dinner", [owed("a", "Alex", 10), owed("b", "Alex", -10)])
	await record("taxi", [owed("c", "Alex", 4)])
	await statement("transfer", 4)
	expect(await refused(() => settle("transfer", { c: null, a: null, b: null }))).toEqual({
		items: ["The amounts for dinner cancel out on this Statement."],
	})
})

test("Settlement: one stale Record stops the whole settlement", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await record("taxi", [owed("b", "Alex", 8)])
	await statement("transfer", 38)
	const opened = await listExpectedPayments()
	await db.records.update("taxi", { title: "Cab", revision: 2 })
	const before = await everything()
	const [run] = await Promise.allSettled([settle("transfer", { a: null, b: null }, opened)])
	expect(run.status === "rejected" && run.reason).toBeInstanceOf(ConflictError)
	expect(await everything()).toEqual(before)
})

test("Settlement: a payment settled twice at once is settled once", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await statement("transfer", 60)
	const opened = await listExpectedPayments()
	const runs = await Promise.allSettled([
		settle("transfer", { a: null }, opened),
		settle("transfer", { a: null }, opened),
	])
	expect(runs.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"])
	expect(await allocations()).toEqual([["transfer", "dinner", 30]])
})

test("Settlement in won: a won Statement gives the base value at its own rate, to the last cent", async () => {
	const won = { currency: "KRW" as const, native_amount: -30000, amount: -30 }
	await record("dinner", [owed("a", "Alex", 10, 10000), owed("b", "Alex", 10, 10000)], won)
	await record("taxi", [owed("c", "Alex", 10, 10000)], won)
	await statement("transfer", 29, 30000)
	await settle("transfer", { a: null, b: null, c: null })

	const saved = await db.allocations.toArray()
	expect(saved).toContainEqual({
		statement_id: "transfer",
		record_id: "dinner",
		amount: 19.33,
		currency: "KRW",
		native_amount: 20000,
	})
	expect((await listStatements())[0]).toMatchObject({
		allocable_amount: 0,
		allocable_native_amount: 0,
	})
})

test("Settlement in won: a Statement in the base currency takes the value the user enters", async () => {
	await record("dinner", [owed("a", "Alex", 10, 10000)], {
		currency: "KRW",
		native_amount: -10000,
	})
	await statement("transfer", 20)
	const won = (native_amount: number, amount: number) => ({
		amount,
		currency: "KRW" as const,
		native_amount,
	})
	expect(await refused(() => settle("transfer", { a: won(5000, 0) }))).toHaveProperty([
		"items.0.amount",
	])
	expect(await refused(() => settle("transfer", { a: won(10001, 10) }))).toEqual({
		"items.0.native_amount": ["Only ₩10,000 is outstanding."],
	})
	await settle("transfer", { a: won(4000, 3.9) })
	expect(await left("dinner")).toEqual([owed("a", "Alex", 6, 6000)])
	expect(await allocations()).toEqual([["transfer", "dinner", 3.9]])
})

test("Settlement form: a small Statement covers the soonest due first, after what runs against it", async () => {
	await record("dinner", [owed("a", "Alex", 30), owed("b", "Alex", 10), owed("c", "Alex", 8)])
	await record("taxi", [owed("d", "Alex", -5)])
	await statement("transfer", 30)
	const payments = (await listExpectedPayments()).flatMap(person => person.payments)
	const [chosen] = await listStatements()
	if (!chosen) throw new Error("No Statement.")
	const shares = fitSettlement(payments, chosen)
	expect(
		Object.fromEntries(payments.map((p, index) => [p.payment_id, shares[index]?.amount])),
	).toEqual({ a: 30, b: 5, c: 0, d: -5 })
	expect(settlementNet(shares, chosen)).toEqual({ amount: 30 })
})

test("Settlement form: in won, a small Statement is taken whole in both currencies", async () => {
	await record("dinner", [owed("a", "Alex", 10, 10000), owed("b", "Alex", 10, 10000)], {
		currency: "KRW",
		native_amount: -20000,
	})
	await statement("transfer", 14.01, 15000)
	const payments = (await listExpectedPayments()).flatMap(person => person.payments)
	const [chosen] = await listStatements()
	if (!chosen) throw new Error("No Statement.")
	const shares = fitSettlement(payments, chosen)
	expect(shares.map(share => share.native_amount)).toEqual([10000, 5000])
	expect(settlementNet(shares, chosen)).toEqual({
		amount: 14.01,
		currency: "KRW",
		native_amount: 15000,
	})
})

test("Settlement: only Statements running the same way with something left are offered", async () => {
	await record("dinner", [owed("a", "Alex", 30)])
	await statement("in", 10)
	await statement("out", -10)
	await statement("used", 30)
	await settle("used", { a: null })
	expect((await statementsAgainst(5)).sort()).toEqual(["out", "used"])
	expect((await statementsAgainst(-5)).sort()).toEqual(["in", "used"])
})
