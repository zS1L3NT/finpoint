// Owns: reading bank export files (CSV via PapaParse, XLSX via SheetJS) into Statements.
// Invariants: files are read before the IndexedDB transaction opens; a row matches a stored one by
// Account, time, description and amount (indexed banks also by position in the day), and any bad
// row rejects the whole import; Revolut skips REVERTED and imports PENDING as Pending (D-096);
// Revolut money in another currency is valued only at rates the user paid: its own exchange, then
// the exchanges it came from or goes back to, then the nearest exchange, then a rate they enter;
// Revolut writes times on the phone's clock, so a file is moved onto the clock already stored;
// one Revolut export can miss rows another has, so the chosen files are combined before they are read;
// identical Revolut payments are told apart only by how many there are, so a completed one confirms a
// stored Pending Statement in place, and a Pending copy goes only when the files list fewer payments.

import { DateTime } from "luxon"
import Papa from "papaparse"
import * as XLSX from "xlsx"
import { db, type StatementRow } from "@/data/db"
import type { BankId } from "@/lib/banks"
import {
	baseCurrency,
	type ForeignCurrency,
	type ForeignMoney,
	heldMoney,
	isCurrency,
	type Money,
	roundCurrency,
	sgdAtRate,
	withMoney,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { ensureAccount, getAccount } from "@/logic/accounts"
import { costPayments, currencyRows, nextIndex, passRates } from "@/logic/currency-lots"
import { replacementReason, replacePendingStatement } from "@/logic/replacements"
import { newId } from "@/logic/shared"
import { deleteStatement } from "@/logic/statements"
import { ValidationError, Validator } from "@/logic/validate"

export type ImportResult = {
	imported: number
	confirmed: number
	reindexed: number
	skipped: number
}

export type ImportInput =
	| { bank: "dbs" | "uob" | "ocbc"; files: File[] }
	| {
			bank: "revolut"
			files: File[]
			accountId: string
			accountName?: string
			/** What the user paid for a currency whose rate the file and the Account cannot show. */
			rates?: Money[]
	  }

type Row = (string | null)[]
type Parsed = Money & {
	account_id: string
	datetime: string
	description: string
	is_pending?: number
	id?: string
	index?: number
	rate_from?: string
}
type RevolutState = keyof typeof REVOLUT_STATES
type RevolutRow = { data: Parsed; started: string; exchange: boolean; state: RevolutState }

export async function importStatements(input: ImportInput): Promise<ImportResult> {
	const parser: Parser = parsers[input.bank]
	if (!input.files.length) {
		throw new ValidationError({
			files: ["Select at least one file."],
		})
	}

	if (input.bank !== "revolut" && baseCurrency() !== "SGD") {
		throw new ValidationError({
			files: [`This bank's exports are in SGD, but your base currency is ${baseCurrency()}.`],
		})
	}

	// Read files before opening IndexedDB's transaction; file I/O can outlive it.
	const exports = await Promise.all(input.files.map(readFile))
	const tables = [db.accounts, db.statements, db.allocations, db.duplicate_dismissals]
	return db.transaction("rw", tables, async () => {
		const totals = { imported: 0, confirmed: 0, reindexed: 0, skipped: 0 }
		for (const files of parser.combined ? [exports] : exports.map(data => [data])) {
			const { rows, confirmed = 0, skipped = 0 } = await parser.parse(files, input)
			const validator = new Validator()
			for (const row of rows) {
				validator.text(row.account_id, "files", "A Statement Account is missing.")
				validator.amount(row.amount, "files", "A Statement amount is invalid.")
				if (!DateTime.fromFormat(row.datetime, "yyyy-MM-dd HH:mm").isValid) {
					validator.reject("files", "A Statement date is invalid.")
				}
			}
			validator.throwIfInvalid()
			const result = await upsertIndexed(rows, parser.indexed, parser.normalize)
			totals.imported += result.imported
			totals.confirmed += confirmed
			totals.reindexed += result.reindexed
			totals.skipped += result.skipped + skipped - confirmed
		}
		return totals
	})
}

async function readFile(file: File): Promise<Row[]> {
	const name = file.name.toLowerCase()
	if (name.endsWith(".csv")) {
		const text = await file.text()
		const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true })
		if (parsed.errors.length) {
			throw new ValidationError({ files: ["Could not read this CSV file."] })
		}
		return parsed.data.map(row => row.map(value => (value === "" ? null : value)))
	}
	if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
		const buffer = await file.arrayBuffer()
		const workbook = XLSX.read(buffer, { type: "array", cellNF: true })
		const sheetName = workbook.SheetNames[0]
		const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
		if (!sheet) throw new ValidationError({ files: ["This Excel file has no worksheets."] })
		// Decode calendar fields directly: SheetJS Date objects can drift with historical time zones.
		for (const [address, cell] of Object.entries(sheet)) {
			if (
				address.startsWith("!") ||
				cell.t !== "n" ||
				!XLSX.SSF.is_date(String(cell.z ?? ""))
			)
				continue
			const date = XLSX.SSF.parse_date_code(cell.v, {
				date1904: workbook.Workbook?.WBProps?.date1904,
			})
			if (!date) throw new ValidationError({ files: ["A Statement date is invalid."] })
			sheet[address] = {
				...cell,
				t: "s",
				v: DateTime.fromObject({
					year: date.y,
					month: date.m,
					day: date.d,
					hour: date.H,
					minute: date.M,
				}).toFormat("yyyy-MM-dd HH:mm"),
			}
		}
		const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
			header: 1,
			raw: true,
		}) as unknown[][]
		return rows.map(row =>
			row.map(value =>
				value === null || value === undefined || value === "" ? null : String(value),
			),
		)
	}
	throw new ValidationError({ files: ["Unsupported file type."] })
}

