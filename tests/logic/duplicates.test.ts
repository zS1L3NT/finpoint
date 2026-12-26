import { beforeEach, expect, test } from "bun:test"
import { db, type StatementRow } from "@/data/db"
import { exportData } from "@/data/export-import"
import {
	dismissDuplicatePair,
	dismissedDuplicatePairs,
	duplicateGroups,
	duplicateReview,
	fixDuplicates,
	restoreDuplicatePair,
} from "@/logic/duplicates"
import { getRecord } from "@/logic/records"
import { replacementCandidates, replacePendingStatement } from "@/logic/replacements"
import { deleteStatement, getStatement, listStatements } from "@/logic/statements"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { validationFields as refused } from "../support/validation-errors"

workspace("empty")

const SHENG_SIONG = "DEBIT PURCHASE xx-7962 SHENG SIONG SUPERMARKET -S 03/10/26"
const statement = (
	id: string,
	description = SHENG_SIONG,
	overrides: Partial<StatementRow> = {},
): StatementRow => ({
	id,
	description,
	account_id: "a",
	amount: -10,
	datetime: "2026-10-03 12:00",
	index: 0,
	is_pending: 0,
	...overrides,
})
const add = (...rows: StatementRow[]) => db.statements.bulkAdd(rows)
/** Earlier PayNow payments to other recipients, so bank boilerplate weighs as little as it does
 * in a real workspace and the recipient decides. */
const payees = () =>
	add(
		..."ALPHA BRAVO CHARLIE DELTA ECHO FOXTROT GOLF HOTEL INDIA JULIET KILO LIMA NOVEMBER OSCAR PAPA QUEBEC ROMEO SIERRA TANGO VICTOR"
			.split(" ")
			.map((name, i) =>
				statement(`payee-${i}`, `FAST PAYMENT OTHR via PayNow-UEN to ${name} PTE.`, {
					datetime: `2026-09-${String(i + 1).padStart(2, "0")} 12:00`,
				}),
			),
	)
const grouped = async () => (await duplicateGroups()).map(g => g.statements.map(s => s.id))
const lunch = (amount: number, allocations: { statementId: string; amount: number }[]) =>
	createRecord({
		title: "Lunch",
		amount,
		datetime: "2026-10-03T12:00",
		categoryId: "c",
		allocations,
	})
const allocationsOf = async (record: string) =>
	(await getRecord(record)).statements.map(s => [s.id, s.pivot.amount])

const ids = async () => (await listStatements()).map(s => s.id).sort()

