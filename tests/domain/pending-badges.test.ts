import { indexedDB, IDBKeyRange } from "fake-indexeddb"
import Dexie from "dexie"
Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
import { beforeEach, expect, test } from "bun:test"
const { asPending, db } = await import("../../src/data/db")
const { pendingBadges } = await import("../../src/logic/pending")
const { enrichRecords } = await import("../../src/logic/records")

beforeEach(async () => {
	for (const table of db.tables) await table.clear()
})

test("pendingBadges distinguishes Record Mismatch from Pending Statements", () => {
	expect(
		pendingBadges({
			amount: -84.2,
			allocated_amount: -84.2,
			allocation_count: 1,
			pending_statement_count: 0,
			is_pending: false,
		}),
	).toEqual([])

	expect(
		pendingBadges({
			amount: -500,
			allocated_amount: 0,
			allocation_count: 0,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "No statements allocated yet" }])

	expect(
		pendingBadges({
			amount: 0,
			allocated_amount: 0,
			allocation_count: 0,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "No statements allocated yet" }])

	expect(
		pendingBadges({
			amount: -60,
			allocated_amount: -14.5,
			allocation_count: 1,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "-$14.50 of -$60.00 allocated" }])

	expect(
		pendingBadges({
			amount: -10,
			allocated_amount: -25,
			allocation_count: 1,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "-$25.00 of -$10.00 allocated" }])

	expect(
		pendingBadges({
			amount: -20,
			allocated_amount: 0,
			allocation_count: 2,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "$0.00 of -$20.00 allocated" }])

	expect(
		pendingBadges({
			amount: 0,
			allocated_amount: -10,
			allocation_count: 1,
			pending_statement_count: 0,
			is_pending: true,
		}),
	).toEqual([{ label: "Mismatch", reason: "-$10.00 of $0.00 allocated" }])

	expect(
		pendingBadges({
			amount: -14.5,
			allocated_amount: -14.5,
			allocation_count: 1,
			pending_statement_count: 1,
			is_pending: true,
		}),
	).toEqual([{ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" }])

	expect(
		pendingBadges({
			amount: -60,
			allocated_amount: -14.5,
			allocation_count: 1,
			pending_statement_count: 1,
			is_pending: true,
		}),
	).toEqual([
		{ label: "Mismatch", reason: "-$14.50 of -$60.00 allocated" },
		{ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" },
	])

	expect(
		pendingBadges({
			amount: -10,
			allocated_amount: -14.5,
			allocation_count: 2,
			pending_statement_count: 2,
			is_pending: true,
		}),
	).toEqual([
		{ label: "Mismatch", reason: "-$14.50 of -$10.00 allocated" },
		{ label: "Pending", reason: "Awaiting confirmation of 2 Pending Statements" },
	])
})

test("enrichRecords exposes allocation_count so zero-sum allocations stay distinct from empty ones", async () => {
	await db.accounts.add({ id: "a", name: "DBS", balance: 0, bank: "DBS" })
	await db.categories.add({
		id: "c",
		name: "Dining",
		icon: "utensils",
		color: "#F44336",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
	await db.statements.bulkAdd([
		{
			id: "s-confirmed",
			account_id: "a",
			datetime: "2026-10-01 12:00",
			description: "Confirmed leg",
			amount: 10,
			index: 0,
			is_pending: 0,
		},
		{
			id: "s-pending",
			account_id: "a",
			datetime: "2026-10-01 12:01",
			description: "Pending leg",
			amount: -10,
			index: 1,
			is_pending: asPending(true),
		},
	])
	const makeRecord = (id: string, amount: number) => ({
		id,
		title: id,
		people: [],
		location: null,
		to_location: null,
		description: null,
		datetime: "2026-10-01 12:00",
		amount,
		category_id: "c",
		treatment_choice: { kind: "category" as const },
		monthly_budget_choice: { kind: "category" as const },
		revision: 1,
	})
	const zeroWithLegs = makeRecord("r-zero-legs", 0)
	const nonZeroZeroSum = makeRecord("r-zero-sum", -20)
	await db.records.bulkAdd([zeroWithLegs, nonZeroZeroSum])
	await db.allocations.bulkAdd([
		{ statement_id: "s-confirmed", record_id: "r-zero-legs", amount: 10 },
		{ statement_id: "s-pending", record_id: "r-zero-legs", amount: -10 },
		{ statement_id: "s-confirmed", record_id: "r-zero-sum", amount: 10 },
		{ statement_id: "s-pending", record_id: "r-zero-sum", amount: -10 },
	])

	const enriched = await enrichRecords([zeroWithLegs, nonZeroZeroSum])
	const [first, second] = enriched
	if (!first || !second) throw new Error("Expected enriched records")
	expect(first.allocation_count).toBe(2)
	expect(pendingBadges(first)).toEqual([
		{ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" },
	])
	expect(second.allocation_count).toBe(2)
	expect(pendingBadges(second)).toEqual([
		{ label: "Mismatch", reason: "$0.00 of -$20.00 allocated" },
		{ label: "Pending", reason: "Awaiting confirmation of a Pending Statement" },
	])
})