function parseStatementDate(value: string | null | undefined): string {
	if (!value) throw new ValidationError({ files: ["A Statement date is missing."] })
	const normalized = value
		.trim()
		.replace(/^(\d{1,2}\/\d{1,2}\/)(\d{2})$/, (_, date, year) => `${date}20${year}`)
	for (const format of ["d MMM yyyy", "d MMMM yyyy", "d/M/yyyy", "yyyy-MM-dd HH:mm"]) {
		const date = DateTime.fromFormat(normalized, format, { locale: "en" })
		if (date.isValid) return date.toFormat("yyyy-MM-dd 00:00")
	}
	throw new ValidationError({ files: ["A Statement date is invalid."] })
}

async function selectedAccount(accountId: string, accountName: string | undefined, bank: string) {
	const id = accountId.trim()
	if (!id) {
		throw new ValidationError({
			[accountName === undefined ? "account_select" : "account_id"]: ["Select an Account."],
		})
	}

	if (accountName !== undefined) {
		if (!accountName.trim()) {
			throw new ValidationError({ account_name: ["Enter an Account name."] })
		}
		await ensureAccount(id, accountName.trim(), bank)
	} else {
		const account = await db.accounts.get(id)
		if (!account || account.origin === "manual") {
			throw new ValidationError({ account_select: ["Select an Account."] })
		}
	}

	return id
}

function combine(header: Row, row: Row): Record<string, string | null> {
	const out: Record<string, string | null> = {}
	header.forEach((key, index) => {
		if (key) out[key] = row[index] ?? null
	})
	return out
}

function statementRows(data: Row[], columns: string[]) {
	const index = data.findIndex(row => columns.every(column => row.includes(column)))
	const header = data[index]
	if (!header)
		throw new ValidationError({ files: ["Required columns are missing from this export."] })
	return data.slice(index + 1).map(row => combine(header, row))
}

function parseAmount(value: string | null | undefined): number {
	const amount = Number((value ?? "0").replace(/,/g, ""))
	if (!Number.isFinite(amount)) {
		throw new ValidationError({ files: ["A Statement amount is invalid."] })
	}
	return amount
}