beforeEach(async () => {
	await db.accounts.bulkAdd([
		{ id: "a", name: "FRANK", opening_balance: 0, closed_at: null, bank: "OCBC" },
		{ id: "b", name: "360", opening_balance: 0, closed_at: null, bank: "OCBC" },
	])
	await db.categories.add({
		id: "c",
		name: "Food",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

test("Fix Duplicates and Replace Pending: both rank reworded bank text with the Statement similarity model (D-082)", async () => {
	await payees()
	await add(
		statement(
			"kept",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 via PayNow-UEN to DSE SERVICE PTE.",
		),
		statement(
			"reordered",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 to DSE SERVICE PTE.via PayNow-UEN",
		),
		statement(
			"other",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 to OTHER SERVICE PTE.via PayNow-UEN",
		),
		statement("pending", "dse service", { is_pending: 1, datetime: "2026-10-04 12:00" }),
		statement("same-amount", "NETS QR DING JI 91594501", { datetime: "2026-10-04 12:00" }),
	)
	expect(await grouped()).toEqual([["kept", "reordered"]])
	// A handwritten placeholder finds the bank text that names it first, ahead of an exact-amount
	// stranger, though neither description equals it.
	const ranked = (await replacementCandidates("pending")).data.map(c => c.id)
	expect(ranked.slice(0, 2).sort()).toEqual(["kept", "reordered"])
	expect(ranked.slice(2, 4)).toEqual(["other", "same-amount"])
})

test("Duplicate flag: survives list filtering, clears when a pair is separated or fixed, and returns when restored", async () => {
	await add(
		statement("a"),
		statement("b", "DEBIT PURCHASE xx-7962 SHENG SIONG SUPERMARKET -S03/10/26"),
		statement("pending", SHENG_SIONG, { is_pending: 1, datetime: "2026-10-04 12:00" }),
		statement("unrelated", "COFFEE GARDEN"),
	)
	const filtered = await listStatements({ query: "-S 03", is_pending: false })
	expect(filtered.map(s => [s.id, s.is_duplicate])).toEqual([["a", true]])
	expect((await getStatement("b")).is_duplicate).toBe(true)
	expect((await getStatement("pending")).is_duplicate).toBe(false)
	expect((await getStatement("unrelated")).is_duplicate).toBe(false)
	await dismissDuplicatePair("a", "b")
	expect((await listStatements()).every(s => !s.is_duplicate)).toBe(true)
	await restoreDuplicatePair("a", "b")
	expect((await getStatement("a")).is_duplicate).toBe(true)
	await fixDuplicates({ keep_id: "a", delete_ids: ["b"] })
	expect((await getStatement("a")).is_duplicate).toBe(false)
	expect(await ids()).toEqual(["a", "pending", "unrelated"])
})

test("Duplicates: spacing-only differences group, and dismissing one pair hides only that pair", async () => {
	await add(
		statement("a"),
		statement("b", "DEBIT PURCHASE xx-7962 SHENG SIONG SUPERMARKET -S03/10/26"),
		statement("c"),
	)
	expect((await duplicateGroups())[0]?.pairs).toHaveLength(3)
	await dismissDuplicatePair("b", "a")
	expect((await duplicateGroups())[0]?.pairs).toEqual([
		["a", "c"],
		["b", "c"],
	])
	expect((await dismissedDuplicatePairs()).map(p => p.statements.map(s => s.id))).toEqual([
		["a", "b"],
	])
	await dismissDuplicatePair("a", "b")
	expect(await dismissedDuplicatePairs()).toHaveLength(1)
	await restoreDuplicatePair("b", "a")
	expect((await duplicateGroups())[0]?.pairs).toHaveLength(3)
	expect(await dismissedDuplicatePairs()).toEqual([])
})

test("Duplicates: reordered PayNow wording matches, while a conflicting reference or recipient does not", async () => {
	await payees()
	await add(
		statement(
			"a",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 via PayNow-UEN to DSE SERVICE PTE.",
		),
		statement(
			"b",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 to DSE SERVICE PTE.via PayNow-UEN",
		),
		statement(
			"c",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877607BNTV4A0 to DSE SERVICE PTE.via PayNow-UEN",
		),
		statement(
			"d",
			"FAST PAYMENT OTHR-EPOSSP SNLR0877606BNTV4A0 to OTHER SERVICE PTE.via PayNow-UEN",
		),
		statement("e", "NETS QR DING JI NETS QR PURCHASE 91594501"),
	)
	expect(await grouped()).toEqual([["a", "b"]])
})

test("Duplicates: mixed references and a payment method moved to the end, as exported, still match", async () => {
	await add(
		statement(
			"a",
			"FAST PAYMENT OTHR-EPOSSPSNLR0877606BNTV4A0 via PayNow-UEN to DSE SERVICE PTE.",
		),
		statement(
			"b",
			"FAST PAYMENT OTHR-EPOSSPSNLR0877606BNTV4A0 to DSE SERVICE PTE.via PayNow-UEN",
		),
		statement("c", "FAST PAYMENT OTHR-OTHR to YEX KWXX WAX (QXvia PayNow-Mobile"),
		statement("d", "FAST PAYMENT OTHR-OTHR via PayNow-Mobile to YEX KWXX WAX (QX"),
	)
	expect((await grouped()).sort()).toEqual([
		["a", "b"],
		["c", "d"],
	])
})

test("Duplicates: an added word still matches, while a different recipient does not", async () => {
	await payees()
	await add(
		statement("a", "FAST PAYMENT OTHR via PayNow-UEN to DSE MOBILE SERVICE PTE."),
		statement("b", "FAST PAYMENT OTHR via PayNow-UEN to DSE SERVICE PTE."),
		statement("c", "FAST PAYMENT OTHR via PayNow-UEN to ABC SERVICE PTE."),
	)
	expect(await grouped()).toEqual([["a", "b"]])
})

test("Duplicates: reference codes, dates and numeric sequences are not words that can be reordered", async () => {
	await add(
		statement("ref-a", "FAST PAYMENT OTHR AB12CD34 via PayNow-UEN to DSE SERVICE PTE."),
		statement("ref-b", "FAST PAYMENT OTHR CD34AB12 via PayNow-UEN to DSE SERVICE PTE."),
		statement("date-a", "DEBIT PURCHASE SHENG SIONG -S 03/10/26", { amount: -11 }),
		statement("date-b", "DEBIT PURCHASE SHENG SIONG -S 10/03/26", { amount: -11 }),
		statement("short-a", "FAST PAYMENT AB12 via PayNow-UEN to DSE SERVICE", { amount: -12 }),
		statement("short-b", "FAST PAYMENT 12AB via PayNow-UEN to DSE SERVICE", { amount: -12 }),
		statement("seq-a", "FAST PAYMENT OTHR REF 1234-5678 via PayNow-UEN to DSE SERVICE PTE.", {
			amount: -13,
		}),
		statement("seq-b", "FAST PAYMENT OTHR REF 5678-1234 via PayNow-UEN to DSE SERVICE PTE.", {
			amount: -13,
		}),
	)
	expect(await duplicateGroups()).toEqual([])
})

test("Duplicates: generic bank wording alone is only a weak match", async () => {
	await add(
		statement("a", "FAST PAYMENT OTHR via PayNow-UEN"),
		statement("b", "FAST PAYMENT OTHR PayNow-UEN via"),
	)
	expect(await duplicateGroups()).toEqual([])
	expect((await duplicateGroups(true)).map(g => g.statements.map(s => s.id))).toEqual([
		["a", "b"],
	])
})

test("Duplicates: other days, Accounts or amounts are never duplicates, and fixing such a pair is refused", async () => {
	await add(
		statement("a"),
		statement("b", SHENG_SIONG, { is_pending: 1, datetime: "2026-10-05 12:00" }),
		statement("c", SHENG_SIONG, { datetime: "2026-10-04 12:00" }),
		statement("d", SHENG_SIONG, { account_id: "b" }),
		statement("e", SHENG_SIONG, { amount: 10 }),
	)
	expect(await duplicateGroups()).toEqual([])
	expect(await duplicateGroups(true)).toEqual([])
	for (const other of ["b", "c", "d", "e"]) {
		expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: [other] }))).toEqual([
			"statements",
		])
		expect(await refused(dismissDuplicatePair("a", other))).toEqual(["statements"])
	}
	expect(await ids()).toEqual(["a", "b", "c", "d", "e"])
})

