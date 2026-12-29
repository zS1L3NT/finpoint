import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { hashSnapshot } from "@/data/snapshot-hash"
import { previewStatementRule, previewStatements } from "@/logic/statement-rules"
import { workspace } from "../support/database"
import { previewer, recordWorkspace } from "../support/secondary-baseline"
import { workspaces } from "../support/statements-baseline"
import recorded from "./secondary.base.json"

workspace("empty")

test("Secondary baseline: rule previews and snapshot hashes equal main at d5fd647a", async () => {
	const preview = previewer({ previewStatements, previewStatementRule })
	const actual: Record<string, unknown> = {}
	for (const [name, data] of Object.entries(workspaces()))
		actual[name] = await recordWorkspace(data, db, preview, hashSnapshot)
	expect(actual).toEqual(recorded)
})
