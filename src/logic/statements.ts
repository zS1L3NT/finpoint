// Owns: Statement reads, filters and ordering, Pending Statement writes, and the replacement flow.
// Entry points: listStatements, getStatement, parseStatementFilters, createPendingStatement,
// updatePendingStatement, deletePendingStatement, replacePendingStatement, replacementCandidates,
// replacementReview.
// Invariants: only Pending Statements change; editing one leaves Record amounts alone (D-064) and
// deleting one takes its Allocations with it (D-083); search reads the masked text (D-009).

import { asPending, db, type StatementRow } from "@/data/db"
import { round2 } from "@/lib/utils"
import { compareRecords } from "@/logic/analytics"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { paginateItems } from "@/logic/pagination"
import { enrichRecords } from "@/logic/records"
import {
	ensureCanReplace,
	maskDescription,
	replacementComparison,
	replacementReason,
	unmaskDescription,
} from "@/logic/replacements"
import { inputToStored, newId } from "@/logic/shared"
import { descriptionSimilarity, SAME_ACTIVITY } from "@/logic/similarity"
import {
	compareStatements,
	enrichStatement,
	tallyStatementAllocations,
} from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { Allocation, Record as AppRecord, Statement } from "@/types"

export type StatementDetail = Statement & {
	records: Array<AppRecord & { pivot: Allocation }>
}

export type StatementFilters = {
	query?: string | null
	account_id?: string | null
	ids?: string[]
	exclude_ids?: string[]
	start_date?: string | null
	end_date?: string | null
	min_amount?: number
	max_amount?: number
	is_allocable?: boolean
	is_pending?: boolean
	is_unallocated?: boolean
}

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
	// Every slot counts the raw value, so `is_pending=1` counts though it filters nothing.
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

async function enrich(statements: StatementRow[]) {
	const accounts = new Map((await db.accounts.toArray()).map(a => [a.id, a]))
	const totals = tallyStatementAllocations(await db.allocations.toArray())
	const duplicates = await duplicateStatementIds()
	return statements.map(statement => enrichStatement(statement, totals, duplicates, accounts))
}

export async function listStatements(filters: StatementFilters = {}) {
	// An empty `ids` names nothing to narrow to, so it lists every Statement.
	let rows = filters.ids?.length
		? (await db.statements.bulkGet(filters.ids)).filter(s => !!s)
		: await db.statements.toArray()

	const q = (filters.query ?? "").trim().toLowerCase()
	if (q) {
		// Search what the list shows, so hidden card digits cannot be found by guessing.
		rows = rows.filter(statement =>
			maskDescription(statement.description).toLowerCase().includes(q),
		)
	}
	if (filters.account_id) rows = rows.filter(s => s.account_id === filters.account_id)
	if (filters.exclude_ids?.length) {
		const excluded = new Set(filters.exclude_ids)
		rows = rows.filter(s => !excluded.has(s.id))
	}
	const { start_date, end_date } = filters
	if (start_date) rows = rows.filter(s => s.datetime.slice(0, 10) >= start_date)
	if (end_date) rows = rows.filter(s => s.datetime.slice(0, 10) <= end_date)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) rows = rows.filter(s => s.amount >= min_amount)
	if (max_amount !== undefined) rows = rows.filter(s => s.amount <= max_amount)
	if (filters.is_pending === true) rows = rows.filter(s => s.is_pending === 1)
	if (filters.is_pending === false) rows = rows.filter(s => s.is_pending === 0)

	let enriched = await enrich(rows)

	if (filters.is_allocable === true) enriched = enriched.filter(s => s.allocable_amount !== 0)
	if (filters.is_allocable === false) enriched = enriched.filter(s => s.allocable_amount === 0)
	if (filters.is_unallocated === true) enriched = enriched.filter(s => s.is_unallocated)
	if (filters.is_unallocated === false) enriched = enriched.filter(s => !s.is_unallocated)

	return enriched.sort(compareStatements)
}

