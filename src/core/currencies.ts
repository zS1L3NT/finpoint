// Owns: the currency list, the Money types and the money rules that depend on the base currency.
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

/** A base amount of this money in the money's own currency. */
export const nativeShare = (
	{ amount, currency, native_amount = 0 }: Money,
	share: number,
	base: Currency,
) => (currency && amount ? roundCurrency((share * native_amount) / amount, currency, base) : 0)
