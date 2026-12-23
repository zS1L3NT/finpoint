// Owns: the datetime a new Record starts with, and the other dates and times its Statements offer.
// Invariants: only a date without a year needs the previous-year inference; indexed Statements
// keep their date-only bank order, and index zero keeps an explicit time. A candidate with a clock
// time beats every date-only one, even an earlier one; midnight counts as date-only.

import { DateTime } from "luxon"
import { hasTime, parseDatetime } from "@/lib/utils"
import type { Statement } from "@/types"

export function inferRecordDatetime(
	statements: Pick<Statement, "datetime" | "description" | "index">[],
) {
	const dates = statements.flatMap<{
		date: DateTime
		source: "description" | "statement"
		hasTime: boolean
	}>(statement => {
		const statementDate = parseDatetime(statement.datetime)
		if (!statementDate.isValid) return []

		const describedDates = [
			...statement.description.matchAll(
				/(\b\d{2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)|(?<!\d)\d{2}\/\d{2}\/(?:\d{4}|\d{2}))(?=\b|T\d{2}:)(?:[ T]+([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b)?/gi,
			),
		].flatMap(([, dateText = "", hour, minute]) => {
			const numeric = dateText.includes("/")
			const [day = 0, month = 0, year = 0] = dateText.split("/").map(Number)
			let date = numeric
				? DateTime.fromObject({
						day,
						month,
						year: dateText.length === 8 ? 2000 + year : year,
					})
				: DateTime.fromFormat(`${statementDate.year}-${dateText}`, "yyyy-ddMMM", {
						locale: "en",
					})
			if (!date.isValid) return []
			if (!numeric && date > statementDate.endOf("day")) {
				date = DateTime.fromObject({
					year: date.year - 1,
					month: date.month,
					day: date.day,
				})
			}
			if (
				numeric &&
				(date > statementDate.endOf("day") ||
					date < statementDate.minus({ years: 1 }).startOf("day"))
			)
				return []
			return date.isValid
				? [
						{
							date: date.set({
								hour: Number(hour ?? 0),
								minute: Number(minute ?? 0),
							}),
							source: "description" as const,
							hasTime: hour !== undefined,
						},
					]
				: []
		})
		return describedDates.length
			? describedDates
			: [
					{
						date: statementDate,
						source: "statement" as const,
						hasTime: statement.index === 0,
					},
				]
	})
	dates.sort((a, b) => a.date.toMillis() - b.date.toMillis())
	const timedDates = dates.filter(({ date }) => hasTime(date))
	const preferred = timedDates[0] ?? dates[0]

	return {
		value: preferred ? preferred.date.toFormat("yyyy-MM-dd'T'HH:mm") : "",
		source: preferred?.source ?? null,
		hasTime: preferred?.hasTime ?? false,
		dates: [...new Set(dates.map(({ date }) => date.toFormat("yyyy-MM-dd")))],
		times: [...new Set(timedDates.map(({ date }) => date.toFormat("HH:mm")))].sort(),
	}
}
