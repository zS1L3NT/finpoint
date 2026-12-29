import { beforeEach, expect, test } from "bun:test"
import { liveQuery } from "dexie"
import { db, type StatementRow } from "@/data/db"
import { createManualAccount, getAccount, updateAccount } from "@/logic/accounts"
import { attachBudgetRecords, createBudget, getBudget } from "@/logic/budgets"
import { getDashboardView } from "@/logic/dashboard"
import {
	dismissDuplicatePair,
	dismissedDuplicatePairs,
	duplicateGroups,
	duplicateReview,
} from "@/logic/duplicates"
import { deleteRecord, getRecord, listRecords } from "@/logic/records"
import {
	replacementCandidates,
	replacementReview,
	replacePendingStatement,
	suggestedReplacementCounts,
} from "@/logic/replacements"
import {
	createManualRecord,
	createStatement,
	deleteStatement,
	filterStatements,
	getStatement,
	listStatements,
	parseStatementFilters,
	type StatementFilters,
	updateStatement,
} from "@/logic/statements"
import { ValidationError } from "@/logic/validate"
import { IDS } from "../fixtures"
import { seed, workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { type Baseline, workspaces } from "../support/statements-baseline"
import { validationFields as refused } from "../support/validation-errors"
import { writeRace } from "../support/write-race"
import recorded from "./statements.base.json"

workspace("populated")

test("Pending Statement: changing its amount leaves its Records' amounts unchanged (D-064)", async () => {
	const pending = await createStatement({
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-14T19:00",
		amount: -40,
		description: "Dinner with friends",
	})
	const record = await createRecord({
		title: "Dinner",
		amount: -25,
		datetime: "2026-10-14T19:00",
		categoryId: IDS.categories.dining,
		allocations: [{ statementId: pending.id, amount: -25 }],
	})

	await updateStatement(pending.id, {
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-14T19:00",
		amount: -30,
		description: "Dinner with friends",
	})

	expect((await getStatement(pending.id)).amount).toBe(-30)
	const saved = await getRecord(record)
	expect(saved.amount).toBe(-25)
	expect(saved.statements.map(s => [s.id, s.pivot.amount])).toEqual([[pending.id, -25]])
})

const RAW = "POS 4111-2222-3333-4444 COFFEE"
const MASKED = "POS XXXX-XXXX-XXXX-4444 COFFEE"
const row = (id: string, overrides: Partial<StatementRow> = {}): StatementRow => ({
	id,
	account_id: "card",
	description: id,
	datetime: "2026-10-03 12:00",
	amount: -10,
	index: 0,
	is_pending: 0,
	...overrides,
})
const imported = (...rows: StatementRow[]) => db.statements.bulkAdd(rows)
const pendingInput = (
	overrides: Partial<{
		account_id: string
		datetime: string
		amount: number
		currency: "KRW"
		native_amount: number
		description: string
	}> = {},
) => ({
	account_id: "card",
	datetime: "2026-10-03T12:00",
	amount: -10,
	description: "Coffee",
	...overrides,
})
const placeholder = async (overrides: Parameters<typeof pendingInput>[0] = {}) =>
	(await createStatement(pendingInput(overrides))).id
const record = (
	amount: number,
	allocations: { statementId: string; amount: number }[] = [],
	title = "Coffee",
) =>
	createRecord({
		title,
		amount,
		datetime: "2026-10-03T12:00",
		categoryId: IDS.categories.dining,
		allocations,
	})
const inCard = async (filters: Parameters<typeof listStatements>[0] = {}) =>
	(await listStatements({ account_id: "card", ...filters })).map(s => s.id)

beforeEach(async () => {
	await db.accounts.bulkAdd([
		{ id: "card", name: "Card", opening_balance: 0, closed_at: null, bank: "DBS" },
		{ id: "other", name: "Other", opening_balance: 0, closed_at: null, bank: "UOB" },
	])
})

test("Statement description: card numbers are masked in lists, details, a Record's Statements, Duplicates and replacement (D-009)", async () => {
	await imported(row("x", { description: RAW }), row("y", { description: RAW }))
	const p = await placeholder({ description: RAW })
	const r = await record(-10, [{ statementId: "x", amount: -10 }])

	expect((await listStatements({ account_id: "card" })).map(s => s.description)).toEqual([
		MASKED,
		MASKED,
		MASKED,
	])
	expect((await getStatement("x")).description).toBe(MASKED)
	expect((await getRecord(r)).statements.map(s => s.description)).toEqual([MASKED])
	const group = (await duplicateGroups()).find(g => g.statements.some(s => s.id === "x"))
	expect(group?.statements.map(s => s.description)).toEqual([MASKED, MASKED])
	expect((await duplicateReview(["x", "y"])).statements.map(s => s.description)).toEqual([
		MASKED,
		MASKED,
	])
	await dismissDuplicatePair("x", "y")
	const pair = (await dismissedDuplicatePairs()).find(p => p.statements.some(s => s.id === "x"))
	expect(pair?.statements.map(s => s.description)).toEqual([MASKED, MASKED])
	expect((await replacementCandidates(p, { scope: "all" })).data.map(s => s.description)).toEqual(
		[MASKED, MASKED],
	)
	const review = await replacementReview(p, "y")
	expect([review.pending_statement.description, review.statement.description]).toEqual([
		MASKED,
		MASKED,
	])
})

test("Statement search: matches the masked description and never the hidden digits, in lists and replacement", async () => {
	await imported(row("x", { description: RAW }), row("y", { description: RAW }))
	const p = await placeholder({ description: RAW })
	expect(await listStatements({ query: "4111-2222" })).toEqual([])
	expect(await inCard({ query: " XXXX-4444 coffee " })).toHaveLength(3)
	expect((await replacementCandidates(p, { scope: "all", query: "4111" })).data).toEqual([])
	expect(
		(await replacementCandidates(p, { scope: "all", query: "4444" })).data
			.map(c => c.id)
			.sort(),
	).toEqual(["x", "y"])
})

test("Pending Statement: saving it from its masked description keeps the card number; replacing the text drops it", async () => {
	const p = await placeholder({ description: RAW })
	const stored = async () => (await db.statements.get(p))?.description
	const shown = (await getStatement(p)).description
	expect(shown).toBe(MASKED)
	await updateStatement(p, pendingInput({ description: shown }))
	expect(await stored()).toBe(RAW)
	await updateStatement(p, pendingInput({ description: "POS XXXX-XXXX-XXXX-4444 TEA" }))
	expect(await stored()).toBe("POS 4111-2222-3333-4444 TEA")
	await updateStatement(p, pendingInput({ description: "Tea" }))
	expect(await stored()).toBe("Tea")
})

test("Statement description: every card number in one description is masked, searched by its last four, and kept when the Pending Statement is saved", async () => {
	const TWO = "POS 4111-2222-3333-4444 THEN 5555-6666-7777-8888 COFFEE"
	const BOTH = "POS XXXX-XXXX-XXXX-4444 THEN XXXX-XXXX-XXXX-8888 COFFEE"
	await imported(row("x", { description: TWO }))
	const p = await placeholder({ description: TWO })

	expect((await getStatement("x")).description).toBe(BOTH)
	expect(await inCard({ query: "5555-6666" })).toEqual([])
	expect((await inCard({ query: "XXXX-8888" })).sort()).toEqual(["x", p].sort())

	await updateStatement(p, pendingInput({ description: BOTH }))
	expect((await db.statements.get(p))?.description).toBe(TWO)
	await updateStatement(p, pendingInput({ description: "POS XXXX-XXXX-XXXX-8888 TEA" }))
	expect((await db.statements.get(p))?.description).toBe("POS 5555-6666-7777-8888 TEA")
})

test("Pending Statement: needs an Account that exists, a real date, a non-zero amount and a description", async () => {
	expect(await refused(createStatement(pendingInput({ account_id: "ghost" })))).toEqual([
		"account_id",
	])
	expect(
		await refused(
			createStatement(
				pendingInput({ datetime: "2026-02-31T10:00", amount: 0, description: " " }),
			),
		),
	).toEqual(["datetime", "amount", "description"])
	expect(await refused(createStatement(pendingInput({ datetime: "2026-01-01T25:00" })))).toEqual([
		"datetime",
	])
	expect(await inCard()).toEqual([])

	const p = await placeholder()
	expect(await refused(updateStatement(p, pendingInput({ account_id: "ghost" })))).toEqual([
		"account_id",
	])
	expect(await getStatement(p)).toMatchObject({
		account: { id: "card" },
		is_pending: true,
		amount: -10,
	})
	await updateStatement(
		p,
		pendingInput({ account_id: "other", datetime: "2026-10-04T08:30", amount: -12.5 }),
	)
	expect(await getStatement(p)).toMatchObject({
		account: { id: "other" },
		datetime: "2026-10-04 08:30",
		amount: -12.5,
	})
})

test("imported Statement: cannot be edited or deleted as a Pending Statement", async () => {
	await imported(row("bank"))
	expect(await refused(updateStatement("bank", pendingInput({ amount: -11 })))).toEqual([
		"statement",
	])
	expect(await refused(deleteStatement("bank"))).toEqual(["statement"])
	expect(await getStatement("bank")).toMatchObject({ amount: -10, is_pending: false })
})

test("Pending Statement: an edit that would over-allocate it, or flip its direction under its Allocations, is refused", async () => {
	const p = await placeholder({ amount: -40 })
	await record(-25, [{ statementId: p, amount: -25 }])
	expect(await refused(updateStatement(p, pendingInput({ amount: -20 })))).toEqual(["amount"])
	expect(await refused(updateStatement(p, pendingInput({ amount: 40 })))).toEqual(["amount"])
	expect((await getStatement(p)).amount).toBe(-40)
	await updateStatement(p, pendingInput({ amount: -25 }))
	expect(await getStatement(p)).toMatchObject({ amount: -25, allocable_amount: 0 })
})

test("Pending Statement: deleting it takes its Allocations with it and leaves the Record, now Mismatch (D-083)", async () => {
	const p = await placeholder({ amount: -40 })
	const r = await record(-40, [{ statementId: p, amount: -40 }])
	await deleteStatement(p)
	expect(await inCard()).toEqual([])
	const left = await getRecord(r)
	expect(left).toMatchObject({
		title: "Coffee",
		amount: -40,
		allocated_amount: 0,
		is_incomplete: true,
	})
	expect(left.statements).toEqual([])
	await expect(getStatement(p)).rejects.toThrow("Statement not found.")
})

test("Statement lists: newest first, an Account filter keeps only its Statements, and detail tables follow the same order (D-044)", async () => {
	await imported(
		row("middle", { datetime: "2026-10-03 12:00" }),
		row("newest", { datetime: "2026-10-05 08:00" }),
		row("oldest", { datetime: "2026-09-28 23:00" }),
		row("same-minute-first", { datetime: "2026-10-03 12:00", index: 1 }),
		row("elsewhere", { account_id: "other", datetime: "2026-10-04 12:00" }),
	)
	expect(await inCard()).toEqual(["newest", "same-minute-first", "middle", "oldest"])
	expect((await getAccount("card")).statements_count).toBe(4)
	expect((await listStatements({ account_id: "other" })).map(s => s.id)).toEqual(["elsewhere"])
	const all = (await listStatements()).map(s => s.datetime)
	expect(all).toEqual([...all].sort().reverse())

	const budget = await createBudget({
		name: "Trip",
		amount: 100,
		start_date: "2026-09-01",
		end_date: "2026-10-31",
	})
	const at = (title: string, datetime: string) =>
		createRecord({ title, amount: -5, datetime, categoryId: IDS.categories.dining })
	const ids = [
		await at("Early", "2026-09-02T10:00"),
		await at("Late", "2026-10-02T10:00"),
		await at("Mid", "2026-09-20T10:00"),
	]
	await attachBudgetRecords(budget.id, ids)
	expect((await getBudget(budget.id)).records.map(r => r.title)).toEqual(["Late", "Mid", "Early"])
	const records = (await listRecords()).map(r => r.datetime)
	expect(records).toEqual([...records].sort().reverse())
})

test("Statement list: filters by dates, amounts, Pending, allocation and exclusion", async () => {
	await imported(
		row("sep", { datetime: "2026-09-30 23:59", amount: -5 }),
		row("oct-1", { datetime: "2026-10-01 00:00", amount: -50 }),
		row("oct-31", { datetime: "2026-10-31 18:00", amount: 20 }),
		row("nov", { datetime: "2026-11-01 00:00", amount: -0.5 }),
	)
	const p = await placeholder({ amount: -30 })
	await record(-20, [{ statementId: "oct-1", amount: -20 }])
	await record(-50, [{ statementId: "sep", amount: -5 }], "Full")

	expect(await inCard({ start_date: "2026-10-01", end_date: "2026-10-31" })).toEqual([
		"oct-31",
		p,
		"oct-1",
	])
	expect(await inCard({ min_amount: -30, max_amount: -0.5 })).toEqual(["nov", p, "sep"])
	expect(await inCard({ is_pending: true })).toEqual([p])
	expect(await inCard({ is_pending: false })).toEqual(["nov", "oct-31", "oct-1", "sep"])
	expect(await inCard({ is_unallocated: true })).toEqual(["nov", "oct-31", p, "oct-1"])
	expect(await inCard({ is_unallocated: false })).toEqual(["sep"])
	expect((await getStatement("oct-1")).is_unallocated).toBe(true)
	expect(await inCard({ exclude_ids: ["nov", p] })).toEqual(["oct-31", "oct-1", "sep"])
	expect((await getStatement("oct-1")).allocable_amount).toBe(-30)
})

test("Statement list: the ids filter keeps only the listed Statements, drops missing or fully allocated ones, and an empty list is no filter", async () => {
	await imported(
		row("s1", { amount: -10 }),
		row("s2", { amount: -20 }),
		row("s3", { amount: -30 }),
	)
	await record(-30, [{ statementId: "s3", amount: -30 }])
	expect((await listStatements({ ids: ["s1", "s3", "missing"] })).map(s => s.id).sort()).toEqual([
		"s1",
		"s3",
	])
	expect(
		(await listStatements({ ids: ["s1", "s3", "missing"], is_unallocated: true })).map(
			s => s.id,
		),
	).toEqual(["s1"])
	expect(await listStatements({ ids: ["missing"] })).toEqual([])
	expect(await inCard({ ids: [] })).toHaveLength(3)
})

test("unallocated count: the Dashboard, the Account and the Allocator list agree, counting any amount left and Pending Statements", async () => {
	await imported(
		row("untouched-1"),
		row("untouched-2"),
		row("untouched-3"),
		row("partly-1", { amount: -100 }),
		row("partly-2", { amount: -100 }),
		row("full", { amount: -100 }),
	)
	await placeholder({ amount: -100 })
	await record(-60, [{ statementId: "partly-1", amount: -60 }])
	await record(-99.5, [{ statementId: "partly-2", amount: -99.5 }])
	await record(-100, [{ statementId: "full", amount: -100 }])

	expect(await inCard({ is_unallocated: true })).toHaveLength(6)
	expect((await getAccount("card")).unallocated_count).toBe(6)
	const october = { start_date: "2026-10-01", end_date: "2026-10-31", is_unallocated: true }
	const view = await getDashboardView({ month: "October", year: 2026 })
	expect(view.dashboard.review.unallocated_statements).toBe(
		(await listStatements(october)).length,
	)
})

test("Record: shows its Statements exactly as the Statement list does", async () => {
	await imported(row("s", { description: RAW }))
	const r = await record(-10, [{ statementId: "s", amount: -10 }])
	const [listed] = await listStatements({ ids: ["s"] })
	const [attached] = (await getRecord(r)).statements
	expect(attached).toMatchObject(listed ?? { missing: true })
	expect(attached).toMatchObject({
		description: MASKED,
		allocable_amount: 0,
		allocation_count: 1,
		is_unallocated: false,
		pivot: { amount: -10 },
	})
})

test("replacement candidates: paginate with a last page and clamp a page past it", async () => {
	const p = await placeholder({ description: "COFFEE" })
	await imported(
		row("c0", { description: "COFFEE 0" }),
		row("c1", { description: "COFFEE 1" }),
		row("c2", { description: "COFFEE 2" }),
	)
	const first = await replacementCandidates(p, { per_page: 2 })
	expect(first).toMatchObject({ total: 3, last_page: 2, current_page: 1, per_page: 2 })
	expect(first.data).toHaveLength(2)
	const beyond = await replacementCandidates(p, { per_page: 2, page: 9 })
	expect(beyond.current_page).toBe(2)
	expect(beyond.data).toHaveLength(1)
	expect(await suggestedReplacementCounts([p, "c0", "gone"])).toEqual({ [p]: 3 })
})

test("replacement suggestions: follow the description or an exact amount, with no date or amount window; all lists the rest", async () => {
	const p = await placeholder({ description: "COFFEE" })
	await imported(
		row("similar-near", { description: "COFFEE", amount: -10.5 }),
		row("similar-far", { description: "COFFEE", amount: -24, datetime: "2026-12-20 09:00" }),
		row("exact-far", { description: "BOOKSHOP", amount: -10, datetime: "2026-08-01 09:00" }),
		row("unrelated", { description: "BOOKSHOP", amount: -11 }),
		row("refund", { description: "COFFEE", amount: 10 }),
		row("taken", { description: "COFFEE", amount: -10, datetime: "2026-08-01 09:00" }),
		row("elsewhere", { account_id: "other", description: "COFFEE" }),
	)
	await record(-10, [{ statementId: "taken", amount: -10 }])
	const suggested = (await replacementCandidates(p)).data
	expect(suggested.map(c => c.id)).toEqual(["similar-near", "similar-far", "exact-far"])
	expect(suggested.find(c => c.id === "exact-far")).toMatchObject({
		similarity: 0,
		is_exact_amount: true,
		day_difference: -63,
	})
	expect(suggested.find(c => c.id === "similar-far")).toMatchObject({
		amount_difference: 14,
		day_difference: 78,
	})
	const all = (await replacementCandidates(p, { scope: "all" })).data.map(c => c.id)
	expect(all.sort()).toEqual(["exact-far", "refund", "similar-far", "similar-near", "unrelated"])
	await expect(replacementCandidates("taken")).rejects.toBeInstanceOf(ValidationError)
})

test("replacement suggestions: the bank text behind same-titled Records makes a handwritten placeholder similar", async () => {
	await imported(
		row("past", {
			description: "NETS QR KOUFU PTE LTD",
			amount: -7,
			datetime: "2026-09-01 12:00",
		}),
	)
	await record(-7, [{ statementId: "past", amount: -7 }], "Koufu lunch")
	const lunch = await placeholder({ description: "Lunch", amount: -8 })
	await record(-8, [{ statementId: lunch, amount: -8 }], "Koufu Lunch")
	await imported(
		row("koufu", { description: "NETS QR KOUFU PTE LTD", amount: -9 }),
		row("zheng", { description: "NETS QR ZHENG PTE", amount: -9 }),
	)
	expect((await replacementCandidates(lunch)).data.map(c => c.id)).toEqual(["koufu"])
})

test("Replace Pending: moves the placeholder's Allocations onto the import and removes the placeholder; an unfit import is refused", async () => {
	const p = await placeholder({ amount: -40 })
	const r = await record(-40, [{ statementId: p, amount: -40 }])
	await imported(
		row("small", { amount: -30 }),
		row("refund", { amount: 40 }),
		row("taken", { amount: -50 }),
		row("bank", { amount: -45, datetime: "2026-10-04 09:00" }),
		row("elsewhere", { account_id: "other", amount: -40 }),
	)
	await record(-5, [{ statementId: "taken", amount: -5 }])
	const reasons = async (id: string) => (await replacementReview(p, id)).disabled_reason
	expect(await reasons("small")).toBe("Not enough capacity for the pending Allocations.")
	expect(await reasons("refund")).toBe("Not the same direction as the Pending Statement.")
	expect(await reasons("taken")).toBe("The imported Statement must be fully unallocated.")
	expect(await reasons("elsewhere")).toBe(
		"The imported and Pending Statements must belong to the same Account.",
	)
	await expect(replacePendingStatement("small", p)).rejects.toThrow("enough capacity")
	expect(await replacementReview(p, "bank")).toMatchObject({
		can_replace: true,
		disabled_reason: null,
		amount_difference: 5,
		day_difference: 1,
		allocated_amount: -40,
		remaining_allocable_amount: -5,
	})

	await replacePendingStatement("bank", p)
	expect((await getRecord(r)).statements.map(s => [s.id, s.pivot.amount])).toEqual([
		["bank", -40],
	])
	expect(await inCard({ is_pending: true })).toEqual([])
	await expect(replacementReview(p, "bank")).rejects.toThrow("Statement not found.")
})

test("Pending Statement: deleting it while a Record allocates it leaves no orphan, and editing it never takes it over", async () => {
	const reset = async () => {
		for (const id of await inCard())
			await db.allocations.where("statement_id").equals(id).delete()
		await db.statements.where("account_id").equals("card").delete()
		await imported(row("p", { amount: -100, is_pending: 1 }))
	}
	const allocate = () => record(-100, [{ statementId: "p", amount: -100 }])
	const covered = async () => {
		const rows = await db.allocations.where("statement_id").equals("p").toArray()
		return rows.reduce((sum, a) => sum + a.amount, 0)
	}
	let deletedFirst = 0
	for (const [first, second] of [
		[allocate, () => deleteStatement("p")],
		[() => deleteStatement("p"), allocate],
	] as const) {
		await reset()
		await writeRace(first, second)
		const statement = await db.statements.get("p")
		// Deleting always wins: its Allocations go with it, and a later Record cannot allocate it.
		expect(statement).toBeUndefined()
		expect(await covered()).toBe(0)
		if (!statement) deletedFirst++
	}
	expect(deletedFirst).toBe(2)

	const edit = () => updateStatement("p", pendingInput({ amount: -10 }))
	// Only the Record may take the Statement over (D-106): saved after the edit it does, saved before
	// it the edit is refused.
	for (const [first, second, amount] of [
		[allocate, edit, -10],
		[edit, allocate, -100],
	] as const) {
		await reset()
		await writeRace(first, second)
		expect([(await getStatement("p")).amount, await covered()]).toEqual([amount, -100])
	}
})

test("Pending Statement: a netted one can shrink to what its Allocations add up to, and while over keeps its amount", async () => {
	const p = await placeholder({ amount: 30, description: "Putt" })
	await record(20.89, [{ statementId: p, amount: 20.89 }], "Dinner")
	const showerhead = await record(-1.36, [{ statementId: p, amount: -1.36 }], "Showerhead")
	expect(await refused(updateStatement(p, pendingInput({ amount: 19.52 })))).toEqual(["amount"])
	expect(await refused(updateStatement(p, pendingInput({ amount: -30 })))).toEqual(["amount"])
	await updateStatement(p, pendingInput({ amount: 19.53 }))
	expect((await getStatement(p)).allocable_amount).toBe(0)

	await deleteRecord(showerhead)
	await updateStatement(p, pendingInput({ amount: 19.53, description: "Putt again" }))
	expect(await getStatement(p)).toMatchObject({
		description: "Putt again",
		allocable_amount: -1.36,
	})
	expect(await refused(updateStatement(p, pendingInput({ amount: 20 })))).toEqual(["amount"])
	await updateStatement(p, pendingInput({ amount: 20.89 }))
	expect((await getStatement(p)).allocable_amount).toBe(0)
})

test("Replace Pending: a netted Statement's Allocations move together, and one that is over is refused", async () => {
	const p = await placeholder({ amount: 19.53, description: "Putt" })
	await record(20.89, [{ statementId: p, amount: 20.89 }], "Dinner")
	await imported(row("bank", { amount: 19.53 }), row("out", { amount: -19.53 }))
	const reason = async (id: string) => (await replacementReview(p, id)).disabled_reason
	expect(await reason("bank")).toContain("enough capacity")
	await record(-1.36, [{ statementId: p, amount: -1.36 }], "Showerhead")
	expect(await reason("out")).toContain("same direction")
	expect(await reason("bank")).toBeNull()

	await replacePendingStatement("bank", p)
	const { records, allocable_amount } = await getStatement("bank")
	expect(records.map(r => r.pivot.amount).sort()).toEqual([-1.36, 20.89])
	expect(allocable_amount).toBe(0)
})

test("Replace Pending: a $0.00 Statement moves a $0.00 Allocation and refuses any other", async () => {
	await imported(row("p", { amount: 0, is_pending: 1 }), row("bank", { amount: 0 }))
	const r = await record(0, [{ statementId: "p", amount: 0 }])
	const reason = async () => (await replacementReview("p", "bank")).disabled_reason
	expect(await reason()).toBeNull()
	await db.allocations.put({ statement_id: "p", record_id: r, amount: 5 })
	expect(await reason()).toContain("enough capacity")
})

test("Pending Statement: an incoming one is refused an edit below its Allocations or into an outgoing amount", async () => {
	const p = await placeholder({ amount: 40, description: "Refund" })
	await record(25, [{ statementId: p, amount: 25 }], "Refund")
	expect(await refused(updateStatement(p, pendingInput({ amount: 20 })))).toEqual(["amount"])
	expect(await refused(updateStatement(p, pendingInput({ amount: -40 })))).toEqual(["amount"])
	expect((await getStatement(p)).amount).toBe(40)
	await updateStatement(p, pendingInput({ amount: 25 }))
	expect(await getStatement(p)).toMatchObject({ amount: 25, allocable_amount: 0 })
})

test("Statement detail: lists the Records behind it newest first, each with the amount it takes from the Statement", async () => {
	const p = await placeholder({ amount: -40 })
	const older = await createRecord({
		title: "Breakfast",
		amount: -15,
		datetime: "2026-10-02T08:00",
		categoryId: IDS.categories.dining,
		allocations: [{ statementId: p, amount: -15 }],
	})
	const newer = await createRecord({
		title: "Lunch",
		amount: -30,
		datetime: "2026-10-03T12:00",
		categoryId: IDS.categories.dining,
		allocations: [{ statementId: p, amount: -25 }],
	})
	const detail = await getStatement(p)
	expect(detail.records.map(r => [r.id, r.pivot.amount])).toEqual([
		[newer, -25],
		[older, -15],
	])
	expect(detail.allocable_amount).toBe(0)
	expect((await getStatement(await placeholder())).records).toEqual([])
})

test("Statement list: date filters compare calendar days, so a late-evening Statement is on its own day", async () => {
	await imported(
		row("late", { datetime: "2026-10-03 23:30" }),
		row("early", { datetime: "2026-10-04 00:10" }),
	)
	expect(await inCard({ start_date: "2026-10-03", end_date: "2026-10-03" })).toEqual(["late"])
	expect(await inCard({ start_date: "2026-10-04" })).toEqual(["early"])
	expect(parseStatementFilters(new URLSearchParams("account_id=all")).account_id).toBeUndefined()
	expect(parseStatementFilters(new URLSearchParams("account_id=card")).account_id).toBe("card")
})

test("Statement filters: a Closed Account's Statements are left out only when asked, and never when the filter names that Account", async () => {
	await imported(row("open"), row("shut", { account_id: "other" }))
	await db.accounts.update("other", { closed_at: "2026-10-02T03:00:00.000Z" })
	const listed = async (filters: Parameters<typeof listStatements>[0]) =>
		(await listStatements({ ids: ["open", "shut"], ...filters })).map(s => s.id).sort()

	expect(await listed({})).toEqual(["open", "shut"])
	expect(await listed({ exclude_closed: true })).toEqual(["open"])
	expect(await listed({ exclude_closed: true, account_id: "other" })).toEqual(["shut"])

	const all = await listStatements({ ids: ["open", "shut"] })
	const filtered = (filters: Parameters<typeof filterStatements>[1]) =>
		filterStatements(all, filters)
			.map(s => s.id)
			.sort()
	expect(filtered({})).toEqual(["open", "shut"])
	expect(filtered({ exclude_closed: true })).toEqual(["open"])
	expect(filtered({ exclude_closed: true, account_id: "other" })).toEqual(["shut"])
})

test("replacement suggestions: an incoming placeholder suggests only incoming imports", async () => {
	const p = await placeholder({ amount: 30, description: "Refund from shop" })
	await imported(
		row("in", { amount: 30, description: "Refund from shop" }),
		row("out", { amount: -30, description: "Refund from shop" }),
	)
	const ids = async (scope: "suggested" | "all") =>
		(await replacementCandidates(p, { scope })).data.map(c => c.id)
	expect(await ids("suggested")).toEqual(["in"])
	expect(await ids("all")).toContain("out")
})

test("replacement suggestions: another placeholder's text never makes an import similar", async () => {
	const p = await placeholder({ amount: -12, description: "lunch note" })
	await record(-12, [{ statementId: p, amount: -12 }], "Lunch")
	const other = await placeholder({ amount: -9, description: "KOPITIAM BEDOK 123" })
	await record(-9, [{ statementId: other, amount: -9 }], "Lunch")
	await imported(row("kopitiam", { amount: -14, description: "KOPITIAM BEDOK 123" }))
	expect((await replacementCandidates(p, { scope: "suggested" })).data.map(c => c.id)).toEqual([])
	expect(
		(await replacementCandidates(other, { scope: "suggested" })).data.map(c => c.id),
	).toEqual(["kopitiam"])
})

test("Replace Pending: refuses a Pending Statement as the replacement, an imported one as the placeholder, and a missing one", async () => {
	const p = await placeholder({ amount: -40 })
	const other = await placeholder({ amount: -40, description: "Tea" })
	await imported(row("bank", { amount: -40 }))

	await expect(replacePendingStatement(other, p)).rejects.toThrow(
		"Choose an imported Statement as the replacement.",
	)
	await expect(replacePendingStatement("bank", "bank")).rejects.toThrow(
		"Choose a Pending Statement to replace.",
	)
	await expect(replacePendingStatement("gone", p)).rejects.toThrow("Statement not found.")
	await expect(replacePendingStatement("bank", "gone")).rejects.toThrow("Statement not found.")
	expect((await replacementReview(p, other)).disabled_reason).toBe(
		"Choose an imported Statement as the replacement.",
	)
	const choose = { pending_statement: ["Choose a Pending Statement to replace."] }
	await expect(replacementReview("bank", p)).rejects.toMatchObject({ errors: choose })
	await expect(replacementCandidates("bank")).rejects.toMatchObject({ errors: choose })
})

test("replacement review: lists the Records behind the placeholder with their amounts, and fits the import by direction and capacity", async () => {
	const p = await placeholder({ amount: -40 })
	const lunch = await record(-25, [{ statementId: p, amount: -25 }], "Lunch")
	const tea = await record(-15, [{ statementId: p, amount: -15 }], "Tea")
	const incoming = await placeholder({ amount: 30, description: "Refund" })
	await record(30, [{ statementId: incoming, amount: 30 }], "Refund")
	await imported(
		row("exact", { amount: -40 }),
		row("short", { amount: -39 }),
		row("in-exact", { amount: 30 }),
		row("in-short", { amount: 29 }),
		row("in-out", { amount: -30 }),
	)

	const review = await replacementReview(p, "exact")
	expect(Object.fromEntries(review.allocations.map(a => [a.id, a.allocation_amount]))).toEqual({
		[lunch]: -25,
		[tea]: -15,
	})
	expect(review).toMatchObject({ can_replace: true, disabled_reason: null })
	const reason = async (pendingId: string, id: string) =>
		(await replacementReview(pendingId, id)).disabled_reason
	expect(await reason(p, "short")).toContain("enough capacity")
	expect(await reason(incoming, "in-exact")).toBeNull()
	expect(await reason(incoming, "in-short")).toContain("enough capacity")
	expect(await reason(incoming, "in-out")).toContain("same direction")
})

test("replacement candidates: the search ignores case and surrounding spaces, and suggestions count only the suggested", async () => {
	const p = await placeholder({ description: "Coffee" })
	await imported(
		row("a", { description: "Coffee", amount: -11 }),
		row("b", { description: "Bookshop", amount: -12 }),
	)
	const found = async (query: string) =>
		(await replacementCandidates(p, { scope: "all", query })).data.map(c => c.id)

	expect(await found("coffee")).toEqual(["a"])
	expect(await found("  COFFEE  ")).toEqual(["a"])
	expect(await found("   ")).toHaveLength(2)
	expect(await suggestedReplacementCounts([p])).toEqual({ [p]: 1 })
})

test("Statement list: a live query refreshes when a Record allocates a Statement", async () => {
	const p = await placeholder({ amount: -40 })
	const lists: number[] = []
	let wake: () => void = () => undefined
	// Resolves once the live query has emitted `count` lists, or fails after a second.
	const emitted = (count: number) =>
		new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`emitted ${lists}`)), 1000)
			wake = () => {
				if (lists.length < count) return
				clearTimeout(timer)
				resolve()
			}
			wake()
		})
	const subscription = liveQuery(() =>
		listStatements({ account_id: "card", is_unallocated: true }),
	).subscribe(rows => {
		lists.push(rows.length)
		wake()
	})
	try {
		await emitted(1)
		expect(lists).toEqual([1])
		await record(-40, [{ statementId: p, amount: -40 }])
		await emitted(2)
		expect(lists.at(-1)).toBe(0)
	} finally {
		subscription.unsubscribe()
	}
})

