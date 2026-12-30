// The MCP server's tools for Statements and Accounts, with the app on the same Drive: their figures are the
// app's, what they change reaches the app, and an Account is only ever named by its reference.
import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { heldMoney } from "@/lib/currencies"
import { createManualAccount, getAccount, listAccounts, updateAccount } from "@/logic/accounts"
import { pushDrive } from "@/logic/drive-sync"
import { getRecord } from "@/logic/records"
import {
	createStatement,
	deleteStatement,
	getStatement,
	listStatements,
	updateStatement,
} from "@/logic/statements"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { mcpWithApp } from "../support/mcp-app"

workspace("populated")
const { app, sync, connect } = mcpWithApp()

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
type Client = Awaited<ReturnType<typeof connect>>
type Shown = Record<string, any>

/** An Account as `list_accounts` shows it. */
const accountOf = async ({ ask }: Client, name: string): Promise<Shown> =>
	(await ask("list_accounts")).accounts.find((row: Shown) => row.name === name)

const tea = { datetime: "2026-10-14T09:30", description: "Tea", amount: -4 }
const CHANGED =
	"What this change was based on was changed in Finpoint first, so Finpoint's version was kept."
const latestRefusal = async ({ ask }: Client) =>
	(await ask("workspace_info")).sync.refused_changes.map((row: Shown) => row.message)

/** A wallet with Statements in two currencies, one that has none, and a Closed Account. */
async function wallets() {
	const wallet = await createManualAccount({
		name: "Wallet",
		balance: 50,
		currencies: [
			{ currency: "JPY", amount: 90, native_amount: 10_000 },
			{ currency: "USD", amount: 13, native_amount: 10 },
		],
	})
	const own = { account_id: wallet.id, datetime: "2026-10-10T10:00" }
	await createStatement({ ...own, description: "Lunch", amount: -12.5 })
	await createStatement({
		...own,
		description: "Ramen",
		amount: -9,
		currency: "JPY",
		native_amount: -1000,
	})
	await createStatement({ ...own, description: "Old", datetime: "2026-01-05T10:00", amount: 5 })
	const closed = await createManualAccount({ name: "Shut", balance: 3 })
	await updateAccount(closed.id, { name: "Shut", closed: true })
	await pushDrive()
	return wallet.id
}

test("MCP Statements: each one's detail is the app's, with its Records and whether it can be edited", async () => {
	await wallets()
	const { ask, refused } = await connect()
	for (const { id } of await listStatements()) {
		const detail = await getStatement(id)
		const { statement } = await ask("get_statement", { id })
		for (const field of ["datetime", "description", "amount", "allocable_amount", "is_pending"])
			expect([id, field, statement[field]]).toEqual([id, field, plain(detail)[field as "id"]])
		expect(statement.records.map((row: Shown) => [row.id, row.title, row.allocation])).toEqual(
			detail.records.map(row => [row.id, row.title, plain(row.pivot)]),
		)
		expect([id, statement.is_read_only]).toEqual([
			id,
			detail.account.origin !== "manual" && !detail.is_pending,
		])
	}
	expect(await refused("get_statement", { id: "gone" })).toBe(
		"No Statement has this id. It may have been deleted.",
	)
})

test("MCP Accounts: balances, currencies and the 30-day flow are the app's, for all of them or one", async () => {
	await wallets()
	const client = await connect()
	const { accounts, base_currency } = await client.ask("list_accounts")
	expect(base_currency).toBe("SGD")
	const inApp = await listAccounts()
	expect(accounts.map((row: Shown) => row.name)).toEqual(inApp.map(row => row.name))
	for (const [i, row] of inApp.entries()) {
		expect(accounts[i]).toEqual({
			reference: accounts[i].reference,
			name: row.name,
			bank: row.bank,
			kind: row.origin === "manual" ? "manual" : "imported",
			is_closed: row.closed_at !== null,
			total_balance: row.balance,
			base_currency_balance: heldMoney(row).amount,
			other_currencies: row.currencies ?? [],
			statements_count: row.statements_count,
			unallocated_count: row.unallocated_count,
			pending_count: row.pending_count,
			last_activity: row.last_activity,
			inflow_30d: row.inflow_30d,
			outflow_30d: row.outflow_30d,
			flows_30d: row.flows_30d,
		})
		const one = await client.ask("list_accounts", { account: accounts[i].reference })
		expect(one.accounts).toEqual([accounts[i]])
	}
	// 50 + 5 - 12.5 in dollars, 90 - 9 of yen and 13 of US dollars.
	expect(await accountOf(client, "Wallet")).toMatchObject({
		total_balance: 136.5,
		base_currency_balance: 42.5,
		other_currencies: [
			{ currency: "JPY", amount: 81, native_amount: 9000, statements_count: 1 },
			{ currency: "USD", amount: 13, native_amount: 10, statements_count: 0 },
		],
		flows_30d: { SGD: { inflow: 0, outflow: 12.5 }, JPY: { inflow: 0, outflow: 1000 } },
	})
	expect(await client.refused("list_accounts", { account: IDS.accounts.dbs })).toBe(
		"No Account has this reference. Call workspace_info for the current ones.",
	)
})

