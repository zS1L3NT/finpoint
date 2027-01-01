// Owns: Account reads and writes in the app: each reads the rows core needs (`src/core/accounts.ts`), and a
// write saves core's result.
// Invariants: today is the date on this device's clock; one Account reads only its own Statements, and an
// edit reads them only when it enters a balance; each write is one transaction, or part of its caller's.

import { DateTime } from "luxon"
import {
	type AccountActivity,
	type AccountInput,
	accountDetail,
	accountList,
	accountUpdate,
	checkAccountUpdate,
	entersBalance,
	importedAccountEnsure,
	type ManualAccountInput,
	manualAccountCreate,
} from "@/core/accounts"
import { db } from "@/data/db"
import { baseCurrency } from "@/lib/currencies"
import { saveWrite, writeContext } from "@/logic/writes"
import type { Account } from "@/types"

export { type AccountActivity, searchAccounts } from "@/core/accounts"

const today = () => DateTime.now().toFormat("yyyy-MM-dd")

export async function listAccounts(query?: string | null): Promise<(Account & AccountActivity)[]> {
	const accounts = await db.accounts.toArray()
	const statements = await db.statements.toArray()
	const allocations = await db.allocations.toArray()

	return accountList({ accounts, statements, allocations }, query, today(), baseCurrency())
}

export async function getAccount(id: string) {
	const account = await db.accounts.get(id)
	if (!account) throw new Error("Account not found.")
	const statements = await db.statements.where("account_id").equals(id).toArray()
	const allocations = await db.allocations.toArray()

	return accountDetail(
		{ accounts: [account], statements, allocations },
		id,
		today(),
		baseCurrency(),
	)
}

export async function updateAccount(id: string, input: AccountInput) {
	const rebalance = entersBalance(input)
	const tables = rebalance ? [db.accounts, db.statements] : [db.accounts]
	return db.transaction("rw", tables, async () => {
		const context = writeContext()
		const account = await db.accounts.get(id)
		const accounts = account ? [account] : []
		checkAccountUpdate({ accounts }, id, input, context.base)
		const statements = rebalance
			? await db.statements.where("account_id").equals(id).toArray()
			: []
		const rows = { accounts, statements }
		const write = accountUpdate(rows, id, input, context)
		await saveWrite(write, rows)

		return write.account
	})
}

export async function createManualAccount(input: ManualAccountInput) {
	const write = manualAccountCreate(input, writeContext())
	await db.transaction("rw", db.accounts, async () => saveWrite(write, {}))

	return write.account
}

export async function ensureAccount(id: string, name: string, bank: string) {
	await db.transaction("rw", db.accounts, async () => {
		const existing = await db.accounts.get(id)
		const rows = { accounts: existing ? [existing] : [] }
		await saveWrite(importedAccountEnsure(rows, { id, name, bank }), rows)
	})
}