function debitCreditAmount(debit: string | null | undefined, credit: string | null | undefined) {
	const withdrawal = parseAmount(debit)
	const deposit = parseAmount(credit)
	return round2(withdrawal !== 0 ? -withdrawal : deposit)
}

function descriptionKey(description: string | null | undefined): string {
	const trimmed = (description ?? "").trim()
	return trimmed === "-" ? "" : trimmed
}

// Older DBS imports kept "-" in individual references before joining them.
function dbsDescriptionKey(description: string | null | undefined): string {
	return (description ?? "").split(", ").map(descriptionKey).filter(Boolean).join(", ")
}

// Revolut has called one and the same row "Deposit" and "Top Up".
function revolutDescriptionKey(description: string | null | undefined): string {
	const key = descriptionKey(description)
	return key === "Deposit" ? "Top Up" : key
}

/** The amount the bank gave; the base value of foreign money can differ between two imports. */
const bankAmount = ({ amount, currency, native_amount }: Money) =>
	currency ? `${currency} ${native_amount}` : String(amount)

const activityKey = (row: Parsed | StatementRow) =>
	`${revolutDescriptionKey(row.description)}\n${bankAmount(row)}`

const MINUTE = "yyyy-MM-dd HH:mm"
const minutes = (datetime: string) =>
	DateTime.fromFormat(datetime, MINUTE, { zone: "utc" }).toMillis() / 60000

/**
 * Minutes the file's clock is ahead of the known one. It takes two rows that agree, or one that
 * matches another file to the second; a row already at the known time settles it alone.
 */
function clockShift(rows: RevolutRow[], stored: StatementRow[], combined: RevolutRow[]) {
	type Known = { time: number; seconds?: string }
	const known = new Map<string, Known[]>()
	const add = (row: Parsed | StatementRow, seconds?: string) => {
		const key = activityKey(row)
		const entry = { time: minutes(row.datetime), seconds }
		known.set(key, [...(known.get(key) ?? []), entry])
	}
	for (const row of stored) add(row)
	for (const { data, started } of combined) add(data, started.slice(16))

	const agreeing = new Map<number, Map<string, number>>()
	for (const { data, started } of rows) {
		for (const { time, seconds } of known.get(activityKey(data)) ?? []) {
			const shift = minutes(data.datetime) - time
			if (shift % 15 !== 0 || Math.abs(shift) > 14 * 60) continue
			const weight = seconds && seconds === started.slice(16) ? 2 : 1
			const votes = agreeing.get(shift) ?? new Map<string, number>()
			agreeing.set(shift, votes.set(started, Math.max(weight, votes.get(started) ?? 0)))
		}
	}
	const votes = (shift: number) =>
		[...(agreeing.get(shift)?.values() ?? [])].reduce((sum, weight) => sum + weight, 0)
	return [...agreeing.keys()]
		.filter(shift => shift === 0 || votes(shift) > 1)
		.reduce<number | undefined>(
			(best, shift) => (best === undefined || votes(shift) > votes(best) ? shift : best),
			undefined,
		)
}

// A later state wins when two files disagree about one row.
const REVOLUT_STATES = { PENDING: 0, COMPLETED: 1, REVERTED: 2 }

const latestFirst = (a: RevolutRow, b: RevolutRow) =>
	REVOLUT_STATES[b.state] - REVOLUT_STATES[a.state]