test("MCP Statements: one made on a Manual Account is confirmed, on an Imported one Pending, and both reach the app", async () => {
	await wallets()
	const client = await connect()
	const { reference: wallet } = await accountOf(client, "Wallet")
	const { reference: bank } = await accountOf(client, "Everyday Savings")
	const yen = { amount: -9, currency: "JPY", native_amount: -1000 }
	const made = [
		await client.ask("create_statement", { account: wallet, ...tea, ...yen }),
		await client.ask("create_statement", { account: bank, ...tea }),
	].map(({ statement }) => statement)
	expect(made.map(row => [row.is_pending, row.is_read_only, row.currency])).toEqual([
		[false, false, "JPY"],
		[true, false, undefined],
	])
	await sync()
	for (const { id, amount, native_amount, account } of made) {
		const stored = await getStatement(id)
		expect(stored).toMatchObject({ description: "Tea", datetime: "2026-10-14 09:30", amount })
		expect([stored.native_amount, stored.account.name]).toEqual([native_amount, account.name])
	}
})

test("MCP Statements: an edit keeps what it does not name, its Allocations included, and can move it", async () => {
	const walletId = await wallets()
	const second = await createManualAccount({ name: "Purse", balance: 0 })
	await pushDrive()
	const client = await connect()
	const ramen = (await listStatements({ query: "ramen" }))[0]?.id ?? ""
	const renamed = await client.ask("update_statement", { id: ramen, description: "Udon" })
	expect(renamed.statement).toMatchObject({
		description: "Udon",
		amount: -9,
		currency: "JPY",
		native_amount: -1000,
		datetime: "2026-10-10 10:00",
	})
	const { reference: wallet } = await accountOf(client, "Wallet")
	const { reference: purse } = await accountOf(client, "Purse")
	await client.ask("update_statement", { id: ramen, account: wallet, datetime: tea.datetime })
	await client.ask("update_statement", { id: ramen, account: purse })
	await sync()
	expect(await db.statements.get(ramen)).toMatchObject({
		account_id: second.id,
		description: "Udon",
		datetime: "2026-10-14 09:30",
		native_amount: -1000,
	})
	const inDollars = { id: ramen, currency: "SGD", amount: -8 }
	expect((await client.ask("update_statement", inDollars)).statement.currency).toBeUndefined()

	const pending = await getStatement(IDS.statements.pending)
	await client.ask("update_statement", { id: pending.id, description: "Night market" })
	await sync()
	expect((await getStatement(pending.id)).records.map(row => row.pivot)).toEqual(
		pending.records.map(row => row.pivot),
	)
	expect((await getAccount(walletId)).statements_count).toBe(2)
})

test("MCP Statements: a confirmed one from the bank stays as it is, and the tool says why", async () => {
	await wallets()
	const { refused } = await connect()
	const why =
		"This Statement is read-only: the user's bank confirmed it, and it came from an import. Only Pending Statements and those on Manual Accounts can be edited or deleted. It can still be allocated to Records."
	expect(await refused("update_statement", { id: "t1-s-rent", description: "x" })).toBe(why)
	expect(await refused("delete_item", { type: "statement", id: "t1-s-rent" })).toBe(why)
	const gone = "No Statement has this id. It may have been deleted."
	expect(await refused("update_statement", { id: "no", description: "x" })).toBe(gone)
	expect(await refused("delete_item", { type: "statement", id: "no" })).toBe(gone)
	expect(await refused("update_statement", { id: IDS.statements.pending })).toBe(
		"Give at least one field to change.",
	)
	expect(await refused("update_statement", { id: IDS.statements.pending, amount: -1 })).toBe(
		"amount: The amount would over-allocate this Statement.",
	)
})

