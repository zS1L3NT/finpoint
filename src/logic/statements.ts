// Owns: Statement reads, their URL filters, and writes for Statements entered by hand; core filters and
// orders what is read (`src/core/statement-reads.ts`).
// Invariants: the Account decides a new Statement's status: Confirmed on a Manual Account, Pending on
// an Imported one until an import replaces it, so an edit never moves it between the two;
// confirmed imported Statements are read-only; editing a Statement leaves Record amounts alone (D-064) and
// deleting one takes its Allocations with it (D-083);
// `amount` is always in the base currency, and a Statement in another currency, on any Account, also keeps that
// currency and the amount in it, on the same side of zero.

import { inputToStored } from "@/core/dates"
import { type StatementDetail, withRecords } from "@/core/details"
import { pairStatements } from "@/core/pending-copies"
import {
	listMatchedStatements,
	matchStatements,
	type StatementFilters,
} from "@/core/statement-reads"
import { db } from "@/data/db"
import type { Money } from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { defineFilters, type ParamSource, parseFilters } from "@/logic/filter-params"
import { separatePairs } from "@/logic/pending-copies"
import { createRecord, enrichRecords, type RecordDraft, recordWriteTables } from "@/logic/records"
import { newId } from "@/logic/shared"
import { enrichStatements, isOverAllocated, unmaskDescription } from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"

export type { StatementDetail } from "@/core/details"
export { filterStatements, type StatementFilters } from "@/core/statement-reads"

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
	const enriched = await enrichStatements(
		matchStatements(read, filters),
		duplicateStatementIds,
		workspace
			? async () => pairStatements(workspace, await separatePairs(), workspace)
			: undefined,
	)

	return listMatchedStatements(enriched, filters)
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
	const [enriched] = row ? await enrichStatements([row], duplicateStatementIds) : []
	if (!enriched) throw new Error("Statement not found.")
	const allocations = await db.allocations.where("statement_id").equals(id).toArray()
	const recordIds = allocations.map(a => a.record_id)
	const records = await enrichRecords(
		recordIds.length ? await db.records.where("id").anyOf(recordIds).toArray() : [],
	)

	return withRecords(enriched, allocations, records)
}