test("Manual Account: one save confirms and fully allocates the purchase or rolls everything back", async () => {
	const wallet = await createManualAccount({ name: "Wallet", balance: 100 })
	const draft = {
		title: "Coffee",
		datetime: "2026-10-12T12:00",
		amount: -5,
		category_id: IDS.categories.dining,
		description: null,
		people: [],
		location: null,
		to_location: null,
		treatment: { kind: "category" as const },
		monthly_budget: { kind: "category" as const },
	}
	expect(
		await refused(createManualRecord(wallet.id, { ...draft, category_id: "missing" })),
	).toEqual(["category_id"])
	expect(await getAccount(wallet.id)).toMatchObject({ balance: 100, statements_count: 0 })
	const record = await createManualRecord(wallet.id, draft)
	const saved = await getRecord(record.id)
	expect(saved.is_incomplete).toBe(false)
	expect(saved.statements).toMatchObject([
		{ amount: -5, is_pending: false, pivot: { amount: -5 }, description: "Coffee" },
	])
	expect(await getAccount(wallet.id)).toMatchObject({
		balance: 95,
		unallocated_count: 0,
		pending_count: 0,
	})
	const id = saved.statements[0].id
	expect(
		await refused(updateStatement(id, pendingInput({ account_id: wallet.id, amount: -3 }))),
	).toEqual(["amount"])
	await deleteStatement(id)
	expect((await getRecord(record.id)).is_incomplete).toBe(true)
	expect((await getAccount(wallet.id)).balance).toBe(100)
})