test("Fix Duplicates: moves Allocations to the kept Statement without changing it or the Record, and clears its dismissals", async () => {
	await add(
		statement("a", "Chosen imported description", { index: 5, datetime: "2026-10-03 08:55" }),
		statement("b"),
	)
	await dismissDuplicatePair("a", "b")
	const record = await lunch(-10, [{ statementId: "b", amount: -7 }])
	const kept = await getStatement("a")
	const before = await getRecord(record)

	await fixDuplicates({ keep_id: "a", delete_ids: ["b"] })

	expect(await ids()).toEqual(["a"])
	const after = await getStatement("a")
	expect({
		...after,
		records: undefined,
		allocable_amount: undefined,
		allocation_count: undefined,
		is_unallocated: undefined,
	}).toEqual({
		...kept,
		records: undefined,
		allocable_amount: undefined,
		allocation_count: undefined,
		is_unallocated: undefined,
	})
	expect(after).toMatchObject({ allocable_amount: -3, allocation_count: 1 })
	expect(await getRecord(record)).toMatchObject({
		title: before.title,
		amount: -10,
		datetime: before.datetime,
	})
	expect(await allocationsOf(record)).toEqual([["a", -7]])
	expect(await dismissedDuplicatePairs()).toEqual([])
	expect((await exportData()).tables.duplicate_dismissals).toEqual([])
})

