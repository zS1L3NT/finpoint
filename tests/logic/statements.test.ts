import { expect, test } from "bun:test"
import { getRecord } from "@/logic/records"
import { createPendingStatement, getStatement, updatePendingStatement } from "@/logic/statements"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

workspace("populated")

test("pending Statement: changing its amount leaves its Records' amounts unchanged (D-064)", async () => {
	const pending = await createPendingStatement({
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-14T19:00",
		amount: -40,
		description: "Dinner with friends",
	})
	const record = await createRecord({
		title: "Dinner",
		amount: -25,
		datetime: "2026-10-14T19:00",
		categoryId: IDS.categories.dining,
		allocations: [{ statementId: pending.id, amount: -25 }],
	})

	await updatePendingStatement(pending.id, {
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-14T19:00",
		amount: -30,
		description: "Dinner with friends",
	})

	expect((await getStatement(pending.id)).amount).toBe(-30)
	const saved = await getRecord(record)
	expect(saved.amount).toBe(-25)
	expect(saved.statements.map(s => [s.id, s.pivot.amount])).toEqual([[pending.id, -25]])
})
