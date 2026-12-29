import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { getRecord } from "@/logic/records"
import { replacementCandidates, replacementReview } from "@/logic/replacements"
import { getStatement, listStatements } from "@/logic/statements"
import { workspace } from "../support/database"
import { type Recording, recordWorkspace, workspaces } from "../support/pending-copies-baseline"
import recorded from "./pending-copies.base.json"

const reads = { listStatements, getStatement, getRecord, replacementCandidates, replacementReview }

const base = recorded as unknown as Record<string, Recording>
const data = workspaces()

workspace("empty")

test("Bank copy baseline: every read of the sparse workspace finds the pairs main found at d5fd647a", async () => {
	expect(await recordWorkspace(data.sparse, db, reads)).toEqual(base.sparse)
})

test("Bank copy baseline: every read of the crowded workspace finds the pairs main found at d5fd647a", async () => {
	expect(await recordWorkspace(data.crowded, db, reads)).toEqual(base.crowded)
})

test("Bank copy baseline: every read of the repeated workspace finds the pairs main found at d5fd647a", async () => {
	expect(await recordWorkspace(data.repeated, db, reads)).toEqual(base.repeated)
})

test("Bank copy baseline: every read of the large workspace finds the pairs main found at d5fd647a", async () => {
	expect(await recordWorkspace(data.large, db, reads)).toEqual(base.large)
})

test("Bank copy baseline: a single read names the same pair as the whole list", () => {
	for (const { pairs, previews, picked, attached } of Object.values(base)) {
		const pendingOf = new Map(
			pairs.flatMap(([pending, copy]) => [
				[pending, pending],
				[copy, pending],
			]),
		)
		for (const [id, pending] of [...previews, ...picked, ...attached] as [
			string,
			string | null,
		][])
			expect([id, pending]).toEqual([id, pendingOf.get(id) ?? null])
	}
})
