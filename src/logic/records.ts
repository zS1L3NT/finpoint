// Owns: Record reads, the Record read model and the Records list filters; Record writes read the rows
// core's need, run them (`src/core/records.ts`) and save the result.
// Invariants: each write is one transaction, so createMatchingRecords is all or none; a draft that is
// invalid on its own is refused before anything is read; Mismatch compares base values, whatever the
// Record's currency; People list by frequency (D-079).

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
import {
	type AllocationRow,
	type CategoryRow,
	db,
	type MonthlyBudgetRow,
	type RecordRow,
} from "@/data/db"
import { readSettings } from "@/data/settings"
import { canUseMonthlyBudget } from "@/lib/analytics"
import { type LocationIndex, locationLabel, partsText, shortParts } from "@/lib/locations"
import { compareRecords, contribution } from "@/logic/analytics"
import { duplicateStatementIds } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import {
	type AllocationTally,
	incompleteBadges,
	isIncompleteRecord,
	pendingStatementIds,
	tallyAllocations,
} from "@/logic/incomplete-records"
import { loadLocations } from "@/logic/locations"
import { pendingPairs } from "@/logic/pending-copies"
import { resolveRecordChoices } from "@/logic/record-choices"
import {
	compareStatements,
	enrichStatement,
	tallyStatementAllocations,
} from "@/logic/statement-enrichment"
import { saveWrite, writeContext } from "@/logic/writes"
import type { Allocation, Record as AppRecord, Statement } from "@/types"

export { ConflictError, type RecordDraft, type RecordStatementInput } from "@/core/records"

export type RecordDetail = AppRecord & {
	statements: Array<Statement & { pivot: Allocation }>
}

export type RecordFilters = {
	query?: string | null
	/** A Location id: Records there or anywhere inside it. */
	location?: string | null
	exclude_budget_id?: string | null
	start_date?: string | null
	end_date?: string | null
	min_amount?: number
	max_amount?: number
	is_allocated?: boolean
	/** `mismatch` or `pending`: Records showing that badge, so one showing both is under either. */
	status?: string | null
	category_ids?: string[] | null
	monthly_budget_id?: string | null
	show_unbudgeted?: boolean
	effective_income?: boolean
	effective_spending?: boolean
	effective_contributions?: boolean
	effective_withdrawals?: boolean
	treatment?: string | null
}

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

function locationCache(index: LocationIndex) {
	const cache = new Map<
		string,
		{
			text: string | null
			parts: ReturnType<LocationIndex["parts"]>
			short: string | null
		}
	>()
	return (id: string | null) => {
		if (!id) return null
		let cached = cache.get(id)
		if (!cached) {
			const text = index.text(id)
			const parts = index.parts(id)
			cached = {
				text,
				parts,
				short: partsText(shortParts(parts)),
			}
			cache.set(id, cached)
		}
		return cached
	}
}

type LocationLookup = ReturnType<typeof locationCache>

function subtitle(
	row: Pick<RecordRow, "people" | "location_id" | "to_location_id">,
	loc: LocationLookup,
) {
	const place = locationLabel(
		loc(row.location_id)?.short ?? null,
		loc(row.to_location_id)?.short ?? null,
	)
	return (
		[row.people.length ? `w/ ${row.people.join(", ")}` : "", place ? `@ ${place}` : ""]
			.filter(Boolean)
			.join(" ") || null
	)
}

