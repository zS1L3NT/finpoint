// Owns: an Account's currency lots (each time it got foreign money, at the rate paid for it) and what
// its foreign payments cost at those rates.
// Invariants: lots and costs are worked out from the opening balance and the Statements, never
// stored; money out uses the lot the user picked for it first, then the oldest; money spent before
// any arrived comes out of the next lot; the payment that empties a lot takes its last cents, so the
// payments of a lot cost exactly what the lot did; money paid back returns to the lots its payment
// used, at what it cost; on an Imported Account all money in is paid back unless it is one side of an
// exchange, and with no payment picked it is for the latest ones; money without a cost prices nothing.

import { type AccountRow, db, type StatementRow } from "@/data/db"
import type { ForeignCurrency, ForeignMoney } from "@/lib/currencies"
import { roundCurrency } from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { inputToStored } from "@/logic/shared"

export const OPENING_LOT = "opening"
/** The `rate_from` of a Statement whose base value the user typed, which no rate replaces. */
export const ENTERED_VALUE = "entered"

type ForeignRow = Pick<StatementRow, "id" | "datetime" | "description" | "index" | "rate_from"> &
	ForeignMoney & {
		/** Money in that nobody exchanged for: it gives back what the latest payments spent. */
		returned?: boolean
	}

export type CurrencyLot = ForeignMoney & {
	id: string
	/** Null for the opening balance. */
	datetime: string | null
	description: string | null
	/** How much is left, in its own currency. */
	remaining: number
}

/** What came from or went back to one lot, with all the lot bought, whose rate no rounding blurs. */
export type LotPart = ForeignMoney & { lot: string; bought: ForeignMoney }

export type PaymentCost = {
	/** Below zero, like the payment; a part no lot covers is counted at the last lot's rate. */
	amount: number
	/** What it took from each lot, above zero. */
	parts: LotPart[]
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

/** Cuts whole units into parts in proportion, so the parts add up to `to` and none outgrows its own. */
function shares(amounts: number[], to: number, round: (value: number) => number) {
	const from = amounts.reduce((sum, amount) => sum + amount, 0)
	let before = 0
	return amounts.map(amount => {
		const start = round((before * to) / from)
		before = round(before + amount)
		return round(round((before * to) / from) - start)
	})
}

type Taken = { lot?: CurrencyLot & { left: number }; native: number; amount: number }

/** What every payment in one currency cost and what is left of every lot; `rows` are one Account's. */
export function costPayments(opening: ForeignMoney | undefined, rows: ForeignRow[]) {
	const ordered = [...rows].sort(chronological)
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
	const bought = ({ currency, amount, native_amount }: ForeignMoney): ForeignMoney => ({
		currency,
		amount,
		native_amount,
	})
	const spend = (native: number, preferred?: string): PaymentCost & { takes: Taken[] } => {
		const takes: Taken[] = []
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
			takes.push({ lot, native: taken, amount })
			if (lot.amount > 0)
				parts.push({
					lot: lot.id,
					currency,
					amount,
					native_amount: taken,
					bought: bought(lot),
				})
		}
		const last = lots.findLast(({ amount }) => amount > 0)
		const cost = parts.reduce((sum, part) => sum + part.amount, 0)
		const uncovered = round2(parts.reduce((left, part) => left - part.native_amount, native))
		const rest = last ? (uncovered * last.amount) / last.native_amount : 0
		if (wanted > 0) takes.push({ native: wanted, amount: round2(rest) })
		// A few won are worth less than a cent, but money never has a base value of nothing.
		return { amount: -Math.max(round2(cost + rest), 0.01), parts, uncovered, takes }
	}
	const spent = new Map<string, Taken[]>()
	const outstanding = (takes: Taken[]) => takes.reduce((sum, take) => sum + take.native, 0)
	/** Returns money to where these payments took it from, and answers what it had cost. */
	const giveBack = ({ currency, native_amount }: ForeignMoney, from: Taken[][]) => {
		let wanted = native_amount
		let value = 0
		const parts = new Map<string, LotPart>()
		// Money spent beyond every lot is owed first, or a lot would hold more than the Account does.
		for (const takes of [
			...from.map(takes => takes.filter(({ lot }) => !lot)),
			...from.map(takes => takes.filter(({ lot }) => lot)),
		]) {
			const all = outstanding(takes)
			const native = Math.min(wanted, all)
			if (native <= 0) continue
			const cost = takes.reduce((sum, take) => sum + take.amount, 0)
			const natives = shares(
				takes.map(take => take.native),
				native,
				amount => roundCurrency(amount, currency),
			)
			const amounts = shares(
				takes.map(take => take.amount),
				round2((cost * native) / all),
				round2,
			)
			takes.forEach((take, i) => {
				const back = natives[i] ?? 0
				const amount = amounts[i] || 0
				take.native = roundCurrency(take.native - back, currency)
				take.amount = round2(take.amount - amount)
				if (take.lot) {
					take.lot.remaining = roundCurrency(take.lot.remaining + back, currency)
					take.lot.left = round2(take.lot.left + amount)
					const part = parts.get(take.lot.id)
					if (back && take.lot.amount > 0)
						parts.set(take.lot.id, {
							lot: take.lot.id,
							currency,
							amount: round2(amount + (part?.amount ?? 0)),
							native_amount: roundCurrency(
								back + (part?.native_amount ?? 0),
								currency,
							),
							bought: bought(take.lot),
						})
				}
				value = round2(value + amount)
			})
			wanted = roundCurrency(wanted - native, currency)
		}
		return { amount: Math.max(value, 0.01), parts: [...parts.values()], uncovered: 0 }
	}

	if (opening && opening.native_amount > 0) receive(OPENING_LOT, opening)
	const isBought = (row: ForeignRow) => row.native_amount > 0 && !refunded(row) && !row.returned
	// With nothing exchanged there is no rate to go back to, so money paid back is all there is.
	const anyBought = lots.length > 0 || ordered.some(isBought)
	const isLot = (row: ForeignRow) =>
		anyBought ? isBought(row) : row.native_amount > 0 && !refunded(row)
	for (const row of ordered) if (isLot(row)) receive(row.id, row, row)
	if (opening && opening.native_amount < 0) spend(-opening.native_amount)

	const costs = new Map<string, PaymentCost>()
	const refunds = new Map<string, PaymentCost>()
	for (const row of ordered) {
		if (row.native_amount < 0) {
			const { takes, ...cost } = spend(-row.native_amount, row.rate_from)
			costs.set(row.id, cost)
			spent.set(row.id, takes)
			continue
		}
		if (isLot(row)) continue
		const payment = refunded(row)
		const latest = [...spent].reverse()
		const from = [
			...latest.filter(([id]) => id === payment?.id),
			...latest.filter(([id]) => id !== payment?.id),
		].map(([, takes]) => takes)
		const covered =
			from.reduce((sum, takes) => sum + outstanding(takes), 0) >= row.native_amount
		const returned = covered ? giveBack(row, from) : undefined
		const cost = payment && costs.get(payment.id)
		const refund =
			payment && (!cost || cost.uncovered || payment.rate_from === ENTERED_VALUE || !covered)
				? {
						amount: Math.max(
							round2((row.native_amount * payment.amount) / payment.native_amount),
							0.01,
						),
						parts: [],
						uncovered: 0,
					}
				: returned
		if (refund) refunds.set(row.id, refund)
		if (!covered) receive(row.id, { ...row, amount: refund?.amount ?? row.amount }, row)
	}
	return { lots: lots.map(({ left: _left, ...lot }): CurrencyLot => lot), costs, refunds }
}

