import type { Currency, ForeignCurrency, ForeignMoney, Money } from "@/core/currencies"
import * as core from "@/core/currencies"

export {
	CURRENCIES,
	type Currency,
	type ForeignCurrency,
	type ForeignMoney,
	isCurrency,
	type Money,
} from "@/core/currencies"

export const DEFAULT_BASE_CURRENCY: Currency = "SGD"

let base: Currency = DEFAULT_BASE_CURRENCY

/** What money without a currency of its own is in. Only its name can change: nothing is converted. */
export const baseCurrency = () => base

export function setBaseCurrency(currency: Currency) {
	if (currency === base) return
	base = currency
	formats.clear()
}

export const isForeignCurrency = (value: unknown): value is ForeignCurrency =>
	core.isForeignCurrency(value, base)

export const currencyDecimals = (currency: Currency) => core.currencyDecimals(currency, base)

export const roundCurrency = (amount: number, currency: Currency) =>
	core.roundCurrency(amount, currency, base)

// Constructing an Intl.NumberFormat is far costlier than formatting with one;
// tables and chart axes call this thousands of times per render.
const formats = new Map<Currency, Intl.NumberFormat>()

const currencyFormat = (currency: Currency) => {
	const format =
		formats.get(currency) ??
		new Intl.NumberFormat("en-SG", {
			style: "currency",
			currency,
			minimumFractionDigits: currencyDecimals(currency),
			maximumFractionDigits: currencyDecimals(currency),
		})
	formats.set(currency, format)
	return format
}

export const formatCurrency = (amount: number, currency: Currency = base) =>
	currencyFormat(currency).format(amount)

export const currencySymbol = (currency: Currency) =>
	currencyFormat(currency)
		.formatToParts(0)
		.find(part => part.type === "currency")?.value ?? currency

export const formatNative = ({ currency, native_amount }: Money) =>
	currency && native_amount !== undefined ? formatCurrency(native_amount, currency) : undefined

/** Money in its own currency. */
export const formatMoney = (money: Money) => formatNative(money) ?? formatCurrency(money.amount)

/** The base value of `native` at the rate `paid` holds, when it holds one. */
export function sgdAtRate(native: number, { amount, native_amount = 0 }: Money) {
	return amount * native_amount > 0
		? roundCurrency((native * amount) / native_amount, base)
		: undefined
}

/** What money out of an Account cost; money in cost whatever was paid for it, which only the user knows. */
export const spentAtRate = (native: number, held: Money) =>
	native < 0 ? sgdAtRate(native, held) : undefined

/** The figure as typed, now read as money in `currency`. */
export function moneyIn(
	typed: number,
	currency: ForeignCurrency | undefined,
	convert?: (native: number, currency: ForeignCurrency) => number | undefined,
): Money {
	if (!currency) return { amount: roundCurrency(typed, base) }
	const native_amount = roundCurrency(typed, currency)
	return { amount: convert?.(native_amount, currency) ?? 0, currency, native_amount }
}

/** `held` with `money` added to its currency; base money leaves it as it was. */
export const addForeign = <T extends ForeignMoney>(held: T[], money: Money) =>
	core.addForeign(held, money, base)

type Holdings = { balance: number; currencies?: ForeignMoney[] }

/** What an Account holds in one currency, or in the base currency when none is named. */
export function heldMoney(
	{ balance, currencies = [] }: Holdings,
	currency?: ForeignCurrency,
): Money {
	if (currency)
		return (
			currencies.find(held => held.currency === currency) ?? {
				amount: 0,
				currency,
				native_amount: 0,
			}
		)
	return {
		amount: currencies.reduce((left, held) => roundCurrency(left - held.amount, base), balance),
	}
}

export const withMoney = ({ balance, currencies = [] }: Holdings, money: Money): Holdings => ({
	balance: roundCurrency(balance + money.amount, base),
	currencies: addForeign(currencies, money),
})

/** Each currency an Account has money in, the base one first; that one alone when it has none. */
export function holdings(account: Holdings): Money[] {
	const foreign = account.currencies?.filter(money => money.amount || money.native_amount) ?? []
	const own = heldMoney(account)
	return own.amount || !foreign.length ? [own, ...foreign] : foreign
}

export function formatBalance(account: Holdings) {
	const held = holdings(account)
	return `${formatCurrency(account.balance)}${held.some(({ currency }) => currency) ? ` (${held.map(formatMoney).join(" · ")})` : ""}`
}

/** The currency a new Statement starts in: the latest one's, or the only kind of money it holds. */
export const usualCurrency = (
	account?: Holdings & { last_activity: string | null; last_currency?: ForeignCurrency },
) =>
	!account || account.last_activity || heldMoney(account).amount
		? account?.last_currency
		: account.currencies?.[0]?.currency

export function formatRate({ amount, currency, native_amount = 0 }: Money) {
	if (!currency || amount * native_amount <= 0) return undefined
	const rate = native_amount / amount
	const digits = rate < 10 ? 4 : rate < 1000 ? 3 : 2
	return `${currencySymbol(base)}1 = ${new Intl.NumberFormat("en-SG", {
		style: "currency",
		currency,
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	}).format(rate)}`
}
