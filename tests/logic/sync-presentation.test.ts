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

/** Card copy simplified since the recording, by the title recorded; every other status is unchanged. */
const SIMPLIFIED: Record<string, { title: string; detail?: string }> = {
	"Checking Drive…": { title: "Checking Drive…", detail: "" },
	"Writing to Drive…": { title: "Writing to Drive…", detail: "" },
	"Reading from Drive…": { title: "Reading from Drive…", detail: "" },
	"Not backed up yet": {
		title: "Sync across devices",
		detail: "Keep a copy in your Google Drive.",
	},
	"Needs your decision": {
		title: "Both copies changed",
		detail: "Overwrite this browser to keep the Drive copy, or Drive to keep this one.",
	},
	"Reconnect Google Drive": {
		title: "Sign-in expired",
		detail: "Reconnect to resume syncing.",
	},
	"In sync with Google Drive": { title: "In sync" },
}

/** The recording as the app shows it now: simpler card copy and no separate Drive state line. */
function simplified({ sidebar, link, banner }: Presentation) {
	return { sidebar, link, banner: { ...banner, ...SIMPLIFIED[banner.title] } }
}

test("sync presentation: every recorded snapshot shows what the app showed at a3b43bf9, apart from the simplified card copy", () => {
	const wrong = base.rows.flatMap((row, index) => {
		const input = decode(row, base.set)
		const actual = syncPresentation(input, base.now)
		const shown = base.outputs[row[10]]
		const expected = shown && simplified(shown)
		return isDeepStrictEqual(actual, expected) ? [] : [{ index, input, expected, actual }]
	})
	expect({ count: wrong.length, first: wrong.slice(0, 3) }).toEqual({ count: 0, first: [] })
})