type StatementInput = {
	account_id: string
	datetime: string
	amount: number
	description: string
}

function validateStatement(input: StatementInput) {
	const v = new Validator()
	const account_id = v.text(input.account_id, "account_id", "Select an Account.")
	const datetime = v.datetime(input.datetime, "datetime")
	const amount = v.amount(input.amount, "amount")
	if (amount === 0 && v.errors.amount === undefined) {
		v.reject("amount", "Amount must not be zero.")
	}
	const description = v.text(input.description, "description", "Enter a description.")
	v.throwIfInvalid()
	return { ...input, account_id, datetime, amount, description }
}

export async function createPendingStatement(input: StatementInput) {
	const dto = validateStatement(input)

	if (!(await db.accounts.get(dto.account_id))) {
		throw new ValidationError({ account_id: ["Select an Account."] })
	}
	const row = {
		id: newId(),
		account_id: dto.account_id,
		datetime: inputToStored(dto.datetime),
		description: dto.description,
		amount: dto.amount,
		index: 0,
		is_pending: asPending(true),
	}
	await db.statements.add(row)

	return row
}

export async function updatePendingStatement(id: string, input: StatementInput) {
	return db.transaction("rw", [db.statements, db.allocations, db.accounts], async () => {
		const existing = await db.statements.get(id)
		if (!existing) throw new Error("Statement not found.")
		if (existing.is_pending !== 1) {
			throw new ValidationError({ statement: ["Imported Statements are read-only."] })
		}
		const dto = validateStatement(input)
		if (!(await db.accounts.get(dto.account_id))) {
			throw new ValidationError({ account_id: ["Select an Account."] })
		}

		const allocations = await db.allocations.where("statement_id").equals(id).toArray()
		ensureAllocationsFit(
			dto.amount,
			allocations.map(a => a.amount),
		)
		await db.statements.update(id, {
			account_id: dto.account_id,
			datetime: inputToStored(dto.datetime),
			// The editor is filled from the masked description.
			description: unmaskDescription(dto.description, existing.description),
			amount: dto.amount,
		})
		const saved = await db.statements.get(id)
		if (!saved) throw new Error("Statement not found.")

		return saved
	})
}

export async function deletePendingStatement(id: string) {
	await db.transaction(
		"rw",
		[db.statements, db.allocations, db.duplicate_dismissals],
		async () => {
			const existing = await db.statements.get(id)
			if (!existing) throw new Error("Statement not found.")
			if (existing.is_pending !== 1) {
				throw new ValidationError({ statement: ["Imported Statements are read-only."] })
			}
			// Its Allocations go with it; the Records they belonged to become Incomplete.
			await db.allocations.where("statement_id").equals(id).delete()
			await removeStatementDismissals([id])
			await db.statements.delete(id)
		},
	)
}

function ensureAllocationsFit(amount: number, allocations: number[]) {
	if (!allocations.length) return
	const allocated = round2(allocations.reduce((sum, a) => sum + a, 0))
	const wrongSign = amount > 0 ? allocations.some(a => a <= 0) : allocations.some(a => a >= 0)
	const overallocated = amount > 0 ? allocated > amount : allocated < amount
	if (wrongSign || overallocated) {
		throw new ValidationError({ amount: ["The amount would over-allocate this Statement."] })
	}
}

export async function getStatement(id: string): Promise<StatementDetail> {
	const row = await db.statements.get(id)
	if (!row) throw new Error("Statement not found.")
	const enriched = (await enrich([row]))[0]
	if (!enriched) throw new Error("Statement not found.")
	const allocations = await db.allocations.where("statement_id").equals(id).toArray()
	const recordIds = allocations.map(a => a.record_id)
	const recordRows = recordIds.length
		? await db.records.where("id").anyOf(recordIds).toArray()
		: []
	const records = await enrichRecords(recordRows)
	const amountByRecord = new Map(allocations.map(a => [a.record_id, a.amount]))

	return {
		...enriched,
		records: records
			.map(record => ({
				...record,
				pivot: { amount: amountByRecord.get(record.id) ?? 0 },
			}))
			.sort(compareRecords),
	}
}