function byFrequency(records: Pick<RecordRow, "people">[]) {
	const counts = new Map<string, number>()
	for (const record of records)
		for (const person of record.people) counts.set(person, (counts.get(person) ?? 0) + 1)
	return (people: Iterable<string>) =>
		[...people].sort(
			(a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
		)
}

type RecordContext = {
	loc: LocationLookup
	categories: Map<string, CategoryRow>
	monthlyBudgets: Map<string, MonthlyBudgetRow>
	byRecord: Map<string, AllocationTally>
}

async function readRecordsByDate(start?: string | null, end?: string | null) {
	if (!start && !end) return db.records.toArray()
	if (start && end && start > end) return db.records.count().then(() => [] as RecordRow[])
	const last = `${end?.slice(0, 10)}\uffff`
	const dates = db.records.where("datetime")
	const rows = await (start && end
		? dates.between(start, last, true, true)
		: start
			? dates.aboveOrEqual(start)
			: dates.belowOrEqual(last)
	).toArray()
	// The index finds every candidate; a part of a date in the address (`2026-10`) is no day.
	return rows.filter(({ datetime }) => {
		const day = datetime.slice(0, 10)
		return (!start || day >= start) && (!end || day <= end)
	})
}

function missingCategory(id: string) {
	return {
		id,
		name: id,
		icon: "circle-question-mark",
		color: "#9E9E9E",
		parent_category_id: null,
		analytics_treatment: "automatic" as const,
		default_monthly_budget_id: null,
		can_delete: false,
		records_count: 0,
		default_monthly_budget: null,
	}
}

function hydrateRecords(rows: ReturnType<typeof resolveRecordChoices>[], context: RecordContext) {
	const { loc, categories, monthlyBudgets, byRecord } = context
	const hydratedCategories = new Map<
		string,
		CategoryRow & {
			can_delete: false
			records_count: 0
			default_monthly_budget: MonthlyBudgetRow | null
		}
	>()
	for (const category of categories.values()) {
		hydratedCategories.set(category.id, {
			...category,
			can_delete: false,
			records_count: 0,
			default_monthly_budget: category.default_monthly_budget_id
				? (monthlyBudgets.get(category.default_monthly_budget_id) ?? null)
				: null,
		})
	}
	return rows.map(row => {
		const entry = byRecord.get(row.id)
		const allocation = {
			allocated_amount: entry?.sum ?? 0,
			allocated_native_amount: row.currency && (entry?.native ?? 0),
			allocation_count: entry?.count ?? 0,
			pending_statement_count: entry?.pending ?? 0,
			is_incomplete: isIncompleteRecord(row.amount, entry),
		}
		const fromLoc = loc(row.location_id)
		const toLoc = loc(row.to_location_id)
		return {
			...row,
			...allocation,
			incomplete_reasons: incompleteBadges({ ...row, ...allocation }),
			location: fromLoc?.text ?? null,
			to_location: toLoc?.text ?? null,
			location_parts: fromLoc?.parts ?? [],
			to_location_parts: toLoc?.parts ?? [],
			subtitle: subtitle(row, loc),
			category: hydratedCategories.get(row.category_id) ?? missingCategory(row.category_id),
			monthly_budget: row.monthly_budget_id
				? (monthlyBudgets.get(row.monthly_budget_id) ?? null)
				: null,
		}
	})
}

export async function enrichRecords(rows: RecordRow[]) {
	const ids = [...new Set(rows.map(r => r.id))]
	const needsPeopleOrder = rows.some(r => r.people.length > 1)
	const [index, categoryRows, monthlyBudgetRows, pending, allocations, allRecords] =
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
					loadLocations(),
					db.categories.toArray(),
					db.monthly_budgets.toArray(),
					pendingStatementIds(),
					ids.length
						? Promise.all(
								ids.map(id =>
									db.allocations.where("record_id").equals(id).toArray(),
								),
							).then(lists => lists.flat())
						: db.allocations.count().then(() => [] as AllocationRow[]),
					needsPeopleOrder ? db.records.toArray() : db.records.count().then(() => null),
				]),
		)
	const categories = new Map(categoryRows.map(c => [c.id, c]))
	const monthlyBudgets = new Map(monthlyBudgetRows.map(b => [b.id, b]))
	const byRecord = tallyAllocations(allocations, pending)
	const ordered = allRecords ? byFrequency(allRecords) : null
	const resolved = rows.map(stored =>
		resolveRecordChoices(
			ordered && stored.people.length > 1
				? { ...stored, people: ordered(stored.people) }
				: stored,
			categories.get(stored.category_id),
		),
	)
	return hydrateRecords(resolved, {
		loc: locationCache(index),
		categories,
		monthlyBudgets,
		byRecord,
	})
}

