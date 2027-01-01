// Owns: Expected Payments while a Record form holds them: their base values, the amount still
// unexplained, equal splits, and what one needs before it joins the form.
// Invariants: a payment is signed like the Allocation it stands in for, so Allocations plus payments
// make the Record amount; in another currency an amount of 0 means at the Record's own rate until
// `pricePayments` fills it in; the shares of a split add up to the whole, its odd cents one each.

import {
	baseCurrency,
	currencyDecimals,
	type ForeignCurrency,
	type Money,
	moneyIn,
	roundCurrency,
	sgdAtRate,
} from "@/lib/currencies"
import { baseShare, nativeShare, negativeMoney, sumMoney } from "@/logic/record-currency"
import { newId } from "@/logic/shared"
import { Validator } from "@/logic/validate"
import type { ExpectedPayment } from "@/types"

/** The money a Record's own rate comes from: its priced Allocations, or its amount without any. */
function rateMoney(record: Money, statements: Money[]): Money {
	const allocated = sumMoney(
		statements.filter(item => item.native_amount),
		record.currency,
	)
	return sgdAtRate(1, allocated) === undefined ? record : allocated
}

/** The base value of `native` at the Record's rate; 0 while it has none. */
export function baseAtRate(native: number, record: Money, statements: Money[]) {
	const rate = rateMoney(record, statements)
	return sgdAtRate(1, rate) === undefined ? 0 : baseShare(native, rate, { amount: 0 })
}

/** What the Record amount has beyond its Allocations and payments. */
export const unexplained = (record: Money, statements: Money[], payments: Money[]) =>
	sumMoney(
		[
			record,
			...[...statements, ...payments].map(money =>
				negativeMoney({ ...money, currency: record.currency }),
			),
		],
		record.currency,
	)

type FormMoney = Money & { statements: Money[]; expected_payments: ExpectedPayment[] }

/**
 * The payments with every base value filled in. Those that complete the Record take its last cents
 * too, unless its amount `follows` them.
 */
export function pricePayments(
	{ amount, currency, native_amount, statements, expected_payments }: FormMoney,
	follows?: boolean,
): ExpectedPayment[] {
	const record = { amount, currency, native_amount }
	const open = (payment: ExpectedPayment) => !payment.amount && !!payment.native_amount
	const rate = rateMoney(record, statements)
	if (!currency || !expected_payments.some(open) || sgdAtRate(1, rate) === undefined)
		return expected_payments

	let left = unexplained(
		record,
		statements,
		expected_payments.filter(payment => !open(payment)),
	)
	return expected_payments.map(payment => {
		if (!open(payment)) return payment
		const native = payment.native_amount ?? 0
		const amount = baseShare(
			native,
			rate,
			follows || left.amount * native <= 0 ? { amount: 0 } : left,
		)
		left = unexplained(left, [], [{ ...payment, amount }])
		return { ...payment, amount }
	})
}

/** The payments after the Record's currency changed to one its `statements` are now in. */
export function paymentsIn(
	currency: ForeignCurrency | undefined,
	payments: ExpectedPayment[],
	statements: Money[],
): ExpectedPayment[] {
	const rate = sumMoney(
		statements.filter(item => item.native_amount),
		currency,
	)
	return payments.map(({ native_amount: _, ...payment }) => {
		const native_amount = currency && nativeShare(rate, payment.amount)
		return native_amount ? { ...payment, native_amount } : payment
	})
}

/** The payments with their figures as typed, now read as money in `currency`. */
export const retypedPayments = (
	currency: ForeignCurrency | undefined,
	payments: ExpectedPayment[],
): ExpectedPayment[] =>
	payments.map(({ native_amount, ...payment }) => {
		const money = moneyIn(native_amount || payment.amount, currency)
		return {
			...payment,
			amount: money.amount,
			...(currency && { native_amount: money.native_amount }),
		}
	})

/** `total` shared between you, first, and `others` more people. */
export function equalShares(total: number, others: number, currency = baseCurrency()) {
	const scale = 10 ** currencyDecimals(currency)
	const units = Math.round(Math.abs(total) * scale)
	const count = others + 1
	return Array.from(
		{ length: count },
		(_, i) =>
			(Math.sign(total) * (Math.floor(units / count) + (i < units % count ? 1 : 0))) / scale,
	)
}

/** What each of the other `people` owes of a `total` you paid, or is owed of one you received. */
export function splitPayments(
	total: number,
	people: string[],
	currency?: ForeignCurrency,
): ExpectedPayment[] {
	const v = new Validator()
	const shares = equalShares(total, people.length, currency).slice(1)
	if (!people.length) v.reject("people", "Add a person.")
	if (!total) v.reject("amount", "Enter an amount.")
	else if (shares.includes(0)) v.reject("amount", "Too small to split.")
	v.throwIfInvalid()

	return shares.map((share, i) => ({
		id: newId(),
		person: people[i] ?? "",
		amount: currency ? 0 : -share,
		...(currency && { native_amount: -share }),
	}))
}

/** The Record amount once `payments` join what it already covers. */
export function amountWith(
	covered: Money,
	payments: ExpectedPayment[],
	statements: Money[],
): Money {
	const { currency } = covered
	const total = sumMoney([covered, ...payments], currency)
	return currency
		? { ...total, amount: baseAtRate(total.native_amount ?? 0, covered, statements) }
		: total
}

/** One payment as its form holds it, trimmed, with its empty fields left out. */
export function checkedPayment(
	payment: ExpectedPayment,
	currency?: ForeignCurrency,
): ExpectedPayment {
	const v = new Validator()
	const person = v.text(payment.person, "person", "Enter a name.")
	const amount = v.amount(payment.amount, "amount")
	const native_amount =
		currency && roundCurrency(v.amount(payment.native_amount ?? 0, "native_amount"), currency)
	const due_date = payment.due_date && v.date(payment.due_date, "due_date")
	const notes = v.nullableText(payment.notes)
	if (currency && !native_amount) v.reject("native_amount", `Enter the ${currency} amount.`)
	else if (!currency && !amount) v.reject("amount", "Enter an amount.")
	v.throwIfInvalid()

	return {
		id: payment.id,
		person,
		amount,
		...(native_amount && { native_amount }),
		...(due_date && { due_date }),
		...(notes && { notes }),
	}
}
