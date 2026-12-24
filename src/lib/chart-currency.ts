import { baseCurrency, currencySymbol } from "@/lib/currencies"

const compactAmount = new Intl.NumberFormat("en-SG", {
	notation: "compact",
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
})

export function formatChartCurrency(value: number) {
	return `${value < 0 ? "−" : ""}${currencySymbol(baseCurrency())}${compactAmount.format(Math.abs(value)).toLowerCase()}`
}
