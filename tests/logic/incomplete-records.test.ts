import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import { listAccounts } from "@/logic/accounts"
import { getDashboardView } from "@/logic/dashboard"
import { incompleteBadges } from "@/logic/incomplete-records"
import { getRecord, listRecords, parseRecordFilters } from "@/logic/records"
import { createManualRecord, createStatement, listStatements } from "@/logic/statements"
import type { ExpectedPayment } from "@/types"
import { workspace } from "../support/database"
import { createRecord, type TestRecord, updateRecord } from "../support/record-writes"
import { validationErrors } from "../support/validation-errors"

workspace("empty")

const PENDING_ONE = {
	label: "Pending",
	reason: "Awaiting confirmation of a Pending Statement",
} as const

beforeEach(async () => {
	await db.accounts.add({
		id: "dbs",
		name: "DBS",
		opening_balance: 0,
		closed_at: null,
		bank: "DBS",
	})
	await db.categories.add({
		id: "dining",
		name: "Dining",
		icon: "utensils",
		color: "#F44336",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

async function confirmed(id: string, amount: number) {
	await db.statements.add({
		id,
		account_id: "dbs",
		datetime: "2026-10-01 12:00",
		description: id,
		amount,
		index: 0,
		is_pending: 0,
	})
	return id
}
const pending = async (amount: number) =>
	(
		await createStatement({
			account_id: "dbs",
			datetime: "2026-10-01T12:00",
			amount,
			description: "Handwritten",
		})
	).id
const record = (
	amount: number,
	allocations: { statementId: string; amount: number }[] = [],
	expectedPayments?: ExpectedPayment[],
) =>
	createRecord({
		title: "Lunch",
		amount,
		datetime: "2026-10-01T12:00",
		categoryId: "dining",
		allocations,
		expectedPayments,
	})
const badgesOf = async (id: string) => incompleteBadges(await getRecord(id))

test("Record status: Mismatch for none, partial or over allocation, Pending for a Pending Statement, and both stack (D-046)", async () => {
	const big = await confirmed("big", -100)
	const tally = await record(-60, [{ statementId: big, amount: -60 }])
	const none = await record(-500)
	const partial = await record(-60, [{ statementId: big, amount: -14.5 }])
	const over = await record(-10, [{ statementId: await confirmed("over", -25), amount: -25 }])
	const waiting = await record(-14.5, [{ statementId: await pending(-14.5), amount: -14.5 }])
	const both = await record(-60, [{ statementId: await pending(-14.5), amount: -14.5 }])

	expect(await badgesOf(tally)).toEqual([])
	expect(await badgesOf(none)).toEqual([
		{ label: "Mismatch", reason: "No Statements allocated yet" },
	])
	expect(await badgesOf(partial)).toEqual([
		{ label: "Mismatch", reason: "-$14.50 of -$60.00 allocated" },
	])
	expect(await badgesOf(over)).toEqual([
		{ label: "Mismatch", reason: "-$25.00 of -$10.00 allocated" },
	])
	expect(await badgesOf(waiting)).toEqual([PENDING_ONE])
	expect(await badgesOf(both)).toEqual([
		{ label: "Mismatch", reason: "-$14.50 of -$60.00 allocated" },
		PENDING_ONE,
	])
	expect((await listRecords({ is_allocated: true })).map(r => r.id)).toEqual([tally])
	expect((await listRecords({ is_allocated: false })).map(r => r.id).sort()).toEqual(
		[none, partial, over, waiting, both].sort(),
	)
	const listed = async (query: string) =>
		(await listRecords(parseRecordFilters(new URLSearchParams(query)))).map(r => r.id).sort()
	expect(await listed("status=mismatch")).toEqual([none, partial, over, both].sort())
	expect(await listed("status=pending")).toEqual([waiting, both].sort())
})

test("Record status: a $0.00 Record whose Allocations total $0.00 is complete, and one with no Allocations is not (D-047)", async () => {
	const refund = await confirmed("refund", 10)
	const charge = await confirmed("charge", -10)
	const netZero = await record(0, [
		{ statementId: refund, amount: 10 },
		{ statementId: charge, amount: -10 },
	])
	const empty = await record(0)

	expect((await getRecord(netZero)).is_incomplete).toBe(false)
	expect(await badgesOf(netZero)).toEqual([])
	expect((await getRecord(empty)).is_incomplete).toBe(true)
	expect(await badgesOf(empty)).toEqual([
		{ label: "Mismatch", reason: "No Statements allocated yet" },
	])
})

test("Record badge: several Pending Statements are counted, and an overshoot reads allocated of total", async () => {
	const first = await pending(-7)
	const second = await pending(-7.5)
	const id = await record(-10, [
		{ statementId: first, amount: -7 },
		{ statementId: second, amount: -7.5 },
	])
	expect(await badgesOf(id)).toEqual([
		{ label: "Mismatch", reason: "-$14.50 of -$10.00 allocated" },
		{ label: "Pending", reason: "Awaiting confirmation of 2 Pending Statements" },
	])
	expect(
		incompleteBadges({
			amount: 0,
			allocated_amount: -10,
			allocation_count: 1,
			is_incomplete: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "-$10.00 of $0.00 allocated" }])
})

test("Record badge: Allocations that sum to zero stay distinct from no Allocations", async () => {
	const refund = await confirmed("refund", 10)
	const leg = await pending(-10)
	const zero = await record(0, [
		{ statementId: refund, amount: 10 },
		{ statementId: leg, amount: -10 },
	])
	expect(await badgesOf(zero)).toEqual([PENDING_ONE])
	const short = await record(-20, [
		{ statementId: await confirmed("refund-2", 10), amount: 10 },
		{ statementId: await pending(-10), amount: -10 },
	])
	expect(await badgesOf(short)).toEqual([
		{ label: "Mismatch", reason: "$0.00 of -$20.00 allocated" },
		PENDING_ONE,
	])
})

const owes = (person: string, amount: number): ExpectedPayment => ({ id: person, person, amount })

test("Expected Payments: they explain a Mismatch in both directions, stack with every badge, and alone are not incomplete", async () => {
	const dinner = async (id: string) => [{ statementId: await confirmed(id, -120), amount: -120 }]
	const friends = ["Aaron", "Ben", "Chloe"].map(person => owes(person, 30))
	const paid = await record(-30, await dinner("paid"), friends)
	const owing = await record(-65, [], [owes("Aaron", -65)])
	const short = await record(-30, await dinner("short"), friends.slice(1))
	const waiting = await record(
		-10,
		[{ statementId: await pending(-20), amount: -20 }],
		[owes("Aaron", 15), owes("Ben", -5)],
	)
	const plain = await record(-120, await dinner("plain"))

	const expecting = {
		label: "Expected",
		reason: "Expecting $90.00 from Aaron, Ben, Chloe",
	} as const
	expect(await badgesOf(paid)).toEqual([expecting])
	expect(await badgesOf(owing)).toEqual([{ label: "Expected", reason: "Owing $65.00 to Aaron" }])
	expect(await badgesOf(short)).toEqual([
		{ label: "Mismatch", reason: "-$60.00 of -$30.00 allocated or expected" },
		{ label: "Expected", reason: "Expecting $60.00 from Ben, Chloe" },
	])
	expect(await badgesOf(waiting)).toEqual([
		PENDING_ONE,
		{ label: "Expected", reason: "Expecting $15.00 from Aaron · Owing $5.00 to Ben" },
	])
	expect(await getRecord(paid)).toMatchObject({ allocated_amount: -120, is_incomplete: false })

	const listed = async (query: string) =>
		(await listRecords(parseRecordFilters(new URLSearchParams(query)))).map(r => r.id).sort()
	expect(await listed("status=expected")).toEqual([paid, owing, short, waiting].sort())
	expect(await listed("status=mismatch")).toEqual([short])
	expect(await listed("is_allocated=false")).toEqual([short, waiting].sort())
	expect(await listed("is_allocated=true")).toEqual([paid, owing, plain].sort())

	const { dashboard } = await getDashboardView({ month: "October", year: 2026, scope: "all" })
	expect(dashboard.review.incomplete_records).toBe(2)
	expect(dashboard.summary.incomplete_count).toBe(2)
})

test("Expected Payments: everyone in them joins the Record's People, and a save replaces them all", async () => {
	const dinner: TestRecord = {
		title: "Dinner",
		amount: -30,
		datetime: "2026-10-01T12:00",
		categoryId: "dining",
		people: ["Chloe"],
		expectedPayments: [
			{ id: "a", person: " Aaron ", amount: 30.004, due_date: "", notes: " " },
			{ id: "b", person: "Chloe", amount: -5, due_date: "2026-12-31", notes: " hotel " },
		],
	}
	const id = await createRecord(dinner)
	const saved = await getRecord(id)
	expect(saved.people.toSorted()).toEqual(["Aaron", "Chloe"])
	expect(saved.expected_payments).toEqual([
		{ id: "a", person: "Aaron", amount: 30 },
		{ id: "b", person: "Chloe", amount: -5, due_date: "2026-12-31", notes: "hotel" },
	])

	await updateRecord(id, { ...dinner, expectedPayments: [] })
	expect(await db.records.get(id)).not.toHaveProperty("expected_payments")
})

test("Expected Payments: each needs its own id, a person, an amount and a real date", async () => {
	const fields = async (expectedPayments: ExpectedPayment[], money = {}) =>
		Object.keys(
			await validationErrors(
				createRecord({
					title: "Dinner",
					amount: -30,
					datetime: "2026-10-01T12:00",
					categoryId: "dining",
					expectedPayments,
					...money,
				}),
			),
		)
	expect(
		await fields([owes("Aaron", 5), { ...owes(" ", 0), id: "Aaron", due_date: "2026-02-30" }]),
	).toEqual([
		"expected_payments.1.id",
		"expected_payments.1.person",
		"expected_payments.1.amount",
		"expected_payments.1.due_date",
	])
	const won = { currency: "KRW", native: -30000 }
	expect(await fields([owes("Aaron", 5)], won)).toEqual(["expected_payments.0.native_amount"])
	expect(await fields([{ ...owes("Aaron", 5), native_amount: -5000 }], won)).toEqual([
		"expected_payments.0.amount",
	])
	expect(await db.records.count()).toBe(0)
})

test("Expected Payments: in won they explain a Record in won", async () => {
	await createStatement({
		account_id: "dbs",
		datetime: "2026-10-01T12:00",
		amount: -30,
		currency: "KRW",
		native_amount: -30000,
		description: "won",
	})
	const [statement] = await listStatements()
	const id = await createRecord({
		title: "Dinner",
		amount: -10,
		currency: "KRW",
		native: -10000,
		datetime: "2026-10-01T12:00",
		categoryId: "dining",
		allocations: [{ statementId: statement?.id ?? "", amount: -30, native: -30000 }],
		expectedPayments: [{ ...owes("Aaron", 10), native_amount: 10000 }],
	})
	expect(await badgesOf(id)).toEqual([
		{ label: "Mismatch", reason: "-₩20,000 of -₩10,000 allocated or expected" },
		PENDING_ONE,
		{ label: "Expected", reason: "Expecting ₩10,000 from Aaron" },
	])
})

test("Expected Payments: a Manual Account pays the whole bill, and only that moves its balance", async () => {
	await db.accounts.update("dbs", { origin: "manual" })
	const { id } = await createManualRecord("dbs", {
		title: "Dinner",
		amount: -30,
		datetime: "2026-10-01T12:00",
		category_id: "dining",
		people: [],
		location: null,
		to_location: null,
		description: null,
		treatment: { kind: "category" },
		monthly_budget: { kind: "category" },
		expected_payments: [owes("Aaron", 90)],
	})
	expect((await listStatements()).map(({ amount }) => amount)).toEqual([-120])
	expect((await getRecord(id)).incomplete_reasons.map(({ label }) => label)).toEqual(["Expected"])
	expect((await listAccounts()).map(({ balance }) => balance)).toEqual([-120])
})
