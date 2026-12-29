import { beforeEach, expect, spyOn, test } from "bun:test"
import { liveQuery } from "dexie"
import { db, type StatementRow } from "@/data/db"
import {
	dismissDuplicatePair,
	dismissedDuplicatePairs,
	duplicateGroups,
	restoreDuplicatePair,
} from "@/logic/duplicates"
import { getRecord } from "@/logic/records"
import {
	replacementCandidates,
	replacementReview,
	replacePendingStatement,
	separateBankCopy,
	suggestedReplacementCounts,
} from "@/logic/replacements"
import { getStatement, listStatements } from "@/logic/statements"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { validationFields as refused } from "../support/validation-errors"

workspace("empty")

const GRAB = "GRAB RIDE SINGAPORE"
const bank = (
	id: string,
	description = GRAB,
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
const waiting = (id: string, description = GRAB, overrides: Partial<StatementRow> = {}) =>
	bank(id, description, { is_pending: 1, ...overrides })
const add = (...rows: StatementRow[]) => db.statements.bulkAdd(rows)
const pairs = async () =>
	Object.fromEntries(
		(await listStatements()).flatMap(s => (s.pending_pair ? [[s.id, s.pending_pair]] : [])),
	)
const lunch = (title: string, statementId: string, amount = -10) =>
	createRecord({
		title,
		amount,
		datetime: "2026-10-03T12:00",
		categoryId: "c",
		allocations: [{ statementId, amount }],
	})
const allocationsOf = async (record: string) =>
	(await getRecord(record)).statements.map(s => [s.id, s.pivot.amount])
const ids = async () => (await listStatements()).map(s => s.id).sort()

beforeEach(async () => {
	await db.accounts.bulkAdd([
		{ id: "a", name: "Everyday", opening_balance: 0, closed_at: null, bank: "DBS" },
		{ id: "b", name: "Savings", opening_balance: 0, closed_at: null, bank: "OCBC" },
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

test("Bank copy: a Pending Statement pairs with a confirmed one up to five days later and never earlier", async () => {
	await add(waiting("p"), bank("c", "Grab Ride, Singapore"))
	for (const [day, found] of [
		["2026-10-02", {}],
		["2026-10-03", { c: "p", p: "p" }],
		["2026-10-08", { c: "p", p: "p" }],
		["2026-10-09", {}],
	] as const) {
		await db.statements.update("c", { datetime: `${day} 00:00` })
		expect(await pairs()).toEqual({ ...found })
	}
})

test("Bank copy: another amount, currency, Account, shop or reference, generic text, or another Pending Statement never pairs", async () => {
	await add(waiting("p"), bank("c"))
	expect(await pairs()).toEqual({ c: "p", p: "p" })
	for (const change of [
		{ amount: -10.01 },
		{ amount: 10 },
		{ currency: "USD", native_amount: -10 },
		{ account_id: "b" },
		{ description: "COFFEE GARDEN" },
		{ is_pending: 1 },
	] satisfies Partial<StatementRow>[]) {
		await db.statements.put({ ...bank("c"), ...change })
		expect(await pairs()).toEqual({})
	}
	await db.statements.put(bank("c"))
	await db.statements.update("p", { description: `${GRAB} 7712` })
	expect(await pairs()).toEqual({})
	await db.statements.update("c", { description: `${GRAB} 1277` })
	expect(await pairs()).toEqual({})
	await db.statements.update("c", { description: `${GRAB} 7712` })
	expect(await pairs()).toEqual({ c: "p", p: "p" })
	await db.statements.where("id").anyOf("p", "c").modify({ description: "FAST PAYMENT OTHR" })
	expect(await pairs()).toEqual({})
})

test("Bank copy: a short note pairs when the bank's text holds every word of it", async () => {
	await add(
		waiting("p", "Grab ride"),
		bank("c", "GRAB RIDE 7712 SINGAPORE CONTACTLESS PURCHASE BUGIS JUNCTION"),
	)
	expect(await pairs()).toEqual({ c: "p", p: "p" })
	await db.statements.update("p", { description: "Grab ride with Alex" })
	expect(await pairs()).toEqual({})
})

test("Bank copy: bank text that drops a word once confirmed still pairs", async () => {
	await add(
		..."ALPHA BRAVO CHARLIE DELTA ECHO FOXTROT GOLF HOTEL INDIA JULIET KILO LIMA"
			.split(" ")
			.map((name, i) =>
				bank(`payee-${i}`, `FAST PAYMENT OTHR via PayNow-UEN to ${name} PTE.`, {
					datetime: "2026-09-01 12:00",
				}),
			),
		waiting("p", "FAST PAYMENT OTHR via PayNow-UEN to DSE MOBILE SERVICE PTE."),
		bank("c", "FAST PAYMENT OTHR via PayNow-UEN to DSE SERVICE PTE."),
	)
	expect(await pairs()).toEqual({ c: "p", p: "p" })
})

test("Bank copy: foreign money pairs on what was paid, even when the base values differ", async () => {
	const usd = { currency: "USD", native_amount: -8 } as const
	await add(waiting("p", GRAB, { ...usd, amount: -10.4 }), bank("c", GRAB, usd))
	expect(await pairs()).toEqual({ c: "p", p: "p" })
	await db.statements.update("c", { native_amount: -9 })
	expect(await pairs()).toEqual({})
})

test("Bank copy: each Pending Statement pairs with one confirmed Statement, the nearest in time first", async () => {
	await add(
		waiting("morning", GRAB, { datetime: "2026-10-03 09:00" }),
		waiting("night", GRAB, { datetime: "2026-10-03 21:00" }),
		bank("next-day", GRAB, { datetime: "2026-10-04 08:00" }),
		bank("two-days", GRAB, { datetime: "2026-10-05 08:00" }),
		bank("later", GRAB, { datetime: "2026-10-06 08:00" }),
	)
	expect(await pairs()).toEqual({
		morning: "morning",
		"two-days": "morning",
		night: "night",
		"next-day": "night",
	})
})

test("Bank copy: a pair with a Pending Statement is never a duplicate, and two confirmed copies still are", async () => {
	await add(waiting("p"), bank("x"), bank("y"))
	expect((await duplicateGroups()).map(g => g.statements.map(s => s.id))).toEqual([["x", "y"]])
	expect((await duplicateGroups(true)).map(g => g.statements.map(s => s.id))).toEqual([
		["x", "y"],
	])
	expect(await pairs()).toEqual({ p: "p", x: "p" })
	expect((await listStatements()).find(s => s.id === "p")?.is_duplicate).toBe(false)
})

test("Bank copy: marking the pair not a match clears it, keeps it out of Fix Duplicates, and can be undone", async () => {
	await add(waiting("p"), bank("c"), bank("other", "BOOKSHOP"))
	expect(await refused(separateBankCopy("p", "other"))).toEqual(["statement"])
	await separateBankCopy("p", "c")
	expect(await pairs()).toEqual({})
	expect(await dismissedDuplicatePairs()).toEqual([])
	expect((await replacementCandidates("p")).data.map(c => c.id)).toEqual(["other"])
	const all = (await replacementCandidates("p", { scope: "all" })).data
	expect(all.map(c => [c.id, c.is_separate]).sort()).toEqual([
		["c", true],
		["other", false],
	])
	await restoreDuplicatePair("p", "c")
	expect(await pairs()).toEqual({ c: "p", p: "p" })
	expect(await refused(dismissDuplicatePair("p", "c"))).toEqual(["statements"])
})

test("Replace Pending: the bank copy leads the suggestions, even with Allocations of its own", async () => {
	await add(waiting("p"), bank("a-same-amount", "BOOKSHOP"), bank("c"))
	await lunch("Ride", "c")
	const { data } = await replacementCandidates("p")
	expect(data.map(c => [c.id, c.is_bank_copy, c.can_replace])).toEqual([
		["c", true, true],
		["a-same-amount", false, true],
	])
	expect(await suggestedReplacementCounts(["p"])).toEqual({ p: 2 })
})

test("Replace Pending: a bank copy too small for the Allocations is still listed, with the reason", async () => {
	const usd = { currency: "USD", native_amount: -8 } as const
	await add(waiting("p", GRAB, { ...usd, amount: -10.4 }), bank("c", GRAB, usd))
	await lunch("Ride", "p", -10.4)
	const [copy] = (await replacementCandidates("p")).data
	expect(copy).toMatchObject({ id: "c", is_bank_copy: true, can_replace: false })
	expect(copy?.disabled_reason).toContain("enough capacity")
})

test("Replace Pending: a bank copy with no Allocations takes the Pending Statement's", async () => {
	await add(waiting("p"), bank("c"))
	const record = await lunch("Ride", "p")
	expect(await replacementReview("p", "c")).toMatchObject({
		removes_allocations: false,
		allocated_amount: -10,
		remaining_allocable_amount: 0,
	})
	await replacePendingStatement("c", "p", true)
	expect(await ids()).toEqual(["c"])
	expect(await allocationsOf(record)).toEqual([["c", -10]])
})

test("Replace Pending: a bank copy with its own Allocations keeps them, and the Pending Statement's go only when asked to", async () => {
	await add(waiting("p"), bank("c"))
	const typed = await lunch("Typed", "p")
	const imported = await lunch("Imported", "c", -7)
	expect((await replacementCandidates("p")).data[0]).toMatchObject({ removes_allocations: true })
	expect(await replacementReview("p", "c")).toMatchObject({
		can_replace: true,
		removes_allocations: true,
		allocated_amount: 0,
		remaining_allocable_amount: -3,
	})
	await expect(replacePendingStatement("c", "p")).rejects.toThrow("fully unallocated")
	expect(await ids()).toEqual(["c", "p"])
	expect(await allocationsOf(typed)).toEqual([["p", -10]])

	await replacePendingStatement("c", "p", true)
	expect(await ids()).toEqual(["c"])
	expect(await allocationsOf(imported)).toEqual([["c", -7]])
	expect(await allocationsOf(typed)).toEqual([])
})

test("Replace Pending: an allocated bank copy replaces a Pending Statement that has no Allocations", async () => {
	await add(waiting("p"), bank("c"))
	const record = await lunch("Ride", "c")
	expect(await replacementReview("p", "c")).toMatchObject({
		can_replace: true,
		removes_allocations: false,
	})
	await replacePendingStatement("c", "p")
	expect(await ids()).toEqual(["c"])
	expect(await allocationsOf(record)).toEqual([["c", -10]])
})

test("Replace Pending: an allocated Statement that is not the bank copy is refused, whatever is asked", async () => {
	await add(waiting("p"), bank("c", "BOOKSHOP"))
	await lunch("Typed", "p")
	await lunch("Book", "c")
	await expect(replacePendingStatement("c", "p", true)).rejects.toThrow("fully unallocated")
	expect(await ids()).toEqual(["c", "p"])
})

test("Replace Pending: a copy marked not a match cannot replace while it has Allocations, and stays listed so the mark can be undone", async () => {
	await add(waiting("p"), bank("c"))
	await lunch("Ride", "c")
	await separateBankCopy("p", "c")
	expect((await replacementCandidates("p")).data).toEqual([])
	expect((await replacementCandidates("p", { scope: "all" })).data).toMatchObject([
		{ id: "c", is_separate: true, can_replace: false },
	])
})

test("Bank copy: checking one pair reads the Statements near it, not the whole workspace", async () => {
	await add(
		waiting("p"),
		bank("c"),
		...Array.from({ length: 200 }, (_, i) =>
			bank(`old-${i}`, GRAB, { datetime: "2026-05-01 12:00" }),
		),
	)
	let read = 0
	const count = (row: StatementRow) => {
		read++
		return row
	}
	db.statements.hook("reading", count)
	try {
		await separateBankCopy("p", "c")
	} finally {
		db.statements.hook("reading").unsubscribe(count)
	}
	expect(read).toBeLessThan(10)
})

test("Bank copy: a long history of one amount is narrowed by date before any two Statements are compared", async () => {
	const on = (i: number) => ({
		datetime: `${new Date(Date.UTC(2020, 0, 1 + i * 7)).toISOString().slice(0, 10)} 12:00`,
	})
	await add(
		...Array.from({ length: 200 }, (_, i) => [
			waiting(`p-${i}`, GRAB, on(i)),
			bank(`c-${i}`, GRAB, on(i)),
		]).flat(),
	)
	const parsed = spyOn(Date, "parse")
	try {
		expect(Object.keys(await pairs())).toHaveLength(400)
		expect(parsed.mock.calls.length).toBeLessThan(20_000)
	} finally {
		parsed.mockRestore()
	}
})

test("Bank copy: open previews follow every write that makes, moves or breaks the pair", async () => {
	const PAYEE = "Orchid coffee breakfast lunch"
	await add(waiting("p", PAYEE), bank("other", "BOOKSHOP"))
	const record = await lunch("Ride", "p")
	const seen: Record<string, string | null | undefined> = {}
	const watch = (key: string, read: () => Promise<string | null | undefined>) =>
		liveQuery(read).subscribe(pair => {
			seen[key] = pair
		})
	const open = [
		watch("statement", async () => (await getStatement("p")).pending_pair),
		watch("picked", async () => (await listStatements({ ids: ["p"] }))[0]?.pending_pair),
		watch("record", async () => (await getRecord(record)).statements[0]?.pending_pair),
	]
	const shows = async (pair: string | null) => {
		const expected = { statement: pair, picked: pair, record: pair }
		for (let i = 0; i < 100 && !Bun.deepEquals(seen, expected); i++) await Bun.sleep(10)
		expect(seen).toEqual(expected)
	}
	const corpus = Array.from({ length: 30 }, (_, i) =>
		bank(`corpus-${i}`, "breakfast lunch unrelated", { account_id: "b", amount: -100 - i }),
	)
	try {
		await shows(null)
		await add(bank("c", PAYEE))
		await shows("p")
		for (const [away, back] of [
			[{ datetime: "2026-10-20 12:00" }, { datetime: "2026-10-05 12:00" }],
			[{ amount: -11 }, { amount: -10 }],
			[{ account_id: "b" }, { account_id: "a" }],
			[{ is_pending: 1 }, { is_pending: 0 }],
			[{ description: "BOOKSHOP" }, { description: PAYEE }],
		] satisfies [Partial<StatementRow>, Partial<StatementRow>][]) {
			await db.statements.update("c", away)
			await shows(null)
			await db.statements.update("c", back)
			await shows("p")
		}
		await separateBankCopy("p", "c")
		await shows(null)
		await restoreDuplicatePair("p", "c")
		await shows("p")
		await db.statements.update("c", { description: "Orchid coffee" })
		await shows(null)
		await add(...corpus)
		await shows("p")
		await db.statements.bulkDelete(corpus.map(s => s.id))
		await shows(null)
		await db.statements.update("c", { description: PAYEE })
		await shows("p")
		await db.statements.delete("c")
		await shows(null)
		await expect(
			db.transaction("rw", db.statements, async () => {
				await add(bank("c", PAYEE))
				throw new Error("rolled back")
			}),
		).rejects.toThrow("rolled back")
		await Bun.sleep(50)
		await shows(null)
	} finally {
		for (const subscription of open) subscription.unsubscribe()
	}
})
