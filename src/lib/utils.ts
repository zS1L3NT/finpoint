import { type ClassValue, clsx } from "clsx"
import { DateTime } from "luxon"
import { twMerge } from "tailwind-merge"

export const cn = (...inputs: ClassValue[]) => {
	return twMerge(clsx(inputs))
}

export const round2 = (number: number) => {
	return Math.round(number * 100) / 100
}

export function slugify(value: string): string {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
}

export const parseDatetime = (value: string) => {
	return DateTime.fromFormat(value, "yyyy-MM-dd HH:mm")
}

export const hasTime = (datetime: DateTime) => datetime.toFormat("HH:mm") !== "00:00"

export const parseDate = (value: string) => {
	return DateTime.fromFormat(value, "yyyy-MM-dd")
}

export const formatDatetime = (value: string) => {
	const datetime = parseDatetime(value)
	if (datetime.isValid) {
		return datetime.toFormat(hasTime(datetime) ? "d MMM y, h:mm a" : "d MMM y")
	} else {
		return "<invalid datetime>"
	}
}

export { formatCurrency } from "@/lib/currencies"

export const pluralize = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? "" : "s"}`

export const classForCurrency = (amount: number) => {
	return amount < 0 ? "text-destructive" : amount > 0 ? "text-creative" : "text-foreground"
}

export const selectableMonthlyBudgets = <T extends { id: string; archived: boolean }>(
	monthlyBudgets: T[],
	currentId?: string | null,
) =>
	monthlyBudgets.filter(
		monthlyBudget => !monthlyBudget.archived || monthlyBudget.id === currentId,
	)

export const selectableAccounts = <T extends { id: string; closed_at: string | null }>(
	accounts: T[],
	currentId?: string | null,
) => accounts.filter(account => !account.closed_at || account.id === currentId)

export function groupBy<T>(items: Iterable<T>, keyOf: (item: T) => string) {
	const groups = new Map<string, T[]>()
	for (const item of items) {
		const key = keyOf(item)
		const group = groups.get(key)
		if (group) group.push(item)
		else groups.set(key, [item])
	}
	return groups
}