test("Manual Account: repeated purchases skip bank workflows and cannot move between Account types", async () => {
	const wallet = await createManualAccount({ name: "Wallet", balance: 0 })
	const input = pendingInput({ account_id: wallet.id })
	const a = await createStatement(input)
	const b = await createStatement(input)
	expect((await duplicateGroups(true)).flatMap(g => g.statements.map(s => s.id))).not.toContain(
		a.id,
	)
	expect(await refused(dismissDuplicatePair(a.id, b.id))).toEqual(["statements"])
	expect(await refused(updateStatement(a.id, pendingInput()))).toEqual(["account_id"])
	expect(await refused(updateStatement(await placeholder(), input))).toEqual(["account_id"])
	await updateStatement(a.id, { ...input, amount: -6 })
	expect((await getAccount(wallet.id)).balance).toBe(-16)
	await updateAccount(wallet.id, { name: "Wallet", closed: true })
	expect(await refused(createStatement(input))).toEqual(["account_id"])
})

test("Statement created by hand: its Account decides the status, and a Closed Account takes none", async () => {
	const wallet = await createManualAccount({ name: "Wallet", balance: 0 })
	const bank = pendingInput()
	expect((await createStatement(bank)).is_pending).toBe(1)
	expect((await createStatement({ ...bank, account_id: wallet.id })).is_pending).toBe(0)
	const draft = {
		title: "Coffee",
		datetime: bank.datetime,
		amount: -5,
		category_id: IDS.categories.dining,
		description: null,
		people: [],
		location: null,
		to_location: null,
		treatment: { kind: "category" as const },
		monthly_budget: { kind: "category" as const },
	}
	expect(await refused(createManualRecord(bank.account_id, draft))).toEqual(["account_id"])
	await updateAccount(bank.account_id, { name: "Bank", closed: true })
	expect(await refused(createStatement(bank))).toEqual(["account_id"])
})

