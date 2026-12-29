import { expect, test } from "bun:test"
import { record as recordAnswers, serialize } from "../support/suggestions-recording"
import recorded from "./suggestions.base.json"

// The larger workspaces of the recording in suggestions.test.ts. They take seconds to answer, so
// they stay out of the file the mutation score runs once per mutant.
async function answersAsRecorded(name: keyof typeof recorded) {
	const want = recorded[name]
	const got = JSON.parse(serialize(await recordAnswers([name])))[name]

	expect(got.records).toBe(want.records)
	expect(got.statements).toBe(want.statements)
	expect(got.suggestions).toEqual(want.suggestions)
	expect(got.similar).toEqual(want.similar)
	expect(got.rules).toEqual(want.rules)
	expect(got.accuracy).toEqual(want.accuracy)
}

test("Suggestions: the fuzz-wide workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("fuzz-wide"),
)

test("Suggestions: the dense-10 workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("dense-10"),
)

test("Suggestions: the dense-80 workspace answers as recorded", { timeout: 120_000 }, () =>
	answersAsRecorded("dense-80"),
)