/** Every row of the files once, all on the stored clock. */
function combineFiles(files: RevolutRow[][], stored: StatementRow[]) {
	const combined: RevolutRow[] = []
	const exchangeShifts = new Map<string, number>()
	const waiting = [...files]
	const shiftOf = (rows: RevolutRow[]) => {
		const agreed = clockShift(rows, stored, combined)
		// The two sides of an exchange can be in two files that share no row.
		const exchange = rows.find(row => row.exchange && exchangeShifts.has(row.started))
		return agreed ?? (exchange && exchangeShifts.get(exchange.started))
	}
	while (waiting.length) {
		const next = Math.max(
			0,
			waiting.findIndex(rows => shiftOf(rows) !== undefined),
		)
		const [rows = []] = waiting.splice(next, 1)
		const shift = shiftOf(rows) ?? 0
		const before = combined.toSorted(latestFirst)
		for (const row of rows.toSorted(latestFirst)) {
			if (row.exchange) exchangeShifts.set(row.started, shift)
			if (shift) {
				row.data.datetime = DateTime.fromFormat(row.data.datetime, MINUTE, { zone: "utc" })
					.minus({ minutes: shift })
					.toFormat(MINUTE)
			}
			row.started = `${row.data.datetime}${row.started.slice(16)}`
			const same = before.findIndex(
				other =>
					other.started === row.started &&
					activityKey(other.data) === activityKey(row.data),
			)
			const known = before[same]
			if (!known) {
				combined.push(row)
				continue
			}
			before.splice(same, 1)
			if (REVOLUT_STATES[row.state] > REVOLUT_STATES[known.state]) known.state = row.state
		}
	}
	return combined
}

/** Brings stored Pending Statements up to date with the files, and the files' rows with what is stored. */
async function settlePending(rows: RevolutRow[], stored: StatementRow[]) {
	let settled = 0
	const groups = new Map<string, { listed: RevolutRow[]; same: StatementRow[] }>()
	const groupOf = (row: Parsed | StatementRow) => {
		const key = `${row.datetime}\n${activityKey(row)}`
		const group = groups.get(key) ?? { listed: [], same: [] }
		groups.set(key, group)
		return group
	}
	for (const row of rows) groupOf(row.data).listed.push(row)
	for (const statement of stored) groupOf(statement).same.push(statement)

	for (const { listed, same } of groups.values()) {
		if (!listed.length || !same.length) continue
		const allocations = await db.allocations
			.where("statement_id")
			.anyOf(same.map(s => s.id))
			.toArray()
		const allocationsOf = ({ id }: StatementRow) =>
			allocations.filter(a => a.statement_id === id)
		const allocatedFirst = same.toSorted(
			(a, b) => allocationsOf(b).length - allocationsOf(a).length,
		)
		const confirmed = allocatedFirst.filter(s => s.is_pending === 0)
		const pending = allocatedFirst.filter(s => s.is_pending === 1)
		const completed = listed.filter(row => row.state === "COMPLETED").length

		const alreadyConfirmed = listed
			.filter(row => row.state === "PENDING")
			.slice(0, Math.max(0, confirmed.length - completed))
		for (const row of alreadyConfirmed) row.state = "COMPLETED"

		for (const { id } of pending.splice(0, Math.max(0, completed - confirmed.length))) {
			await db.statements.update(id, { is_pending: 0 })
			settled++
		}

		let leftover = Math.min(completed, same.length - listed.length)
		for (const copy of pending.reverse()) {
			if (leftover <= 0) break
			const moving = allocationsOf(copy)
			const kept = confirmed.findIndex(
				s =>
					s.amount === copy.amount &&
					(!moving.length ||
						!replacementReason(
							{ ...s, is_pending: false },
							{ ...copy, is_pending: true },
							moving,
							allocationsOf(s),
						)),
			)
			const [keeper] = kept === -1 ? [] : confirmed.splice(kept, 1)
			if (!keeper) continue
			if (allocationsOf(keeper).length) {
				await passRates(copy, keeper)
				await deleteStatement(copy.id)
			} else await replacePendingStatement(keeper.id, copy.id)
			leftover--
			settled++
		}
	}
	return settled
}