export async function listRecords(filters: RecordFilters = {}) {
	const { start_date, end_date, exclude_budget_id } = filters
	const [index, categoryRows, monthlyBudgetRows, allocations, pending, fetched, excludedLinks] =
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
				...(exclude_budget_id ? [db.budget_records] : []),
			],
			async () =>
				Promise.all([
					loadLocations(),
					db.categories.toArray(),
					db.monthly_budgets.toArray(),
					db.allocations.toArray(),
					pendingStatementIds(),
					readRecordsByDate(start_date, end_date),
					exclude_budget_id
						? db.budget_records.where("budget_id").equals(exclude_budget_id).toArray()
						: Promise.resolve(null),
				]),
		)
	const loc = locationCache(index)
	const categories = new Map(categoryRows.map(c => [c.id, c]))
	const monthlyBudgets = new Map(monthlyBudgetRows.map(b => [b.id, b]))
	const byRecord = tallyAllocations(allocations, pending)

	let raw = fetched
	const scope = filters.location
	if (scope)
		raw = raw.filter(
			record =>
				index.within(record.location_id, scope) ||
				index.within(record.to_location_id, scope),
		)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) raw = raw.filter(r => r.amount >= min_amount)
	if (max_amount !== undefined) raw = raw.filter(r => r.amount <= max_amount)
	if (filters.category_ids?.length) {
		const chosen = new Set(filters.category_ids)
		raw = raw.filter(r => {
			const parent = categories.get(r.category_id)?.parent_category_id
			return chosen.has(r.category_id) || (!!parent && chosen.has(parent))
		})
	}
	if (excludedLinks) {
		const attached = new Set(excludedLinks.map(r => r.record_id))
		raw = raw.filter(r => !attached.has(r.id))
	}
	if (filters.is_allocated === true)
		raw = raw.filter(r => !isIncompleteRecord(r.amount, byRecord.get(r.id)))
	if (filters.is_allocated === false)
		raw = raw.filter(r => isIncompleteRecord(r.amount, byRecord.get(r.id)))

	let rows = raw.map(stored => resolveRecordChoices(stored, categories.get(stored.category_id)))

	if (filters.monthly_budget_id)
		rows = rows.filter(r => r.monthly_budget_id === filters.monthly_budget_id)
	if (filters.show_unbudgeted)
		rows = rows.filter(
			r =>
				canUseMonthlyBudget(r.analytics_treatment, r.amount) &&
				r.monthly_budget_id === null,
		)
	const totals = (["income", "spending", "contributions", "withdrawals"] as const).filter(
		total => filters[`effective_${total}`],
	)
	if (totals.length)
		rows = rows.filter(r => {
			const counted = contribution(r.analytics_treatment, r.amount)
			return totals.every(total => counted[total] !== 0)
		})
	if (filters.treatment) rows = rows.filter(r => r.analytics_treatment === filters.treatment)

	if (rows.some(r => r.people.length > 1)) {
		const ordered = byFrequency(start_date || end_date ? await db.records.toArray() : fetched)
		rows = rows.map(r => (r.people.length > 1 ? { ...r, people: ordered(r.people) } : r))
	}

	let enriched = hydrateRecords(rows, { loc, categories, monthlyBudgets, byRecord })
	if (filters.status)
		enriched = enriched.filter(r =>
			r.incomplete_reasons.some(({ label }) => label.toLowerCase() === filters.status),
		)
	enriched.sort(compareRecords)

	return searchRecords(enriched, filters.query)
}

/** Searches an enriched snapshot in its existing order, without another database read. */
export function searchRecords(records: AppRecord[], query?: string | null) {
	const q = (query ?? "").trim().toLowerCase()
	return q
		? records.filter(
				record =>
					record.title.toLowerCase().includes(q) ||
					record.people.some(person => person.toLowerCase().includes(q)) ||
					(record.location ?? "").toLowerCase().includes(q) ||
					(record.to_location ?? "").toLowerCase().includes(q) ||
					(record.description ?? "").toLowerCase().includes(q),
			)
		: records
}

export async function getRecord(id: string): Promise<RecordDetail> {
	const row = await db.records.get(id)
	if (!row) throw new Error("Record not found.")
	const enriched = (await enrichRecords([row]))[0]
	if (!enriched) throw new Error("Record not found.")
	const allocations = await db.allocations.where("record_id").equals(id).toArray()
	const statementIds = allocations.map(a => a.statement_id)
	const [statements, statementAllocations, accountRows] = await Promise.all([
		statementIds.length ? db.statements.where("id").anyOf(statementIds).toArray() : [],
		statementIds.length
			? db.allocations.where("statement_id").anyOf(statementIds).toArray()
			: [],
		db.accounts.toArray(),
	])
	const byStatement = new Map(
		allocations.map(({ statement_id, record_id: _record, ...money }) => [statement_id, money]),
	)
	const totals = tallyStatementAllocations(statementAllocations)
	const accounts = new Map(accountRows.map(a => [a.id, a]))
	const duplicates = await duplicateStatementIds(accountRows)
	const pairs = await pendingPairs(statements)

	return {
		...enriched,
		statements: statements
			.map(statement => ({
				...statement,
				...enrichStatement(statement, totals, duplicates, accounts, pairs),
				pivot: byStatement.get(statement.id) ?? { amount: 0 },
			}))
			.sort(compareStatements),
	}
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

export async function createRecord(draft: RecordDraft) {
	const context = writeContext()
	validateRecordDraft(draft, context.base)

	return db.transaction("rw", recordWriteTables(), async () => {
		const rows = {
			...(await readNamedRows(draft)),
			...(await readStatements(draft)),
			budgets: await db.budgets.toArray(),
		}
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
