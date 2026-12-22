import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { listRecords, searchRecords } from "@/logic/records"
import { type Baseline, workspaces } from "../support/budgets-baseline"
import { seed, workspace } from "../support/database"
import recorded from "./budgets.base.json"

workspace("empty")

test("Records search: filtering a snapshot preserves main's ordered query answers", async () => {
	const base = recorded as Baseline
	for (const [name, data] of Object.entries(workspaces())) {
		await seed(data)
		for (const call of base.workspaces[name]) {
			if (call.method !== "listRecords") continue
			const filters = call.args[0] as Parameters<typeof listRecords>[0]
			const records = await listRecords({ ...filters, query: null })
			const result = JSON.parse(JSON.stringify(searchRecords(records, filters?.query)))
			expect(
				name === "empty"
					? result
					: { sha256: createHash("sha256").update(JSON.stringify(result)).digest("hex") },
			).toEqual(base.outputs[call.output])
		}
	}
})