/** Fills in the base value of every row in another currency. */
async function valueForeign(accountId: string, rows: RevolutRow[], entered: Money[]) {
	const foreign = rows.filter(({ data }) => data.currency)
	if (!foreign.length) return

	// Read again: settling the Pending Statements can have removed some.
	const stored = await db.statements.where("account_id").equals(accountId).toArray()
	const known = new Map(stored.map(s => [`${s.datetime}\n${activityKey(s)}`, s]))
	const otherSide = (row: RevolutRow) =>
		row.exchange
			? rows.find(
					other =>
						other.exchange &&
						other.started === row.started &&
						other.data.currency !== row.data.currency &&
						Math.sign(nativeAmount(other.data)) !== Math.sign(nativeAmount(row.data)),
				)
			: undefined
	const exchanges = foreign.flatMap(row => {
		const other = otherSide(row)
		return other && !other.data.currency
			? [
					{
						time: minutes(row.data.datetime),
						money: { ...row.data, amount: -other.data.amount },
					},
				]
			: []
	})
	const nearestRate = ({ currency, datetime }: Parsed) => {
		const away = (exchange: { time: number }) => Math.abs(exchange.time - minutes(datetime))
		return exchanges
			.filter(({ money }) => money.currency === currency)
			.sort((a, b) => away(a) - away(b))[0]?.money
	}

	const saved = await currencyRows(accountId)
	const added: (Parsed & ForeignMoney & { id: string; index: number })[] = []
	const returned = new Set<string>()
	const add = (id: string, data: Parsed) => {
		const { currency, native_amount } = data
		if (!currency || native_amount === undefined) return
		data.index = nextIndex(
			[...saved(currency).rows, ...added.filter(row => row.currency === currency)],
			data.datetime,
		)
		data.id = id
		added.push(
			Object.assign(data, {
				currency,
				native_amount,
				id,
				index: data.index,
			}),
		)
	}
	const costOf = (id: string, currency: ForeignCurrency) => {
		const { opening, rows } = saved(currency)
		const { costs, refunds } = costPayments(opening, [
			...rows,
			...added
				.filter(row => row.currency === currency)
				.map(row => ({ ...row, returned: returned.has(row.id) })),
		])
		const cost = costs.get(id)
		return refunds.get(id)?.amount ?? (cost?.uncovered ? undefined : cost?.amount)
	}
	const refundedBy = ({ data, exchange }: RevolutRow, currency: ForeignCurrency) =>
		nativeAmount(data) > 0 && !exchange
			? [...saved(currency).rows, ...added]
					.filter(
						row =>
							row.currency === currency &&
							row.native_amount <= -nativeAmount(data) &&
							row.datetime <= data.datetime &&
							revolutDescriptionKey(row.description) ===
								revolutDescriptionKey(data.description),
					)
					.sort((a, b) => b.datetime.localeCompare(a.datetime))[0]
			: undefined
	const boughtFor = (row: RevolutRow) => {
		const other = nativeAmount(row.data) > 0 ? otherSide(row) : undefined
		return other && !other.data.currency ? -other.data.amount : undefined
	}
	// Every exchange first: a payment made before one can still have come out of it.
	for (const row of foreign) {
		const bought = boughtFor(row)
		if (bought && !known.has(`${row.data.datetime}\n${activityKey(row.data)}`)) {
			row.data.amount = bought
			add(newId(), row.data)
		}
	}

	let held: Parameters<typeof withMoney>[0] = await getAccount(accountId)
	const missing = new Set<ForeignCurrency>()
	// Money out first, so an exchange between two foreign currencies knows what it cost.
	const ordered = [...foreign].sort(
		(a, b) => a.started.localeCompare(b.started) || nativeAmount(a.data) - nativeAmount(b.data),
	)
	for (const row of ordered) {
		const { data } = row
		const { currency } = data
		if (!currency) continue
		const before = known.get(`${data.datetime}\n${activityKey(data)}`)
		if (before) {
			data.amount = before.amount
			data.rate_from = before.rate_from
			continue
		}
		if (boughtFor(row)) {
			held = withMoney(held, data)
			continue
		}
		const native = nativeAmount(data)
		const id = newId()
		const paid = native > 0 ? otherSide(row)?.data.amount : undefined
		const refunded = refundedBy(row, currency)
		if (refunded) data.rate_from = refunded.id
		if (native > 0 && !paid) returned.add(id)
		add(id, data)
		const rates = [
			refunded,
			nearestRate(data),
			heldMoney(held, currency),
			entered.find(rate => rate.currency === currency),
		]
		const value = paid
			? -paid
			: rates.reduce<number | undefined>(
					(found, rate) => found ?? (rate && sgdAtRate(native, rate)),
					costOf(id, currency),
				)
		if (value === undefined) {
			missing.add(currency)
			continue
		}
		// A few won are worth less than a cent, but money never has a base value of nothing.
		data.amount = value || (native && Math.sign(native) * 0.01)
		held = withMoney(held, data)
	}
	const validator = new Validator()
	for (const currency of missing) {
		validator.reject(
			`rates.${currency}`,
			`Enter an amount of ${currency} and what it cost you in ${baseCurrency()}.`,
		)
	}
	validator.throwIfInvalid()
}

