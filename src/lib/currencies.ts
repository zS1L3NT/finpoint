export const CURRENCIES = [
	{ code: "SGD", name: "Singapore Dollar", decimals: 2 },
	{ code: "AUD", name: "Australian Dollar", decimals: 2 },
	{ code: "CAD", name: "Canadian Dollar", decimals: 2 },
	{ code: "CNY", name: "Chinese Yuan", decimals: 2 },
	{ code: "EUR", name: "Euro", decimals: 2 },
	{ code: "GBP", name: "British Pound", decimals: 2 },
	{ code: "HKD", name: "Hong Kong Dollar", decimals: 2 },
	{ code: "IDR", name: "Indonesian Rupiah", decimals: 0 },
	{ code: "INR", name: "Indian Rupee", decimals: 2 },
	{ code: "JPY", name: "Japanese Yen", decimals: 0 },
	{ code: "KRW", name: "South Korean Won", decimals: 0 },
	{ code: "MYR", name: "Malaysian Ringgit", decimals: 2 },
	{ code: "NZD", name: "New Zealand Dollar", decimals: 2 },
	{ code: "PHP", name: "Philippine Peso", decimals: 2 },
	{ code: "CHF", name: "Swiss Franc", decimals: 2 },
	{ code: "THB", name: "Thai Baht", decimals: 2 },
	{ code: "TWD", name: "New Taiwan Dollar", decimals: 2 },
	{ code: "USD", name: "US Dollar", decimals: 2 },
	{ code: "VND", name: "Vietnamese Dong", decimals: 0 },
] as const

export type Currency = (typeof CURRENCIES)[number]["code"]

/** Any currency but the base one, which `isForeignCurrency` checks. */
export type ForeignCurrency = Currency

export const isCurrency = (value: unknown): value is Currency =>
	CURRENCIES.some(({ code }) => code === value)

export const DEFAULT_BASE_CURRENCY: Currency = "SGD"

let base: Currency = DEFAULT_BASE_CURRENCY

/** What money without a currency of its own is in. Only its name can change: nothing is converted. */
export const baseCurrency = () => base

export function setBaseCurrency(currency: Currency) {
	if (currency === base) return
	base = currency
	formats.clear()
}

/** Money's base value and, when it is in another currency, that currency and the amount in it. */
export type Money = { amount: number; currency?: ForeignCurrency; native_amount?: number }

export type ForeignMoney = { currency: ForeignCurrency; amount: number; native_amount: number }

export const isForeignCurrency = (value: unknown): value is ForeignCurrency =>
	isCurrency(value) && value !== base

// Browsers disagree on some currencies' decimals (IDR), and stored amounts must not. Base amounts
// always keep two, so naming another base currency never hides part of one.
export const currencyDecimals = (currency: Currency) =>
	currency === base ? 2 : (CURRENCIES.find(({ code }) => code === currency)?.decimals ?? 2)

export const roundCurrency = (amount: number, currency: Currency) => {
	const scale = 10 ** currencyDecimals(currency)
	return Math.round(amount * scale) / scale + 0
}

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

/** Money's base value, or its own amount until it has one: only its sign means the same in both. */
export const signedAmount = ({ amount, native_amount = 0 }: Money) => amount || native_amount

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
export function addForeign<T extends ForeignMoney>(
	held: T[],
	{ currency, amount, native_amount = 0 }: Money,
): (T | ForeignMoney)[] {
	if (!currency) return held
	const added = (entry: ForeignMoney) => ({
		...entry,
		amount: roundCurrency(entry.amount + amount, base),
		native_amount: roundCurrency(entry.native_amount + native_amount, currency),
	})
	return held.some(entry => entry.currency === currency)
		? held.map(entry => (entry.currency === currency ? added(entry) : entry))
		: [...held, added({ currency, amount: 0, native_amount: 0 })].sort((a, b) =>
				a.currency.localeCompare(b.currency),
			)
}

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
