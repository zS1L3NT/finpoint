import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { duplicateGroups, duplicateStatementIds } from "@/logic/duplicates"
import {
	replacementCandidates,
	replacementReview,
	suggestedReplacementCounts,
} from "@/logic/replacements"
import { listStatements } from "@/logic/statements"
import { workspace } from "../support/database"
import { type Baseline, recordWorkspace, workspaces } from "../support/statements-baseline"
import recorded from "./statements.base.json"

const base = recorded as Baseline
const reads = {
	listStatements,
	duplicateGroups,
	duplicateStatementIds,
	suggestedReplacementCounts,
	replacementCandidates,
	replacementReview,
}

workspace("empty")

test("Statement baseline: current ordered read answers equal main at dfc4e416", async () => {
	expect(Object.keys(base.workspaces)).toEqual(Object.keys(workspaces()))
	for (const [name, data] of Object.entries(workspaces())) {
		const actual = await recordWorkspace(name, data, db, reads)
		expect({ workspace: name, rows: actual }).toEqual({
			workspace: name,
			rows: base.workspaces[name].map(({ output, ...call }) => ({
				...call,
				result: base.outputs[output],
			})),
		})
	}
})

test("Statement baseline: the recording includes non-empty suggestions, reviews, chains and ordered ids", () => {
	const result = (space: string, name: string) => {
		const row = base.workspaces[space].find(row => row.name === name)
		if (!row) throw new Error(`Missing baseline case ${space}/${name}`)
		return base.outputs[row.output]
	}
	const counts = result("adversarial", "counts/mixed") as Record<string, number>
	expect(counts.pending).toBeGreaterThan(0)
	expect(counts["pending-positive"]).toBeGreaterThan(0)
	expect(Object.keys(counts)).toEqual([
		"pending",
		"pending-positive",
		"pending-free",
		"pending-zero",
	])
	const page = result("adversarial", "candidates/default") as Awaited<
		ReturnType<typeof replacementCandidates>
	>
	expect(page.data.some(s => s.id === "history-candidate" && !s.is_exact_amount)).toBe(true)
	expect(page.data.some(s => s.is_exact_amount)).toBe(true)
	expect(page.data.findIndex(s => s.id === "tie-a")).toBeLessThan(
		page.data.findIndex(s => s.id === "tie-b"),
	)
	const review = result("adversarial", "review/tie-a") as Awaited<
		ReturnType<typeof replacementReview>
	>
	expect(review.can_replace).toBe(true)
	expect(review.allocations.length).toBe(2)
	const groups = result("adversarial", "duplicates/default") as Awaited<
		ReturnType<typeof duplicateGroups>
	>
	expect(groups.find(g => g.id === "chain-a")?.pairs).toEqual([
		["chain-a", "chain-b"],
		["chain-b", "chain-c"],
	])
	const ids = result("adversarial", "duplicates/ordered-ids") as string[]
	expect(ids).toEqual(groups.flatMap(g => g.statements.map(s => s.id)))
	expect(ids).not.toEqual([...ids].sort())
	expect(result("dismissed", "duplicates/default")).not.toEqual(groups)
	expect(result("dismissed", "duplicates/ignore-descriptions")).toEqual(
		result("adversarial", "duplicates/ignore-descriptions"),
	)
	expect(result("corpus", "candidates/default")).not.toEqual(page)
})