test("Fix Duplicates: an allocated kept Statement wins, and a Record that held half its amount on the removed one turns Mismatch", async () => {
	await add(statement("a"), statement("b"))
	const record = await lunch(-10, [
		{ statementId: "a", amount: -5 },
		{ statementId: "b", amount: -5 },
	])
	expect((await getRecord(record)).is_incomplete).toBe(false)
	await fixDuplicates({ keep_id: "a", delete_ids: ["b"] })
	expect(await allocationsOf(record)).toEqual([["a", -5]])
	expect((await getRecord(record)).is_incomplete).toBe(true)
})

test("Fix Duplicates: several allocated duplicates need a chosen source, and an invalid one changes nothing", async () => {
	await add(statement("a"), statement("b"), statement("c"))
	const fromB = await lunch(-10, [{ statementId: "b", amount: -10 }])
	const fromC = await lunch(-10, [{ statementId: "c", amount: -10 }])
	expect((await duplicateGroups())[0]?.allocationCounts).toEqual({ a: 0, b: 1, c: 1 })

	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b", "c"] }))).toEqual([
		"allocation_source_id",
	])
	expect(await ids()).toEqual(["a", "b", "c"])
	expect(
		await refused(
			fixDuplicates({ keep_id: "a", delete_ids: ["b", "c"], allocation_source_id: "x" }),
		),
	).toEqual(["allocation_source_id"])
	// Allocations that no longer fit the kept Statement (seeded: the editor never saves these).
	await db.allocations.put({ statement_id: "b", record_id: fromB, amount: -11 })
	expect(
		await refused(
			fixDuplicates({ keep_id: "a", delete_ids: ["b", "c"], allocation_source_id: "b" }),
		),
	).toEqual(["allocation_source_id"])
	expect(await ids()).toEqual(["a", "b", "c"])
	expect(await allocationsOf(fromB)).toEqual([["b", -11]])

	await fixDuplicates({ keep_id: "a", delete_ids: ["b", "c"], allocation_source_id: "c" })
	expect(await ids()).toEqual(["a"])
	expect(await allocationsOf(fromC)).toEqual([["a", -10]])
	expect(await allocationsOf(fromB)).toEqual([])
})

test("Fix Duplicates: a stale selection, a wrong-direction Allocation or a bad request changes nothing", async () => {
	await add(statement("a"), statement("b"))
	const record = await lunch(-10, [{ statementId: "b", amount: -10 }])
	// A refund-direction Allocation on a payment (seeded) cannot move onto the kept Statement.
	await db.allocations.put({ statement_id: "b", record_id: record, amount: 10 })
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b"] }))).toEqual([
		"allocation_source_id",
	])
	expect(await allocationsOf(record)).toEqual([["b", 10]])
	await db.allocations.put({ statement_id: "b", record_id: record, amount: -10 })

	expect(
		await refused(
			fixDuplicates({ keep_id: "a", delete_ids: ["b"], allocation_source_id: "missing" }),
		),
	).toEqual(["allocation_source_id"])
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["missing"] }))).toEqual([
		"statements",
	])
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b", "b"] }))).toEqual([
		"delete_ids",
	])
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["a"] }))).toEqual([
		"delete_ids",
	])
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: [] }))).toEqual(["delete_ids"])
	await db.statements.update("b", { datetime: "2026-10-04 12:00" })
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b"] }))).toEqual([
		"statements",
	])
	expect(await ids()).toEqual(["a", "b"])
	expect(await allocationsOf(record)).toEqual([["b", -10]])
})

test("Duplicates: each group reports how many Allocations each Statement has", async () => {
	await add(statement("a"), statement("b"))
	await lunch(-4, [{ statementId: "b", amount: -4 }])
	await lunch(-6, [{ statementId: "b", amount: -6 }])
	expect((await duplicateGroups())[0]?.allocationCounts).toEqual({ a: 0, b: 2 })
})

