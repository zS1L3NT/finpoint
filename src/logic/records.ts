// Owns: Record reads and the Records list's URL filters: each reads the rows core needs
// (`src/core/record-reads.ts`, `src/core/details.ts`); Record writes also run core's
// (`src/core/records.ts`) and save the result.
// Invariants: each write is one transaction, so createMatchingRecords is all or none; a draft that is
// invalid on its own is refused before anything is read; People list by frequency (D-079).

import { type RecordDetail, withStatements } from "@/core/details"
import * as core from "@/core/record-reads"
import {
	byFrequency,
	listMatchedRecords,
	matchRecords,
	needsPeopleOrder,
	type RecordFilters,
} from "@/core/record-reads"
import {
	checkRevision,
	type MatchingDraft,
	type RecordDraft,
	recordCreate,
	recordCreateMatching,
	recordDelete,
	recordUpdate,
	validateRecordDraft,
} from "@/core/records"
import { type AllocationRow, db, type RecordRow } from "@/data/db"
import { readSettings } from "@/data/settings"
import { baseCurrency } from "@/lib/currencies"
import { duplicateStatementIds } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { pendingStatementIds } from "@/logic/incomplete-records"
import { loadLocations } from "@/logic/locations"
import { pendingPairs } from "@/logic/pending-copies"
import { saveWrite, writeContext } from "@/logic/writes"

export type { RecordDetail } from "@/core/details"
export { type RecordFilters, searchRecords } from "@/core/record-reads"
export { ConflictError, type RecordDraft, type RecordStatementInput } from "@/core/records"

/**
 * The Records list's URL filters; `query` is read separately. Flags also read `"1"` and `"0"`,
 * which links to this list have always accepted.
 */
export const RECORD_FILTERS = defineFilters({
	params: {
		location: "text",
		start_date: "text",
		end_date: "text",
		min_amount: "number",
		max_amount: "number",
		is_allocated: "looseFlag",
		status: "text",
		category_ids: "list",
		monthly_budget_id: "text",
		show_unbudgeted: "looseFlag",
		effective_income: "looseFlag",
		effective_spending: "looseFlag",
		effective_contributions: "looseFlag",
		effective_withdrawals: "looseFlag",
		treatment: "text",
	},
	count: [
		["query"],
		["location"],
		["start_date", "end_date"],
		["min_amount", "max_amount"],
		["is_allocated", "status"],
		[{ parsed: "category_ids" }],
		["monthly_budget_id", { parsed: "show_unbudgeted" }],
		["treatment"],
		[{ parsed: "effective_income" }],
		[{ parsed: "effective_spending" }],
		[{ parsed: "effective_contributions" }],
		[{ parsed: "effective_withdrawals" }],
	],
})

export function parseRecordFilters(params: ParamSource): RecordFilters {
	return parseFilters(RECORD_FILTERS, params)
}

async function readRecordsByDate(start?: string | null, end?: string | null) {
	if (!start && !end) return db.records.toArray()
	if (start && end && start > end) return db.records.count().then(() => [] as RecordRow[])
	const last = `${end?.slice(0, 10)}\uffff`
	const dates = db.records.where("datetime")
	return (
		start && end
			? dates.between(start, last, true, true)
			: start
				? dates.aboveOrEqual(start)
				: dates.belowOrEqual(last)
	).toArray()
}

const pendingStatements = async () =>
	[...(await pendingStatementIds())].map(id => ({ id, is_pending: 1 }))

export async function enrichRecords(rows: RecordRow[]) {
	const ids = [...new Set(rows.map(r => r.id))]
	const [locations, settings, categories, monthly_budgets, statements, allocations, everyRecord] =
		await db.transaction(
			"r",
			[
				db.locations,
				db.settings,
				db.categories,
				db.monthly_budgets,
				db.allocations,
				db.statements,
				db.records,
			],
			async () =>
				Promise.all([
					db.locations.toArray(),
					readSettings(),
					db.categories.toArray(),
					db.monthly_budgets.toArray(),
					pendingStatements(),
					ids.length
						? Promise.all(
								ids.map(id =>
									db.allocations.where("record_id").equals(id).toArray(),
								),
							).then(lists => lists.flat())
						: db.allocations.count().then(() => [] as AllocationRow[]),
					needsPeopleOrder(rows)
						? db.records.toArray()
						: db.records.count().then(() => [] as RecordRow[]),
				]),
		)

	return core.enrichRecords(
		rows,
		{ locations, settings, categories, monthly_budgets, statements, allocations },
		everyRecord,
		baseCurrency(),
	)
}

export async function listRecords(filters: RecordFilters = {}) {
	const { start_date, end_date, exclude_budget_id } = filters
	const [
		locations,
		settings,
		categories,
		monthly_budgets,
		allocations,
		statements,
		records,
		budget_records,
	] = await db.transaction(
		"r",
		[
			db.locations,
			db.settings,
			db.categories,
			db.monthly_budgets,
			db.allocations,
			db.statements,
			db.records,
			...(exclude_budget_id ? [db.budget_records] : []),
		],
		async () =>
			Promise.all([
				db.locations.toArray(),
				readSettings(),
				db.categories.toArray(),
				db.monthly_budgets.toArray(),
				db.allocations.toArray(),
				pendingStatements(),
				readRecordsByDate(start_date, end_date),
				exclude_budget_id
					? db.budget_records.where("budget_id").equals(exclude_budget_id).toArray()
					: [],
			]),
	)
	const matched = matchRecords(
		{
			locations,
			settings,
			categories,
			monthly_budgets,
			allocations,
			statements,
			records,
			budget_records,
		},
		filters,
	)
	const everyRecord =
		(start_date || end_date) && needsPeopleOrder(matched.records)
			? await db.records.toArray()
			: records

	return listMatchedRecords(matched, everyRecord, filters, baseCurrency())
}

