import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import { createManualAccount, getAccount } from "@/logic/accounts"
import { listCurrencyLots } from "@/logic/currency-lots"
import { fixDuplicates } from "@/logic/duplicates"
import { replacePendingStatement } from "@/logic/replacements"
import {
	createStatement,
	deleteStatement,
	getStatement,
	listStatements,
	updateStatement,
} from "@/logic/statements"
import {
	createTransfer,
	linkTransfer,
	type TransferInput,
	transferCandidates,
	unlinkTransfer,
} from "@/logic/transfers"
import { workspace } from "../support/database"
import { createMatchingRecords, createRecord } from "../support/record-writes"
import { validationErrors, validationFields } from "../support/validation-errors"

// Today is 15 October 2026.
workspace("empty")

let wallet: string
beforeEach(async () => {
	await db.accounts.bulkAdd([
		{ id: "dbs", name: "Everyday", opening_balance: 1000, closed_at: null, bank: "DBS" },
		{ id: "uob", name: "One Card", opening_balance: 0, closed_at: null, bank: "UOB" },
	])
	await db.categories.add({
		id: "fees",
		name: "Fees",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
	wallet = (await createManualAccount({ name: "Wallet", balance: 500 })).id
})

const imported = async (id: string, amount: number, fields = {}) => {
	await db.statements.add({
		id,
		account_id: "dbs",
		datetime: "2026-10-10 00:00",
		description: id,
		amount,
		index: 0,
		is_pending: 0,
		...fields,
	})
	return id
}

const transfer = (fields: Partial<TransferInput> = {}) =>
	createTransfer({
		from: { account_id: wallet, amount: 100 },
		fee: 0,
		to: { account_id: wallet, currency: "KRW", amount: 110000 },
		datetime: "2026-10-12T09:30",
		...fields,
	})

const side = async (id: string) => {
	const { amount, currency, native_amount, allocable_amount, transfer } = await getStatement(id)
	return [amount, currency, native_amount, allocable_amount, transfer?.statement.id]
}

test("Create Transfer: an exchange inside one Account keeps its worth, and is not money in or out", async () => {
	const [sent, arrived] = await transfer()

	expect(await side(sent)).toEqual([-100, undefined, undefined, 0, arrived])
	expect(await side(arrived)).toEqual([100, "KRW", 110000, 0, sent])
	expect((await getStatement(sent)).description).toBe("Exchanged to KRW")
	expect(await getAccount(wallet)).toMatchObject({
		balance: 500,
		currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
		unallocated_count: 0,
		inflow_30d: 0,
		outflow_30d: 0,
		flows_30d: { SGD: { inflow: 0, outflow: 100 }, KRW: { inflow: 110000, outflow: 0 } },
	})
})

test("Create Transfer: a fee is on top, stays out of the rate and is all that is left to allocate", async () => {
	const [sent, arrived] = await transfer({ fee: 2.5 })

	expect(await side(sent)).toEqual([-102.5, undefined, undefined, -2.5, arrived])
	expect(await side(arrived)).toEqual([100, "KRW", 110000, 0, sent])
	expect((await getStatement(arrived)).transfer?.cost).toBe(2.5)
	expect(await getAccount(wallet)).toMatchObject({ outflow_30d: 2.5, inflow_30d: 0 })

	const details = { title: "Exchange fee", categoryId: "fees" }
	expect(await createMatchingRecords(details, [sent, arrived])).toBe(1)
	expect((await getStatement(sent)).allocable_amount).toBe(0)
	const over = { ...details, amount: -5, datetime: "2026-10-12T09:30" }
	expect(
		await validationFields(() =>
			createRecord({ ...over, allocations: [{ statementId: arrived, amount: 5 }] }),
		),
	).toEqual(["statements.0.amount"])
})

test("Create Transfer: between Accounts, each side takes its Account's status and flow", async () => {
	const [sent, arrived] = await transfer({
		from: { account_id: "dbs", amount: 200 },
		to: { account_id: wallet, currency: "SGD", amount: 7 },
	})

	expect(await getStatement(sent)).toMatchObject({
		amount: -200,
		description: "Transfer to Wallet",
		is_pending: true,
		datetime: "2026-10-12 09:30",
	})
	expect(await getStatement(arrived)).toMatchObject({
		amount: 200,
		description: "Transfer from Everyday",
		is_pending: false,
	})
	expect(await getAccount(wallet)).toMatchObject({ balance: 700, inflow_30d: 200 })
	expect(await getAccount("dbs")).toMatchObject({ balance: 800, outflow_30d: 200 })
	expect(await listStatements({ is_unallocated: true })).toEqual([])
})

test("Create Transfer: foreign money keeps what it cost, fee included, and a loss on selling it back is left over", async () => {
	await transfer()
	const [topUp, received] = await transfer({
		from: { account_id: wallet, amount: 50, currency: "KRW", native_amount: 55000 },
		fee: 1100,
		to: { account_id: "dbs", currency: "KRW", amount: 0 },
	})
	expect(await side(topUp)).toEqual([-51, "KRW", -56100, -1, received])
	expect(await side(received)).toEqual([50, "KRW", 55000, 0, topUp])

	const [sold, home] = await transfer({
		from: { account_id: wallet, amount: 49, currency: "KRW", native_amount: 53900 },
		to: { account_id: wallet, currency: "SGD", amount: 45 },
	})
	expect(await side(sold)).toEqual([-49, "KRW", -53900, -4, home])
	expect(await side(home)).toEqual([45, undefined, undefined, 0, sold])
	expect(await getAccount(wallet)).toMatchObject({ balance: 445 })
})

test("Create Transfer: refuses missing money, the same place twice and a closed Account, and writes nothing", async () => {
	const fields = (input: Partial<TransferInput>) => validationFields(() => transfer(input))
	expect(await fields({ from: { account_id: wallet, amount: 0 } })).toEqual(["amount"])
	expect(await fields({ from: { account_id: wallet, amount: -5 } })).toEqual(["amount"])
	expect(await fields({ fee: -1 })).toEqual(["fee"])
	expect(await fields({ to: { account_id: wallet, currency: "KRW", amount: 0 } })).toEqual([
		"to_amount",
	])
	expect(await fields({ to: { account_id: wallet, currency: "SGD", amount: 100 } })).toEqual([
		"to_account_id",
	])
	expect(await fields({ from: { account_id: "", amount: 1 } })).toEqual(["from_account_id"])
	await db.accounts.update("uob", { closed_at: "2026-10-01T00:00:00Z" })
	expect(await fields({ to: { account_id: "uob", currency: "SGD", amount: 1 } })).toEqual([
		"to_account_id",
	])
	expect(await listStatements()).toEqual([])
})

test("Link transfer: joins two stored Statements once, and unlinking keeps both", async () => {
	await imported("out", -100)
	await imported("in", 98, { account_id: "uob" })
	await linkTransfer("in", "out")

	expect(await side("out")).toEqual([-100, undefined, undefined, -2, "in"])
	expect(await side("in")).toEqual([98, undefined, undefined, 0, "out"])
	await imported("later", 98, { account_id: "uob" })
	expect(await validationErrors(() => linkTransfer("out", "later"))).toEqual({
		amount: ["This Statement is already part of a transfer."],
	})

	await unlinkTransfer("in")
	expect(await side("out")).toEqual([-100, undefined, undefined, -100, undefined])
	expect(await side("in")).toEqual([98, undefined, undefined, 98, undefined])
	expect(await db.statements.get("in")).not.toHaveProperty("transfer_amount", 98)
})

test("Link transfer: refuses two sides that cannot be one transfer, and a Statement a Record explains", async () => {
	await imported("out", -100)
	await imported("spent", -100, { account_id: "uob" })
	await imported("more", 101, { account_id: "uob" })
	await imported("in", 100, { account_id: "uob" })
	const refused = (id: string) => validationErrors(() => linkTransfer("out", id))
	expect(await refused("spent")).toEqual({
		amount: ["A transfer needs money out on one side and money in on the other."],
	})
	expect(await refused("more")).toEqual({ amount: ["More money arrived than was sent."] })

	await createRecord({
		title: "Refund",
		amount: 100,
		datetime: "2026-10-10T00:00",
		categoryId: "fees",
		allocations: [{ statementId: "in", amount: 100 }],
	})
	expect(await refused("in")).toEqual({
		amount: ["This Statement is allocated to a Record. Remove it from the Record first."],
	})
	expect((await getStatement("out")).transfer).toBeNull()
})

test("Transfer candidates: the closest in amount and day come first, and Statements that cannot fit are left out", async () => {
	await imported("out", -100)
	await imported("same day", 97, { account_id: "uob" })
	await imported("exact", 100, { account_id: "uob", datetime: "2026-10-11 00:00" })
	await imported("late exact", 100, { account_id: "uob", datetime: "2026-10-24 00:00" })
	await imported("too late", 100, { account_id: "uob", datetime: "2026-10-25 00:00" })
	await imported("too much", 100.01, { account_id: "uob" })
	await imported("same Account", 100)
	await imported("money out", -100, { account_id: "uob" })
	await imported("used", 100, { account_id: "uob" })
	await createMatchingRecords({ title: "Used", categoryId: "fees" }, ["used"])

	const ids = async (id: string) => (await transferCandidates(id)).map(s => s.id)
	expect(await ids("out")).toEqual(["same day", "exact", "late exact"])
	await linkTransfer("out", "exact")
	expect(await ids("money out")).toEqual(["same Account"])
	expect(await ids("missing")).toEqual([])
})

test("Transfer: editing one side updates what both share, and deleting one frees the other", async () => {
	const [sent, arrived] = await transfer()
	const edit = (amount: number) =>
		updateStatement(sent, {
			account_id: wallet,
			datetime: "2026-10-12T09:30",
			description: "Exchanged to KRW",
			amount,
		})
	await edit(-103)
	expect(await side(sent)).toEqual([-103, undefined, undefined, -3, arrived])
	await edit(-90)
	expect(await side(sent)).toEqual([-90, undefined, undefined, 0, arrived])
	expect(await side(arrived)).toEqual([100, "KRW", 110000, 10, sent])
	expect(await validationFields(() => edit(90))).toEqual(["amount"])

	await deleteStatement(sent)
	expect(await side(arrived)).toEqual([100, "KRW", 110000, 100, undefined])
})

test("Transfer: once its fee is on Records, an edit must leave room for them, and neither side can move beside the other", async () => {
	const [sent, arrived] = await transfer({ fee: 3 })
	for (const amount of [-1, -2])
		await createRecord({
			title: "Fee",
			amount,
			datetime: "2026-10-12T09:30",
			categoryId: "fees",
			allocations: [{ statementId: sent, amount }],
		})
	const edit = (amount: number, fields = {}) =>
		updateStatement(sent, {
			account_id: wallet,
			datetime: "2026-10-12T09:30",
			description: "Exchanged to KRW",
			amount,
			...fields,
		})

	expect(await validationErrors(() => edit(-102))).toEqual({
		amount: ["This Statement is allocated to a Record. Remove it from the Record first."],
	})
	expect(await validationFields(() => edit(-90))).toEqual(["amount"])
	expect(
		await validationErrors(() => edit(-103, { currency: "KRW", native_amount: -1 })),
	).toEqual({
		account_id: ["The other side of its transfer is already in this Account."],
	})
	expect(await side(sent)).toEqual([-103, undefined, undefined, 0, arrived])
	await edit(-105)
	expect(await side(sent)).toEqual([-105, undefined, undefined, -2, arrived])
	await expect(linkTransfer("missing", "gone")).rejects.toThrow("Statement not found.")
})

test("Transfer: a kept duplicate that already has a transfer keeps it, and the other one's side is freed", async () => {
	await imported("first", -50)
	await imported("second", -50)
	await imported("plain", -50)
	await imported("in 1", 50, { account_id: "uob" })
	await imported("in 2", 50, { account_id: "uob" })
	await linkTransfer("first", "in 1")
	await linkTransfer("second", "in 2")

	await fixDuplicates({ keep_id: "first", delete_ids: ["plain", "second"] })
	expect(await side("first")).toEqual([-50, undefined, undefined, 0, "in 1"])
	expect(await side("in 1")).toEqual([50, undefined, undefined, 0, "first"])
	expect(await side("in 2")).toEqual([50, undefined, undefined, 50, undefined])
})

test("Transfer: replacing a Pending side or fixing a duplicate keeps the link", async () => {
	const [pending, arrived] = await transfer({
		from: { account_id: "dbs", amount: 200 },
		to: { account_id: wallet, currency: "SGD", amount: 0 },
	})
	await imported("bank row", -200)
	await replacePendingStatement("bank row", pending)
	expect(await side(arrived)).toEqual([200, undefined, undefined, 0, "bank row"])

	await imported("bank row again", -200)
	await fixDuplicates({ keep_id: "bank row again", delete_ids: ["bank row"] })
	expect(await side(arrived)).toEqual([200, undefined, undefined, 0, "bank row again"])
	expect(await side("bank row again")).toEqual([-200, undefined, undefined, 0, arrived])
})

test("Currency lots: each exchange keeps its rate, and money out uses the oldest first", async () => {
	const travel = await createManualAccount({
		name: "YouTrip",
		balance: 500,
		currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
	})
	const exchange = (day: string, amount: number, won: number) =>
		transfer({
			from: { account_id: travel.id, amount },
			to: { account_id: travel.id, currency: "KRW", amount: won },
			datetime: `${day}T09:30`,
		})
	await exchange("2026-10-12", 100, 113000)
	await exchange("2026-10-11", 50, 56000)
	const left = async () =>
		(await listCurrencyLots(travel.id, "KRW")).map(lot => [
			lot.datetime,
			lot.amount,
			lot.native_amount,
			lot.remaining,
		])
	expect(await left()).toEqual([
		[null, 100, 110000, 110000],
		["2026-10-11 09:30", 50, 56000, 56000],
		["2026-10-12 09:30", 100, 113000, 113000],
	])

	const spend = (native_amount: number) =>
		createStatement({
			account_id: travel.id,
			datetime: "2026-10-13T09:30",
			description: "Dinner",
			amount: -1,
			currency: "KRW",
			native_amount,
		})
	await spend(-120000)
	expect((await left()).map(lot => lot[3])).toEqual([0, 46000, 113000])
	const held = (await getAccount(travel.id)).currencies?.[0]?.native_amount
	expect(held).toBe(159000)
	await spend(-200000)
	expect((await left()).map(lot => lot[3])).toEqual([0, 0, 0])
	expect(await listCurrencyLots(travel.id, "JPY")).toEqual([])
})
