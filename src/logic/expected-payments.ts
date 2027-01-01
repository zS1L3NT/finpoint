// Owns: the Expected Payments left on Records, their totals per person, and settling them against a
// Statement.
// Invariants: a settlement is all or none, and moves each Record's `revision` on once; it throws
// ConflictError when a Record changed since its payments were read; it never takes more than a
// payment has outstanding, nor more than the Statement has left, and its net runs the Statement's
// way; a share in the Statement's own currency takes the Statement's rate, so the Record shows a
// Mismatch for what the rate moved; the base value is what totals count.

import { db, type RecordRow } from "@/data/db"
import {
	baseCurrency,
	type ForeignCurrency,
	formatMoney,
	type Money,
	roundCurrency,
	sgdAtRate,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { baseShare, moneyLeft, positiveMoney, sumMoney } from "@/logic/record-currency"
import { ConflictError } from "@/logic/records"
import {
	allocableAmount,
	allocableNativeAmount,
	isOverAllocated,
	tallyStatementAllocations,
} from "@/logic/statement-enrichment"
import { ValidationError, Validator } from "@/logic/validate"
import type { ExpectedPayment, Statement } from "@/types"

/** An Expected Payment with its Record. Its money is in the Record's currency. */
export type OutstandingPayment = Money & {
	/** Unique across Records; `payment_id` is only unique within its own. */
	id: string
	payment_id: string
	record_id: string
	record_title: string
	record_datetime: string
	revision: number
	person: string
	due_date?: string
	notes?: string
}

export type PersonPayments = {
	person: string
	/** Base values, both zero or more. */
	owed_to_me: number
	i_owe: number
	net: number
	payments: OutstandingPayment[]
}

type PaymentRecord = Pick<
	RecordRow,
	"id" | "title" | "datetime" | "currency" | "revision" | "expected_payments"
>

/** What to settle of one payment, signed like it; zero leaves it outstanding. */
export type SettlementItem = Money &
	Pick<OutstandingPayment, "payment_id" | "record_id" | "revision">

const stale = () => new ConflictError("These Expected Payments changed. Review them and try again.")

const moneyOf = ({ amount, currency, native_amount }: Money): Money =>
	currency ? { amount, currency, native_amount } : { amount }

const typed = (money: Money) => (money.currency ? (money.native_amount ?? 0) : money.amount)

/** The payments left on these Records by person, the largest sums first, each person's soonest due first. */
export function expectedPaymentsByPerson(records: PaymentRecord[]): PersonPayments[] {
	const people = new Map<string, OutstandingPayment[]>()
	for (const record of records)
		for (const payment of record.expected_payments ?? []) {
			const list = people.get(payment.person) ?? []
			people.set(payment.person, list)
			list.push({
				id: `${record.id}:${payment.id}`,
				payment_id: payment.id,
				record_id: record.id,
				record_title: record.title,
				record_datetime: record.datetime,
				revision: record.revision,
				person: payment.person,
				due_date: payment.due_date,
				notes: payment.notes,
				...moneyOf({ ...payment, currency: record.currency }),
			})
		}

	return [...people]
		.map(([person, payments]) => ({
			person,
			...paymentTotals(payments),
			payments: payments.sort(
				(a, b) =>
					(a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") ||
					a.record_datetime.localeCompare(b.record_datetime),
			),
		}))
		.sort(
			(a, b) =>
				b.owed_to_me + b.i_owe - (a.owed_to_me + a.i_owe) ||
				a.person.localeCompare(b.person),
		)
}

export function paymentTotals(payments: Money[]) {
	const owed_to_me = sumMoney(payments.filter(payment => payment.amount > 0)).amount
	const i_owe = -sumMoney(payments.filter(payment => payment.amount < 0)).amount + 0
	return { owed_to_me, i_owe, net: round2(owed_to_me - i_owe) }
}

export async function listExpectedPayments() {
	return expectedPaymentsByPerson(await db.records.toArray())
}

/** Unallocated Statements that cannot take a settlement with this net: they run the other way, or are over. */
export async function statementsAgainst(net: number) {
	const [statements, allocations] = await db.transaction(
		"r",
		[db.statements, db.allocations],
		async () => Promise.all([db.statements.toArray(), db.allocations.toArray()]),
	)
	const totals = tallyStatementAllocations(allocations)
	return statements
		.filter(statement => !canSettle(statement.amount, allocableAmount(statement, totals), net))
		.map(statement => statement.id)
}

const canSettle = (amount: number, left: number, net: number) =>
	left * net > 0 && !isOverAllocated(amount, left)

/**
 * Gives shares in the Statement's own currency their base value at its rate. Rounding runs over
 * their sum, so shares that take all of the Statement there take its last cents here.
 */
export function atStatementRate(shares: Money[], statement: Money, left: Money): Money[] {
	let native = 0
	return shares.map(share => {
		if (!share.currency || share.currency !== statement.currency) return share
		const before = baseShare(native, statement, left)
		native = roundCurrency(native + (share.native_amount ?? 0), share.currency)
		return { ...share, amount: round2(baseShare(native, statement, left) - before) }
	})
}

/**
 * The most these payments can take of a Statement, in their order: those against it in full, then
 * the others until it runs out.
 */
export function fitSettlement(payments: Money[], statement: Statement): Money[] {
	const left = moneyLeft(statement)
	const unit = sharedCurrency(payments, statement)
	const worth = (money: Money) =>
		Math.abs(
			unit
				? (money.native_amount ?? 0)
				: money.currency && money.currency === statement.currency
					? (sgdAtRate(money.native_amount ?? 0, statement) ?? 0)
					: money.amount,
		)
	let room = payments
		.filter(payment => payment.amount * left.amount < 0)
		.reduce(
			(sum, payment) => sum + worth(payment),
			Math.abs(unit ? (left.native_amount ?? 0) : left.amount),
		)

	const shares = payments.map(payment => {
		if (payment.amount * left.amount < 0) return moneyOf(payment)
		const value = worth(payment)
		const taken = Math.min(value, room)
		room = round2(room - taken)
		return taken === value ? moneyOf(payment) : partOf(payment, taken / value)
	})
	return atStatementRate(shares, statement, left)
}

/** The Statement's currency, when it is another one and every share is in it. */
const sharedCurrency = (shares: Money[], { currency }: Money) =>
	currency && shares.every(share => share.currency === currency) ? currency : undefined

const partOf = ({ amount, currency, native_amount = 0 }: Money, fraction: number): Money => ({
	amount: round2(amount * fraction),
	...(currency && { currency, native_amount: roundCurrency(native_amount * fraction, currency) }),
})

/** What a settlement takes of the Statement, in its currency when every share is in it. */
export const settlementNet = (shares: Money[], statement: Money) =>
	sumMoney(shares, sharedCurrency(shares, statement))

function validateSettlement(items: SettlementItem[]) {
	const v = new Validator()
	const parsed = items.map((item, index) => ({
		...item,
		amount: v.amount(item.amount, `items.${index}.amount`),
		native_amount:
			item.native_amount === undefined
				? undefined
				: v.amount(item.native_amount, `items.${index}.native_amount`),
		index,
	}))
	v.throwIfInvalid()
	const chosen = parsed.filter(item => item.amount || item.native_amount)
	if (!chosen.length) v.reject("items", "Enter an amount to settle.")
	v.throwIfInvalid()
	return chosen
}

type ChosenItem = ReturnType<typeof validateSettlement>[number]

/** Replaces these parts of the payments with Allocations from the Statement. */
export async function settleExpectedPayments(statementId: string, items: SettlementItem[]) {
	const chosen = validateSettlement(items)

	return db.transaction("rw", [db.records, db.allocations, db.statements], async () => {
		const statement = await db.statements.get(statementId)
		const found = await db.records.bulkGet([...new Set(chosen.map(item => item.record_id))])
		const records = new Map(found.flatMap(record => (record ? [[record.id, record]] : [])))
		const existing = await db.allocations.where("statement_id").equals(statementId).toArray()
		if (!statement)
			throw new ValidationError({ statement: ["This Statement no longer exists."] })
		const totals = tallyStatementAllocations(existing)
		const left: Money = {
			amount: allocableAmount(statement, totals),
			currency: statement.currency,
			native_amount: allocableNativeAmount(statement, totals),
		}

		const v = new Validator()
		const payments = chosen.map(item => storedPayment(item, records.get(item.record_id)))
		if (new Set(payments).size !== payments.length) throw stale()
		const shares = atStatementRate(
			chosen.map((item, position) =>
				checkShare(v, item, payments[position], statement.currency),
			),
			statement,
			left,
		)
		v.throwIfInvalid()
		checkNet(v, shares, statement, left)
		v.throwIfInvalid()

		for (const [recordId, record] of records) {
			const settled = new Map<string, Money>()
			chosen.forEach((item, position) => {
				const share = shares[position]
				if (item.record_id === recordId && share) settled.set(item.payment_id, share)
			})
			const before = existing.find(allocation => allocation.record_id === recordId)
			const allocation = sumMoney(
				[...(before ? [before] : []), ...settled.values()],
				record.currency,
			)
			if (!allocation.amount || typed(allocation) * allocation.amount <= 0)
				v.reject("items", `The amounts for ${record.title} cancel out on this Statement.`)
			v.throwIfInvalid()
			const remaining = (record.expected_payments ?? []).flatMap(payment =>
				outstanding(payment, record.currency, settled.get(payment.id)),
			)

			await db.allocations.put({
				statement_id: statementId,
				record_id: recordId,
				...allocation,
			})
			await db.records.update(recordId, {
				expected_payments: remaining.length ? remaining : undefined,
				revision: record.revision + 1,
			})
		}
	})
}

function storedPayment(item: ChosenItem, record: RecordRow | undefined) {
	const payment = record?.expected_payments?.find(({ id }) => id === item.payment_id)
	if (!payment || record?.revision !== item.revision || record.currency !== item.currency)
		throw stale()
	return payment
}

/** The share as money in its Record's currency, refused when it is not part of its payment. */
function checkShare(
	v: Validator,
	item: ChosenItem,
	payment: ExpectedPayment | undefined,
	statementCurrency: ForeignCurrency | undefined,
): Money {
	const { amount, currency, native_amount = 0, index } = item
	const share: Money = currency
		? { amount, currency, native_amount: roundCurrency(native_amount, currency) }
		: { amount }
	const whole = moneyOf({ amount: 0, ...payment, currency })
	const field = `items.${index}.${currency ? "native_amount" : "amount"}`

	if (!typed(share)) v.reject(field, `Enter the ${currency ?? baseCurrency()} amount.`)
	else if (typed(share) * typed(whole) < 0)
		v.reject(field, "This amount runs against its Expected Payment.")
	else if (Math.abs(typed(share)) > Math.abs(typed(whole)))
		v.reject(field, `Only ${formatMoney(positiveMoney(whole))} is outstanding.`)
	else if (currency && currency !== statementCurrency && amount * native_amount <= 0)
		v.reject(`items.${index}.amount`, `Enter the ${baseCurrency()} value.`)
	return share
}

function checkNet(v: Validator, shares: Money[], statement: Money, left: Money) {
	const net = settlementNet(shares, statement)
	const room = net.currency ? left : { amount: left.amount }
	if (!net.amount) v.reject("items", "These amounts cancel out, so no Statement settles them.")
	else if (!left.amount || isOverAllocated(statement.amount, left.amount))
		v.reject("statement", "This Statement has nothing left to allocate.")
	else if (!canSettle(statement.amount, left.amount, net.amount))
		v.reject("statement", "This Statement runs the other way.")
	else if (
		Math.abs(typed(net)) > Math.abs(typed(room)) ||
		Math.abs(net.amount) > Math.abs(left.amount)
	)
		v.reject("statement", `This Statement has only ${formatMoney(positiveMoney(room))} left.`)
}

function outstanding(
	payment: ExpectedPayment,
	currency: ForeignCurrency | undefined,
	settled: Money | undefined,
): ExpectedPayment[] {
	if (!settled) return [payment]
	const whole = moneyOf({ ...payment, currency })
	if (typed(settled) === typed(whole)) return []
	if (!currency) return [{ ...payment, amount: round2(payment.amount - settled.amount) }]
	const native_amount = roundCurrency(typed(whole) - typed(settled), currency)
	// A few won are worth less than a cent, but what is left never has a base value of nothing.
	const amount =
		round2((payment.amount * native_amount) / typed(whole)) || Math.sign(payment.amount) * 0.01
	return [{ ...payment, amount, native_amount }]
}
