// Owns: the Record read model, and the Records list: its filters, search and order.
// Invariants: rows may be whole tables or only those a read concerns, with the same answer; Mismatch
// compares base values, whatever the Record's currency; People list by frequency over every Record
// (D-079).

import { compareRecords, contribution } from "@/core/analytics"
import type { Currency } from "@/core/currencies"
import {
	type AllocationTally,
	incompleteBadges,
	isIncompleteRecord,
	tallyAllocations,
} from "@/core/incomplete-records"
import { type LocationSettings, locationDefaults } from "@/core/locations"
import { resolveRecordChoices } from "@/core/record-choices"
import type { CategoryRow, MonthlyBudgetRow, RecordRow, StatementRow, Tables } from "@/core/rows"
import { canUseMonthlyBudget } from "@/lib/analytics"
import { LocationIndex, locationLabel, partsText, shortParts } from "@/lib/locations"
import type { Record as AppRecord } from "@/types"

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

/** `allocations` holds at least those of the Records read, `statements` every Pending Statement. */
export type RecordReadRows = Pick<
	Tables,
	"categories" | "monthly_budgets" | "locations" | "allocations"
> & {
	statements: Pick<StatementRow, "id" | "is_pending">[]
	settings: LocationSettings
}

/** `records` holds at least those in the dates asked for, `budget_records` the excluded Budget's. */
export type RecordListRows = RecordReadRows & Pick<Tables, "records" | "budget_records">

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

export function byFrequency(records: Pick<RecordRow, "people">[]) {
	const counts = new Map<string, number>()
	for (const record of records)
		for (const person of record.people) counts.set(person, (counts.get(person) ?? 0) + 1)
	return (people: Iterable<string>) =>
		[...people].sort(
			(a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b),
		)
}

/** Whether showing these Records needs every Record, to order their People. */
export const needsPeopleOrder = (records: Pick<RecordRow, "people">[]) =>
	records.some(r => r.people.length > 1)

function orderPeople<T extends Pick<RecordRow, "people">>(records: T[], everyRecord: RecordRow[]) {
	if (!needsPeopleOrder(records)) return records
	const ordered = byFrequency(everyRecord)
	return records.map(r => (r.people.length > 1 ? { ...r, people: ordered(r.people) } : r))
}

type RecordLookups = {
	index: LocationIndex
	loc: LocationLookup
	categories: Map<string, CategoryRow>
	monthlyBudgets: Map<string, MonthlyBudgetRow>
	byRecord: Map<string, AllocationTally>
}

function recordLookups(rows: RecordReadRows): RecordLookups {
	const index = new LocationIndex(rows.locations, locationDefaults(rows.settings))
	const pending = new Set(rows.statements.filter(s => s.is_pending === 1).map(s => s.id))
	return {
		index,
		loc: locationCache(index),
		categories: new Map(rows.categories.map(c => [c.id, c])),
		monthlyBudgets: new Map(rows.monthly_budgets.map(b => [b.id, b])),
		byRecord: tallyAllocations(rows.allocations, pending),
	}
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

function hydrateRecords(
	rows: ReturnType<typeof resolveRecordChoices>[],
	{ loc, categories, monthlyBudgets, byRecord }: RecordLookups,
	base: Currency,
) {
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
			incomplete_reasons: incompleteBadges({ ...row, ...allocation }, base),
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

/** `everyRecord` orders People, so it may be empty unless `needsPeopleOrder`. */
export function enrichRecords(
	records: RecordRow[],
	rows: RecordReadRows,
	everyRecord: RecordRow[],
	base: Currency,
) {
	const lookups = recordLookups(rows)
	return hydrateRecords(
		orderPeople(records, everyRecord).map(stored =>
			resolveRecordChoices(stored, lookups.categories.get(stored.category_id)),
		),
		lookups,
		base,
	)
}

/** The Records that pass every filter but `status` and `query`, which read what is shown. */
export function matchRecords(rows: RecordListRows, filters: RecordFilters) {
	const lookups = recordLookups(rows)
	const { categories, byRecord } = lookups
	const { start_date, end_date, exclude_budget_id } = filters

	let raw = rows.records.filter(({ datetime }) => {
		const day = datetime.slice(0, 10)
		return (!start_date || day >= start_date) && (!end_date || day <= end_date)
	})
	const scope = filters.location
	if (scope)
		raw = raw.filter(
			record =>
				lookups.index.within(record.location_id, scope) ||
				lookups.index.within(record.to_location_id, scope),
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
	if (exclude_budget_id) {
		const attached = new Set(
			rows.budget_records
				.filter(link => link.budget_id === exclude_budget_id)
				.map(link => link.record_id),
		)
		raw = raw.filter(r => !attached.has(r.id))
	}
	if (filters.is_allocated === true)
		raw = raw.filter(r => !isIncompleteRecord(r.amount, byRecord.get(r.id)))
	if (filters.is_allocated === false)
		raw = raw.filter(r => isIncompleteRecord(r.amount, byRecord.get(r.id)))

	let records = raw.map(stored =>
		resolveRecordChoices(stored, categories.get(stored.category_id)),
	)

	if (filters.monthly_budget_id)
		records = records.filter(r => r.monthly_budget_id === filters.monthly_budget_id)
	if (filters.show_unbudgeted)
		records = records.filter(
			r =>
				canUseMonthlyBudget(r.analytics_treatment, r.amount) &&
				r.monthly_budget_id === null,
		)
	const totals = (["income", "spending", "contributions", "withdrawals"] as const).filter(
		total => filters[`effective_${total}`],
	)
	if (totals.length)
		records = records.filter(r => {
			const counted = contribution(r.analytics_treatment, r.amount)
			return totals.every(total => counted[total] !== 0)
		})
	if (filters.treatment)
		records = records.filter(r => r.analytics_treatment === filters.treatment)

	return { records, lookups }
}

/** Matched Records as the list shows them; `everyRecord` is as in `enrichRecords`. */
export function listMatchedRecords(
	{ records, lookups }: ReturnType<typeof matchRecords>,
	everyRecord: RecordRow[],
	filters: RecordFilters,
	base: Currency,
) {
	let enriched = hydrateRecords(orderPeople(records, everyRecord), lookups, base)
	if (filters.status)
		enriched = enriched.filter(r =>
			r.incomplete_reasons.some(({ label }) => label.toLowerCase() === filters.status),
		)
	enriched.sort(compareRecords)

	return searchRecords(enriched, filters.query)
}

/** The Records list from whole tables. */
export const recordList = (rows: RecordListRows, filters: RecordFilters, base: Currency) =>
	listMatchedRecords(matchRecords(rows, filters), rows.records, filters, base)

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
