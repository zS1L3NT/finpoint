// Owns: reading what core needs to pair a Pending Statement with its bank copy.
// Invariants: only Confirmed Statements close to a Pending one are read; every Statement is read only
// when core asks for the whole workspace.

import { copySpans, pairable, pairStatements, separateKeys } from "@/core/pending-copies"
import { db, type StatementRow } from "@/data/db"

export type { PendingPair } from "@/core/pending-copies"

/** The Confirmed Statements of each Account from a Pending one's day until its copy can arrive. */
async function confirmedNear(pending: StatementRow[]) {
	const rows = await Promise.all(
		copySpans(pending).map(({ account, from, until }) =>
			db.statements
				.where("[account_id+datetime]")
				.between([account, from], [account, until])
				.toArray(),
		),
	)
	return rows.flat().filter(row => row.is_pending === 0)
}

export async function separatePairs() {
	return separateKeys(await db.duplicate_dismissals.toArray())
}

/** The pairs `rows` can be in, under the ids of both their Statements. */
export async function pendingPairs(rows: StatementRow[]) {
	const separate = await separatePairs()
	const pending = pairable(rows, await db.statements.where("is_pending").equals(1).toArray())
	const near = [...pending, ...(await confirmedNear(pending))]
	return (
		pairStatements(near, separate) ??
		pairStatements(near, separate, await db.statements.toArray())
	)
}
