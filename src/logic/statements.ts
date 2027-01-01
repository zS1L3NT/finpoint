// Owns: Statement reads, their URL filters, and writes for Statements entered by hand: each reads the rows
// core needs (`src/core/statement-reads.ts`, `src/core/statements.ts`), and a write saves core's result.
// Invariants: each write is one transaction, or part of its caller's, so a purchase on a Manual Account
// saves its Statement and its Record, or neither; a new Statement that is invalid on its own is refused
// before anything is read.

import { type StatementDetail, withRecords } from "@/core/details"
import { pairStatements } from "@/core/pending-copies"
import {
	listMatchedStatements,
	matchStatements,
	type StatementFilters,
} from "@/core/statement-reads"
import {
	checkManualRecord,
	type ManualRecordDraft,
	manualRecordCreate,
	manualRecordTitle,
	type StatementInput,
	statementCreate,
	statementDelete,
	statementUpdate,
	validateStatement,
} from "@/core/statements"
import { db } from "@/data/db"
import { duplicateStatementIds } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { separatePairs } from "@/logic/pending-copies"
import { enrichRecords, readRecordCreateRows, recordWriteTables } from "@/logic/records"
import { enrichStatements } from "@/logic/statement-enrichment"
import { saveWrite, writeContext } from "@/logic/writes"

export type { StatementDetail } from "@/core/details"
export { filterStatements, type StatementFilters } from "@/core/statement-reads"

/** The Statements list's URL filters (an `account_id` of `all` names no Account); `query` is read separately. */
export const STATEMENT_FILTERS = defineFilters({
	params: {
		account_id: "account",
		is_pending: "flag",
		is_unallocated: "flag",
		start_date: "text",
		end_date: "text",
		min_amount: "number",
		max_amount: "number",
	},
	count: [
		["query"],
		["account_id"],
		["is_pending"],
		["is_unallocated"],
		["start_date", "end_date"],
		["min_amount", "max_amount"],
	],
})

const { is_unallocated: _allocation, ...allocatorParams } = STATEMENT_FILTERS.params

/** The Allocator's filters: the Statements list's, without its Allocation filter or that slot. */
export const ALLOCATOR_FILTERS = defineFilters({
	params: allocatorParams,
	count: STATEMENT_FILTERS.count.filter(slot => !slot.includes("is_unallocated")),
})

export function parseStatementFilters(params: ParamSource): StatementFilters {
	return parseFilters(STATEMENT_FILTERS, params)
}

export async function listStatements(filters: StatementFilters = {}) {
	const workspace = filters.ids?.length ? null : await db.statements.toArray()
	const read = workspace ?? (await db.statements.bulkGet(filters.ids ?? [])).filter(s => !!s)
	const enriched = await enrichStatements(
		matchStatements(read, filters),
		duplicateStatementIds,
		workspace
			? async () => pairStatements(workspace, await separatePairs(), workspace)
			: undefined,
	)

	return listMatchedStatements(enriched, filters)
}

export async function createStatement(input: StatementInput) {
	const context = writeContext()
	const { account_id } = validateStatement(input, context.base)

	return db.transaction("rw", db.accounts, db.statements, async () => {
		const account = await db.accounts.get(account_id)
		const write = statementCreate({ accounts: account ? [account] : [] }, input, context)
		await saveWrite(write, {})

		return write.statement
	})
}

export async function createManualRecord(accountId: string, draft: ManualRecordDraft) {
	const context = writeContext()
	manualRecordTitle(draft, context.base)

	return db.transaction("rw", [...recordWriteTables(), db.accounts], async () => {
		const account = await db.accounts.get(accountId)
		const accounts = account ? [account] : []
		checkManualRecord({ accounts }, accountId, draft, context.base)
		const rows = { ...(await readRecordCreateRows({ ...draft, statements: [] })), accounts }
		const write = manualRecordCreate(rows, accountId, draft, context)
		await saveWrite(write, rows)

		return write.record
	})
}

/** A Statement with its Allocations, its Account and, when an edit names one, the Account it moves to. */
async function readEdited(id: string, accountId?: string) {
	const statement = await db.statements.get(id)
	if (!statement) return { statements: [], accounts: [], allocations: [] }
	const accounts = await db.accounts.bulkGet([
		...new Set([statement.account_id, accountId?.trim() || statement.account_id]),
	])
	return {
		statements: [statement],
		accounts: accounts.filter(account => account !== undefined),
		allocations: await db.allocations.where("statement_id").equals(id).toArray(),
	}
}

export async function updateStatement(id: string, input: StatementInput) {
	return db.transaction("rw", [db.statements, db.allocations, db.accounts], async () => {
		const rows = await readEdited(id, input.account_id)
		const write = statementUpdate(rows, id, input, writeContext())
		await saveWrite(write, rows)

		return write.statement
	})
}

export async function deleteStatement(id: string) {
	await db.transaction(
		"rw",
		[db.statements, db.accounts, db.allocations, db.duplicate_dismissals],
		async () => {
			const dismissals = db.duplicate_dismissals
			const rows = {
				...(await readEdited(id)),
				duplicate_dismissals: [
					...(await dismissals.where("statement_id").equals(id).toArray()),
					...(await dismissals.where("other_statement_id").equals(id).toArray()),
				],
			}
			await saveWrite(statementDelete(rows, id), rows)
		},
	)
}

export async function getStatement(id: string): Promise<StatementDetail> {
	const row = await db.statements.get(id)
	const [enriched] = row ? await enrichStatements([row], duplicateStatementIds) : []
	if (!enriched) throw new Error("Statement not found.")
	const allocations = await db.allocations.where("statement_id").equals(id).toArray()
	const recordIds = allocations.map(a => a.record_id)
	const records = await enrichRecords(
		recordIds.length ? await db.records.where("id").anyOf(recordIds).toArray() : [],
	)

	return withRecords(enriched, allocations, records)
}