export async function replacePendingStatement(statementId: string, pendingId: string) {
	return db.transaction(
		"rw",
		[db.statements, db.allocations, db.duplicate_dismissals],
		async () => {
			const statement = await db.statements.get(statementId)
			const pending = await db.statements.get(pendingId)
			if (!statement || !pending) throw new Error("Statement not found.")
			const statementAllocations = await db.allocations
				.where("statement_id")
				.equals(statementId)
				.toArray()
			const pendingAllocations = await db.allocations
				.where("statement_id")
				.equals(pendingId)
				.toArray()
			ensureCanReplace(
				{ ...statement, is_pending: statement.is_pending === 1 },
				{ ...pending, is_pending: pending.is_pending === 1 },
				pendingAllocations,
				statementAllocations,
			)

			await db.allocations
				.where("statement_id")
				.equals(pendingId)
				.modify({ statement_id: statementId })
			await removeStatementDismissals([pendingId])
			await db.statements.delete(pendingId)
			const replacement = await db.statements.get(statementId)
			if (!replacement) throw new Error("Statement not found.")

			return replacement
		},
	)
}

type ReplacementOptions = {
	query?: string
	scope?: "suggested" | "all"
	page?: number
	per_page?: number
}

/**
 * How alike each imported Statement is to a Pending Statement: to its handwritten description,
 * or to the bank text behind past Records titled like the Records it is allocated to, since a
 * placeholder written as "Lunch" rarely reads like the bank's own wording.
 */
async function replacementSimilarity() {
	const [statements, allocations, records] = await Promise.all([
		db.statements.toArray(),
		db.allocations.toArray(),
		db.records.toArray(),
	])
	const similarity = descriptionSimilarity(statements)
	const titles = new Map(records.map(r => [r.id, r.title.toLowerCase()]))
	const pendingIds = new Set(statements.filter(s => s.is_pending === 1).map(s => s.id))
	// Imported Statements by the titles of the Records they were allocated to.
	const byTitle = new Map<string, string[]>()
	for (const a of allocations) {
		const title = titles.get(a.record_id)
		if (title === undefined || pendingIds.has(a.statement_id)) continue
		const list = byTitle.get(title)
		if (list) list.push(a.statement_id)
		else byTitle.set(title, [a.statement_id])
	}

	return (pendingId: string) => {
		const examples = [
			pendingId,
			...allocations
				.filter(a => a.statement_id === pendingId)
				.flatMap(a => byTitle.get(titles.get(a.record_id) ?? "") ?? []),
		]
		return (statementId: string) =>
			Math.max(...examples.map(id => similarity.compare(id, statementId)))
	}
}

export async function replacementCandidates(pendingId: string, options: ReplacementOptions = {}) {
	return rankReplacements(pendingId, options, await replacementSimilarity())
}

/** Suggested replacement count per pending Statement, using the same rules as `replacementCandidates`. */
export async function suggestedReplacementCounts(pendingIds: string[]) {
	const counts: Record<string, number> = {}
	const similarity = await replacementSimilarity()
	for (const id of pendingIds) {
		// A pending Statement replaced mid-query is gone or no longer pending; skip it.
		const pending = await db.statements.get(id)
		if (pending?.is_pending !== 1) continue
		counts[id] = (
			await rankReplacements(id, { scope: "suggested", per_page: 1 }, similarity)
		).total
	}
	return counts
}

