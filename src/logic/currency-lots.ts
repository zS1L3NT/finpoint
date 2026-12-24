// Owns: an Account's currency lots (each time it got foreign money, at the rate paid for it) and what
// its foreign payments cost at those rates.
// Invariants: lots and costs are worked out from the opening balance and the Statements, never
// stored; money out uses the lot the user picked for it first, then the oldest; money spent before
// any arrived comes out of the next lot; the payment that empties a lot takes its last cents, so the
// payments of a lot cost exactly what the lot did; a refund is a new lot at the rate its payment
// cost; money without a cost prices nothing; a Pending Statement whose imported copy is also there is spent once.

import { db, type StatementRow } from "@/data/db"
import type { ForeignCurrency, ForeignMoney } from "@/lib/currencies"
import { roundCurrency } from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { inputToStored } from "@/logic/shared"

export const OPENING_LOT = "opening"
/** The `rate_from` of a Statement whose base value the user typed, which no rate replaces. */
export const ENTERED_VALUE = "entered"

type ForeignRow = Pick<
	StatementRow,
	"id" | "datetime" | "description" | "index" | "is_pending" | "rate_from"
> &
	ForeignMoney

export type CurrencyLot = ForeignMoney & {
	id: string
	/** Null for the opening balance. */
	datetime: string | null
	description: string | null
	/** How much is left, in its own currency. */
	remaining: number
}

export type PaymentCost = {
	/** Below zero, like the payment; a part no lot covers is counted at the last lot's rate. */
	amount: number
	/** What it took from each lot, above zero. */
	parts: (ForeignMoney & { lot: string })[]
	/** How much of it has no known cost, in its own currency. */
	uncovered: number
}

const isForeign = (row: StatementRow): row is StatementRow & ForeignMoney =>
	row.currency !== undefined && row.native_amount !== undefined

const chronological = (a: ForeignRow, b: ForeignRow) =>
	a.datetime.localeCompare(b.datetime) ||
	a.index - b.index ||
	a.native_amount - b.native_amount ||
	a.id.localeCompare(b.id)

function withoutImportedCopies(rows: ForeignRow[]) {
	const key = (row: ForeignRow) => `${row.datetime}\n${row.native_amount}`
	const imported = new Map<string, number>()
	for (const row of rows)
		if (!row.is_pending) imported.set(key(row), (imported.get(key(row)) ?? 0) + 1)
	return rows.filter(row => {
		const copies = imported.get(key(row)) ?? 0
		if (!row.is_pending || !copies) return true
		imported.set(key(row), copies - 1)
		return false
	})
}

/** What every payment in one currency cost and what is left of every lot; `rows` are one Account's. */
export function costPayments(opening: ForeignMoney | undefined, rows: ForeignRow[]) {
	const ordered = withoutImportedCopies(rows).sort(chronological)
	const payments = new Map(ordered.filter(r => r.native_amount < 0).map(r => [r.id, r]))
	const refunded = (row: ForeignRow) =>
		row.native_amount > 0 && row.rate_from ? payments.get(row.rate_from) : undefined
	const lots: (CurrencyLot & { left: number })[] = []
	const receive = (id: string, money: ForeignMoney, row?: ForeignRow) => {
		const next = lots.findIndex(({ datetime }) => row && datetime && datetime > row.datetime)
		lots.splice(next < 0 ? lots.length : next, 0, {
			id,
			datetime: row?.datetime ?? null,
			description: row?.description ?? null,
			currency: money.currency,
			amount: money.amount,
			native_amount: money.native_amount,
			remaining: money.native_amount,
			left: money.amount,
		})
	}
	const spend = (native: number, preferred?: string): PaymentCost => {
		const parts: PaymentCost["parts"] = []
		let wanted = native
		for (const lot of [
			...lots.filter(({ id }) => id === preferred),
			...lots.filter(({ id }) => id !== preferred),
		]) {
			const taken = Math.min(wanted, lot.remaining)
			if (taken <= 0) continue
			const { currency } = lot
			wanted = roundCurrency(wanted - taken, currency)
			const amount =
				taken === lot.remaining
					? lot.left
					: Math.min(lot.left, round2((taken * lot.amount) / lot.native_amount))
			lot.left = round2(lot.left - amount)
			lot.remaining = roundCurrency(lot.remaining - taken, currency)
			if (lot.amount > 0) parts.push({ lot: lot.id, currency, amount, native_amount: taken })
		}
		const last = lots.findLast(({ amount }) => amount > 0)
		const cost = parts.reduce((sum, part) => sum + part.amount, 0)
		const uncovered = round2(parts.reduce((left, part) => left - part.native_amount, native))
		const rest = last ? (uncovered * last.amount) / last.native_amount : 0
		// A few won are worth less than a cent, but money never has a base value of nothing.
		return { amount: -Math.max(round2(cost + rest), 0.01), parts, uncovered }
	}

	if (opening && opening.native_amount > 0) receive(OPENING_LOT, opening)
	for (const row of ordered)
		if (row.native_amount > 0 && !refunded(row)) receive(row.id, row, row)
	if (opening && opening.native_amount < 0) spend(-opening.native_amount)

	const costs = new Map<string, PaymentCost>()
	const refunds = new Map<string, number>()
	for (const row of ordered) {
		if (row.native_amount < 0) {
			costs.set(row.id, spend(-row.native_amount, row.rate_from))
			continue
		}
		const payment = refunded(row)
		if (!payment) continue
		const cost = costs.get(payment.id)
		const paid =
			cost && !cost.uncovered && payment.rate_from !== ENTERED_VALUE
				? cost.amount
				: payment.amount
		const amount = Math.max(round2((row.native_amount * paid) / payment.native_amount), 0.01)
		refunds.set(row.id, amount)
		receive(row.id, { ...row, amount }, row)
	}
	return { lots: lots.map(({ left: _left, ...lot }): CurrencyLot => lot), costs, refunds }
}

