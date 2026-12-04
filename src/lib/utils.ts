import { type ClassValue, clsx } from "clsx"
import { DateTime } from "luxon"
import { twMerge } from "tailwind-merge"

export const cn = (...inputs: ClassValue[]) => {
	return twMerge(clsx(inputs))
}

export const round2 = (number: number) => {
	return Math.round(number * 100) / 100
}

export const parseDatetime = (value: string) => {
	return DateTime.fromFormat(value, "yyyy-MM-dd HH:mm")
}

export const parseDate = (value: string) => {
	return DateTime.fromFormat(value, "yyyy-MM-dd")
}

export const formatDatetime = (value: string) => {
	const datetime = parseDatetime(value)
	if (datetime.isValid) {
		return datetime.toFormat("d MMM y, h:mm a")?.replace("12:00 AM", "-")
	} else {
		return "<invalid datetime>"
	}
}

// Constructing an Intl.NumberFormat is far costlier than formatting with one;
// tables and chart axes call this thousands of times per render.
const currencyFormat = new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" })

export const formatCurrency = (amount: number) => {
	return currencyFormat.format(amount)
}

export const pluralize = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`

/** A Record's place as written: "Bugis", or "Bugis → Changi" when it went somewhere. */
export const locationLabel = (from: string | null, to: string | null) =>
	from && to ? `${from} → ${to}` : from

export const classForCurrency = (amount: number) => {
	return amount < 0 ? "text-destructive" : amount > 0 ? "text-creative" : "text-foreground"
}

/** Active Monthly Budgets plus the archived one that is the current value, so a select can still show it. */
export const selectableMonthlyBudgets = <T extends { id: string; archived: boolean }>(
	monthlyBudgets: T[],
	currentId?: string | null,
) =>
	monthlyBudgets.filter(
		monthlyBudget => !monthlyBudget.archived || monthlyBudget.id === currentId,
	)