test("MCP Statements: a Closed Account, or one of the other kind, takes no Statement and no purchase", async () => {
	await wallets()
	const client = await connect()
	const { reference: shut } = await accountOf(client, "Shut")
	const { reference: bank } = await accountOf(client, "Everyday Savings")
	const { reference: wallet } = await accountOf(client, "Wallet")
	const purchase = {
		title: "Tea",
		amount: -4,
		datetime: tea.datetime,
		category_id: IDS.categories.dining,
	}
	const closed = "account: This Account is closed. It can be reopened in update_account."
	expect(await client.refused("create_statement", { account: shut, ...tea })).toBe(closed)
	expect(await client.refused("create_record", { account: shut, ...purchase })).toBe(closed)
	expect(await client.refused("create_record", { account: bank, ...purchase })).toBe(
		"account: This needs a Manual Account, which this is not.",
	)
	expect(
		await client.refused("update_statement", { id: IDS.statements.pending, account: wallet }),
	).toBe("account: This needs an Imported Account, which this is not.")
	expect(
		await client.refused("create_record", {
			account: wallet,
			...purchase,
			statements: [{ id: "t1-s-free-1", amount: -4 }],
		}),
	).toBe(
		"account: Give either account, which creates a Statement, or statements that exist already.",
	)
	expect(await client.refused("create_statement", { account: wallet, ...tea, amount: 0 })).toBe(
		"amount: Amount must not be zero.",
	)
})

test("MCP Records: one paid from a Manual Account is saved with its Statement, allocated in full", async () => {
	const walletId = await wallets()
	const client = await connect()
	const { reference: account } = await accountOf(client, "Wallet")
	const { record } = await client.ask("create_record", {
		account,
		title: "Tea",
		amount: -4,
		datetime: tea.datetime,
		category_id: IDS.categories.dining,
	})
	expect(record).toMatchObject({ title: "Tea", amount: -4, is_incomplete: false })
	expect(record.statements).toMatchObject([
		{ description: "Tea", amount: -4, account: { name: "Wallet" }, allocation: { amount: -4 } },
	])
	expect((await accountOf(client, "Wallet")).base_currency_balance).toBe(38.5)
	await sync()
	expect((await getRecord(record.id)).statements.map(row => [row.id, row.account.id])).toEqual([
		[record.statements[0].id, walletId],
	])
})

test("MCP Statements: a delete takes its Allocations, names the Records it leaves, and says when it is gone already", async () => {
	const client = await connect()
	const id = IDS.statements.pending
	const input = { type: "statement", id }
	expect(await client.ask("delete_item", input)).toMatchObject({
		deleted_statement_id: id,
		unallocated_record_ids: [IDS.records.pendingStatement],
	})
	expect(await client.refused("delete_item", input)).toContain("It may have been deleted.")
	await sync()
	expect(await db.statements.get(id)).toBeUndefined()
	expect((await getRecord(IDS.records.pendingStatement)).statements).toEqual([])
})

test("MCP Accounts: a new one has the balances given, and the answer the references every Account has now", async () => {
	await wallets()
	const client = await connect()
	const before = (await client.ask("list_accounts")).accounts as Shown[]
	const made = await client.ask("create_account", {
		name: "Travel",
		base_currency_balance: 20,
		other_currencies: [{ currency: "KRW", native_amount: 50_000, amount: 48 }],
	})
	expect(made.account).toMatchObject({
		name: "Travel",
		kind: "manual",
		total_balance: 68,
		base_currency_balance: 20,
		other_currencies: [{ currency: "KRW", native_amount: 50_000, amount: 48 }],
	})
	const listed = (await client.ask("list_accounts")).accounts as Shown[]
	const references = (rows: Shown[]) =>
		Object.fromEntries(rows.map(({ name, reference }) => [name, reference]))
	expect(references(made.accounts)).toEqual(references(listed))
	expect(made.account.reference).toBe(references(listed).Travel)
	// A reference read before finds the same Account, or none: never another.
	for (const { name, reference } of before) {
		const { isError, text, data } = await client.call("list_accounts", { account: reference })
		if (isError) expect(text).toStartWith("No Account has this reference.")
		else expect(data.accounts[0].name).toBe(name)
	}
	const empty = await client.ask("create_account", { name: "Coins" })
	expect(empty.account).toMatchObject({ total_balance: 0, other_currencies: [] })
	await sync()
	const stored = (await listAccounts("Travel"))[0]
	expect(stored).toMatchObject({ balance: 68, origin: "manual", bank: "Manual" })
	expect(await client.refused("create_account", { name: " " })).toBe(
		"name: The name field is required.",
	)
})