const nativeAmount = ({ amount, native_amount = amount }: Money) => native_amount

async function upsertIndexed(
	rows: Parsed[],
	withIndex: boolean,
	normalizeDescription: (description: string | null | undefined) => string,
) {
	let imported = 0
	let reindexed = 0
	let skipped = 0

	type Meta = { data: Parsed; unique_key: string }
	const metas: Meta[] = rows.map(row => ({
		data: row,
		unique_key: [
			row.account_id,
			row.datetime,
			normalizeDescription(row.description),
			bankAmount(row),
		].join("\n"),
	}))
	const duplicateCounts = new Map<string, number>()
	for (const meta of metas) {
		duplicateCounts.set(meta.unique_key, (duplicateCounts.get(meta.unique_key) ?? 0) + 1)
	}

	const countByDate = new Map<string, number>()
	for (const meta of metas) {
		const date = meta.data.datetime.slice(0, 10)
		countByDate.set(date, (countByDate.get(date) ?? 0) + 1)
	}
	const duplicateIndexes = new Map(duplicateCounts)
	const seenInFile = new Map<string, number>()
	const unmatched = new Map<string, { data: Parsed; raw: Parsed; index: number }[]>()
	const sameDescription = (actual: string, expected: string) =>
		normalizeDescription(actual) === normalizeDescription(expected)

	for (const meta of metas) {
		const data = { ...meta.data }
		const date = data.datetime.slice(0, 10)
		const index = withIndex ? (countByDate.get(date) ?? 1) : 0
		if (withIndex) countByDate.set(date, index - 1)

		if (withIndex && (duplicateCounts.get(meta.unique_key) ?? 0) > 1) {
			const duplicateIndex = duplicateIndexes.get(meta.unique_key) ?? 1
			duplicateIndexes.set(meta.unique_key, duplicateIndex - 1)
			data.description = data.description
				? `${data.description} #${duplicateIndex}`
				: `#${duplicateIndex}`
		}

		const matches = await db.statements
			.where("[account_id+datetime]")
			.equals([data.account_id, data.datetime])
			.filter(
				s =>
					sameDescription(s.description, data.description) &&
					bankAmount(s) === bankAmount(data) &&
					s.is_pending === (data.is_pending ?? 0),
			)
			.toArray()
		const seenKey = `${meta.unique_key}\n${data.is_pending ?? 0}`
		const seen = seenInFile.get(seenKey) ?? 0
		seenInFile.set(seenKey, seen + 1)
		const existing = withIndex ? matches[0] : matches.length > seen ? matches[seen] : undefined

		if (existing) {
			if (withIndex && existing.index !== index) {
				await db.statements.update(existing.id, { index })
				reindexed++
			} else {
				skipped++
			}
		} else if (withIndex && (duplicateCounts.get(meta.unique_key) ?? 0) > 1) {
			const list = unmatched.get(meta.unique_key) ?? []
			list.push({ data, raw: { ...meta.data }, index })
			unmatched.set(meta.unique_key, list)
		} else {
			imported++
			await db.statements.add({
				id: newId(),
				...data,
				is_pending: data.is_pending ?? 0,
				index: withIndex ? index : (data.index ?? 0),
			})
		}
	}

	for (const [, group] of unmatched) {
		const first = group[0]
		if (!first) continue
		const raw = first.raw
		const existing = await db.statements
			.where("[account_id+datetime]")
			.equals([raw.account_id, raw.datetime])
			.filter(
				s =>
					sameDescription(s.description, raw.description) &&
					s.amount === raw.amount &&
					s.is_pending === 0,
			)
			.first()
		let remaining = [...group]
		if (existing) {
			const matchIndex = group.findIndex(g => g.index === existing.index)
			const matchIdx = matchIndex === -1 ? 0 : matchIndex
			const match = group[matchIdx]
			if (!match) continue
			await db.statements.update(existing.id, {
				description: match.data.description,
				index: match.index,
			})
			reindexed++
			remaining = group.filter((_, i) => i !== matchIdx)
		}
		for (const item of remaining) {
			imported++
			await db.statements.add({ id: newId(), ...item.data, is_pending: 0, index: item.index })
		}
	}

	return { imported, reindexed, skipped }
}

