// Owns: Account reads and writes from rows, with each Account's balance and Statement activity (counts,
// last activity, 30-day flow).
// Invariants: rows may be whole tables or only those of the Account a read or write concerns, with the same
// answer; today is given, as the user's local date; an Account's balance is its opening balance plus every
// one of its Statement amounts, Pending Statements included; unallocated and pending counts use
// statement-allocations' rule, so they agree with the Statements list; an Account keeps the time it was
// first closed until it is opened again; a balance the user enters is kept as the opening balance that
// produces it, and an edit without one leaves the opening balance alone; any Account can hold several
// currencies: `balance` is the base value of all of them, and `currencies` has the part held in each one
// that is not the base currency; an import adds a missing Account once and never renames one.

import { DateTime } from "luxon"
import type { Write, WriteContext } from "@/core/changes"
import {
	addForeign,
	type Currency,
	type ForeignCurrency,
	type ForeignMoney,
	type Money,
	roundCurrency,
} from "@/core/currencies"
import type { AccountRow, StatementRow, Tables } from "@/core/rows"
import { hasAllocable, tallyStatementAllocations } from "@/core/statement-allocations"
import { ValidationError, Validator } from "@/core/validate"
import { round2 } from "@/lib/utils"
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

type AccountReadRows = Pick<Tables, "accounts" | "statements" | "allocations">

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

/** Tallies the Statements and answers with what adds an Account's share to it. */
function accountActivity(
	{ statements, allocations }: Omit<AccountReadRows, "accounts">,
	today: string,
	base: Currency,
) {
	const totals = tallyStatementAllocations(allocations, base)
	const since = DateTime.fromISO(today).minus({ days: 30 }).toFormat("yyyy-MM-dd")
	const tallies = new Map<string, Tally>()
	for (const statement of statements) {
		const entry = tallies.get(statement.account_id) ?? { ...NO_ACTIVITY }
		entry.total = round2(entry.total + statement.amount)
		if (statement.currency) {
			entry.foreign = addForeign(entry.foreign, statement, base)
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
		if (day >= since && day <= today) {
			if (statement.amount > 0) entry.inflow_30d = round2(entry.inflow_30d + statement.amount)
			else entry.outflow_30d = round2(entry.outflow_30d - statement.amount)
			const { currency = base, native_amount = statement.amount } = statement
			const { inflow, outflow } = entry.flows_30d[currency] ?? { inflow: 0, outflow: 0 }
			entry.flows_30d = {
				...entry.flows_30d,
				[currency]: {
					inflow: roundCurrency(inflow + Math.max(native_amount, 0), currency, base),
					outflow: roundCurrency(outflow - Math.min(native_amount, 0), currency, base),
				},
			}
		}
		tallies.set(statement.account_id, entry)
	}
	return (account: AccountRow): Account & AccountActivity => {
		const { total, foreign, counts, ...activity } = tallies.get(account.id) ?? NO_ACTIVITY
		const { opening_balance, opening_currencies = [] } = account
		const currencies = foreign
			.reduce((held, money) => addForeign(held, money, base), opening_currencies)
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

/** Searches Accounts already read, in their existing order, without another database read. */
export function searchAccounts<T extends Pick<AccountRow, "id" | "name" | "bank">>(
	accounts: T[],
	query?: string | null,
) {
	const q = (query ?? "").trim().toLowerCase()
	return accounts.filter(
		account =>
			!q ||
			account.name.toLowerCase().includes(q) ||
			account.bank.toLowerCase().includes(q) ||
			account.id.toLowerCase().includes(q),
	)
}

export const accountList = (
	rows: AccountReadRows,
	query: string | null | undefined,
	today: string,
	base: Currency,
) =>
	searchAccounts(rows.accounts, query)
		.sort((a, b) => a.name.localeCompare(b.name))
		.map(accountActivity(rows, today, base))

/** `statements` holds at least the Account's, `allocations` at least theirs. */
export function accountDetail(rows: AccountReadRows, id: string, today: string, base: Currency) {
	const account = findAccount(rows, id)
	const statements = rows.statements.filter(s => s.account_id === id)
	return accountActivity({ ...rows, statements }, today, base)(account)
}

function findAccount({ accounts }: Pick<Tables, "accounts">, id: string) {
	const account = accounts.find(a => a.id === id)
	if (!account) throw new Error("Account not found.")
	return account
}

export type BalanceInput = {
	/** What it holds in the base currency, without its other currencies. */
	balance?: number
	/** Every other currency it has. One without amounts keeps the balance it had. */
	currencies?: (Partial<ForeignMoney> & Pick<ForeignMoney, "currency">)[]
}

export type AccountInput = BalanceInput & { name: string; closed: boolean }

export type ManualAccountInput = { name: string; balance: number; currencies?: ForeignMoney[] }

type Balances = { balance?: number; currencies?: (ForeignMoney | ForeignCurrency)[] }

/** Whether an edit enters a balance, which is worked back over the Account's Statements. */
export const entersBalance = ({ balance, currencies }: BalanceInput) =>
	balance !== undefined || currencies !== undefined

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
				v.reject(fields.amount, `An empty balance has no ${v.base} value.`)
			return { currency, amount, native_amount }
		}),
	}
}

