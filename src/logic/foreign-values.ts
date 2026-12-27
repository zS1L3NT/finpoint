// Owns: changes to the base value of saved foreign money: finding the values that no longer match the
// rates paid, and saving the ones the user approved.
// Invariants: a saved value changes only when the user approves it, and only to the value they were
// shown; its Allocations keep their shares of the Statement, and a Record that matched its
// Allocations still does, while any other Record keeps its amount; a value the user typed is never
// offered a change; the bank's own amount never changes.

import { type AllocationRow, db, type RecordRow, type StatementRow } from "@/data/db"
import type { ForeignMoney, Money } from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import {
	type CurrencyLot,
	costPayments,
	currencyRows,
	ENTERED_VALUE,
	type LotPart,
} from "@/logic/currency-lots"
import { ConflictError } from "@/logic/records"
import { maskDescription } from "@/logic/statement-enrichment"
import { ValidationError } from "@/logic/validate"

type ValueChange = { id: string; value: number }

export type ValuePlan = {
	statements: (Pick<
		StatementRow,
		"id" | "datetime" | "description" | "amount" | "currency" | "native_amount"
	> & { value: number })[]
	records: (Pick<RecordRow, "id" | "title" | "amount"> & { value: number })[]
}

const tables = () => [db.statements, db.accounts, db.allocations, db.records]

/** The amounts at their shares of `to`, adding up to all of it when they add up to all of `from`. */
function shares(amounts: number[], from: number, to: number) {
	let before = 0
	return amounts.map(amount => {
		const start = round2((before * to) / from)
		before = round2(before + amount)
		return round2(round2((before * to) / from) - start)
	})
}

async function planValues(changes: ValueChange[]) {
	const values = new Map(changes.map(({ id, value }) => [id, value]))
	const rows = (await db.statements.bulkGet([...values.keys()])).filter(row => row !== undefined)
	const touched = await db.allocations
		.where("statement_id")
		.anyOf([...values.keys()])
		.toArray()
	const allocations: AllocationRow[] = rows.flatMap(row => {
		const own = touched.filter(({ statement_id }) => statement_id === row.id)
		const amounts = shares(
			own.map(({ amount }) => amount),
			row.amount,
			values.get(row.id) ?? row.amount,
		)
		return own.map((allocation, i) => ({ ...allocation, amount: amounts[i] ?? 0 }))
	})

	const recordIds = [...new Set(touched.map(({ record_id }) => record_id))]
	const attached = await db.allocations.where("record_id").anyOf(recordIds).toArray()
	const sum = (items: AllocationRow[], id: string) =>
		items.reduce((total, a) => (a.record_id === id ? round2(total + a.amount) : total), 0)
	const records = (await db.records.bulkGet(recordIds)).flatMap(record => {
		if (!record || sum(attached, record.id) !== round2(record.amount)) return []
		const value = round2(record.amount + sum(allocations, record.id) - sum(touched, record.id))
		return value === round2(record.amount) ? [] : [{ ...record, value }]
	})
	return {
		statements: rows.map(row => ({ ...row, value: values.get(row.id) ?? row.amount })),
		records,
		allocations,
	}
}

const shown = ({ statements, records }: Awaited<ReturnType<typeof planValues>>): ValuePlan => ({
	statements: statements
		.sort((a, b) => a.datetime.localeCompare(b.datetime) || a.index - b.index)
		.map(({ id, datetime, description, amount, currency, native_amount, value }) => ({
			id,
			datetime,
			description: maskDescription(description),
			amount,
			currency,
			native_amount,
			value,
		})),
	records: records.map(({ id, title, amount, value }) => ({ id, title, amount, value })),
})

async function saveValues(plan: Awaited<ReturnType<typeof planValues>>) {
	for (const { id, value } of plan.statements) await db.statements.update(id, { amount: value })
	for (const { statement_id, record_id, amount } of plan.allocations)
		await db.allocations.update([statement_id, record_id], { amount })
	for (const { id, value, revision } of plan.records)
		await db.records.update(id, { amount: value, revision: revision + 1 })
}

async function outdated(accountId: string): Promise<ValueChange[]> {
	const rows = await db.statements.where("account_id").equals(accountId).toArray()
	const currencies = new Set(rows.flatMap(({ currency }) => currency ?? []))
	const inCurrency = await currencyRows(accountId)
	return [...currencies].flatMap(currency => {
		const { opening, rows } = inCurrency(currency)
		const { costs, refunds } = costPayments(opening, rows)
		return rows.flatMap(({ id, amount, rate_from }) => {
			const cost = costs.get(id)
			const value = refunds.get(id)?.amount ?? (cost?.uncovered ? undefined : cost?.amount)
			return value === undefined || rate_from === ENTERED_VALUE || value === round2(amount)
				? []
				: [{ id, value }]
		})
	})
}

/** The Account's saved values that no longer match the rates paid, and the Records they change. */
export async function outdatedValues(accountId: string): Promise<ValuePlan> {
	return shown(await planValues(await outdated(accountId)))
}

