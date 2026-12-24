// Owns: transfers: two Statements that are one move of the user's own money, between Accounts or
// between two currencies of one Account.
// Invariants: money keeps its base value when it moves, so a transfer is neither income nor
// spending; what one side has beyond the other (a fee, or a gain or loss on money exchanged back)
// stays allocable; unlinking keeps both Statements.

import { DateTime } from "luxon"
import { db, type StatementRow } from "@/data/db"
import {
	baseCurrency,
	type Currency,
	isCurrency,
	isForeignCurrency,
	type Money,
	roundCurrency,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { openAccount } from "@/logic/accounts"
import { duplicateStatementIds } from "@/logic/duplicates"
import { inputToStored, newId } from "@/logic/shared"
import { enrichStatements } from "@/logic/statement-enrichment"
import { pairStatements, unpairStatements } from "@/logic/transfer-pairs"
import { ValidationError, Validator } from "@/logic/validate"

const CANDIDATE_DAYS = 14

export type TransferInput = {
	from: Money & { account_id: string }
	/** In the currency of `from`, on top of its amount. */
	fee: number
	/** `amount` is what arrived, and only counts when the currency differs from the one sent. */
	to: { account_id: string; currency: Currency; amount: number }
	/** "yyyy-MM-ddTHH:mm" */
	datetime: string
}

/** What leaves and what arrives, both above zero. */
export function transferSides({ from, fee, to }: Omit<TransferInput, "datetime">) {
	const { amount, currency, native_amount = amount } = from
	const sent = roundCurrency(native_amount + fee, currency ?? baseCurrency())
	const out: Money = currency
		? { amount: round2((amount * sent) / (native_amount || 1)), currency, native_amount: sent }
		: { amount: sent }
	const received =
		to.currency === (currency ?? baseCurrency())
			? native_amount
			: roundCurrency(to.amount, to.currency)
	const into: Money = isForeignCurrency(to.currency)
		? { amount, currency: to.currency, native_amount: received }
		: { amount: received }
	return { out, into }
}

export async function createTransfer(input: TransferInput) {
	const { from, to } = input
	const v = new Validator()
	v.text(from.account_id, "from_account_id", "Select an Account.")
	v.text(to.account_id, "to_account_id", "Select an Account.")
	const datetime = v.datetime(input.datetime, "datetime")
	const money = v.money(from)
	const typed = money.currency ? "native_amount" : "amount"
	if (!v.errors[typed] && (money[typed] ?? 0) <= 0) v.reject(typed, "Enter an amount above zero.")
	const fee = v.amount(input.fee, "fee")
	if (fee < 0) v.reject("fee", "A fee cannot be negative.")
	const sameCurrency = to.currency === (money.currency ?? baseCurrency())
	if (!isCurrency(to.currency)) v.reject("to_currency", "Select a currency.")
	const received = v.amount(to.amount, "to_amount")
	if (!sameCurrency && !v.errors.to_amount && received <= 0)
		v.reject("to_amount", "Enter an amount above zero.")
	if (from.account_id && from.account_id === to.account_id && sameCurrency)
		v.reject("to_account_id", "Select another Account or currency.")
	v.throwIfInvalid()

	const { out, into } = transferSides({
		from: { account_id: from.account_id, ...money },
		fee,
		to: { ...to, amount: received },
	})
	return db.transaction("rw", [db.statements, db.allocations, db.accounts], async () => {
		const source = await openAccount(from.account_id, "from_account_id")
		const target = await openAccount(to.account_id, "to_account_id")
		const exchanged = source.id === target.id && `Exchanged to ${to.currency}`
		const row = (account: typeof source, description: string, value: Money): StatementRow => ({
			id: newId(),
			account_id: account.id,
			datetime: inputToStored(datetime),
			description,
			...value,
			index: 0,
			is_pending: account.origin === "manual" ? 0 : 1,
		})
		const sent = row(source, exchanged || `Transfer to ${target.name}`, {
			amount: -out.amount,
			...(out.currency && {
				currency: out.currency,
				native_amount: -(out.native_amount ?? 0),
			}),
		})
		const arrived = row(target, exchanged || `Transfer from ${source.name}`, into)
		await db.statements.bulkAdd([sent, arrived])
		await pairStatements(sent.id, arrived.id)

		return [sent.id, arrived.id] as const
	})
}

export async function linkTransfer(id: string, otherId: string) {
	await db.transaction("rw", [db.statements, db.allocations], async () => {
		if ((await db.statements.bulkGet([id, otherId])).some(row => row?.transfer_id))
			throw new ValidationError({ amount: ["This Statement is already part of a transfer."] })
		await pairStatements(id, otherId)
	})
}

export async function unlinkTransfer(id: string) {
	await db.transaction("rw", db.statements, () => unpairStatements([id]))
}

/** Statements that could be the other side of this one's transfer, the likeliest first. */
export async function transferCandidates(id: string) {
	const statement = await db.statements.get(id)
	if (!statement) return []
	const allocated = new Set((await db.allocations.toArray()).map(a => a.statement_id))
	const day = (datetime: string) =>
		DateTime.fromISO(datetime.slice(0, 10), { zone: "utc" }).toMillis() / 86_400_000
	const native = ({ amount, native_amount = amount }: Money) => native_amount
	const daysApart = (other: { datetime: string }) =>
		Math.abs(day(other.datetime) - day(statement.datetime))
	const rows = (await db.statements.toArray()).filter(
		other =>
			!other.transfer_id &&
			!allocated.has(other.id) &&
			other.amount * statement.amount < 0 &&
			(other.account_id !== statement.account_id || other.currency !== statement.currency) &&
			(other.currency !== statement.currency || native(other) + native(statement) <= 0) &&
			daysApart(other) <= CANDIDATE_DAYS,
	)

	// A side with the other's whole value but two weeks away ranks with one of no common value today.
	const distance = (other: { amount: number; datetime: string }) =>
		daysApart(other) +
		(CANDIDATE_DAYS * Math.abs(other.amount + statement.amount)) /
			Math.max(Math.abs(other.amount), Math.abs(statement.amount))
	return (await enrichStatements(rows, duplicateStatementIds)).sort(
		(a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id),
	)
}
