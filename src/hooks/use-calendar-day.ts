import { DateTime } from "luxon"
import { useChangeMonth, useMonthParams } from "@/hooks/use-month-params"
import { useUrlParams } from "@/hooks/use-url-params"
import type { CalendarView } from "@/logic/dashboard-calendar"

/** The day Week and Lanes are turned to, from the address: today, or the month's first, by default. */
export function useCalendarDay({ days, period }: CalendarView) {
	const { date } = useMonthParams()
	const changeMonth = useChangeMonth()
	const { params, setParams } = useUrlParams()
	const asked = params.get("day")
	const selected =
		days.find(day => day.date === asked)?.date ??
		(period.is_current ? period.today : (days.find(day => day.in_month)?.date ?? period.today))

	const select = (day: string) => {
		const next = DateTime.fromISO(day)
		if (days.some(({ date }) => date === day)) setParams({ day }, { replace: true })
		else if (!next.hasSame(date, "month")) changeMonth(next, day)
	}

	return {
		selected,
		select,
		/** Turns whole weeks, into the month before or after when this one has no more. */
		turn: (weeks: number) =>
			select(
				DateTime.fromISO(selected)
					.startOf("week")
					.plus({ weeks, days: weeks < 0 ? 6 : 0 })
					.toFormat("yyyy-MM-dd"),
			),
	}
}
