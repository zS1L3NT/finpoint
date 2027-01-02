import { baseCurrency, currencySymbol } from "@/lib/currencies"

const compactAmount = new Intl.NumberFormat("en-SG", {
	notation: "compact",
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
})

export function formatChartCurrency(value: number) {
	return `${value < 0 ? "−" : ""}${currencySymbol(baseCurrency())}${compactAmount.format(Math.abs(value)).toLowerCase()}`
}

/** Money to the nearest whole unit, for figures read at a glance. */
export function formatWholeCurrency(value: number) {
	const whole = Math.round(Math.abs(value))
	return `${value < 0 && whole ? "-" : ""}${currencySymbol(baseCurrency())}${whole.toLocaleString("en-SG")}`
}

const shortNumber = new Intl.NumberFormat("en-SG", {
	notation: "compact",
	maximumSignificantDigits: 2,
})

/** A bar's amount without its currency, short enough for a day's column. */
export function formatBarAmount(value: number) {
	const whole = Math.round(Math.abs(value))
	const text = whole < 1000 ? String(whole) : shortNumber.format(whole).toLowerCase()
	return `${value < 0 && whole ? "-" : ""}${text}`
}
