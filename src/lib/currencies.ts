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

/** An SGD value and, in a foreign Account, the same money in the Account's currency. */
export type Money = { amount: number; native_amount?: number }

export const isCurrency = (value: unknown): value is Currency =>
	CURRENCIES.some(currency => currency.code === value)

export const foreignCurrency = (account?: { currency?: Currency }) =>
	account?.currency === "SGD" ? undefined : account?.currency

// Browsers disagree on some currencies' decimals (IDR), and stored amounts must not.
export const currencyDecimals = (currency: Currency) =>
	CURRENCIES.find(({ code }) => code === currency)?.decimals ?? 2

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

export const formatCurrency = (amount: number, currency: Currency = "SGD") =>
	currencyFormat(currency).format(amount)

export const currencySymbol = (currency: Currency) =>
	currencyFormat(currency)
		.formatToParts(0)
		.find(part => part.type === "currency")?.value ?? currency

export const formatNative = (money: Money, account: { currency?: Currency }) => {
	const currency = foreignCurrency(account)
	return currency && money.native_amount !== undefined
		? formatCurrency(money.native_amount, currency)
		: undefined
}

export const formatMoney = (money: Money, account: { currency?: Currency }) =>
	[formatNative(money, account), formatCurrency(money.amount)].filter(Boolean).join(" · ")

/** The SGD value of `native` at the rate `paid` holds, when it holds one. */
export function sgdAtRate(native: number, { amount, native_amount = 0 }: Money) {
	return amount * native_amount > 0
		? roundCurrency((native * amount) / native_amount, "SGD")
		: undefined
}

/** What money out of an Account cost; money in cost whatever was paid for it, which only the user knows. */
export const spentAtRate = (native: number, held: Money) =>
	native < 0 ? sgdAtRate(native, held) : undefined

/** The figure typed for one Account, kept as typed when another Account is chosen. */
export function moneyIn(
	typed: number,
	currency: Currency | undefined,
	convert: (native: number) => number | undefined,
): Money {
	if (!currency) return { amount: roundCurrency(typed, "SGD") }
	const native_amount = roundCurrency(typed, currency)
	return { amount: convert(native_amount) ?? 0, native_amount }
}

export function formatRate({ amount, native_amount = 0 }: Money, currency: Currency) {
	if (amount * native_amount <= 0) return undefined
	const rate = native_amount / amount
	const digits = rate < 10 ? 4 : rate < 1000 ? 3 : 2
	return `$1 = ${new Intl.NumberFormat("en-SG", {
		style: "currency",
		currency,
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	}).format(rate)}`
}
