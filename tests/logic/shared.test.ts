import { expect, test } from "bun:test"
import { formatRelativeTime } from "@/logic/shared"

test("Relative time: names the largest whole unit since or until a moment, and now within a second", () => {
	const now = Date.parse("2026-10-15T12:00:00Z")
	const at = (seconds: number) =>
		formatRelativeTime(new Date(now + seconds * 1000).toISOString(), now)
	const unit = (value: number, name: Intl.RelativeTimeFormatUnit) =>
		new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "narrow" }).format(
			value,
			name,
		)
	expect([at(0), at(-1), at(1)]).toEqual(["now", "now", "now"])
	expect([at(-2), at(-59)]).toEqual([unit(-2, "second"), unit(-59, "second")])
	expect([at(-60), at(-3599)]).toEqual([unit(-1, "minute"), unit(-59, "minute")])
	expect([at(-3600), at(-86399)]).toEqual([unit(-1, "hour"), unit(-23, "hour")])
	expect([at(-86400), at(3 * 86400)]).toEqual([unit(-1, "day"), unit(3, "day")])
})