type Parser = {
	indexed: boolean
	/** Reads every chosen file together; the other banks read them one at a time. */
	combined?: boolean
	normalize: (description: string | null | undefined) => string
	parse(
		files: Row[][],
		input: ImportInput,
	): Promise<{ rows: Parsed[]; confirmed?: number; skipped?: number }>
}

function revolutRows(data: Row[], account_id: string): RevolutRow[] {
	return statementRows(data, ["State", "Started Date", "Description", "Amount", "Fee"]).map(
		statement => {
			const state = statement.State ?? ""
			if (!isRevolutState(state)) {
				throw new ValidationError({
					files: ["This export contains a Statement with an unsupported status."],
				})
			}
			const currency = statement.Currency ?? baseCurrency()
			if (!isCurrency(currency)) {
				throw new ValidationError({
					files: [`This export contains an unsupported currency: ${currency}.`],
				})
			}
			const amount = parseAmount(statement.Amount) - parseAmount(statement.Fee)
			const started = (statement["Started Date"] ?? "").replace("T", " ")
			return {
				started,
				state,
				exchange: statement.Type === "Exchange",
				data: {
					account_id,
					datetime: started.slice(0, 16),
					description: descriptionKey(statement.Description),
					...(currency === baseCurrency()
						? { amount: round2(amount) }
						: { amount: 0, currency, native_amount: roundCurrency(amount, currency) }),
				},
			}
		},
	)
}

const isRevolutState = (state: string): state is RevolutState => state in REVOLUT_STATES

