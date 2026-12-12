import { expect, test } from "bun:test"
import { formatChartCurrency } from "@/lib/chart-currency"

test("chart currency: always shows two decimals, a true minus sign and a k suffix for thousands", () => {
	expect(formatChartCurrency(748.6)).toBe("$748.60")
	expect(formatChartCurrency(-202.8)).toBe("−$202.80")
	expect(formatChartCurrency(0)).toBe("$0.00")
	expect(formatChartCurrency(1400)).toBe("$1.40k")
	expect(formatChartCurrency(-1400)).toBe("−$1.40k")
})