function validateAccount(input: BalanceInput & { name: string }, base: Currency) {
	const v = new Validator(base)
	const name = v.text(input.name, "name")
	const entered = balances(v, input)
	v.throwIfInvalid()
	return { name, entered }
}

/** The opening balances that produce the entered ones; a currency with Statements always stays. */
function openings(
	account: AccountRow,
	{ balance, currencies }: Balances,
	statements: StatementRow[],
	base: Currency,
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
				base,
			),
		kept,
	)
	return {
		opening_balance,
		opening_currencies: opening_currencies.length ? opening_currencies : undefined,
	}
}

/** Refuses a missing Account and invalid input, before the Account's Statements are read. */
export function checkAccountUpdate(
	rows: Pick<Tables, "accounts">,
	id: string,
	input: AccountInput,
	base: Currency,
) {
	const existing = findAccount(rows, id)
	return { existing, ...validateAccount(input, base) }
}

/** `statements` holds at least the Account's when the edit enters a balance. */
export function accountUpdate(
	rows: Pick<Tables, "accounts" | "statements">,
	id: string,
	input: AccountInput,
	{ base, now }: WriteContext,
) {
	const { existing, name, entered } = checkAccountUpdate(rows, id, input, base)
	const account: AccountRow = {
		...existing,
		name,
		...openings(
			existing,
			entered,
			rows.statements.filter(s => s.account_id === id),
			base,
		),
		closed_at: input.closed ? (existing.closed_at ?? now) : null,
	}
	return { put: { accounts: [account] }, remove: {}, account } satisfies Write & {
		account: AccountRow
	}
}

export function manualAccountCreate(input: ManualAccountInput, { base, newId }: WriteContext) {
	const { name, entered } = validateAccount(input, base)
	const empty: AccountRow = {
		id: newId(),
		name,
		opening_balance: 0,
		closed_at: null,
		bank: "Manual",
		origin: "manual",
	}
	const { opening_balance, opening_currencies } = openings(empty, entered, [], base)
	const account: AccountRow = {
		...empty,
		opening_balance,
		...(opening_currencies && { opening_currencies }),
	}
	return { put: { accounts: [account] }, remove: {}, account } satisfies Write & {
		account: AccountRow
	}
}

/** The Account an import's Statements go to, added when it is missing. */
export function importedAccountEnsure(
	rows: Pick<Tables, "accounts">,
	{ id, name, bank }: Pick<AccountRow, "id" | "name" | "bank">,
) {
	const existing = rows.accounts.find(a => a.id === id)
	if (existing?.origin === "manual") {
		throw new ValidationError({ files: ["Cannot import Statements into a Manual Account."] })
	}
	const account: AccountRow = {
		id,
		name,
		opening_balance: 0,
		closed_at: null,
		bank,
		origin: "imported",
	}
	return { put: { accounts: existing ? [] : [account] }, remove: {} } satisfies Write
}
