// Owns: Statement reads, filters and ordering, and writes for Pending Statements and Manual Accounts.
// Invariants: confirmed imported Statements are read-only; editing a Statement leaves Record amounts alone (D-064) and
// deleting one takes its Allocations with it (D-083); search reads the masked text (D-009);
// `exclude_closed` hides Closed Accounts' Statements unless `account_id` names the Account.

import { db, type StatementRow } from "@/data/db"
import { round2 } from "@/lib/utils"
import { compareRecords } from "@/logic/analytics"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { createRecord, enrichRecords, type RecordDraft, recordWriteTables } from "@/logic/records"
import { inputToStored, newId } from "@/logic/shared"
import {
	compareStatements,
	enrichStatements,
	maskDescription,
	unmaskDescription,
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
	is_pending?: boolean
	is_unallocated?: boolean
	exclude_closed?: boolean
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
	let rows = filters.ids?.length
		? (await db.statements.bulkGet(filters.ids)).filter(s => !!s)
		: await db.statements.toArray()

	const q = (filters.query ?? "").trim().toLowerCase()
	if (q) {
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

	if (filters.is_unallocated !== undefined)
		enriched = enriched.filter(s => s.is_unallocated === filters.is_unallocated)
	if (filters.exclude_closed && !filters.account_id)
		enriched = enriched.filter(s => !s.account.closed_at)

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

export function createPendingStatement(input: StatementInput) {
	return createStatement(input, false)
}

export function createManualStatement(input: StatementInput) {
	return createStatement(input, true)
}

export async function createManualRecord(
	accountId: string,
	draft: Omit<RecordDraft, "statements">,
) {
	const v = new Validator()
	const description = v.text(draft.title, "title")
	v.throwIfInvalid()

	return db.transaction("rw", [...recordWriteTables(), db.accounts], async () => {
		const statement = await createManualStatement({
			account_id: accountId,
			amount: draft.amount,
			datetime: draft.datetime,
			description,
		})
		return createRecord({
			...draft,
			statements: [{ id: statement.id, amount: statement.amount }],
		})
	})
}

async function checkAccount(id: string, manual: boolean) {
	const account = await db.accounts.get(id)
	if (!account || (account.origin === "manual") !== manual || (manual && account.closed_at)) {
		throw new ValidationError({ account_id: ["Select an Account."] })
	}
}

async function createStatement(input: StatementInput, manual: boolean) {
	const dto = validateStatement(input)

	return db.transaction("rw", db.accounts, db.statements, async () => {
		await checkAccount(dto.account_id, manual)
		const row = {
			id: newId(),
			account_id: dto.account_id,
			datetime: inputToStored(dto.datetime),
			description: dto.description,
			amount: dto.amount,
			index: 0,
			is_pending: manual ? 0 : 1,
		}
		await db.statements.add(row)

		return row
	})
}

async function editableStatement(id: string, manual: boolean) {
	const existing = await db.statements.get(id)
	if (!existing) throw new Error("Statement not found.")
	if (
		manual
			? existing.is_pending === 1 ||
				(await db.accounts.get(existing.account_id))?.origin !== "manual"
			: existing.is_pending !== 1
	) {
		throw new ValidationError({ statement: ["Imported Statements are read-only."] })
	}
	return existing
}

export function updateManualStatement(id: string, input: StatementInput) {
	return updateStatement(id, input, true)
}
export function updatePendingStatement(id: string, input: StatementInput) {
	return updateStatement(id, input, false)
}
async function updateStatement(id: string, input: StatementInput, manual: boolean) {
	return db.transaction("rw", [db.statements, db.allocations, db.accounts], async () => {
		const existing = await editableStatement(id, manual)
		const dto = validateStatement(input)
		if (dto.account_id !== existing.account_id) await checkAccount(dto.account_id, manual)

		const allocations = await db.allocations.where("statement_id").equals(id).toArray()
		ensureAllocationsFit(
			dto.amount,
			allocations.map(a => a.amount),
		)
		await db.statements.update(id, {
			account_id: dto.account_id,
			datetime: inputToStored(dto.datetime),
			description: unmaskDescription(dto.description, existing.description),
			amount: dto.amount,
		})
		const saved = await db.statements.get(id)
		if (!saved) throw new Error("Statement not found.")

		return saved
	})
}

export function deleteManualStatement(id: string) {
	return deleteStatement(id, true)
}
export function deletePendingStatement(id: string) {
	return deleteStatement(id, false)
}
async function deleteStatement(id: string, manual: boolean) {
	await db.transaction(
		"rw",
		[db.statements, db.accounts, db.allocations, db.duplicate_dismissals],
		async () => {
			await editableStatement(id, manual)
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