/** Marks the money in on an Imported Account that no exchange brought. */
function withReturned(account: AccountRow | undefined, rows: StatementRow[]) {
	const sides = new Set(rows.map(row => `${row.datetime}\n${row.amount}\n${row.currency ?? ""}`))
	const currencies = [...new Set(rows.map(row => row.currency ?? ""))]
	const isExchange = ({ datetime, amount, currency }: StatementRow) =>
		currencies.some(
			other => other !== currency && sides.has(`${datetime}\n${-amount}\n${other}`),
		)
	return rows.filter(isForeign).map(row => ({
		...row,
		returned: account?.origin === "imported" && row.native_amount > 0 && !isExchange(row),
	}))
}

/** One Account's Statements in each foreign currency, with what it opened with. */
export async function currencyRows(accountId: string) {
	const account = await db.accounts.get(accountId)
	const rows = await db.statements.where("account_id").equals(accountId).toArray()
	const foreign = withReturned(account, rows)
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
	const all = await db.statements.toArray()
	const statements = accounts.flatMap(account =>
		withReturned(
			account,
			all.filter(row => row.account_id === account.id),
		),
	)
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
		const account = accounts.find(account => account.id === account_id)
		const { lots, costs, refunds } = costPayments(
			account?.opening_currencies?.find(held => held.currency === currency),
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
					rate_from,
					returned:
						saved?.returned ?? (account?.origin === "imported" && native_amount > 0),
				},
			],
		)
		const refund = refunds.get(id)
		if (refund) return refund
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

/** Before `from` goes: `to` takes over its rate, and what used its rate. */
export async function passRates(from: StatementRow, to: StatementRow) {
	await moveRates([from.id], to.id)
	if (from.rate_from && !to.rate_from && to.currency)
		await db.statements.update(to.id, { rate_from: from.rate_from })
}
