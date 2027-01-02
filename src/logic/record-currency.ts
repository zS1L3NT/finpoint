// Owns: a Record's currency: which one a new Record starts in, what each Statement has left to
// allocate in it, and the base value of a share typed in it.
// Invariants: the base value is what counts (D-046); taking all that is left of a Statement takes
// its last cents too, so shares that add up to a Statement in its own currency also do in the base
// one; a Statement in another currency than the Record's has no rate between them, so only the
// user knows its amount, unless it pays for a Record that has no base value yet.

import {
	type ForeignCurrency,
	formatMoney,
	type Money,
	roundCurrency,
	sgdAtRate,
	signedAmount,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import type { Statement } from "@/types"

type Allocable = Pick<
	Statement,
	"amount" | "currency" | "native_amount" | "allocable_amount" | "allocable_native_amount"
>

/** The only foreign currency among them; the base one for several, or for an exchange, which nets to nothing. */
export function usualRecordCurrency(statements: Money[]): ForeignCurrency | undefined {
	const foreign = new Set(statements.flatMap(({ currency }) => currency ?? []))
	return foreign.size === 1 && sumMoney(statements).amount ? [...foreign][0] : undefined
}

/** A base amount of this Statement in the Statement's own currency. */
export const nativeShare = ({ amount, currency, native_amount = 0 }: Money, share: number) =>
	currency && amount ? roundCurrency((share * native_amount) / amount, currency) : 0

/** What a Statement has left to allocate, with what the Record being edited already has of it. */
export function moneyLeft(statement: Allocable, own?: Money): Money {
	const amount = round2(statement.allocable_amount + (own?.amount ?? 0))
	const { currency, allocable_native_amount = 0 } = statement
	if (!currency) return { amount }
	const held =
		own?.currency === currency
			? (own.native_amount ?? 0)
			: nativeShare(statement, own?.amount ?? 0)
	return {
		amount,
		currency,
		native_amount: roundCurrency(allocable_native_amount + held, currency),
	}
}

/** An Allocation in `currency`; it has no amount there when only the user knows it. */
export function allocationIn(
	currency: ForeignCurrency | undefined,
	statement: Allocable,
	left: Money,
	amount = left.amount,
): Money {
	if (!currency) return { amount }
	if (statement.currency !== currency) return { amount, currency }
	return {
		amount,
		currency,
		native_amount: amount === left.amount ? left.native_amount : nativeShare(statement, amount),
	}
}

/**
 * The Allocations of a Record with no base value yet: when only one has no amount in its currency,
 * that one is taken to pay the rest of the Record.
 */
export function payRest<T extends Money>(record: Money, allocations: T[]): T[] {
	const { currency } = record
	const [unknown, ...more] = allocations.filter(item => item.native_amount === undefined)
	if (!currency || !unknown || more.length) return allocations
	const native_amount = subtractMoney(record, sumMoney(allocations, currency)).native_amount ?? 0
	return native_amount * unknown.amount > 0
		? allocations.map(item => (item === unknown ? { ...item, native_amount } : item))
		: allocations
}

/** The base value of `native` out of what a Statement in that currency has left. */
export function baseShare(native: number, statement: Money, left: Money) {
	if (native === left.native_amount) return left.amount
	const amount = sgdAtRate(native, statement) ?? 0
	// A few won are worth less than a cent, but money never has a base value of nothing; and a share
	// can round a cent past what is left.
	const value = amount || (native && Math.sign(native) * 0.01)
	const past = value * left.amount > 0 && round2(Math.abs(value) - Math.abs(left.amount)) === 0.01
	return past ? left.amount : value
}

export const sumMoney = (items: Money[], currency?: ForeignCurrency): Money => {
	const amount = round2(items.reduce((sum, item) => sum + item.amount, 0))
	return currency
		? {
				amount,
				currency,
				native_amount: roundCurrency(
					items.reduce((sum, item) => sum + (item.native_amount ?? 0), 0),
					currency,
				),
			}
		: { amount }
}

/** The same money the other way. */
export const negativeMoney = ({ amount, currency, native_amount = 0 }: Money): Money => ({
	amount: -amount,
	...(currency && { currency, native_amount: -native_amount }),
})

export const positiveMoney = (money: Money) =>
	signedAmount(money) < 0 ? negativeMoney(money) : money

/** `a` less `b`, in their own currency when it is the same one. */
export const subtractMoney = (a: Money, b: Money): Money =>
	sumMoney(
		[a, negativeMoney(b)],
		a.currency === b.currency && a.native_amount !== b.native_amount ? a.currency : undefined,
	)

/** Two amounts as text where they differ: in their own currency, or in the base one. */
export function comparedMoney(a: Money, b: Money): [string, string] {
	const native = a.currency === b.currency && a.native_amount !== b.native_amount
	return native
		? [formatMoney(a), formatMoney(b)]
		: [formatMoney({ amount: a.amount }), formatMoney({ amount: b.amount })]
}