test("Currencies: one purchase keeps the won spent on its Statement and counts its SGD value everywhere else", async () => {
	const wallet = await createManualAccount({
		name: "Won wallet",
		balance: 0,
		currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
	})
	const record = await createManualRecord(wallet.id, {
		title: "Tteokbokki",
		datetime: "2026-10-12T12:00",
		amount: -5,
		currency: "KRW",
		native_amount: -5500,
		category_id: IDS.categories.dining,
		description: null,
		people: [],
		location: null,
		to_location: null,
		treatment: { kind: "category" },
		monthly_budget: { kind: "category" },
	})
	const saved = await getRecord(record.id)
	expect(saved).toMatchObject({ amount: -5, is_incomplete: false })
	expect(saved.statements).toMatchObject([
		{
			amount: -5,
			currency: "KRW",
			native_amount: -5500,
			allocable_amount: 0,
			pivot: { amount: -5 },
		},
	])
	expect(await getAccount(wallet.id)).toMatchObject({
		balance: 95,
		currencies: [{ native_amount: 104500 }],
	})

	const id = saved.statements[0].id
	const input = pendingInput({
		account_id: wallet.id,
		amount: -6,
		currency: "KRW",
		native_amount: -6600,
	})
	await updateStatement(id, input)
	expect(await getAccount(wallet.id)).toMatchObject({
		balance: 94,
		currencies: [{ native_amount: 103400 }],
	})
	expect((await getRecord(record.id)).amount).toBe(-5)
})