test("Pending Statement: replacing or deleting it removes its dismissed pairs", async () => {
	await add(
		statement("a"),
		statement("p", SHENG_SIONG, { is_pending: 1 }),
		statement("q", SHENG_SIONG, { is_pending: 1 }),
	)
	await dismissDuplicatePair("a", "p")
	await dismissDuplicatePair("a", "q")
	await replacePendingStatement("a", "p")
	expect((await exportData()).tables.duplicate_dismissals).toEqual([
		{ statement_id: "a", other_statement_id: "q" },
	])
	await deleteStatement("q")
	expect((await exportData()).tables.duplicate_dismissals).toEqual([])
})

test("Duplicates: groups list the newest day first, and two groups on one day keep their own pairs", async () => {
	await payees()
	const paynow = "FAST PAYMENT OTHR via PayNow-UEN to DSE SERVICE PTE."
	await add(
		statement("old-a", SHENG_SIONG, { datetime: "2026-10-01 09:00" }),
		statement("old-b", SHENG_SIONG, { datetime: "2026-10-01 18:00" }),
		statement("new-a"),
		statement("new-b"),
		statement("pay-a", paynow),
		statement("pay-b", paynow),
	)
	const groups = await duplicateGroups()
	expect(groups.map(g => g.statements.map(s => s.id))).toEqual([
		["new-a", "new-b"],
		["pay-a", "pay-b"],
		["old-a", "old-b"],
	])
	expect(groups.map(g => g.pairs)).toEqual([
		[["new-a", "new-b"]],
		[["pay-a", "pay-b"]],
		[["old-a", "old-b"]],
	])
})

test("Duplicates: a pair can be dismissed only between two different imported Statements, and a pair whose Statement is gone is not listed", async () => {
	await add(
		statement("a"),
		statement("b"),
		statement("p", SHENG_SIONG, { is_pending: 1 }),
		statement("q", SHENG_SIONG, { is_pending: 1 }),
	)
	expect(await refused(dismissDuplicatePair("a", "a"))).toEqual(["statements"])
	expect(await refused(dismissDuplicatePair("p", "q"))).toEqual(["statements"])
	expect(await refused(dismissDuplicatePair("gone", "a"))).toEqual(["statements"])
	expect(await refused(dismissDuplicatePair("a", "gone"))).toEqual(["statements"])
	expect(await refused(dismissDuplicatePair(" ", "a"))).toEqual(["statement_id"])
	expect(await dismissedDuplicatePairs()).toEqual([])
	// A pair left behind by an older version, naming a Statement that no longer exists.
	await db.duplicate_dismissals.add({ statement_id: "a", other_statement_id: "zz" })
	expect(await dismissedDuplicatePairs()).toEqual([])
})

test("Duplicate review: shows the chosen Statements with their Allocations and the Records behind them", async () => {
	await add(statement("a"), statement("b"))
	const record = await lunch(-10, [{ statementId: "b", amount: -10 }])
	const review = await duplicateReview(["a", "b", "gone"])
	expect(review.statements.map(s => s.id)).toEqual(["a", "b"])
	expect(review.allocations).toEqual([{ statement_id: "b", record_id: record, amount: -10 }])
	expect(review.records.map(r => r?.title)).toEqual(["Lunch"])
})

test("Fix Duplicates: an allocated kept Statement may be named as the source, any other source is refused, and every removed Statement must still match", async () => {
	await add(
		statement("a"),
		statement("b"),
		statement("c"),
		statement("late", SHENG_SIONG, { datetime: "2026-10-04 12:00" }),
	)
	const kept = await lunch(-10, [{ statementId: "a", amount: -10 }])
	await lunch(-10, [{ statementId: "b", amount: -10 }])
	expect(
		await refused(
			fixDuplicates({ keep_id: "a", delete_ids: ["b"], allocation_source_id: "b" }),
		),
	).toEqual(["allocation_source_id"])
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["c", "late"] }))).toEqual([
		"statements",
	])
	expect(await ids()).toEqual(["a", "b", "c", "late"])
	await fixDuplicates({ keep_id: "a", delete_ids: ["b", "c"], allocation_source_id: "a" })
	expect(await ids()).toEqual(["a", "late"])
	expect(await allocationsOf(kept)).toEqual([["a", -10]])
})