const parsers = {
	dbs: {
		indexed: true,
		normalize: dbsDescriptionKey,
		async parse([data = []]) {
			const details = data.shift()
			if (!details || details[0] !== "Account Details For:") {
				throw new ValidationError({
					files: ["Account details are missing from this export."],
				})
			}
			// ePOSB Kids exports name the account in several words and split references into Ref1-3.
			const kids = data.some(row => row.includes("Transaction Ref1"))
			const info = (details[1] ?? "").split(" ")
			const accountId = (kids ? info.at(-1) : info[1])?.replace(/-/g, "")
			if (!accountId)
				throw new ValidationError({
					files: ["Account details are missing from this export."],
				})
			await ensureAccount(
				accountId,
				(kids ? info.slice(0, -1).join(" ") : info[0]) || accountId,
				"DBS",
			)

			const references = kids
				? ["Transaction Ref1", "Transaction Ref2", "Transaction Ref3"]
				: ["Supplementary Code", "Client Reference", "Additional Reference"]
			const rows: Parsed[] = []
			for (const statement of statementRows(data, [
				"Transaction Date",
				"Status",
				...references,
				"Debit Amount",
				"Credit Amount",
			])) {
				if (statement.Status !== "Settled") {
					throw new ValidationError({
						files: ["This export contains an unsettled Statement."],
					})
				}
				const datetime = parseStatementDate(statement["Transaction Date"])
				const description = references
					.map(reference => statement[reference])
					.filter(v => v && v.trim() !== "" && v.trim() !== "-")
					.join(", ")
				rows.push({
					account_id: accountId,
					datetime,
					description,
					amount: debitCreditAmount(
						statement["Debit Amount"],
						statement["Credit Amount"],
					),
					is_pending: 0,
				})
			}
			return { rows }
		},
	},
	uob: {
		indexed: true,
		normalize: descriptionKey,
		async parse([data = []]) {
			const numberRow = data.find(row => row[0] === "Account Number:")
			const accountId = (numberRow?.[1] ?? "").trim()
			if (!accountId) {
				throw new ValidationError({
					files: ["The Account number is missing from this export."],
				})
			}
			const typeRow = data.find(row => row[0] === "Account Type:")
			if (!typeRow) {
				throw new ValidationError({
					files: ["The Account type is missing from this export."],
				})
			}
			await ensureAccount(accountId, typeRow[1] ?? accountId, "UOB")
			const rows: Parsed[] = []
			for (const statement of statementRows(data, [
				"Transaction Date",
				"Transaction Description",
				"Withdrawal",
				"Deposit",
			])) {
				const datetime = parseStatementDate(statement["Transaction Date"])
				rows.push({
					account_id: accountId,
					datetime,
					description: descriptionKey(statement["Transaction Description"]),
					amount: debitCreditAmount(statement.Withdrawal, statement.Deposit),
					is_pending: 0,
				})
			}
			return { rows }
		},
	},
	ocbc: {
		indexed: true,
		normalize: descriptionKey,
		async parse([data = []]) {
			const details = data.shift()
			const account = /^OCBC\s+(.+?)\s+(\d[\d-]*)$/.exec(details?.[1]?.trim() ?? "")
			if (details?.[0] !== "Account details for:" || !account) {
				throw new ValidationError({
					files: ["OCBC Account details are missing from this export."],
				})
			}
			const accountId = account[2]?.replace(/-/g, "") ?? ""
			const accountName = account[1] ?? ""
			const rows: Parsed[] = []
			for (const statement of statementRows(data, [
				"Transaction date",
				"Value date",
				"Description",
				"Withdrawals(SGD)",
				"Deposits(SGD)",
			])) {
				rows.push({
					account_id: accountId,
					datetime: parseStatementDate(statement["Transaction date"]),
					description: descriptionKey(
						(statement.Description ?? "").replace(/\s+/g, " ").trim(),
					),
					amount: debitCreditAmount(
						statement["Withdrawals(SGD)"],
						statement["Deposits(SGD)"],
					),
					is_pending: 0,
				})
			}

			await ensureAccount(accountId, accountName, "OCBC")
			return { rows }
		},
	},
	revolut: {
		indexed: false,
		combined: true,
		normalize: revolutDescriptionKey,
		async parse(files, input: Extract<ImportInput, { bank: "revolut" }>) {
			const id = await selectedAccount(input.accountId, input.accountName, "Revolut")
			const stored = await db.statements.where("account_id").equals(id).toArray()
			const read = files.map(data => revolutRows(data, id))
			const combined = combineFiles(read, stored)
			const confirmed = await settlePending(combined, stored)
			const rows = combined.filter(row => row.state !== "REVERTED")
			for (const { data, state } of rows) data.is_pending = state === "PENDING" ? 1 : 0
			await valueForeign(id, rows, input.rates ?? [])
			return {
				rows: rows.map(({ data }) => data),
				confirmed,
				skipped: read.flat().length - rows.length,
			}
		},
	},
} satisfies Record<BankId, Parser>
