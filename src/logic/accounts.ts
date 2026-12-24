// Owns: Account reads and edits, with each Account's balance and Statement activity (counts,
// last activity, 30-day flow).
// Invariants: an Account's balance is its opening balance plus every one of its Statement
// amounts, Pending Statements included; unallocated and pending counts use
// statement-enrichment's rule, so they agree with the Statements list; an Account keeps the time
// it was first closed until it is opened again; a balance the user enters is kept as the opening
// balance that produces it, and an edit without one leaves the opening balance alone; any
// Account can hold several currencies: `balance` is the base value of all of them, and `currencies`
// has the part held in each one that is not the base currency; money exchanged inside one Account is
// in that Account's flow only for what it cost, but in full in each currency's own flow.

import { DateTime } from "luxon"
import { type AccountRow, db, type StatementRow } from "@/data/db"
import {
	addForeign,
	baseCurrency,
	type Currency,
	type ForeignCurrency,
	type ForeignMoney,
	type Money,
	roundCurrency,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { newId } from "@/logic/shared"
import { hasAllocable, ownAmount, tallyStatementAllocations } from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { Account } from "@/types"

type HeldCurrency = ForeignMoney & { statements_count: number }

export type AccountActivity = {
	/** The base value of everything it holds. */
	balance: number
	currencies?: HeldCurrency[]
	/** What its latest Statement is in, foreign first when two share a time; absent for the base currency. */
	last_currency?: ForeignCurrency
	statements_count: number
	unallocated_count: number
	pending_count: number
	last_activity: string | null
	inflow_30d: number
	outflow_30d: number
	/** The same flow for each currency that moved, in that currency. */
	flows_30d: Partial<Record<Currency, { inflow: number; outflow: number }>>
}

type Tally = Omit<AccountActivity, "balance" | "currencies"> & {
	total: number
	foreign: ForeignMoney[]
	counts: Partial<Record<ForeignCurrency, number>>
}

const NO_ACTIVITY: Tally = {
	total: 0,
	foreign: [],
	counts: {},
	statements_count: 0,
	unallocated_count: 0,
	pending_count: 0,
	last_activity: null,
	inflow_30d: 0,
	outflow_30d: 0,
	flows_30d: {},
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
	const accountOf = new Map(statements.map(s => [s.id, s.account_id]))
	const tallies = new Map<string, Tally>()
	for (const statement of statements) {
		const entry = tallies.get(statement.account_id) ?? { ...NO_ACTIVITY }
		entry.total = round2(entry.total + statement.amount)
		if (statement.currency) {
			entry.foreign = addForeign(entry.foreign, statement)
			entry.counts = {
				...entry.counts,
				[statement.currency]: (entry.counts[statement.currency] ?? 0) + 1,
			}
		}
		entry.statements_count++
		if (hasAllocable(statement, totals)) entry.unallocated_count++
		if (statement.is_pending === 1) entry.pending_count++
		if (
			!entry.last_activity ||
			statement.datetime > entry.last_activity ||
			(statement.datetime === entry.last_activity && statement.currency)
		) {
			entry.last_activity = statement.datetime
			entry.last_currency = statement.currency
		}
		const day = statement.datetime.slice(0, 10)
		if (day >= since && day <= until) {
			const moved =
				accountOf.get(statement.transfer_id ?? "") === statement.account_id
					? ownAmount(statement)
					: statement.amount
			if (moved > 0) entry.inflow_30d = round2(entry.inflow_30d + moved)
			else entry.outflow_30d = round2(entry.outflow_30d - moved)
			const { currency = baseCurrency(), native_amount = statement.amount } = statement
			const { inflow, outflow } = entry.flows_30d[currency] ?? { inflow: 0, outflow: 0 }
			entry.flows_30d = {
				...entry.flows_30d,
				[currency]: {
					inflow: roundCurrency(inflow + Math.max(native_amount, 0), currency),
					outflow: roundCurrency(outflow - Math.min(native_amount, 0), currency),
				},
			}
		}
		tallies.set(statement.account_id, entry)
	}
	return (account: AccountRow): Account & AccountActivity => {
		const { total, foreign, counts, ...activity } = tallies.get(account.id) ?? NO_ACTIVITY
		const { opening_balance, opening_currencies = [] } = account
		const currencies = foreign
			.reduce(addForeign, opening_currencies)
			.map(held => ({ ...held, statements_count: counts[held.currency] ?? 0 }))
		return {
			...account,
			...activity,
			balance: opening_currencies.reduce(
				(balance, { amount }) => round2(balance + amount),
				round2(opening_balance + total),
			),
			...(currencies.length && { currencies }),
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
		.sort((a, b) => a.name.localeCompare(b.name))
		.map(withActivity)
}

export async function getAccount(id: string) {
	const account = await db.accounts.get(id)
	if (!account) throw new Error("Account not found.")

	return (await accountActivity(id))(account)
}

type BalanceInput = {
	/** What it holds in the base currency, without its other currencies. */
	balance?: number
	/** Every other currency it has. One without amounts keeps the balance it had. */
	currencies?: (Partial<ForeignMoney> & Pick<ForeignMoney, "currency">)[]
}

export async function updateAccount(
	id: string,
	input: BalanceInput & { name: string; closed: boolean },
) {
	const rebalance = input.balance !== undefined || input.currencies !== undefined
	const tables = rebalance ? [db.accounts, db.statements] : [db.accounts]
	return db.transaction("rw", tables, async () => {
		const account = await db.accounts.get(id)
		if (!account) throw new Error("Account not found.")
		const v = new Validator()
		const name = v.text(input.name, "name")
		const entered = balances(v, input)
		v.throwIfInvalid()

		const { opening_balance, opening_currencies } = rebalance
			? openings(
					account,
					entered,
					await db.statements.where("account_id").equals(id).toArray(),
				)
			: account
		const closed_at = input.closed ? (account.closed_at ?? new Date().toISOString()) : null
		const changes = { name, opening_balance, opening_currencies, closed_at }
		await db.accounts.update(id, changes)

		return { ...account, ...changes }
	})
}

type Balances = { balance?: number; currencies?: (ForeignMoney | ForeignCurrency)[] }

function balances(v: Validator, { balance, currencies }: BalanceInput): Balances {
	return {
		balance: balance === undefined ? undefined : v.amount(balance, "balance"),
		currencies: currencies?.map(entry => {
			const { currency } = entry
			const field = `currencies.${currency}`
			if (entry.amount === undefined && entry.native_amount === undefined) return currency
			const fields = {
				amount: `${field}.amount`,
				currency: field,
				native: `${field}.native_amount`,
			}
			const { amount, native_amount = 0 } = v.money(entry, fields)
			if (native_amount === 0 && amount !== 0 && !v.errors[fields.native])
				v.reject(fields.amount, `An empty balance has no ${baseCurrency()} value.`)
			return { currency, amount, native_amount }
		}),
	}
}

/** The opening balances that produce the entered ones; a currency with Statements always stays. */
function openings(
	account: AccountRow,
	{ balance, currencies }: Balances,
	statements: StatementRow[],
): Pick<AccountRow, "opening_balance" | "opening_currencies"> {
	const opening_balance =
		balance === undefined
			? account.opening_balance
			: statements.reduce(
					(opening, s) => (s.currency ? opening : round2(opening - s.amount)),
					balance,
				)
	if (!currencies) return { opening_balance, opening_currencies: account.opening_currencies }

	const used = new Set(statements.map(s => s.currency))
	const kept = (account.opening_currencies ?? []).filter(
		({ currency }) => currencies.includes(currency) || used.has(currency),
	)
	const entered = currencies.filter(entry => typeof entry !== "string")
	const opening_currencies = entered.reduce<ForeignMoney[]>(
		(all, entry) =>
			addForeign(
				all.filter(({ currency }) => currency !== entry.currency),
				statements
					.filter(({ currency }) => currency === entry.currency)
					.reduce<Money>(
						(opening, s) => ({
							currency: entry.currency,
							amount: opening.amount - s.amount,
							native_amount: (opening.native_amount ?? 0) - (s.native_amount ?? 0),
						}),
						entry,
					),
			),
		kept,
	)
	return {
		opening_balance,
		opening_currencies: opening_currencies.length ? opening_currencies : undefined,
	}
}

export async function createManualAccount(input: {
	name: string
	balance: number
	currencies?: ForeignMoney[]
}) {
	const v = new Validator()
	const name = v.text(input.name, "name")
	const entered = balances(v, input)
	v.throwIfInvalid()

	const account: AccountRow = {
		id: newId(),
		name,
		opening_balance: 0,
		closed_at: null,
		bank: "Manual",
		origin: "manual",
	}
	const { opening_balance, opening_currencies } = openings(account, entered, [])
	const opened = {
		...account,
		opening_balance,
		...(opening_currencies && { opening_currencies }),
	}
	await db.accounts.add(opened)

	return opened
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

/** An open Account that can take a new Statement, of the given origin when one is named. */
export async function openAccount(id: string, field = "account_id", manual?: boolean) {
	const account = await db.accounts.get(id)
	if (
		!account ||
		account.closed_at ||
		(manual !== undefined && (account.origin === "manual") !== manual)
	) {
		throw new ValidationError({ [field]: ["Select an Account."] })
	}
	return account
}