test("Fix Duplicates: Allocations that together exceed the kept Statement, or a zero one, are refused", async () => {
	await add(statement("a"), statement("b"))
	const first = await lunch(-6, [{ statementId: "b", amount: -6 }])
	const second = await lunch(-4, [{ statementId: "b", amount: -4 }])
	// Seeded past what the editor allows: -6 and -5 is more than the kept -10.
	await db.allocations.put({ statement_id: "b", record_id: second, amount: -5 })
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b"] }))).toEqual([
		"allocation_source_id",
	])
	await db.allocations.put({ statement_id: "b", record_id: second, amount: 0 })
	expect(await refused(fixDuplicates({ keep_id: "a", delete_ids: ["b"] }))).toEqual([
		"allocation_source_id",
	])
	await db.allocations.put({ statement_id: "b", record_id: second, amount: -4 })
	await fixDuplicates({ keep_id: "a", delete_ids: ["b"] })
	expect([...(await allocationsOf(first)), ...(await allocationsOf(second))]).toEqual([
		["a", -6],
		["a", -4],
	])
})

const GRAB = "GRAB RIDE SINGAPORE"
const waiting = (id: string, description = GRAB, overrides: Partial<StatementRow> = {}) =>
	statement(id, description, { is_pending: 1, ...overrides })
const flagged = async () =>
	(await listStatements())
		.filter(s => s.is_duplicate)
		.map(s => s.id)
		.sort()

test("Duplicates: a Pending Statement and its confirmed copy are both flagged, up to five days later and never earlier", async () => {
	await add(waiting("p"), statement("c", "Grab Ride, Singapore"))
	for (const [day, ids] of [
		["2026-10-02", []],
		["2026-10-03", ["c", "p"]],
		["2026-10-08", ["c", "p"]],
		["2026-10-09", []],
	] as const) {
		await db.statements.update("c", { datetime: `${day} 00:00` })
		expect(await flagged()).toEqual([...ids])
	}
})

test("Duplicates: a Pending Statement is not flagged against another amount, currency, Account, shop or reference, generic text, or another Pending one", async () => {
	await add(waiting("p"), statement("c", GRAB))
	expect(await flagged()).toEqual(["c", "p"])
	const fits = await db.statements.get("c")
	for (const change of [
		{ amount: -10.01 },
		{ amount: 10 },
		{ currency: "USD", native_amount: -10 },
		{ account_id: "b" },
		{ description: "COFFEE GARDEN" },
		{ is_pending: 1 },
	] satisfies Partial<StatementRow>[]) {
		await db.statements.update("c", change)
		expect(await flagged()).toEqual([])
		if (fits) await db.statements.put(fits)
	}
	await db.statements.update("p", { description: "GRAB RIDE SINGAPORE 7712" })
	expect(await flagged()).toEqual([])
	await db.statements.update("c", { description: "GRAB RIDE SINGAPORE 7712" })
	expect(await flagged()).toEqual(["c", "p"])
	await db.statements.where("id").anyOf("p", "c").modify({ description: "FAST PAYMENT OTHR" })
	expect(await flagged()).toEqual([])
})

test("Duplicates: a short note on a Pending Statement matches bank text that holds all of it", async () => {
	await add(
		waiting("p", "Grab ride"),
		statement("c", "GRAB RIDE 7712 SINGAPORE CONTACTLESS PURCHASE BUGIS JUNCTION"),
	)
	expect(await flagged()).toEqual(["c", "p"])
	await db.statements.update("p", { description: "Grab ride with Alex" })
	expect(await flagged()).toEqual([])
})

test("Duplicates: foreign copies pair on what was paid, even when their base values differ", async () => {
	const usd = { currency: "USD", native_amount: -8 } as const
	await add(waiting("p", GRAB, { ...usd, amount: -10.4 }), statement("c", GRAB, usd))
	expect(await grouped()).toEqual([["c", "p"]])
	await db.statements.update("c", { native_amount: -9 })
	expect(await grouped()).toEqual([])
})

test("Duplicates: bank text reworded once a payment is confirmed still matches its Pending Statement", async () => {
	await payees()
	await add(
		waiting("p", "FAST PAYMENT OTHR via PayNow-UEN to DSE MOBILE SERVICE PTE."),
		statement("c", "FAST PAYMENT OTHR via PayNow-UEN to DSE SERVICE PTE."),
	)
	expect(await flagged()).toEqual(["c", "p"])
})