test("MCP Accounts: with ids as short as a word, a reference read before another was added names no other Account", async () => {
	const own = {
		opening_balance: 0,
		closed_at: null,
		bank: "Revolut",
		origin: "imported",
	} as const
	await db.accounts.bulkPut([
		{ ...own, id: "joint", name: "Joint" },
		{ ...own, id: "revolut", name: "Mine" },
		{ ...own, id: "1234567", name: "Short number" },
	])
	await pushDrive()
	const client = await connect()
	const { reference } = await accountOf(client, "Mine")
	expect(reference).toEndWith("-olut")
	expect((await accountOf(client, "Short number")).reference).toMatch(/^\d+$/)
	await db.accounts.put({ ...own, id: "k", name: "Between" })
	await pushDrive()
	expect(await client.refused("update_account", { account: reference, name: "x" })).toBe(
		"No Account has this reference. Call workspace_info for the current ones.",
	)
})

test("MCP Accounts: a corrected balance is the base currency's alone, and other currencies keep theirs", async () => {
	const id = await wallets()
	const client = await connect()
	const edit = async (input: object) => {
		const { reference: account } = (await client.ask("list_accounts")).accounts.find(
			(row: Shown) => /Wallet|Purse/.test(row.name),
		)
		return (await client.ask("update_account", { account, ...input })).account
	}
	const usd = { currency: "USD", amount: 13, native_amount: 10, statements_count: 0 }
	const jpy = { currency: "JPY", amount: 81, native_amount: 9000, statements_count: 1 }
	expect(await edit({ base_currency_balance: 100 })).toMatchObject({
		is_closed: false,
		base_currency_balance: 100,
		total_balance: 194,
		other_currencies: [jpy, usd],
	})
	const yen = { currency: "JPY", amount: 45, native_amount: 5000 }
	expect(await edit({ other_currencies: [yen] })).toMatchObject({
		base_currency_balance: 100,
		total_balance: 158,
		other_currencies: [{ ...jpy, ...yen }, usd],
	})
	const won = { currency: "KRW", amount: 1, native_amount: 1000 }
	expect((await edit({ other_currencies: [won] })).other_currencies).toMatchObject([
		yen,
		won,
		usd,
	])
	expect(await edit({ name: "Purse", is_closed: true })).toMatchObject({
		name: "Purse",
		is_closed: true,
		total_balance: 159,
	})
	expect(await edit({ name: "Purse 2" })).toMatchObject({ name: "Purse 2", is_closed: true })
	await sync()
	const closed = await getAccount(id)
	expect([closed.name, closed.balance, closed.closed_at !== null]).toEqual(["Purse 2", 159, true])
	expect(await edit({ is_closed: false })).toMatchObject({ name: "Purse 2", is_closed: false })
	await sync()
	expect((await getAccount(id)).closed_at).toBeNull()

	const { reference: account } = await accountOf(client, "Purse 2")
	expect(await client.refused("update_account", { account })).toBe(
		"Give at least one field to change.",
	)
	expect(
		await client.refused("update_account", {
			account,
			other_currencies: [{ ...yen, amount: -45 }],
		}),
	).toBe("currencies.JPY.amount: Enter a positive SGD value.")
})

test("MCP changes: a Statement or an Account the device changed first keeps the device's version, and the assistant hears", async () => {
	const id = await wallets()
	const client = await connect()
	const { reference: account } = await accountOf(client, "Wallet")
	const lunch = (await listStatements({ query: "lunch" }))[0]
	if (!lunch) throw new Error("No Statement was made.")
	const edited = { account_id: id, datetime: "2026-10-10T10:00", description: "Device" }

	await client.ask("update_statement", { id: lunch.id, description: "Assistant" })
	await updateStatement(lunch.id, { ...edited, amount: -12.5 })
	await sync()
	expect((await getStatement(lunch.id)).description).toBe("Device")
	await sync()
	expect(await latestRefusal(client)).toEqual([CHANGED])

	// A Statement added on the device would change what the entered balance means.
	await client.ask("update_account", { account, base_currency_balance: 100 })
	await createStatement({ ...edited, amount: -1 })
	await sync()
	expect(heldMoney(await getAccount(id)).amount).toBe(41.5)
	await sync()
	expect(await latestRefusal(client)).toEqual([CHANGED, CHANGED])

	await client.ask("delete_item", { type: "statement", id: lunch.id })
	await updateStatement(lunch.id, { ...edited, amount: -20 })
	await sync()
	expect((await getStatement(lunch.id)).amount).toBe(-20)
	await sync()
	expect((await latestRefusal(client)).length).toBe(3)

	// Deleted in both places: nothing is left to refuse.
	await client.ask("delete_item", { type: "statement", id: lunch.id })
	await deleteStatement(lunch.id)
	await sync()
	await sync()
	expect((await latestRefusal(client)).length).toBe(3)
	expect(app.changes).toEqual([])
})
