// Owns: Statement reads, filters and ordering, and Pending Statement writes.
// Entry points: listStatements, getStatement, parseStatementFilters, createPendingStatement,
// updatePendingStatement, deletePendingStatement; the Replace Pending functions live in
// replacements.ts and are re-exported here, so callers import them from this module.
// Invariants: only Pending Statements change; editing one leaves Record amounts alone (D-064) and
// deleting one takes its Allocations with it (D-083); search reads the masked text (D-009).

import { asPending, db, type StatementRow } from "@/data/db"
import { round2 } from "@/lib/utils"
import { compareRecords } from "@/logic/analytics"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { enrichRecords } from "@/logic/records"
import { inputToStored, newId } from "@/logic/shared"
import {
	compareStatements,
	enrichStatements,
	maskDescription,
	unmaskDescription,
} from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { Allocation, Record as AppRecord, Statement } from "@/types"

export {
	replacementCandidates,
	replacementReview,
	replacePendingStatement,
	suggestedReplacementCounts,
} from "@/logic/replacements"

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

const enrich = (statements: StatementRow[]) => enrichStatements(statements, duplicateStatementIds)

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
