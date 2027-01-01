// Owns: a Record with the Statements it is allocated to, and a Statement with its Records.
// Invariants: rows may be whole tables or only those attached, with the same answer; each attached row
// carries its Allocation as `pivot`, and the attached rows keep their list's order.

import { compareRecords } from "@/core/analytics"
import type { Currency } from "@/core/currencies"
import { enrichRecords, type RecordReadRows } from "@/core/record-reads"
import type { AllocationRow, StatementRow, Tables } from "@/core/rows"
import {
	compareStatements,
	enrichStatements,
	type StatementContext,
} from "@/core/statement-enrichment"
import { type StatementReadRows, statementContext } from "@/core/statement-reads"
import type { Allocation, Record as AppRecord, Statement } from "@/types"

export type RecordDetail = AppRecord & {
	statements: Array<Statement & { pivot: Allocation }>
}

export type StatementDetail = Statement & {
	records: Array<AppRecord & { pivot: Allocation }>
}

type DetailRows = Omit<RecordReadRows, "statements"> & StatementReadRows & Pick<Tables, "records">

const allocationMoney = ({
	statement_id: _statement,
	record_id: _record,
	...money
}: AllocationRow): Allocation => money

/** `allocations` holds at least the Record's, `statements` at least those they name. */
export function withStatements(
	record: AppRecord,
	allocations: AllocationRow[],
	statements: StatementRow[],
	context: StatementContext,
	base: Currency,
): RecordDetail {
	const pivots = new Map(
		allocations
			.filter(a => a.record_id === record.id)
			.map(a => [a.statement_id, allocationMoney(a)]),
	)
	const attached = statements.filter(s => pivots.has(s.id))
	const enriched = new Map(enrichStatements(attached, context, base).map(s => [s.id, s]))
	return {
		...record,
		statements: attached
			.flatMap(statement => {
				const shown = enriched.get(statement.id)
				const pivot = pivots.get(statement.id)
				return shown && pivot ? [{ ...statement, ...shown, pivot }] : []
			})
			.sort(compareStatements),
	}
}

/** `allocations` holds at least the Statement's, `records` at least those they name. */
export function withRecords(
	statement: Statement,
	allocations: AllocationRow[],
	records: AppRecord[],
): StatementDetail {
	const pivots = new Map(
		allocations
			.filter(a => a.statement_id === statement.id)
			.map(a => [a.record_id, allocationMoney(a)]),
	)
	return {
		...statement,
		records: records
			.flatMap(record => {
				const pivot = pivots.get(record.id)
				return pivot ? [{ ...record, pivot }] : []
			})
			.sort(compareRecords),
	}
}

/** One Record from whole tables. */
export function recordDetail(rows: DetailRows, id: string, base: Currency) {
	const [record] = enrichRecords(
		rows.records.filter(r => r.id === id),
		rows,
		rows.records,
		base,
	)
	if (!record) throw new Error("Record not found.")
	return withStatements(record, rows.allocations, rows.statements, statementContext(rows), base)
}

/** One Statement from whole tables. */
export function statementDetail(rows: DetailRows, id: string, base: Currency) {
	const [statement] = enrichStatements(
		rows.statements.filter(s => s.id === id),
		statementContext(rows),
		base,
	)
	if (!statement) throw new Error("Statement not found.")
	const allocations = rows.allocations.filter(a => a.statement_id === id)
	const attached = new Set(allocations.map(a => a.record_id))
	const records = enrichRecords(
		rows.records.filter(r => attached.has(r.id)),
		rows,
		rows.records,
		base,
	)
	return withRecords(statement, allocations, records)
}
