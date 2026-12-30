// Owns: writes for Statements entered by hand: create, update and delete, and a Record saved with the
// Statement it pays from on a Manual Account.
// Invariants: rows may be whole tables or only those a write concerns, with the same answer; the Account
// decides a new Statement's status: Confirmed on a Manual Account, Pending on an Imported one until an
// import replaces it, so an edit never moves it between the two; confirmed imported Statements are
// read-only; editing a Statement leaves Record amounts alone (D-064) and deleting one takes its Allocations
// with it (D-083); `amount` is always in the base currency, and a Statement in another currency, on any
// Account, also keeps that currency and the amount in it, on the same side of zero.

import type { Write, WriteContext } from "@/core/changes"
import type { Currency, Money } from "@/core/currencies"
import { inputToStored } from "@/core/dates"
import {
	type RecordCreateRows,
	type RecordDraft,
	recordCreate,
	validateRecordDraft,
} from "@/core/records"
import type { StatementRow, Tables } from "@/core/rows"
import { isOverAllocated } from "@/core/statement-allocations"
import { unmaskDescription } from "@/core/statement-enrichment"
import { ValidationError, Validator } from "@/core/validate"
import { round2 } from "@/lib/utils"

export type StatementInput = Money & {
	account_id: string
	datetime: string
	description: string
}

/** A Record paid from a Manual Account, whose Statement takes its Title, date and money. */
export type ManualRecordDraft = Omit<RecordDraft, "statements">

type AccountRows = Pick<Tables, "accounts">

export function validateStatement(input: StatementInput, base: Currency) {
	const v = new Validator(base)
	const account_id = v.text(input.account_id, "account_id", "Select an Account.")
	const datetime = v.datetime(input.datetime, "datetime")
	const money = v.money(input)
	const typed = money.currency ? "native_amount" : "amount"
	if (money[typed] === 0 && !v.errors[typed] && !v.errors.currency) {
		v.reject(typed, "Amount must not be zero.")
	}
	const description = v.text(input.description, "description", "Enter a description.")
	v.throwIfInvalid()
	return { account_id, datetime: inputToStored(datetime), description, ...money }
}

function openAccount({ accounts }: AccountRows, id: string, manual?: boolean) {
	const account = accounts.find(a => a.id === id)
	if (
		!account ||
		account.closed_at ||
		(manual !== undefined && (account.origin === "manual") !== manual)
	) {
		throw new ValidationError({ account_id: ["Select an Account."] })
	}
	return account
}

export function statementCreate(
	rows: AccountRows,
	input: StatementInput,
	{ base, newId }: WriteContext,
) {
	const dto = validateStatement(input, base)
	const account = openAccount(rows, dto.account_id)
	const statement: StatementRow = {
		id: newId(),
		...dto,
		index: 0,
		is_pending: account.origin === "manual" ? 0 : 1,
	}
	return { put: { statements: [statement] }, remove: {}, statement } satisfies Write & {
		statement: StatementRow
	}
}

const isOnManualAccount = ({ accounts }: AccountRows, { account_id }: StatementRow) =>
	accounts.find(a => a.id === account_id)?.origin === "manual"

export const isReadOnly = (rows: AccountRows, statement: StatementRow) =>
	!isOnManualAccount(rows, statement) && statement.is_pending !== 1

function editableStatement(rows: AccountRows & Pick<Tables, "statements">, id: string) {
	const statement = rows.statements.find(s => s.id === id)
	if (!statement) throw new Error("Statement not found.")
	if (isReadOnly(rows, statement)) {
		throw new ValidationError({ statement: ["Imported Statements are read-only."] })
	}
	return { statement, manual: isOnManualAccount(rows, statement) }
}

function ensureAllocationsFit(before: number, amount: number, allocations: number[]) {
	if (!allocations.length || amount === before) return
	const left = allocations.reduce((left, a) => round2(left - a), amount)
	if (Math.sign(amount) !== Math.sign(before) || isOverAllocated(amount, left)) {
		throw new ValidationError({ amount: ["The amount would over-allocate this Statement."] })
	}
}

/** `accounts` holds at least the Statement's own and the one it moves to, `allocations` its own. */
export function statementUpdate(
	rows: Pick<Tables, "accounts" | "statements" | "allocations">,
	id: string,
	input: StatementInput,
	{ base }: WriteContext,
) {
	const { statement: existing, manual } = editableStatement(rows, id)
	const dto = validateStatement(input, base)
	if (dto.account_id !== existing.account_id) openAccount(rows, dto.account_id, manual)
	ensureAllocationsFit(
		existing.amount,
		dto.amount,
		rows.allocations.filter(a => a.statement_id === id).map(a => a.amount),
	)

	const { currency: _currency, native_amount: _native, ...kept } = existing
	const statement: StatementRow = {
		...kept,
		...dto,
		description: unmaskDescription(dto.description, existing.description),
	}
	return { put: { statements: [statement] }, remove: {}, statement } satisfies Write & {
		statement: StatementRow
	}
}

/** Removes a Statement with its Allocations and the Separate pairs it is in. */
export function statementDelete(
	rows: Pick<Tables, "accounts" | "statements" | "allocations" | "duplicate_dismissals">,
	id: string,
) {
	editableStatement(rows, id)
	return {
		put: {},
		remove: {
			statements: [id],
			duplicate_dismissals: rows.duplicate_dismissals
				.filter(p => p.statement_id === id || p.other_statement_id === id)
				.map((p): [string, string] => [p.statement_id, p.other_statement_id]),
			allocations: rows.allocations
				.filter(a => a.statement_id === id)
				.map((a): [string, string] => [id, a.record_id]),
		},
	} satisfies Write
}

/** The Record's Title, which is also its Statement's description. */
export function manualRecordTitle({ title }: Pick<ManualRecordDraft, "title">, base: Currency) {
	const v = new Validator(base)
	const description = v.text(title, "title")
	v.throwIfInvalid()
	return description
}

/** Refuses what the draft and its Account alone show to be wrong, before the other rows are read. */
export function checkManualRecord(
	rows: AccountRows,
	accountId: string,
	draft: ManualRecordDraft,
	base: Currency,
) {
	const { amount, currency, native_amount, datetime } = draft
	const description = manualRecordTitle(draft, base)
	const input = { account_id: accountId, amount, currency, native_amount, datetime, description }
	openAccount(rows, accountId, true)
	validateStatement(input, base)
	validateRecordDraft({ ...draft, statements: [] }, base)
	return input
}

/** Creates a Statement on a Manual Account and the Record that takes all of it, or neither. */
export function manualRecordCreate(
	rows: AccountRows & Omit<RecordCreateRows, "statements" | "allocations">,
	accountId: string,
	draft: ManualRecordDraft,
	context: WriteContext,
) {
	const input = checkManualRecord(rows, accountId, draft, context.base)
	const { statement } = statementCreate(rows, input, context)
	const { id, amount, native_amount } = statement
	const { put, remove, record } = recordCreate(
		{ ...rows, statements: [statement], allocations: [] },
		{ ...draft, statements: [{ id, amount, native_amount }] },
		context,
	)
	return { put: { ...put, statements: [statement] }, remove, record } satisfies Write & {
		record: unknown
	}
}
