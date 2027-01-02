import { expect, test } from "bun:test"
import { db } from "@/data/db"
import {
	amountWith,
	checkedPayment,
	equalShares,
	paymentsIn,
	pricePayments,
	retypedPayments,
	splitPayments,
	unexplained,
} from "@/logic/expected-entry"
import { sumMoney } from "@/logic/record-currency"
import { listRecords } from "@/logic/records"
import { createManualRecord } from "@/logic/statements"
import { workspace } from "../support/database"
import { validationErrors } from "../support/validation-errors"

workspace("empty")

const KRW = "KRW" as const

test("Expected Payment split: odd cents go one each, and the shares add up to the whole", () => {
	expect(equalShares(100, 2)).toEqual([33.34, 33.33, 33.33])
	expect(equalShares(-0.05, 2)).toEqual([-0.02, -0.02, -0.01])
	expect(equalShares(10000, 2, KRW)).toEqual([3334, 3333, 3333])
})

test("Expected Payment split: paying for the table leaves your own share as the Record amount", () => {
	const dinner = { amount: -100 }
	const payments = splitPayments(-100, ["Aaron", "Chloe"])
	expect(payments).toMatchObject([
		{ person: "Aaron", amount: 33.33 },
		{ person: "Chloe", amount: 33.33 },
	])
	expect(new Set(payments.map(({ id }) => id)).size).toBe(2)
	const own = amountWith(dinner, payments, [dinner])
	expect(own).toEqual({ amount: -33.34 })
	expect(unexplained(own, [dinner], payments).amount).toBe(0)
})

test("Expected Payment split: money received is owed onwards", () => {
	expect(splitPayments(90, ["Aaron", "Chloe"]).map(({ amount }) => amount)).toEqual([-30, -30])
})

test("Expected Payment split: refuses no People, no amount and shares of nothing", async () => {
	expect(await validationErrors(async () => splitPayments(0, []))).toEqual({
		people: ["Add a person."],
		amount: ["Enter an amount."],
	})
	expect(await validationErrors(async () => splitPayments(-0.01, ["Aaron"]))).toEqual({
		amount: ["Too small to split."],
	})
})

test("Expected Payment split: in won, every base value tallies with a card charge in SGD", () => {
	const statements = [{ amount: -118.37, currency: KRW, native_amount: -120001 }]
	const expected_payments = splitPayments(-120001, ["Aaron", "Ben", "Chloe"], KRW)
	const [charge = { amount: 0 }] = statements
	const own = amountWith(charge, expected_payments, statements)
	expect(own).toMatchObject({ currency: KRW, native_amount: -30001 })

	const priced = pricePayments({ ...own, statements, expected_payments })
	expect(priced.map(({ native_amount }) => native_amount)).toEqual([30000, 30000, 30000])
	expect(sumMoney([...statements, ...priced]).amount).toBe(own.amount)
})

test("Expected Payment: fills the gap between a Record and its Allocations, either way", () => {
	expect(unexplained({ amount: -30 }, [{ amount: -120 }], [{ amount: 60 }]).amount).toBe(30)
	expect(unexplained({ amount: -30 }, [], []).amount).toBe(-30)
})

test("Expected Payment: keeps a saved base value, and has none while the Record has no rate", () => {
	const saved = { id: "a", person: "Aaron", amount: 29, native_amount: 30000 }
	const open = { id: "b", person: "Ben", amount: 0, native_amount: 30000 }
	const record = { amount: -60, currency: KRW, native_amount: -60000, statements: [] }
	expect(
		pricePayments({ ...record, expected_payments: [saved, open] }).map(({ amount }) => amount),
	).toEqual([29, 30])
	expect(pricePayments({ ...record, amount: 0, expected_payments: [open] })).toEqual([open])
})

test("Expected Payment: changing the Record currency keeps its base value, or the figure as typed", () => {
	const payment = { id: "a", person: "Aaron", amount: 30 }
	const charge = { amount: -120, currency: KRW, native_amount: -120000 }
	expect(paymentsIn(KRW, [payment], [charge])).toEqual([{ ...payment, native_amount: 30000 }])
	expect(paymentsIn(KRW, [payment], [{ amount: -120 }])).toEqual([payment])
	expect(paymentsIn(undefined, [{ ...payment, native_amount: 30000 }], [])).toEqual([payment])
	expect(retypedPayments(KRW, [payment])).toEqual([{ ...payment, amount: 0, native_amount: 30 }])
	expect(retypedPayments(undefined, [{ ...payment, native_amount: 45 }])).toEqual([
		{ ...payment, amount: 45 },
	])
})

test("Expected Payment: needs a person and an amount, and leaves out an empty date and notes", async () => {
	const blank = { id: "a", person: " ", amount: 0, due_date: "", notes: " " }
	expect(await validationErrors(async () => checkedPayment(blank))).toEqual({
		person: ["Enter a name."],
		amount: ["Enter an amount."],
	})
	expect(checkedPayment({ ...blank, person: " Aaron ", amount: -5 })).toEqual({
		id: "a",
		person: "Aaron",
		amount: -5,
	})
})

test("Expected Payment split: a Manual Account pays the whole, and the Record keeps your share", async () => {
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
		id: "cash",
		name: "Cash",
		opening_balance: 0,
		closed_at: null,
		origin: "manual",
		bank: "Manual",
	})
	const expected_payments = splitPayments(-120, ["Aaron", "Ben", "Chloe"])
	await createManualRecord("cash", {
		title: "Dinner",
		people: [],
		location: null,
		to_location: null,
		description: null,
		datetime: "2026-10-03T12:00",
		...amountWith({ amount: -120 }, expected_payments, []),
		category_id: "food",
		treatment: { kind: "category" },
		monthly_budget: { kind: "category" },
		expected_payments,
	})
	expect(await db.statements.toArray()).toMatchObject([{ amount: -120 }])
	expect(await listRecords()).toMatchObject([{ amount: -30, is_incomplete: false }])
})
