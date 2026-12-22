import { afterAll, beforeAll, expect, test } from "bun:test"
import { isDeepStrictEqual } from "node:util"
import { syncPresentation } from "@/logic/sync-presentation"
import {
	assertCoverage,
	type Baseline,
	decode,
	type Presentation,
	pinLocale,
} from "../support/sync-presentation-baseline"
import recorded from "./sync-presentation.base.json"

// The recording is what the sidebar dot and the Data page showed at a3b43bf9, for every
// combination of the snapshot fields they read (tests/support/sync-presentation-baseline.ts
// regenerates it from that commit). Dates and relative times format in en-US and UTC wherever
// this runs.
const base = recorded as unknown as Baseline
let unpin: (() => void) | undefined
beforeAll(() => {
	unpin = pinLocale()
})
afterAll(() => unpin?.())

test("sync presentation: the recording covers every kind, activity, pause and dirty state, conflict and error", () => {
	assertCoverage(base)
})

/** The recording with the conflict copy shortened since: nothing else about a conflict changed. */
function withShorterConflict(shown: Presentation | undefined) {
	if (!shown) return shown
	const { driveCopy, banner } = shown
	const decide = "Needs your decision"
	return {
		...shown,
		driveCopy: driveCopy.label === decide ? { ...driveCopy, label: "Changed" } : driveCopy,
		banner:
			banner.title === decide
				? { ...banner, detail: "Both copies changed. Keep one; the other is replaced." }
				: banner,
	}
}

test("sync presentation: every recorded snapshot shows what the app showed at a3b43bf9, apart from the shorter conflict copy", () => {
	const wrong = base.rows.flatMap((row, index) => {
		const input = decode(row, base.set)
		const actual = syncPresentation(input, base.now)
		const expected = withShorterConflict(base.outputs[row[10]])
		return isDeepStrictEqual(actual, expected) ? [] : [{ index, input, expected, actual }]
	})
	expect({ count: wrong.length, first: wrong.slice(0, 3) }).toEqual({ count: 0, first: [] })
})
