// Owns: Account reads and edits, with each Account's balance and Statement activity (counts,
// last activity, 30-day flow).
// Invariants: an Account's balance is its opening balance plus every one of its Statement
// amounts, Pending Statements included; unallocated and pending counts use
// statement-enrichment's rule, so they agree with the Statements list; an Account keeps the time
// it was first closed until it is opened again; a balance the user enters is kept as the opening
// balance that produces it, and an edit without one leaves the opening balance alone; an Account
// keeps the currency it was created with, `balance` is always SGD, and a foreign Account also has
// the same balance in its own currency as `native_balance`.

import { DateTime } from "luxon"
import { type AccountRow, db } from "@/data/db"
import {
	type Currency,
	foreignCurrency,
	isCurrency,
	type Money,
	roundCurrency,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { newId } from "@/logic/shared"
import { hasAllocable, tallyStatementAllocations } from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { Account } from "@/types"

export type AccountActivity = {
	balance: number
	native_balance?: number
	statements_count: number
	unallocated_count: number
	pending_count: number
	last_activity: string | null
	inflow_30d: number
	outflow_30d: number
}

/** What an Account holds, in SGD and in its own currency. */
export const heldMoney = (account: AccountActivity): Money => ({
	amount: account.balance,
	native_amount: account.native_balance,
})

type Tally = Omit<AccountActivity, "balance" | "native_balance"> & {
	total: number
	native_total: number
}

const NO_ACTIVITY: Tally = {
	total: 0,
	native_total: 0,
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
		entry.native_total = round2(entry.native_total + (statement.native_amount ?? 0))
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
		const { total, native_total, ...activity } = tallies.get(account.id) ?? NO_ACTIVITY
		const currency = foreignCurrency(account)
		return {
			...account,
			...activity,
			balance: round2(account.opening_balance + total),
			...(currency && {
				native_balance: roundCurrency(
					(account.native_opening_balance ?? 0) + native_total,
					currency,
				),
			}),
		}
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
	input: { name: string; balance?: number; native_balance?: number; closed: boolean },
) {
	const rebalance = input.balance !== undefined || input.native_balance !== undefined
	const tables = rebalance ? [db.accounts, db.statements] : [db.accounts]
	return db.transaction("rw", tables, async () => {
		const account = await db.accounts.get(id)
		if (!account) throw new Error("Account not found.")
		const v = new Validator()
		const name = v.text(input.name, "name")
		const opening = rebalance ? balances(v, input, foreignCurrency(account)) : {}
		v.throwIfInvalid()

		if (opening.opening_balance !== undefined) {
			for (const s of await db.statements.where("account_id").equals(id).toArray()) {
				opening.opening_balance = round2(opening.opening_balance - s.amount)
				if (opening.native_opening_balance !== undefined)
					opening.native_opening_balance = round2(
						opening.native_opening_balance - (s.native_amount ?? 0),
					)
			}
		}
		const closed_at = input.closed ? (account.closed_at ?? new Date().toISOString()) : null
		await db.accounts.update(id, { name, ...opening, closed_at })

		return { ...account, name, ...opening, closed_at }
	})
}

function balances(
	v: Validator,
	input: { balance?: number; native_balance?: number },
	currency: Currency | undefined,
): Partial<Pick<AccountRow, "opening_balance" | "native_opening_balance">> {
	const { amount, native_amount } = v.money(
		{ amount: input.balance, native_amount: input.native_balance },
		currency,
		{ amount: "balance", native: "native_balance" },
	)
	if (native_amount === 0 && amount !== 0 && !v.errors.native_balance) {
		v.reject("balance", "An empty balance has no SGD value.")
	}
	return {
		opening_balance: amount,
		...(native_amount !== undefined && { native_opening_balance: native_amount }),
	}
}

export async function createManualAccount(input: {
	name: string
	currency?: Currency
	balance: number
	native_balance?: number
}) {
	const v = new Validator()
	const name = v.text(input.name, "name")
	const { currency = "SGD" } = input
	if (!isCurrency(currency)) v.reject("currency", "Select a currency.")
	const opening = balances(v, input, foreignCurrency({ currency }))
	v.throwIfInvalid()

	const account: AccountRow = {
		id: newId(),
		name,
		currency,
		opening_balance: 0,
		...opening,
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
			currency: "SGD",
			opening_balance: 0,
			closed_at: null,
			bank,
			origin: "imported",
		})
	}
}
