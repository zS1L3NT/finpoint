import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import { incompleteBadges } from "@/logic/incomplete-records"
import { getRecord, listRecords, parseRecordFilters } from "@/logic/records"
import { createStatement } from "@/logic/statements"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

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
const record = (amount: number, allocations: { statementId: string; amount: number }[] = []) =>
	createRecord({
		title: "Lunch",
		amount,
		datetime: "2026-10-01T12:00",
		categoryId: "dining",
		allocations,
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
