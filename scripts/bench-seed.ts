import { type Fixture, fixture, type Row } from "../tests/fixtures"

// Copy 1 keeps the dense fixture's ids, so ids the feature tests name stay valid; copy k adds
// `-x<k>`. Accounts, Categories, Budgets and the rest are shared by every copy, so one Budget
// holds the Records of all of them.
const ID_FIELDS: Record<string, string[]> = {
	records: ["id"],
	statements: ["id"],
	allocations: ["statement_id", "record_id"],
	budget_records: ["record_id"],
	duplicate_dismissals: ["statement_id", "other_statement_id"],
}

/** The dense scenario with its Records, Statements and the rows that link them repeated `copies` times. */
export function denseWorkspace(copies: number): Fixture {
	const dense = fixture("dense")
	for (const [store, fields] of Object.entries(ID_FIELDS)) {
		const rows = dense.stores[store] ?? []
		dense.stores[store] = Array.from({ length: copies }, (_, k) =>
			rows.map(row => suffixed(row, fields, k)),
		).flat()
	}
	return dense
}

function suffixed(row: Row, fields: string[], copy: number): Row {
	if (!copy) return row
	return { ...row, ...Object.fromEntries(fields.map(f => [f, `${row[f]}-x${copy}`])) }
}
