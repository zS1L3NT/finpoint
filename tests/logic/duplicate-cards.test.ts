import { expect, test } from "bun:test"
import { dismissedDuplicatePairs, duplicateGroups } from "@/logic/duplicates"
import { seed } from "../support/database"
import { highlights } from "../support/duplicate-cards-baseline"
import { REV, workspaces } from "../support/statements-baseline"

const before = highlights(REV)
const after = highlights()
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))

test("Duplicate cards: fragments equal the original tokens, keys and props across recorded workspaces", async () => {
	let groups = 0
	for (const data of Object.values(workspaces())) {
		await seed(data)
		for (const group of [
			...(await duplicateGroups(false)),
			...(await duplicateGroups(true)),
			...(await dismissedDuplicatePairs()),
		]) {
			const descriptions = group.statements.map(s => s.description)
			expect(plain(after(descriptions))).toEqual(plain(before(descriptions)))
			groups++
		}
	}
	expect(groups).toBeGreaterThan(100)
	for (const descriptions of [
		[],
		[""],
		[" \t\n", " "],
		[" CAFÉ\tOrchid!  coffee\n", "café orchid! TEA"],
		["東京 茶 İ ΣΟΣ", "東京\t茶 i σος"],
	])
		expect(plain(after(descriptions))).toEqual(plain(before(descriptions)))
})