test("Currencies: a Statement in one needs both amounts on one side of zero, keeps it on another Account, and drops it in SGD", async () => {
	const wallet = await createManualAccount({ name: "Wallet", balance: 0 })
	const cash = await createManualAccount({ name: "Cash", balance: 0 })
	const input = (amount: number, native_amount?: number) =>
		pendingInput({ account_id: wallet.id, amount, currency: "KRW", native_amount })
	expect(await refused(createStatement(input(-5)))).toEqual(["native_amount"])
	expect(await refused(createStatement(input(-5, 0)))).toEqual(["native_amount"])
	expect(await refused(createStatement(input(0, -5500)))).toEqual(["amount"])
	expect(await refused(createStatement(input(5, -5500)))).toEqual(["amount"])
	expect(
		await refused(createStatement({ ...input(-5, -5500), currency: "XXX" as "KRW" })),
	).toEqual(["currency"])

	const { id } = await createStatement(input(-5, -5500))
	await updateStatement(id, { ...input(-5, -5500), account_id: cash.id })
	expect(await getAccount(cash.id)).toMatchObject({
		balance: -5,
		currencies: [{ currency: "KRW", amount: -5, native_amount: -5500 }],
	})
	expect((await getAccount(wallet.id)).currencies).toBeUndefined()
	await updateStatement(id, pendingInput({ account_id: cash.id, amount: -5 }))
	const stored = await db.statements.get(id)
	expect(stored).not.toHaveProperty("currency")
	expect(stored).not.toHaveProperty("native_amount")
	expect((await getAccount(cash.id)).currencies).toBeUndefined()
})