/** Saves the values the user was shown, or none of them when anything has changed since. */
export async function updateValues(accountId: string, approved: ValuePlan) {
	await db.transaction("rw", tables(), async () => {
		const plan = await planValues(await outdated(accountId))
		if (JSON.stringify(shown(plan)) !== JSON.stringify(approved))
			throw new ConflictError("These values changed while you were reviewing them.")

		await saveValues(plan)
	})
}

/** Leaves the values as they are and stops offering to change them. */
export async function keepValues({ statements }: ValuePlan) {
	await db.transaction("rw", db.statements, async () => {
		for (const { id } of statements)
			await db.statements.update(id, { rate_from: ENTERED_VALUE })
	})
}

type RefundedPayment = { id: string; datetime: string; description: string } & ForeignMoney

export type RateSource = { lot: CurrencyLot } | { payment: RefundedPayment }

const sourceId = (source: RateSource) => ("lot" in source ? source.lot.id : source.payment.id)

async function rateChange(id: string, rate_from?: string) {
	const row = await db.statements.get(id)
	if (!row?.currency) throw new Error("Statement not found.")
	const { opening, rows } = (await currencyRows(row.account_id))(row.currency)
	const { costs, refunds } = costPayments(
		opening,
		rows.map(other => (other.id === id ? { ...other, rate_from } : other)),
	)
	const value = refunds.get(id)?.amount ?? costs.get(id)?.amount ?? row.amount
	return planValues([{ id, value }])
}

/** The payments that money in could refund, newest first. */
export async function refundablePayments(
	accountId: string,
	{ currency, native_amount = 0 }: Money,
	datetime: string,
): Promise<RefundedPayment[]> {
	if (!currency || native_amount <= 0) return []
	return (await currencyRows(accountId))(currency)
		.rows.filter(
			payment =>
				payment.native_amount <= -native_amount &&
				payment.datetime.slice(0, 10) <= datetime.slice(0, 10),
		)
		.sort((a, b) => b.datetime.localeCompare(a.datetime) || b.index - a.index)
		.map(({ id, datetime, description, currency, amount, native_amount }) => ({
			id,
			datetime,
			description: maskDescription(description),
			currency,
			amount,
			native_amount,
		}))
}

/** The exchanges a payment can come from, or the payments money in can pay back. */
export async function rateSources(id: string): Promise<RateSource[]> {
	const row = await db.statements.get(id)
	if (!row?.currency) return []
	if (row.amount > 0)
		return (await refundablePayments(row.account_id, row, row.datetime)).map(payment => ({
			payment,
		}))

	const { opening, rows } = (await currencyRows(row.account_id))(row.currency)
	return costPayments(
		opening,
		rows.filter(other => other.id !== id),
	)
		.lots.filter(
			lot =>
				lot.amount > 0 &&
				(lot.id === row.rate_from ||
					(lot.remaining > 0 &&
						(lot.datetime ?? "").slice(0, 10) <= row.datetime.slice(0, 10))),
		)
		.map(lot => ({ lot }))
}

/** What using that source's rate changes; none is the oldest money, or no refund. */
export async function ratePlan(id: string, rateFrom?: string): Promise<ValuePlan> {
	return shown(await rateChange(id, rateFrom))
}

/** Uses that source's rate for one Statement, at the values the user was shown. */
export async function setRate(id: string, rateFrom: string | undefined, approved: ValuePlan) {
	await db.transaction("rw", tables(), async () => {
		if (rateFrom && !(await rateSources(id)).some(source => sourceId(source) === rateFrom))
			throw new ValidationError({ rate_from: ["Select another Statement."] })
		const plan = await rateChange(id, rateFrom)
		if (JSON.stringify(shown(plan)) !== JSON.stringify(approved))
			throw new ConflictError("These values changed while you were reviewing them.")

		await db.statements.update(id, { rate_from: rateFrom })
		await saveValues(plan)
	})
}

export type StatementRate = {
	/** What it took from or gave back to each exchange, when its value adds up to that. */
	parts: LotPart[]
	refund_of?: string
	can_choose: boolean
}

/** Where a foreign Statement's value comes from. */
export async function statementRate(row: StatementRow): Promise<StatementRate | undefined> {
	if (!row.currency) return undefined
	const { opening, rows } = (await currencyRows(row.account_id))(row.currency)
	const { costs, refunds } = costPayments(opening, rows)
	const cost = costs.get(row.id)
	const priced = refunds.get(row.id) ?? (cost?.uncovered ? undefined : cost)
	const payment = refunds.has(row.id) && rows.find(({ id }) => id === row.rate_from)
	const sources = await rateSources(row.id)
	return {
		parts: priced?.amount === round2(row.amount) ? priced.parts : [],
		refund_of: payment ? maskDescription(payment.description) : undefined,
		can_choose: sources.length > (row.amount < 0 && !row.rate_from ? 1 : 0),
	}
}
