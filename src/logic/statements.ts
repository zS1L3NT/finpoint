// Owns: Statement reads, filters and ordering, and writes for Statements entered by hand.
// Invariants: the Account decides a new Statement's status: Confirmed on a Manual Account, Pending on
// an Imported one until an import replaces it, so an edit never moves it between the two;
// confirmed imported Statements are read-only; editing a Statement leaves Record amounts alone (D-064) and
// deleting one takes its Allocations with it (D-083); search reads the masked text (D-009);
// `amount` is always in the base currency, and a Statement in another currency, on any Account, also keeps that
// currency and the amount in it, on the same side of zero;
// `exclude_closed` hides Closed Accounts' Statements unless `account_id` names the Account.

import { inputToStored } from "@/core/dates"
import { db } from "@/data/db"
import type { Money } from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { compareRecords } from "@/logic/analytics"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { pairStatements, separatePairs } from "@/logic/pending-copies"
import { createRecord, enrichRecords, type RecordDraft, recordWriteTables } from "@/logic/records"
import { newId } from "@/logic/shared"
import {
	compareStatements,
	enrichStatements,
	isOverAllocated,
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

export async function listStatements(filters: StatementFilters = {}) {
	const workspace = filters.ids?.length ? null : await db.statements.toArray()
	const read = workspace ?? (await db.statements.bulkGet(filters.ids ?? [])).filter(s => !!s)

	let rows = filterStatementValues(read, filters)
	if (filters.account_id) rows = rows.filter(s => s.account_id === filters.account_id)
	if (filters.exclude_ids?.length) {
		const excluded = new Set(filters.exclude_ids)
		rows = rows.filter(s => !excluded.has(s.id))
	}
	if (filters.is_pending === true) rows = rows.filter(s => s.is_pending === 1)
	if (filters.is_pending === false) rows = rows.filter(s => s.is_pending === 0)

	let enriched = await enrichStatements(
		rows,
		duplicateStatementIds,
		workspace
			? async () => pairStatements(workspace, await separatePairs(), () => workspace)
			: undefined,
	)

	if (filters.is_unallocated !== undefined)
		enriched = enriched.filter(s => s.is_unallocated === filters.is_unallocated)
	if (filters.exclude_closed && !filters.account_id)
		enriched = enriched.filter(s => !s.account.closed_at)

	return enriched.sort(compareStatements)
}

/** Filters an ordered, enriched snapshot without reading persistence or changing its order. */
export function filterStatements(
	statements: Statement[],
	filters: Omit<StatementFilters, "ids" | "exclude_ids"> = {},
): Statement[] {
	let rows = filterStatementValues(statements, filters)
	if (filters.account_id) rows = rows.filter(s => s.account.id === filters.account_id)
	if (filters.is_pending !== undefined)
		rows = rows.filter(s => s.is_pending === filters.is_pending)
	if (filters.is_unallocated !== undefined)
		rows = rows.filter(s => s.is_unallocated === filters.is_unallocated)
	if (filters.exclude_closed && !filters.account_id) rows = rows.filter(s => !s.account.closed_at)
	return rows
}

function filterStatementValues<T extends Pick<Statement, "description" | "datetime" | "amount">>(
	rows: T[],
	filters: StatementFilters,
): T[] {
	const q = (filters.query ?? "").trim().toLowerCase()
	if (q) rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	const { start_date, end_date } = filters
	if (start_date) rows = rows.filter(s => s.datetime.slice(0, 10) >= start_date)
	if (end_date) rows = rows.filter(s => s.datetime.slice(0, 10) <= end_date)
	const { min_amount, max_amount } = filters
	if (min_amount !== undefined) rows = rows.filter(s => s.amount >= min_amount)
	if (max_amount !== undefined) rows = rows.filter(s => s.amount <= max_amount)
	return rows
}

type StatementInput = Money & {
	account_id: string
	datetime: string
	description: string
}

function validateStatement(input: StatementInput) {
	const v = new Validator()
	const account_id = v.text(input.account_id, "account_id", "Select an Account.")
	const datetime = v.datetime(input.datetime, "datetime")
	const money = v.money(input)
	const typed = money.currency ? "native_amount" : "amount"
	if (money[typed] === 0 && !v.errors[typed] && !v.errors.currency) {
		v.reject(typed, "Amount must not be zero.")
	}
	const description = v.text(input.description, "description", "Enter a description.")
	v.throwIfInvalid()
	return { account_id, datetime, description, ...money }
}

export async function createManualRecord(
	accountId: string,
	draft: Omit<RecordDraft, "statements"> & Money,
) {
	const v = new Validator()
	const description = v.text(draft.title, "title")
	v.throwIfInvalid()

	return db.transaction("rw", [...recordWriteTables(), db.accounts], async () => {
		await openAccount(accountId, true)
		const statement = await createStatement({
			account_id: accountId,
			amount: draft.amount,
			currency: draft.currency,
			native_amount: draft.native_amount,
			datetime: draft.datetime,
			description,
		})
		return createRecord({
			...draft,
			statements: [
				{
					id: statement.id,
					amount: statement.amount,
					native_amount: statement.native_amount,
				},
			],
		})
	})
}

async function openAccount(id: string, manual?: boolean) {
	const account = await db.accounts.get(id)
	if (
		!account ||
		account.closed_at ||
		(manual !== undefined && (account.origin === "manual") !== manual)
	) {
		throw new ValidationError({ account_id: ["Select an Account."] })
	}
	return account
}

export async function createStatement(input: StatementInput) {
	const dto = validateStatement(input)

	return db.transaction("rw", db.accounts, db.statements, async () => {
		const account = await openAccount(dto.account_id)
		const row = {
			id: newId(),
			...dto,
			datetime: inputToStored(dto.datetime),
			index: 0,
			is_pending: account.origin === "manual" ? 0 : 1,
		}
		await db.statements.add(row)

		return row
	})
}

async function editableStatement(id: string) {
	const statement = await db.statements.get(id)
	if (!statement) throw new Error("Statement not found.")
	const manual = (await db.accounts.get(statement.account_id))?.origin === "manual"
	if (!manual && statement.is_pending !== 1) {
		throw new ValidationError({ statement: ["Imported Statements are read-only."] })
	}
	return { statement, manual }
}

export async function updateStatement(id: string, input: StatementInput) {
	return db.transaction("rw", [db.statements, db.allocations, db.accounts], async () => {
		const { statement, manual } = await editableStatement(id)
		const dto = validateStatement(input)
		if (dto.account_id !== statement.account_id) await openAccount(dto.account_id, manual)

		const allocations = await db.allocations.where("statement_id").equals(id).toArray()
		ensureAllocationsFit(
			statement.amount,
			dto.amount,
			allocations.map(a => a.amount),
		)
		await db.statements.update(id, {
			account_id: dto.account_id,
			datetime: inputToStored(dto.datetime),
			description: unmaskDescription(dto.description, statement.description),
			amount: dto.amount,
			currency: dto.currency,
			native_amount: dto.native_amount,
		})
		const saved = await db.statements.get(id)
		if (!saved) throw new Error("Statement not found.")

		return saved
	})
}

export async function deleteStatement(id: string) {
	await db.transaction(
		"rw",
		[db.statements, db.accounts, db.allocations, db.duplicate_dismissals],
		async () => {
			await editableStatement(id)
			await db.allocations.where("statement_id").equals(id).delete()
			await removeStatementDismissals([id])
			await db.statements.delete(id)
		},
	)
}

function ensureAllocationsFit(before: number, amount: number, allocations: number[]) {
	if (!allocations.length || amount === before) return
	const left = allocations.reduce((left, a) => round2(left - a), amount)
	if (Math.sign(amount) !== Math.sign(before) || isOverAllocated(amount, left)) {
		throw new ValidationError({ amount: ["The amount would over-allocate this Statement."] })
	}
}

export async function getStatement(id: string): Promise<StatementDetail> {
	const row = await db.statements.get(id)
	if (!row) throw new Error("Statement not found.")
	const enriched = (await enrichStatements([row], duplicateStatementIds))[0]
	if (!enriched) throw new Error("Statement not found.")
	const allocations = await db.allocations.where("statement_id").equals(id).toArray()
	const recordIds = allocations.map(a => a.record_id)
	const recordRows = recordIds.length
		? await db.records.where("id").anyOf(recordIds).toArray()
		: []
	const records = await enrichRecords(recordRows)
	const byRecord = new Map(
		allocations.map(({ record_id, statement_id: _statement, ...money }) => [record_id, money]),
	)

	return {
		...enriched,
		records: records
			.map(record => ({
				...record,
				pivot: byRecord.get(record.id) ?? { amount: 0 },
			}))
			.sort(compareRecords),
	}
}
