import { expect, spyOn, test } from "bun:test"
import { db } from "@/data/db"
import { suggestedStatementRules } from "@/logic/rule-suggestions"
import {
	listStatementRules,
	previewStatementRule,
	previewStatements,
	statementRecommendations,
} from "@/logic/statement-rules"
import { seed, workspace } from "../support/database"
import { recordWorkspace, WORKSPACES } from "../support/statement-rules-baseline"
import { rulesWorkspace } from "../support/statement-rules-workspace"
import recorded from "./statement-rules.base.json"

workspace("empty")

const rules = {
	listStatementRules,
	previewStatementRule,
	previewStatements,
	statementRecommendations,
}

async function record(name: keyof typeof WORKSPACES) {
	const actual = await recordWorkspace(
		{ db, rules, suggested: suggestedStatementRules },
		WORKSPACES[name],
	)
	return JSON.parse(JSON.stringify(actual))
}

test("Statement Rules baseline: the small workspace suggests, matches, fills in and previews as recorded at f8a6864a", {
	timeout: 120_000,
}, async () => {
	expect(await record("small")).toEqual(recorded.small)
})

test("Statement Rules baseline: the scattered workspace suggests, matches, fills in and previews as recorded at f8a6864a", {
	timeout: 120_000,
}, async () => {
	expect(await record("scattered")).toEqual(recorded.scattered)
})

test("Statement Rules baseline: the large workspace suggests, matches, fills in and previews as recorded at f8a6864a", {
	timeout: 120_000,
}, async () => {
	expect(await record("large")).toEqual(recorded.large)
})

test("Statement Rules mining: looks for a phrase only where its words are, and hands the thread back between steps", async () => {
	await seed(rulesWorkspace(WORKSPACES.small))
	const expected = await suggestedStatementRules()
	const scope = globalThis as { scheduler?: { yield: () => Promise<void> } }
	let now = performance.now()
	let yields = 0
	const clock = spyOn(performance, "now").mockImplementation(() => (now += 10))
	const searches = spyOn(String.prototype, "includes")
	scope.scheduler = {
		yield: async () => {
			yields++
		},
	}
	try {
		expect(await suggestedStatementRules()).toEqual(expected)
		expect(searches.mock.calls.length).toBeLessThan(5 * WORKSPACES.small.statements)
		expect(yields).toBeGreaterThan(WORKSPACES.small.statements)
	} finally {
		delete scope.scheduler
		searches.mockRestore()
		clock.mockRestore()
	}
})