test("replacement suggestion counts: match ranked totals across exact amounts, similarity, history and exclusions", async () => {
	expect(await suggestedReplacementCounts([])).toEqual({})

	const outgoing = await placeholder({ description: "Orchid coffee", amount: -20 })
	const incoming = await placeholder({ description: "Shop refund", amount: 30 })
	const otherAccount = await placeholder({
		account_id: "other",
		description: "Orchid coffee",
		amount: -20,
	})
	await record(-10, [{ statementId: outgoing, amount: -10 }], "Koufu Lunch")
	await record(-5, [{ statementId: outgoing, amount: -5 }], "Extra")
	await imported(
		row("past-history-a", { description: "NETS QR KOUFU PTE LTD", amount: -8 }),
		row("past-history-b", { description: "NETS QR BAKERY PTE LTD", amount: -8 }),
		row("zero-pending", { description: "Orchid coffee", amount: 0, is_pending: 1 }),
		row("zero-confirmed", { description: "Orchid coffee", amount: 0 }),
		row("zero-refund", { description: "Shop refund", amount: 0 }),
		row("exact-cents", { description: "Unrelated shop", amount: -20.009 }),
		row("off-cents", { description: "Unrelated shop", amount: -20.01 }),
		row("similar-fit", { description: "Orchid coffee", amount: -25 }),
		row("similar-small", { description: "Orchid coffee", amount: -12 }),
		row("history-fit", { description: "NETS QR KOUFU PTE LTD", amount: -18 }),
		row("allocated-copy", { description: "Orchid coffee", amount: -20 }),
		row("allocated-fit", { description: "Orchid coffee", amount: -25 }),
		row("opposite", { description: "Orchid coffee", amount: 20 }),
		row("refund-fit", { description: "Shop refund", amount: 30 }),
		row("refund-out", { description: "Shop refund", amount: -30 }),
		row("other-fit", { account_id: "other", description: "Orchid coffee", amount: -20 }),
	)
	await record(-8, [{ statementId: "past-history-a", amount: -8 }], "koufu lunch")
	await record(-8, [{ statementId: "past-history-b", amount: -8 }], "koufu lunch")
	await record(-20, [{ statementId: "allocated-copy", amount: -20 }])
	await record(-25, [{ statementId: "allocated-fit", amount: -25 }])

	const counts = await suggestedReplacementCounts([
		outgoing,
		"missing",
		"exact-cents",
		outgoing,
		incoming,
		otherAccount,
		"zero-pending",
	])
	expect(counts).toEqual({
		[outgoing]: 4,
		[incoming]: 1,
		[otherAccount]: 1,
		"zero-pending": 2,
	})
	expect(Object.keys(counts)).toEqual([outgoing, incoming, otherAccount, "zero-pending"])
	for (const id of [outgoing, incoming, otherAccount, "zero-pending"]) {
		expect(counts[id]).toBe((await replacementCandidates(id)).total)
	}
})