// Suggestions follow the description, never a date window or amount tolerance: an import alike
// enough to the placeholder, or one for the very same amount, may replace it whenever it posts.
async function rankReplacements(
	pendingId: string,
	options: ReplacementOptions,
	similarity: Awaited<ReturnType<typeof replacementSimilarity>>,
) {
	const pending = await db.statements.get(pendingId)
	if (!pending) throw new Error("Statement not found.")
	if (pending.is_pending !== 1)
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })

	const scope = options.scope ?? "suggested"
	const pendingAllocations = await db.allocations
		.where("statement_id")
		.equals(pendingId)
		.toArray()

	let rows = await db.statements.where("account_id").equals(pending.account_id).toArray()
	rows = rows.filter(s => s.is_pending === 0)
	const allocatedIds = new Set(
		(
			await db.allocations
				.where("statement_id")
				.anyOf(rows.map(s => s.id))
				.toArray()
		).map(a => a.statement_id),
	)
	rows = rows.filter(s => !allocatedIds.has(s.id))

	if (scope === "suggested")
		rows = rows.filter(s => (pending.amount > 0 ? s.amount > 0 : s.amount < 0))
	if (options.query?.trim()) {
		const q = options.query.trim().toLowerCase()
		rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	}

	const pendingShape = { ...pending, is_pending: true }
	const similarTo = similarity(pendingId)

	let candidates = (await enrich(rows)).map(candidate => {
		const reason = replacementReason(
			{ ...candidate, account_id: pending.account_id, is_pending: false },
			pendingShape,
			pendingAllocations,
			[],
		)
		return {
			...candidate,
			...replacementComparison(
				{ ...candidate, account_id: pending.account_id, is_pending: false },
				pendingShape,
				pendingAllocations,
			),
			similarity: similarTo(candidate.id),
			can_replace: reason === null,
			disabled_reason: reason,
		}
	})

	if (scope === "suggested")
		candidates = candidates.filter(
			c => c.can_replace && (c.similarity >= SAME_ACTIVITY || c.is_exact_amount),
		)
	candidates.sort(
		(a, b) =>
			Number(b.similarity >= SAME_ACTIVITY) - Number(a.similarity >= SAME_ACTIVITY) ||
			Number(b.is_exact_amount) - Number(a.is_exact_amount) ||
			b.similarity - a.similarity ||
			a.amount_difference - b.amount_difference ||
			Math.abs(a.day_difference) - Math.abs(b.day_difference) ||
			a.id.localeCompare(b.id),
	)

	const page = options.page ?? 1
	const perPage = Math.min(Math.max(1, options.per_page ?? 25), 100)

	return paginateItems(candidates, page, perPage)
}

export async function replacementReview(pendingId: string, statementId: string) {
	const pending = await db.statements.get(pendingId)
	const statement = await db.statements.get(statementId)
	if (!pending || !statement) throw new Error("Statement not found.")
	if (pending.is_pending !== 1) {
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })
	}
	const pendingAllocations = await db.allocations
		.where("statement_id")
		.equals(pendingId)
		.toArray()
	const statementAllocations = await db.allocations
		.where("statement_id")
		.equals(statementId)
		.toArray()

	const reason = replacementReason(
		{ ...statement, is_pending: statement.is_pending === 1 },
		{ ...pending, is_pending: true },
		pendingAllocations,
		statementAllocations,
	)
	const [pendingEnriched, statementEnriched] = await enrich([pending, statement])
	if (!pendingEnriched || !statementEnriched) throw new Error("Statement not found.")
	const recordIds = pendingAllocations.map(a => a.record_id)
	const records = recordIds.length ? await db.records.where("id").anyOf(recordIds).toArray() : []
	const amountByRecord = new Map(pendingAllocations.map(a => [a.record_id, a.amount]))

	return {
		pending_statement: pendingEnriched,
		statement: statementEnriched,
		allocations: records.map(record => ({
			...record,
			allocation_amount: amountByRecord.get(record.id) ?? 0,
		})),
		...replacementComparison(
			{ ...statement, is_pending: statement.is_pending === 1 },
			{ ...pending, is_pending: true },
			pendingAllocations,
		),
		can_replace: reason === null,
		disabled_reason: reason,
	}
}
