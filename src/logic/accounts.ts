// Owns: Account reads and edits, with each Account's balance and Statement activity (counts,
// last activity, 30-day flow).
// Invariants: an Account's balance is its opening balance plus every one of its Statement
// amounts, Pending Statements included; unallocated and pending counts use
// statement-enrichment's rule, so they agree with the Statements list; an Account keeps the time
// it was first closed until it is opened again; a balance the user enters is kept as the opening
// balance that produces it, and an edit without one leaves the opening balance alone.

import { DateTime } from "luxon"
import { type AccountRow, db } from "@/data/db"
import { round2 } from "@/lib/utils"
import { newId } from "@/logic/shared"
import { hasAllocable, tallyStatementAllocations } from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { Account } from "@/types"

export type AccountActivity = {
	balance: number
	statements_count: number
	unallocated_count: number
	pending_count: number
	last_activity: string | null
	inflow_30d: number
	outflow_30d: number
}

type Tally = Omit<AccountActivity, "balance"> & { total: number }

const NO_ACTIVITY: Tally = {
	total: 0,
	statements_count: 0,
	unallocated_count: 0,
	pending_count: 0,
	last_activity: null,
	inflow_30d: 0,
	outflow_30d: 0,
}

/** Reads the Statements (only `accountId`'s when given) and adds an Account's share to it. */
async function accountActivity(accountId?: string) {
	const statements = accountId
		? await db.statements.where("account_id").equals(accountId).toArray()
		: await db.statements.toArray()
	const totals = tallyStatementAllocations(await db.allocations.toArray())
	const today = DateTime.now()
	const since = today.minus({ days: 30 }).toFormat("yyyy-MM-dd")
	const until = today.toFormat("yyyy-MM-dd")
	const tallies = new Map<string, Tally>()
	for (const statement of statements) {
		const entry = tallies.get(statement.account_id) ?? { ...NO_ACTIVITY }
		entry.total = round2(entry.total + statement.amount)
		entry.statements_count++
		if (hasAllocable(statement, totals)) entry.unallocated_count++
		if (statement.is_pending === 1) entry.pending_count++
		if (!entry.last_activity || statement.datetime > entry.last_activity)
			entry.last_activity = statement.datetime
		const day = statement.datetime.slice(0, 10)
		if (day >= since && day <= until) {
			if (statement.amount > 0) entry.inflow_30d = round2(entry.inflow_30d + statement.amount)
			else entry.outflow_30d = round2(entry.outflow_30d - statement.amount)
		}
		tallies.set(statement.account_id, entry)
	}
	return (account: AccountRow): Account & AccountActivity => {
		const { total, ...activity } = tallies.get(account.id) ?? NO_ACTIVITY
		return { ...account, ...activity, balance: round2(account.opening_balance + total) }
	}
}

export async function listAccounts(query?: string | null): Promise<(Account & AccountActivity)[]> {
	const q = (query ?? "").trim().toLowerCase()
	const accounts = await db.accounts.toArray()
	const withActivity = await accountActivity()
	return accounts
		.filter(
			account =>
				!q ||
				account.name.toLowerCase().includes(q) ||
				account.bank.toLowerCase().includes(q) ||
				account.id.toLowerCase().includes(q),
		)
		.sort((a, b) => a.bank.localeCompare(b.bank) || a.name.localeCompare(b.name))
		.map(withActivity)
}

export async function getAccount(id: string) {
	const account = await db.accounts.get(id)
	if (!account) throw new Error("Account not found.")

	return (await accountActivity(id))(account)
}

export async function updateAccount(
	id: string,
	input: { name: string; balance?: number; closed: boolean },
) {
	const v = new Validator()
	const name = v.text(input.name, "name")
	const balance = input.balance === undefined ? undefined : v.amount(input.balance, "balance")
	v.throwIfInvalid()

	const tables = balance === undefined ? [db.accounts] : [db.accounts, db.statements]
	return db.transaction("rw", tables, async () => {
		const account = await db.accounts.get(id)
		if (!account) throw new Error("Account not found.")
		const opening_balance =
			balance === undefined
				? account.opening_balance
				: (await db.statements.where("account_id").equals(id).toArray()).reduce(
						(left, statement) => round2(left - statement.amount),
						balance,
					)
		const closed_at = input.closed ? (account.closed_at ?? new Date().toISOString()) : null
		await db.accounts.update(id, { name, opening_balance, closed_at })

		return { ...account, name, opening_balance, closed_at }
	})
}

export async function createManualAccount(input: { name: string; balance: number }) {
	const v = new Validator()
	const name = v.text(input.name, "name")
	const opening_balance = v.amount(input.balance, "balance")
	v.throwIfInvalid()

	const account: AccountRow = {
		id: newId(),
		name,
		opening_balance,
		closed_at: null,
		bank: "Manual",
		origin: "manual",
	}
	await db.accounts.add(account)

	return account
}

export async function ensureAccount(id: string, name: string, bank: string) {
	const existing = await db.accounts.get(id)
	if (existing?.origin === "manual") {
		throw new ValidationError({ files: ["Cannot import Statements into a Manual Account."] })
	}
	if (!existing) {
		await db.accounts.add({
			id,
			name,
			opening_balance: 0,
			closed_at: null,
			bank,
			origin: "imported",
		})
	}
}