test("replacement suggestion counts: live queries refresh when Statements, Allocations or historical Record titles change", async () => {
	const p = await placeholder({ description: "Lunch note", amount: -20 })
	await record(-10, [{ statementId: p, amount: -10 }], "Koufu lunch")
	await imported(row("past", { description: "NETS QR KOUFU PTE LTD", amount: -8 }))
	const historyRecord = await record(-8, [{ statementId: "past", amount: -8 }], "Other meal")

	const first: Record<string, number>[] = []
	const second: Record<string, number>[] = []
	const wakes: Array<() => boolean> = []
	const waitFor = (history: Record<string, number>[], expected: number) =>
		new Promise<void>((resolve, reject) => {
			const check = () => {
				if (history.at(-1)?.[p] !== expected) return false
				clearTimeout(timer)
				resolve()
				return true
			}
			const timer = setTimeout(
				() => reject(new Error(`expected ${expected}, saw ${JSON.stringify(history)}`)),
				1000,
			)
			if (!check()) wakes.push(check)
		})
	const notify = () => {
		for (let i = wakes.length - 1; i >= 0; i--) {
			const wake = wakes[i]
			if (wake && wake()) wakes.splice(i, 1)
		}
	}
	const sub1 = liveQuery(() => suggestedReplacementCounts([p])).subscribe(counts => {
		first.push(counts)
		notify()
	})
	const sub2 = liveQuery(() => suggestedReplacementCounts([p])).subscribe(counts => {
		second.push(counts)
		notify()
	})
	try {
		await Promise.all([waitFor(first, 0), waitFor(second, 0)])

		await imported(row("exact", { description: "Unrelated", amount: -20 }))
		await Promise.all([waitFor(first, 1), waitFor(second, 1)])

		await record(-20, [{ statementId: "exact", amount: -20 }])
		await Promise.all([waitFor(first, 0), waitFor(second, 0)])

		await imported(row("koufu", { description: "NETS QR KOUFU PTE LTD", amount: -12 }))
		await db.records.update(historyRecord, { title: "Koufu Lunch" })
		await Promise.all([waitFor(first, 1), waitFor(second, 1)])

		await record(-5, [{ statementId: p, amount: -5 }], "Extra")
		await Promise.all([waitFor(first, 0), waitFor(second, 0)])
	} finally {
		sub1.unsubscribe()
		sub2.unsubscribe()
	}
})

test("Statement filters: pure snapshots equal database filters on every recorded workspace", async () => {
	const base = recorded as Baseline
	for (const [name, data] of Object.entries(workspaces())) {
		await seed(data)
		const statements = await listStatements()
		const original = structuredClone(statements)
		for (const call of base.workspaces[name]) {
			if (call.method !== "listStatements") continue
			const filters = (call.args[0] ?? {}) as StatementFilters
			if (filters.ids || filters.exclude_ids) continue
			expect({
				workspace: name,
				filter: call.name,
				rows: filterStatements(statements, filters),
			}).toEqual({ workspace: name, filter: call.name, rows: await listStatements(filters) })
		}
		expect(statements).toEqual(original)
	}
})
