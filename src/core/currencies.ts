// Owns: the currency list, the Money types, the money rules and text that depend on the base currency,
// and money in integer cents.
// Invariants: the base currency is always an argument; `src/lib/currencies.ts` wraps these with the
// app's current one.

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

export const DEFAULT_BASE_CURRENCY: Currency = "SGD"

/** Any currency but the base one, which `isForeignCurrency` checks. */
export type ForeignCurrency = Currency

export const isCurrency = (value: unknown): value is Currency =>
	CURRENCIES.some(({ code }) => code === value)

/** Money's base value and, when it is in another currency, that currency and the amount in it. */
export type Money = { amount: number; currency?: ForeignCurrency; native_amount?: number }

export type ForeignMoney = { currency: ForeignCurrency; amount: number; native_amount: number }

export const isForeignCurrency = (value: unknown, base: Currency): value is ForeignCurrency =>
	isCurrency(value) && value !== base

// Browsers disagree on some currencies' decimals (IDR), and stored amounts must not. Base amounts
// always keep two, so naming another base currency never hides part of one.
export const currencyDecimals = (currency: Currency, base: Currency) =>
	currency === base ? 2 : (CURRENCIES.find(({ code }) => code === currency)?.decimals ?? 2)

export const roundCurrency = (amount: number, currency: Currency, base: Currency) => {
	const scale = 10 ** currencyDecimals(currency, base)
	return Math.round(amount * scale) / scale + 0
}

/** `held` with `money` added to its currency; base money leaves it as it was. */
export function addForeign<T extends ForeignMoney>(
	held: T[],
	{ currency, amount, native_amount = 0 }: Money,
	base: Currency,
): (T | ForeignMoney)[] {
	if (!currency) return held
	const added = (entry: ForeignMoney) => ({
		...entry,
		amount: roundCurrency(entry.amount + amount, base, base),
		native_amount: roundCurrency(entry.native_amount + native_amount, currency, base),
	})
	return held.some(entry => entry.currency === currency)
		? held.map(entry => (entry.currency === currency ? added(entry) : entry))
		: [...held, added({ currency, amount: 0, native_amount: 0 })].sort((a, b) =>
				a.currency.localeCompare(b.currency),
			)
}

/** `balance` is the base value of everything held. */
export type Holdings = { balance: number; currencies?: ForeignMoney[] }

/** What an Account holds in one currency, or in the base currency when none is named. */
export function heldMoney(
	{ balance, currencies = [] }: Holdings,
	currency: ForeignCurrency | undefined,
	base: Currency,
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
		amount: currencies.reduce(
			(left, held) => roundCurrency(left - held.amount, base, base),
			balance,
		),
	}
}

/** Each currency an Account has money in, the base one first; that one alone when it has none. */
export function holdings(account: Holdings, base: Currency): Money[] {
	const foreign = account.currencies?.filter(money => money.amount || money.native_amount) ?? []
	const own = heldMoney(account, undefined, base)
	return own.amount || !foreign.length ? [own, ...foreign] : foreign
}

/** A base amount of this money in the money's own currency. */
export const nativeShare = (
	{ amount, currency, native_amount = 0 }: Money,
	share: number,
	base: Currency,
) => (currency && amount ? roundCurrency((share * native_amount) / amount, currency, base) : 0)

const formats = new Map<string, Intl.NumberFormat>()

/** Kept for each currency and its decimals, which are all it depends on, so no base leaves one for another. */
export function currencyFormat(currency: Currency, base: Currency) {
	const decimals = currencyDecimals(currency, base)
	const key = `${currency}${decimals}`
	// Constructing an Intl.NumberFormat is far costlier than formatting with one;
	// tables and chart axes call this thousands of times per render.
	const format =
		formats.get(key) ??
		new Intl.NumberFormat("en-SG", {
			style: "currency",
			currency,
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals,
		})
	formats.set(key, format)
	return format
}

export const formatCurrency = (amount: number, currency: Currency, base: Currency) =>
	currencyFormat(currency, base).format(amount)

export const formatNative = ({ currency, native_amount }: Money, base: Currency) =>
	currency && native_amount !== undefined
		? formatCurrency(native_amount, currency, base)
		: undefined

/** Money in its own currency. */
export const formatMoney = (money: Money, base: Currency) =>
	formatNative(money, base) ?? formatCurrency(money.amount, base, base)

/** Two amounts as text where they differ: in their own currency, or in the base one. */
export function comparedMoney(a: Money, b: Money, base: Currency): [string, string] {
	const native = a.currency === b.currency && a.native_amount !== b.native_amount
	return native
		? [formatMoney(a, base), formatMoney(b, base)]
		: [formatMoney({ amount: a.amount }, base), formatMoney({ amount: b.amount }, base)]
}

export function toCents(value: number | string): number {
	const raw = String(value).trim()
	const negative = raw.startsWith("-")
	const unsigned = raw.replace(/^[-+]/, "")
	const [whole = "0", decimal = ""] = unsigned.split(".")
	return (
		(negative ? -1 : 1) *
		(parseInt(whole || "0", 10) * 100 + parseInt((decimal + "00").slice(0, 2), 10))
	)
}

export function fromCents(cents: number): number {
	return cents / 100
}