/** One Account's Statements in each foreign currency, with what it opened with. */
export async function currencyRows(accountId: string) {
	const account = await db.accounts.get(accountId)
	const rows = await db.statements.where("account_id").equals(accountId).toArray()
	const foreign = rows.filter(isForeign)
	return (currency: ForeignCurrency) => ({
		opening: account?.opening_currencies?.find(held => held.currency === currency),
		rows: foreign.filter(row => row.currency === currency),
	})
}

export async function listCurrencyLots(accountId: string, currency: ForeignCurrency) {
	const { opening, rows } = (await currencyRows(accountId))(currency)
	return costPayments(opening, rows).lots
}

/** After every other Statement of its minute, so payments keep the order they were entered in. */
export const nextIndex = (rows: Pick<StatementRow, "datetime" | "index">[], datetime: string) =>
	rows.reduce(
		(next, row) => (row.datetime === datetime ? Math.max(next, row.index + 1) : next),
		0,
	)

type Quoted = {
	/** The Statement being edited, which must not count twice. */
	id?: string
	account_id: string
	/** "yyyy-MM-ddTHH:mm" */
	datetime: string
	currency?: ForeignCurrency
	native_amount?: number
	rate_from?: string
}

/** Answers what foreign money about to be saved cost; undefined when only the user knows. */
export async function moneyQuotes() {
	const accounts = await db.accounts.toArray()
	const statements = (await db.statements.toArray()).filter(isForeign)
	return ({
		id = "unsaved",
		account_id,
		datetime,
		currency,
		native_amount,
		rate_from,
	}: Quoted) => {
		if (!currency || !native_amount) return undefined
		const at = inputToStored(datetime)
		const saved = statements.find(row => row.id === id)
		const others = statements.filter(
			row => row.id !== id && row.account_id === account_id && row.currency === currency,
		)
		const { lots, costs, refunds } = costPayments(
			accounts
				.find(account => account.id === account_id)
				?.opening_currencies?.find(held => held.currency === currency),
			[
				...others,
				{
					id,
					datetime: at,
					description: "",
					currency,
					amount: 0,
					native_amount,
					index: saved?.index ?? nextIndex(others, at),
					is_pending: saved?.is_pending ?? 0,
					rate_from,
				},
			],
		)
		const refund = refunds.get(id)
		if (refund !== undefined) return { amount: refund, parts: [] }
		return lots.some(({ amount }) => amount > 0) ? costs.get(id) : undefined
	}
}
export type MoneyQuote = Awaited<ReturnType<typeof moneyQuotes>>

/** Points the Statements that used these Statements' rates at `to`, or at none. */
export async function moveRates(ids: string[], to?: string) {
	const gone = new Set(ids)
	await db.statements
		.filter(row => row.rate_from !== undefined && gone.has(row.rate_from))
		.modify(row => {
			if (to) row.rate_from = to
			else delete row.rate_from
		})
}
