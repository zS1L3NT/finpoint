"use client"

import { DateTime } from "luxon"
import { armMonthTransition } from "@/hooks/use-month-transition"
import { useUrlParams } from "@/hooks/use-url-params"

export function useMonthParams() {
	const { params } = useUrlParams()
	const now = DateTime.now()
	const parsed = DateTime.fromFormat(
		`${params.get("month") ?? now.toFormat("MMMM")} ${params.get("year") ?? String(now.year)}`,
		"MMMM yyyy",
	)
	const month = parsed.isValid ? (parsed.monthLong ?? now.toFormat("MMMM")) : now.toFormat("MMMM")
	const year = parsed.isValid ? parsed.year : now.year
	const date = DateTime.fromFormat(`${month} ${year}`, "MMMM yyyy")

	return { month, year, date }
}

/** Moves the Dashboard to another month, keeping its view and scope and dropping the rest. */
export function useChangeMonth() {
	const { date } = useMonthParams()
	const { params, setParams } = useUrlParams()

	return (next: DateTime, day?: string) => {
		if (next.hasSame(date, "month")) return
		armMonthTransition(next > date ? 1 : -1)
		setParams({
			...Object.fromEntries([...params.keys()].map(key => [key, null])),
			month: next.toFormat("MMMM"),
			year: String(next.year),
			scope: params.get("scope"),
			view: params.get("view"),
			day,
		})
	}
}
