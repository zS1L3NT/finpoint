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

const FORM_ALLOCATIONS = [1, 25, 250]

/**
 * The dense workspace with a Title of its own for every Record, and Records with 1, 25 and 250
 * Allocations in the base currency (`t1-form-sgd-25`) and in won (`t1-form-krw-25`).
 */
export function recordFormWorkspace(copies: number): Fixture {
	const workspace = denseWorkspace(copies)
	const { records = [], statements = [], allocations = [] } = workspace.stores
	const [record, statement] = [records[0], statements[0]]
	workspace.stores.records = records.map((row, i) => ({ ...row, title: `${row.title} no. ${i}` }))
	for (const currency of ["SGD", "KRW"])
		for (const count of FORM_ALLOCATIONS) {
			const id = `t1-form-${currency.toLowerCase()}-${count}`
			const money = (i: number) => ({
				amount: -(10 + i / 100),
				...(currency === "KRW" && { currency, native_amount: -(10_000 + i * 10) }),
			})
			const shares = Array.from({ length: count }, (_, i) => money(i))
			workspace.stores.records.push({
				...record,
				id,
				title: `Shared bill ${currency} ${count}`,
				amount: Math.round(shares.reduce((sum, s) => sum + s.amount, 0) * 100) / 100,
				...(currency === "KRW" && {
					currency,
					native_amount: shares.reduce((sum, s) => sum + (s.native_amount || 0), 0),
				}),
			})
			shares.forEach((share, i) => {
				const statement_id = `${id}-s-${i}`
				statements.push({
					...statement,
					...share,
					id: statement_id,
					description: `Shared bill ${currency} ${count} part ${i}`,
				})
				allocations.push({ statement_id, record_id: id, ...share })
			})
		}
	return workspace
}

function suffixed(row: Row, fields: string[], copy: number): Row {
	if (!copy) return row
	return { ...row, ...Object.fromEntries(fields.map(f => [f, `${row[f]}-x${copy}`])) }
}

/**
 * Adds `count` Pending Statements to one Account, every other one with a Bank copy two days later,
 * and a long confirmed history of the same few amounts, so finding a copy has something to search.
 */
export function withBankCopies(workspace: Fixture, count: number): Fixture {
	const template = workspace.stores.statements?.find(row => row.is_pending === 0)
	if (!template) throw new Error("The workspace has no confirmed Statement to copy.")
	const statement = (id: string, day: number, shop: number, is_pending: number): Row => ({
		...template,
		id,
		datetime: `${new Date(Date.UTC(2026, 9, 14 - day)).toISOString().slice(0, 10)} 12:00`,
		description: `${"abcdefghij"[shop % 10]}shop ${"klmnopqrst"[Math.floor(shop / 10) % 10]}market`,
		amount: -(5 + (shop % 5)),
		is_pending,
	})
	workspace.stores.statements?.push(
		...Array.from({ length: count }, (_, i) => [
			statement(`bench-p-${i}`, 2 + (i % 28), i, 1),
			...(i % 2 ? [] : [statement(`bench-c-${i}`, i % 28, i, 0)]),
			...Array.from({ length: 5 }, (_, k) => statement(`bench-h-${i}-${k}`, 60 + i + k * 90, i + k, 0)),
		]).flat(),
	)
	return workspace
}