test("Duplicates: a Manual Account's Statements are never flagged", async () => {
	await add(waiting("p"), statement("a", GRAB), statement("b", GRAB))
	expect(await flagged()).toEqual(["a", "b", "p"])
	await db.accounts.update("a", { origin: "manual" })
	expect(await flagged()).toEqual([])
})

test("Duplicates: each Pending Statement pairs with one confirmed Statement, the closest in time", async () => {
	await add(
		waiting("morning", GRAB, { datetime: "2026-10-03 09:00" }),
		waiting("night", GRAB, { datetime: "2026-10-03 21:00" }),
		statement("next-day", GRAB, { datetime: "2026-10-04 08:00" }),
		statement("two-days", GRAB, { datetime: "2026-10-05 08:00" }),
		statement("later", GRAB, { datetime: "2026-10-06 08:00" }),
	)
	expect((await duplicateGroups()).flatMap(g => g.pairs).sort()).toEqual([
		["morning", "two-days"],
		["next-day", "night"],
	])
	// A payment marked separate gives way to the next one that could be it.
	await dismissDuplicatePair("night", "next-day")
	expect((await duplicateGroups()).flatMap(g => g.pairs).sort()).toEqual([
		["morning", "next-day"],
		["night", "two-days"],
	])
})

test("Duplicates: a Pending Statement joins the group of two confirmed copies", async () => {
	await add(waiting("p"), statement("a", GRAB), statement("b", GRAB))
	const [group, ...rest] = await duplicateGroups()
	expect(rest).toEqual([])
	expect(group?.statements.map(s => s.id)).toEqual(["a", "b", "p"])
	expect(group?.pairs).toEqual([
		["a", "b"],
		["a", "p"],
	])
})

test("Duplicates: marking a Pending Statement separate clears both flags until it is restored", async () => {
	await add(waiting("p"), statement("c", GRAB, { datetime: "2026-10-05 00:00" }))
	await dismissDuplicatePair("p", "c")
	expect(await flagged()).toEqual([])
	expect((await dismissedDuplicatePairs()).map(p => p.statements.map(s => s.id))).toEqual([
		["c", "p"],
	])
	await restoreDuplicatePair("p", "c")
	expect(await flagged()).toEqual(["c", "p"])
})

test("Duplicates: the same-day check lists a Pending Statement beside a confirmed one with any description, never with only Pending ones", async () => {
	await add(
		waiting("lunch", "Lunch"),
		statement("shop", "MCDONALDS 4471"),
		statement("next-day", "MCDONALDS 4471", { datetime: "2026-10-04 12:00" }),
		waiting("alone-a", "Taxi", { amount: -20 }),
		waiting("alone-b", "Taxi", { amount: -20 }),
	)
	expect(await duplicateGroups()).toEqual([])
	expect((await duplicateGroups(true)).map(g => g.statements.map(s => s.id))).toEqual([
		["shop", "lunch"],
	])
})

test("Fix Duplicates: keeping the confirmed copy carries the Pending Statement's Allocations over", async () => {
	await add(waiting("p"), statement("c", GRAB, { datetime: "2026-10-05 00:00" }))
	const record = await lunch(-10, [{ statementId: "p", amount: -10 }])
	expect((await getRecord(record)).is_incomplete).toBe(true)
	await fixDuplicates({ keep_id: "c", delete_ids: ["p"] })
	expect(await ids()).toEqual(["c"])
	expect(await allocationsOf(record)).toEqual([["c", -10]])
	expect((await getRecord(record)).is_incomplete).toBe(false)
})

test("Fix Duplicates: a Pending Statement is never the one kept", async () => {
	await add(waiting("p"), waiting("q"), statement("c", GRAB))
	for (const other of ["c", "q"])
		expect(await refused(fixDuplicates({ keep_id: "p", delete_ids: [other] }))).toEqual([
			"statements",
		])
	expect(await ids()).toEqual(["c", "p", "q"])
})