export async function getRecord(id: string): Promise<RecordDetail> {
	const row = await db.records.get(id)
	const [record] = row ? await enrichRecords([row]) : []
	if (!record) throw new Error("Record not found.")
	const own = await db.allocations.where("record_id").equals(id).toArray()
	const statementIds = own.map(a => a.statement_id)
	const [statements, allocations, accounts] = await Promise.all([
		statementIds.length ? db.statements.where("id").anyOf(statementIds).toArray() : [],
		statementIds.length
			? db.allocations.where("statement_id").anyOf(statementIds).toArray()
			: [],
		db.accounts.toArray(),
	])
	const duplicates = await duplicateStatementIds(accounts)
	const pairs = await pendingPairs(statements)

	return withStatements(
		record,
		own,
		statements,
		{ accounts, allocations, duplicates, pairs },
		baseCurrency(),
	)
}

export const recordWriteTables = () => [
	db.records,
	db.allocations,
	db.budgets,
	db.budget_records,
	db.categories,
	db.statements,
	db.monthly_budgets,
	db.locations,
	db.settings,
]

const found = <T>(rows: (T | undefined)[]) => rows.filter(row => row !== undefined)

/** What every Record write checks a draft against: only the rows the draft names. */
async function readNamedRows({
	category_id,
	monthly_budget,
}: Pick<RecordDraft, "category_id" | "monthly_budget">) {
	const [category, budget, locations, settings] = await Promise.all([
		db.categories.get(category_id.trim()),
		monthly_budget.kind === "explicit" ? db.monthly_budgets.get(monthly_budget.id) : undefined,
		db.locations.toArray(),
		readSettings(),
	])
	return {
		categories: found([category]),
		monthly_budgets: found([budget]),
		locations,
		settings,
	}
}

async function readStatements(draft: RecordDraft) {
	const ids = [...new Set(draft.statements.map(s => s.id))]
	if (!ids.length) return { statements: [], allocations: [] }
	const [statements, allocations] = await Promise.all([
		db.statements.bulkGet(ids),
		Promise.all(ids.map(id => db.allocations.where("statement_id").equals(id).toArray())),
	])
	return { statements: found(statements), allocations: allocations.flat() }
}

export async function readRecordCreateRows(draft: RecordDraft) {
	return {
		...(await readNamedRows(draft)),
		...(await readStatements(draft)),
		budgets: await db.budgets.toArray(),
	}
}

export async function createRecord(draft: RecordDraft) {
	const context = writeContext()
	validateRecordDraft(draft, context.base)

	return db.transaction("rw", recordWriteTables(), async () => {
		const rows = await readRecordCreateRows(draft)
		const write = recordCreate(rows, draft, context)
		await saveWrite(write, rows)

		return write.record
	})
}

/**
 * Creates one Record per Statement from shared details; each takes its own Statement's
 * remaining amount and date. All or none are created.
 */
export async function createMatchingRecords(details: MatchingDraft, statementIds: string[]) {
	return db.transaction("rw", recordWriteTables(), async () => {
		const rows = {
			...(await readNamedRows(details)),
			statements: found(await db.statements.bulkGet(statementIds)),
			allocations: await db.allocations.toArray(),
			budgets: await db.budgets.toArray(),
		}
		const write = recordCreateMatching(rows, details, statementIds, writeContext())
		await saveWrite(write, rows)

		return write.created
	})
}

/** `revision` is the one the editor opened; a newer one in storage means another write got there first. */
export async function updateRecord(id: string, draft: RecordDraft, revision: number) {
	const context = writeContext()
	validateRecordDraft(draft, context.base)

	return db.transaction(
		"rw",
		[
			db.records,
			db.allocations,
			db.categories,
			db.statements,
			db.monthly_budgets,
			db.locations,
			db.settings,
		],
		async () => {
			checkRevision(await db.records.get(id), revision)
			const { statements, allocations } = await readStatements(draft)
			const rows = {
				...(await readNamedRows(draft)),
				statements,
				allocations: [
					...(await db.allocations.where("record_id").equals(id).toArray()),
					...allocations.filter(a => a.record_id !== id),
				],
				records: await db.records.toArray(),
			}
			const write = recordUpdate(rows, id, draft, revision, context)
			await saveWrite(write, rows)

			return write.record
		},
	)
}

export async function deleteRecord(id: string) {
	await db.transaction(
		"rw",
		[db.records, db.allocations, db.budget_records, db.locations],
		async () => {
			const [records, allocations, budget_records, locations] = await Promise.all([
				db.records.toArray(),
				db.allocations.where("record_id").equals(id).toArray(),
				db.budget_records.where("record_id").equals(id).toArray(),
				db.locations.toArray(),
			])
			const rows = { records, allocations, budget_records, locations }
			await saveWrite(recordDelete(rows, id), rows)
		},
	)
}

export async function recordCompletions() {
	const [records, index] = await Promise.all([db.records.toArray(), loadLocations()])

	const unique = (values: (string | null)[]) =>
		[...new Set(values.filter((v): v is string => !!v?.trim()))].sort((a, b) =>
			a.localeCompare(b),
		)

	return {
		titles: unique(records.map(r => r.title)),
		/** Every Location as typed, with its parts so suggestions can show each one's type. */
		locations: [...index.byId.keys()]
			.map(id => ({ text: index.text(id) ?? "", parts: index.parts(id) }))
			.filter(option => option.text)
			.sort((a, b) => a.text.localeCompare(b.text)),
		people: byFrequency(records)(new Set(records.flatMap(r => r.people))),
		/** Every Location and the defaults, so a Location field can show where text would land. */
		locationTree: { rows: [...index.byId.values()], defaults: index.defaults },
	}
}
