// Owns: an Account's currency lots: each time it got foreign money, at the rate paid for it.
// Invariants: lots are worked out from the opening balance and the Statements, never stored; money
// out uses the oldest lot first; money spent before any arrived comes out of the next lot; what is
// left in every lot adds up to the currency's balance unless that is negative.

import { db } from "@/data/db"
import type { ForeignCurrency, ForeignMoney } from "@/lib/currencies"
import { roundCurrency } from "@/lib/currencies"

export type CurrencyLot = ForeignMoney & {
	id: string
	/** Null for the opening balance. */
	datetime: string | null
	description: string | null
	/** How much is left, in its own currency. */
	remaining: number
}

export async function listCurrencyLots(accountId: string, currency: ForeignCurrency) {
	const account = await db.accounts.get(accountId)
	const statements = (await db.statements.where("account_id").equals(accountId).toArray())
		.filter(statement => statement.currency === currency)
		.sort((a, b) => a.datetime.localeCompare(b.datetime) || a.index - b.index)
	const opening = account?.opening_currencies?.find(held => held.currency === currency)

	const moves = [
		...(opening ? [{ ...opening, id: "opening", datetime: null, description: null }] : []),
		...statements.map(({ id, datetime, description, amount, native_amount = 0 }) => ({
			id,
			datetime,
			description,
			amount,
			currency,
			native_amount,
		})),
	]
	let spent = moves.reduce((sum, move) => sum - Math.min(move.native_amount, 0), 0)
	const lots: CurrencyLot[] = []
	for (const move of moves) {
		if (move.native_amount <= 0) continue
		const used = Math.min(spent, move.native_amount)
		spent -= used
		lots.push({ ...move, remaining: roundCurrency(move.native_amount - used, currency) })
	}

	return lots
}
