import { expect, test } from "bun:test"
import { dismissedDuplicatePairs, duplicateGroups } from "@/logic/duplicates"
import { seed } from "../support/database"
import { highlights, plain, type Recording } from "../support/duplicate-cards-baseline"
import { workspaces } from "../support/statements-baseline"
import recorded from "./duplicate-cards.base.json"

test("Duplicate cards: fragments equal the original tokens, keys and props across recorded workspaces", async () => {
	const after = highlights()
	const before = new Map(
		(recorded as Recording).map(row => [JSON.stringify(row.descriptions), row]),
	)
	for (const { descriptions, output } of before.values())
		expect(plain(after(descriptions))).toEqual(output)

	let groups = 0
	for (const data of Object.values(workspaces())) {
		await seed(data)
		for (const group of [
			...(await duplicateGroups(false)),
			...(await duplicateGroups(true)),
			...(await dismissedDuplicatePairs()),
		]) {
			expect(before.has(JSON.stringify(group.statements.map(s => s.description)))).toBe(true)
			groups++
		}
	}
	expect(groups).toBeGreaterThan(100)
})
