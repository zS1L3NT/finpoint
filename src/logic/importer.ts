// Owns: reading bank export files (CSV via PapaParse, XLSX via SheetJS) into Statements.
// Invariants: files are read before the IndexedDB transaction opens, in turns with the page, and
// nothing inside it waits for anything but the database; a file that cannot be opened is refused
// before any file's rows are looked at, and a problem in the rows is reported for the first file, in
// the order chosen, that has one; a row matches a stored one by Account, time, description and
// amount (indexed banks also by position in the day), and any bad row rejects the whole import;
// Revolut skips REVERTED and imports PENDING as Pending (D-096);
// Revolut money in another currency is valued only at rates the user paid: its own exchange, then
// the average cost of what the Account holds, then the nearest exchange, then a rate they enter;
// Revolut writes times on the phone's clock, so a file is moved onto the clock already stored;
// one Revolut export can miss rows another has, so the chosen files are combined before they are read;
// identical Revolut payments are told apart only by how many there are, so a completed one confirms a
// stored Pending Statement in place, and a Pending copy goes only when the files list fewer payments;
// a preview is the import itself run dry: the same steps, checks and answers, with nothing written;
// each count of a preview or a receipt equals the rows it lists for it.

import { DateTime } from "luxon"
import Papa from "papaparse"
import { db, type StatementRow } from "@/data/db"
import type { BankId } from "@/lib/banks"
import {
	baseCurrency,
	type Currency,
	type ForeignCurrency,
	heldMoney,
	isCurrency,
	type Money,
	roundCurrency,
	sgdAtRate,
	withMoney,
} from "@/lib/currencies"
import { type Turn, timeSlices } from "@/lib/time-slices"
import { round2 } from "@/lib/utils"
import { ensureAccount, getAccount, importableAccount } from "@/logic/accounts"
import { replacementReason, replacePendingStatement } from "@/logic/replacements"
import { newId } from "@/logic/shared"
import { compareStatements, maskDescription } from "@/logic/statement-enrichment"
import { deleteStatement } from "@/logic/statements"
import { ValidationError, Validator } from "@/logic/validate"

export type ImportResult = {
	imported: number
	confirmed: number
	reindexed: number
	skipped: number
}

export type ImportAccount = { id: string; name: string; is_new: boolean }

export type ImportRow = Money & {
	/** Its place in the list, the same however the list is filtered. */
	key: number
	/** `removed` is a Pending copy of a Statement the Account already holds as Confirmed. */
	kind: "new" | "confirmed" | "removed" | "reindexed" | "skipped"
	/** Why it was skipped. */
	reason?: "already_here" | "duplicate_in_files" | "reverted"
	account_id: string
	account_name: string
	datetime: string
	index: number
	description: string
	is_pending: boolean
	/** Its description gained a number, because the export lists it more than once. */
	is_renamed?: boolean
	/** False while what foreign money cost is unknown; its `amount` then means nothing. */
	has_base_value: boolean
	/** The Allocations kept by a confirmed Statement, or moved from a removed one. */
	allocation_count?: number
}

/** What an import did. `confirmed` counts the `removed` Pending copies too. */
export type ImportReceipt = ImportResult & {
	bank: BankId
	file_count: number
	pending_imported: number
	removed: number
	accounts: ImportAccount[]
	rows: ImportRow[]
}

/** What an import would do. */
export type ImportPreview = ImportReceipt & {
	missing_rates: ForeignCurrency[]
	/** Why each missing rate is missing, by the field that takes it. */
	rate_errors: Record<string, string[]>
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
}
type RevolutState = keyof typeof REVOLUT_STATES
type RevolutRow = {
	data: Parsed
	started: string
	/** Minutes; NaN when the date is impossible. */
	time: number
	/** Its `activityKey`. */
	key: string
	exchange: boolean
	state: RevolutState
}

type Outcome = Pick<ImportRow, "kind" | "reason" | "is_renamed" | "allocation_count"> & {
	statement: Parsed & { index?: number }
}

/** One import from its files to its answer. A dry one follows every step without writing. */
type Run = {
	dry: boolean
	accounts: Map<string, ImportAccount>
	/** Each Account's Statements as the run has left them so far. */
	statements: Map<string, StatementRow[]>
	/** The ids of the Statements it added. */
	added: Set<string>
	/** Listed rows already told as a confirmation, by time and activity. */
	settled: Map<string, number>
	missingRates: ForeignCurrency[]
	rateErrors: Record<string, string[]>
	outcomes: Outcome[]
}

const newRun = (dry: boolean): Run => ({
	dry,
	accounts: new Map(),
	statements: new Map(),
	added: new Set(),
	settled: new Map(),
	missingRates: [],
	rateErrors: {},
	outcomes: [],
})

export async function importStatements(input: ImportInput): Promise<ImportResult> {
	const { imported, confirmed, reindexed, skipped } = await commitImport(input)
	return { imported, confirmed, reindexed, skipped }
}

/** Imports the files and tells what was stored, row by row. */
export const commitImport = (input: ImportInput): Promise<ImportReceipt> =>
	runImport(input, newRun(false))

/** Tells what importing the files would do now, and writes nothing. */
export async function previewImport(input: ImportInput): Promise<ImportPreview> {
	const run = newRun(true)
	const receipt = await runImport(input, run)
	return { ...receipt, missing_rates: run.missingRates, rate_errors: run.rateErrors }
}

async function runImport(input: ImportInput, run: Run): Promise<ImportReceipt> {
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
	const turn = timeSlices()
	const exports = await Promise.all(input.files.map(file => readFile(file, turn)))
	const settles: Settle[] = []
	for (const files of parser.combined ? [exports] : exports.map(data => [data]))
		settles.push(await parser.read(files, input, turn, run).catch(refuse))
	const tables = [db.accounts, db.statements, db.allocations, db.duplicate_dismissals]
	return db.transaction(run.dry ? "r" : "rw", tables, async () => {
		const totals = { imported: 0, confirmed: 0, reindexed: 0, skipped: 0 }
		for (const settle of settles) {
			const { rows, confirmed = 0, skipped = 0 } = await settle()
			const validator = new Validator()
			for (const { data, time } of rows) {
				validator.text(data.account_id, "files", "A Statement Account is missing.")
				validator.amount(data.amount, "files", "A Statement amount is invalid.")
				if (Number.isNaN(time)) validator.reject("files", "A Statement date is invalid.")
			}
			validator.throwIfInvalid()
			const result = await upsertIndexed(
				run,
				rows.map(({ data }) => data),
				parser.indexed,
				parser.normalize,
			)
			totals.imported += result.imported
			totals.confirmed += confirmed
			totals.reindexed += result.reindexed
			totals.skipped += result.skipped + skipped - confirmed
		}
		const rows = importRows(run)
		return {
			...totals,
			bank: input.bank,
			file_count: input.files.length,
			pending_imported: rows.filter(row => row.kind === "new" && row.is_pending).length,
			removed: rows.filter(row => row.kind === "removed").length,
			accounts: [...run.accounts.values()],
			rows,
		}
	})
}

const importRows = ({ accounts, outcomes }: Run): ImportRow[] =>
	outcomes
		.map(({ statement, ...outcome }) => {
			const { account_id, datetime, index = 0, amount, currency, native_amount } = statement
			return {
				...outcome,
				account_id,
				account_name: accounts.get(account_id)?.name ?? account_id,
				datetime,
				index,
				description: maskDescription(statement.description),
				is_pending: statement.is_pending === 1,
				has_base_value: !currency || !!amount || !native_amount,
				amount,
				...(currency && { currency, native_amount }),
			}
		})
		.sort(compareStatements)
		.map((row, key) => ({ ...row, key }))

const isWorkbook = (file: File) => /\.xlsx?$/i.test(file.name)

/** Loads what the chosen files need to be read, so an import does not wait for it. */
export async function prepareReader(files: File[]) {
	if (files.some(isWorkbook)) await import("xlsx").catch(() => undefined)
}

const workbookReader = () =>
	import("xlsx").catch(() => {
		throw new ValidationError({
			files: [
				"The spreadsheet reader could not be loaded. Check your connection and try again.",
			],
		})
	})

const readings = new WeakMap<File, Promise<Row[]>>()

/** A file's rows, read once however often it is previewed before it is imported. */
async function readFile(file: File, turn: Turn): Promise<Row[]> {
	const reading = readings.get(file) ?? parseFile(file, turn)
	readings.set(file, reading)
	try {
		return [...(await reading)]
	} catch (cause) {
		readings.delete(file)
		throw cause
	}
}

async function parseFile(file: File, turn: Turn): Promise<Row[]> {
	if (file.name.toLowerCase().endsWith(".csv")) {
		const text = await file.text()
		const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true })
		if (parsed.errors.length) {
			throw new ValidationError({ files: ["Could not read this CSV file."] })
		}
		return parsed.data.map(row => row.map(value => (value === "" ? null : value)))
	}
	if (isWorkbook(file)) {
		const [XLSX, buffer] = await Promise.all([workbookReader(), file.arrayBuffer()])
		const workbook = XLSX.read(buffer, { type: "array", cellNF: true })
		const sheetName = workbook.SheetNames[0]
		const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
		if (!sheet) throw new ValidationError({ files: ["This Excel file has no worksheets."] })
		// Decode calendar fields directly: SheetJS Date objects can drift with historical time zones.
		for (const [address, cell] of Object.entries(sheet)) {
			await turn()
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

const DATE_PARSERS = ["d MMM yyyy", "d MMMM yyyy", "d/M/yyyy", "yyyy-MM-dd HH:mm"].map(format =>
	DateTime.buildFormatParser(format, { locale: "en" }),
)

function parseStatementDate(value: string | null | undefined): string {
	if (!value) throw new ValidationError({ files: ["A Statement date is missing."] })
	const normalized = value
		.trim()
		.replace(/^(\d{1,2}\/\d{1,2}\/)(\d{2})$/, (_, date, year) => `${date}20${year}`)
	for (const parser of DATE_PARSERS) {
		const date = DateTime.fromFormatParser(normalized, parser, { locale: "en" })
		if (date.isValid) return date.toFormat("yyyy-MM-dd 00:00")
	}
	throw new ValidationError({ files: ["A Statement date is invalid."] })
}

/** The Account a file's rows go to, opened when there is none. */
async function openAccount(run: Run, id: string, name: string, bank: string) {
	if (run.accounts.has(id)) return
	const existing = await importableAccount(id)
	run.accounts.set(id, { id, name: existing?.name ?? name, is_new: !existing })
	if (!existing && !run.dry) await ensureAccount(id, name, bank)
}

async function selectedAccount(
	run: Run,
	accountId: string,
	accountName: string | undefined,
	bank: string,
) {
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
		await openAccount(run, id, accountName.trim(), bank)
	} else {
		const account = await db.accounts.get(id)
		if (!account || account.origin === "manual") {
			throw new ValidationError({ account_select: ["Select an Account."] })
		}
		run.accounts.set(id, { id, name: account.name, is_new: false })
	}
}

function combine(header: Row, row: Row): Record<string, string | null> {
	const out: Record<string, string | null> = {}
	header.forEach((key, index) => {
		if (key) out[key] = row[index] ?? null
	})
	return out
}

function* statementRows(data: Row[], columns: string[]) {
	const index = data.findIndex(row => columns.every(column => row.includes(column)))
	const header = data[index]
	if (!header)
		throw new ValidationError({ files: ["Required columns are missing from this export."] })
	for (const row of data.slice(index + 1)) yield combine(header, row)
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

const activityAt = (row: Parsed | StatementRow) => `${row.datetime}\n${activityKey(row)}`

const atMinute = (time: number) =>
	new Date(time * 60000).toISOString().slice(0, 16).replace("T", " ")

/** Minutes since 1970, or NaN for a time no calendar has. */
function minutes(datetime: string) {
	const time = Date.parse(`${datetime.replace(" ", "T")}Z`) / 60000
	// Browsers read 31 February as a day in March, and only Luxon's answer counts for such a time.
	return !Number.isNaN(time) && atMinute(time) === datetime
		? time
		: DateTime.fromFormat(datetime, "yyyy-MM-dd HH:mm", { zone: "utc" }).toMillis() / 60000
}

function groupBy<T>(items: Iterable<T>, keyOf: (item: T) => string) {
	const groups = new Map<string, T[]>()
	for (const item of items) {
		const key = keyOf(item)
		const group = groups.get(key)
		if (group) group.push(item)
		else groups.set(key, [item])
	}
	return groups
}

const MAX_SHIFT = 14 * 60
type Known = { order: number; time: number; seconds?: string }

/** The rows whose clock is known, by activity and day: a shift never reaches past the next day. */
function knownClock(stored: StatementRow[]) {
	let order = 0
	const days = new Map<string, Known[]>()
	const add = (key: string, time: number, seconds?: string) => {
		const day = `${Math.floor(time / 1440)}\n${key}`
		const entry = { order: order++, time, seconds }
		const entries = days.get(day)
		if (entries) entries.push(entry)
		else days.set(day, [entry])
	}
	for (const row of stored) add(activityKey(row), minutes(row.datetime))
	const near = ({ key, time }: RevolutRow) =>
		[-1, 0, 1]
			.flatMap(offset => days.get(`${Math.floor(time / 1440) + offset}\n${key}`) ?? [])
			.sort((a, b) => a.order - b.order)
	return { add, near }
}

/**
 * Minutes the file's clock is ahead of the known one. It takes two rows that agree, or one that
 * matches another file to the second; a row already at the known time settles it alone. Of two
 * shifts with as many votes, the one found first wins.
 */
function clockShift(rows: RevolutRow[], known: ReturnType<typeof knownClock>) {
	const agreeing = new Map<number, Map<string, number>>()
	for (const row of rows) {
		for (const { time, seconds } of known.near(row)) {
			const shift = row.time - time
			if (shift % 15 !== 0 || Math.abs(shift) > MAX_SHIFT) continue
			const weight = seconds && seconds === row.started.slice(16) ? 2 : 1
			const votes = agreeing.get(shift) ?? new Map<string, number>()
			agreeing.set(
				shift,
				votes.set(row.started, Math.max(weight, votes.get(row.started) ?? 0)),
			)
		}
	}
	let best: { shift: number; votes: number } | undefined
	for (const [shift, weights] of agreeing) {
		const votes = [...weights.values()].reduce((sum, weight) => sum + weight, 0)
		if ((shift === 0 || votes > 1) && (!best || votes > best.votes)) best = { shift, votes }
	}
	return best?.shift
}

// A later state wins when two files disagree about one row.
const REVOLUT_STATES = { PENDING: 0, COMPLETED: 1, REVERTED: 2 }

const latestFirst = (a: RevolutRow, b: RevolutRow) =>
	REVOLUT_STATES[b.state] - REVOLUT_STATES[a.state]

/** Every row of the files once, all on the stored clock. */
function combineRevolut(run: Run, files: RevolutRow[][], stored: StatementRow[]) {
	const combined: RevolutRow[] = []
	const known = knownClock(stored)
	const exchangeShifts = new Map<string, number>()
	const waiting = [...files]
	const shiftOf = (rows: RevolutRow[]) => {
		const agreed = clockShift(rows, known)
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
		const before = groupBy(
			combined.toSorted(latestFirst),
			({ started, key }) => `${started}\n${key}`,
		)
		for (const row of rows.toSorted(latestFirst)) {
			if (row.exchange) exchangeShifts.set(row.started, shift)
			if (shift && !Number.isNaN(row.time)) {
				row.time -= shift
				row.data.datetime = atMinute(row.time)
				if (!/^\d{4}-/.test(row.data.datetime)) row.time = Number.NaN
			}
			row.started = `${row.data.datetime}${row.started.slice(16)}`
			const same = before.get(`${row.started}\n${row.key}`)?.shift()
			if (!same) {
				combined.push(row)
				known.add(row.key, row.time, row.started.slice(16))
			} else {
				if (REVOLUT_STATES[row.state] > REVOLUT_STATES[same.state]) same.state = row.state
				run.outcomes.push({
					kind: "skipped",
					reason: "duplicate_in_files",
					statement: same.data,
				})
			}
		}
	}
	for (const { state, data } of combined) {
		if (state === "REVERTED")
			run.outcomes.push({ kind: "skipped", reason: "reverted", statement: data })
	}
	return combined
}

/** Brings stored Pending Statements up to date with the files, and the files' rows with what is stored. */
async function settleRevolut(run: Run, rows: RevolutRow[], stored: StatementRow[]) {
	const listedBy = groupBy(rows, ({ data, key }) => `${data.datetime}\n${key}`)
	const storedBy = groupBy(stored, activityAt)
	const groups = [...listedBy].flatMap(([key, listed]) => {
		const same = storedBy.get(key)
		return same ? [{ listed, same }] : []
	})
	const allocations = groupBy(
		await db.allocations
			.where("statement_id")
			.anyOf(
				groups
					.filter(({ same }) => same.some(s => s.is_pending === 1))
					.flatMap(({ same }) => same.map(s => s.id)),
			)
			.toArray(),
		a => a.statement_id,
	)
	const allocationsOf = ({ id }: StatementRow) => allocations.get(id) ?? []
	const left = [...stored]
	if (stored[0]) run.statements.set(stored[0].account_id, left)
	const settle = (kind: "confirmed" | "removed", statement: StatementRow) => {
		const key = activityAt(statement)
		run.settled.set(key, (run.settled.get(key) ?? 0) + 1)
		run.outcomes.push({ kind, statement, allocation_count: allocationsOf(statement).length })
	}

	const completing: string[] = []
	let removed = 0
	for (const { listed, same } of groups) {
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

		const confirming = pending.splice(0, Math.max(0, completed - confirmed.length))
		for (const statement of confirming) {
			statement.is_pending = 0
			settle("confirmed", statement)
		}
		if (run.dry) removed += confirming.length
		else completing.push(...confirming.map(s => s.id))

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
			left.splice(left.indexOf(copy), 1)
			settle("removed", copy)
			if (!run.dry) {
				if (moving.length) await replacePendingStatement(keeper.id, copy.id)
				else await deleteStatement(copy.id)
			}
			leftover--
			removed++
		}
	}
	// Even an empty bulk write announces a change to every live query.
	if (completing.length)
		await db.statements.bulkUpdate(completing.map(key => ({ key, changes: { is_pending: 0 } })))
	return completing.length + removed
}

/** Fills in the base value of every row in another currency. */
async function valueRevolut(
	run: Run,
	accountId: string,
	rows: RevolutRow[],
	stored: StatementRow[],
	entered: Money[],
) {
	const foreign = rows.filter(({ data }) => data.currency)
	if (!foreign.length) return

	const known = new Map(stored.map(s => [activityAt(s), s.amount]))
	const exchangesAt = groupBy(
		rows.filter(row => row.exchange),
		row => row.started,
	)
	const otherSide = (row: RevolutRow) =>
		row.exchange
			? exchangesAt
					.get(row.started)
					?.find(
						other =>
							other.data.currency !== row.data.currency &&
							Math.sign(nativeAmount(other.data)) !==
								Math.sign(nativeAmount(row.data)),
					)
			: undefined
	const exchanges = groupBy(
		foreign.flatMap(row => {
			const other = otherSide(row)
			return other && !other.data.currency
				? [{ time: row.time, money: { ...row.data, amount: -other.data.amount } }]
				: []
		}),
		({ money }) => money.currency ?? "",
	)
	/** The first listed of the exchanges nearest in time. */
	const nearestRate = ({ data, time }: RevolutRow) => {
		let nearest: { away: number; money: Money } | undefined
		for (const exchange of exchanges.get(data.currency ?? "") ?? []) {
			const away = Math.abs(exchange.time - time)
			if (!nearest || away < nearest.away) nearest = { away, money: exchange.money }
		}
		return nearest?.money
	}

	let held: Parameters<typeof withMoney>[0] = run.accounts.get(accountId)?.is_new
		? { balance: 0 }
		: await getAccount(accountId)
	// A dry run left the Pending copies it would remove in the Account's balance.
	for (const { kind, statement } of run.dry ? run.outcomes : [])
		if (kind === "removed")
			held = withMoney(held, {
				...statement,
				amount: -statement.amount,
				native_amount: -nativeAmount(statement),
			})
	const missing = new Set<ForeignCurrency>()
	// Money out first, so an exchange between two foreign currencies knows what it cost.
	const ordered = [...foreign].sort(
		(a, b) => a.started.localeCompare(b.started) || nativeAmount(a.data) - nativeAmount(b.data),
	)
	for (const row of ordered) {
		const { data } = row
		const { currency } = data
		if (!currency) continue
		const before = known.get(`${data.datetime}\n${row.key}`)
		if (before !== undefined) {
			data.amount = before
			continue
		}
		const native = nativeAmount(data)
		const paid = native > 0 ? otherSide(row)?.data.amount : undefined
		const atRate = (rate?: Money) => rate && sgdAtRate(native, rate)
		const atHeld = () => atRate(heldMoney(held, currency))
		const atNearest = () => atRate(nearestRate(row))
		const value = paid
			? -paid
			: ((native < 0 ? (atHeld() ?? atNearest()) : (atNearest() ?? atHeld())) ??
				atRate(entered.find(rate => rate.currency === currency)))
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
		const rate = entered.find(rate => rate.currency === currency)
		validator.reject(
			`rates.${currency}`,
			rate && rate.amount * nativeAmount(rate) < 0
				? `The ${currency} amount and ${baseCurrency()} value must have the same sign.`
				: `Enter an amount of ${currency} and what it cost you in ${baseCurrency()}.`,
		)
	}
	if (!run.dry) validator.throwIfInvalid()
	run.missingRates = [...missing]
	run.rateErrors = validator.errors
}

const nativeAmount = ({ amount, native_amount = amount }: Money) => native_amount

/** Few enough that the page can answer between two batches; the transaction stays open. */
const WRITE_BATCH = 250

const byId = (a: StatementRow, b: StatementRow) => (a.id < b.id ? -1 : 1)

async function upsertIndexed(
	run: Run,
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

	const slot = ({ datetime, description }: Pick<Parsed, "datetime" | "description">) =>
		`${datetime}\n${normalizeDescription(description)}`
	const accountId = rows[0]?.account_id ?? ""
	const stored =
		run.statements.get(accountId) ??
		(await db.statements.where("account_id").equals(accountId).toArray())
	run.statements.set(accountId, stored)
	// IndexedDB lists a slot's Statements by id, and the first match is the one renumbered.
	const slots = groupBy(stored.sort(byId), slot)
	const added: StatementRow[] = []
	const updated = new Set<StatementRow>()
	const place = (row: StatementRow) => {
		const key = slot(row)
		slots.set(key, [...(slots.get(key) ?? []), row].sort(byId))
	}
	const add = (data: Parsed, index: number) => {
		const row = { id: newId(), ...data, is_pending: data.is_pending ?? 0, index }
		if (!run.dry) added.push(row)
		place(row)
		stored.push(row)
		run.added.add(row.id)
		run.outcomes.push({ kind: "new", statement: row })
	}
	const update = (row: StatementRow, changes: Partial<StatementRow>) => {
		slots.set(slot(row), slots.get(slot(row))?.filter(other => other !== row) ?? [])
		Object.assign(row, changes)
		place(row)
		if (!run.dry) updated.add(row)
		run.outcomes.push({
			kind: "reindexed",
			statement: row,
			is_renamed: changes.description !== undefined,
		})
	}
	const skip = (data: Parsed, index: number, existing: StatementRow) => {
		skipped++
		const key = run.settled.size && !data.is_pending ? activityAt(data) : ""
		const told = run.settled.get(key) ?? 0
		if (told) run.settled.set(key, told - 1)
		else
			run.outcomes.push({
				kind: "skipped",
				reason: run.added.has(existing.id) ? "duplicate_in_files" : "already_here",
				statement: { ...data, index },
			})
	}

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

		const matches = (slots.get(slot(data)) ?? []).filter(
			s => bankAmount(s) === bankAmount(data) && s.is_pending === (data.is_pending ?? 0),
		)
		const seenKey = `${meta.unique_key}\n${data.is_pending ?? 0}`
		const seen = seenInFile.get(seenKey) ?? 0
		seenInFile.set(seenKey, seen + 1)
		const existing = withIndex ? matches[0] : matches.length > seen ? matches[seen] : undefined

		if (existing) {
			if (withIndex && existing.index !== index) {
				update(existing, { index })
				reindexed++
			} else skip(data, index, existing)
		} else if (withIndex && (duplicateCounts.get(meta.unique_key) ?? 0) > 1) {
			const list = unmatched.get(meta.unique_key) ?? []
			list.push({ data, raw: { ...meta.data }, index })
			unmatched.set(meta.unique_key, list)
		} else {
			imported++
			add(data, index)
		}
	}

	for (const [, group] of unmatched) {
		const first = group[0]
		if (!first) continue
		const raw = first.raw
		const existing = slots
			.get(slot(raw))
			?.find(s => s.amount === raw.amount && s.is_pending === 0)
		let remaining = [...group]
		if (existing) {
			const matchIndex = group.findIndex(g => g.index === existing.index)
			const matchIdx = matchIndex === -1 ? 0 : matchIndex
			const match = group[matchIdx]
			if (!match) continue
			update(existing, { description: match.data.description, index: match.index })
			reindexed++
			remaining = group.filter((_, i) => i !== matchIdx)
		}
		for (const item of remaining) {
			imported++
			add(item.data, item.index)
		}
	}

	for (const row of added) updated.delete(row)
	if (updated.size) await db.statements.bulkPut([...updated])
	for (let from = 0; from < added.length; from += WRITE_BATCH)
		await db.statements.bulkAdd(added.slice(from, from + WRITE_BATCH))

	return { imported, reindexed, skipped }
}

type Settle = () => Promise<{
	rows: { data: Parsed; time?: number }[]
	confirmed?: number
	skipped?: number
}>

type Parser = {
	indexed: boolean
	/** Reads every chosen file together; the other banks read them one at a time. */
	combined?: boolean
	normalize: (description: string | null | undefined) => string
	/** Reads the files outside the transaction, and returns what is left to do inside it. */
	read(files: Row[][], input: ImportInput, turn: Turn, run: Run): Promise<Settle>
}

const refuse = (cause: unknown) => async (): Promise<never> => {
	throw cause
}

/** A bank's rows, read in turns; a bad one is refused only once the Account has been checked. */
async function bankRows(
	statements: Iterable<Record<string, string | null>>,
	rowOf: (statement: Record<string, string | null>) => Parsed,
	turn: Turn,
): Promise<Settle> {
	const rows: { data: Parsed }[] = []
	for (const statement of statements) {
		await turn()
		rows.push({ data: rowOf(statement) })
	}
	return async () => ({ rows })
}

async function revolutRows(data: Row[], account_id: string, base: Currency, turn: Turn) {
	const rows: RevolutRow[] = []
	for (const statement of statementRows(data, [
		"State",
		"Started Date",
		"Description",
		"Amount",
		"Fee",
	])) {
		await turn()
		const state = statement.State ?? ""
		if (!isRevolutState(state)) {
			throw new ValidationError({
				files: ["This export contains a Statement with an unsupported status."],
			})
		}
		const currency = statement.Currency ?? base
		if (!isCurrency(currency)) {
			throw new ValidationError({
				files: [`This export contains an unsupported currency: ${currency}.`],
			})
		}
		const amount = parseAmount(statement.Amount) - parseAmount(statement.Fee)
		const started = (statement["Started Date"] ?? "").replace("T", " ")
		const row = {
			account_id,
			datetime: started.slice(0, 16),
			description: descriptionKey(statement.Description),
			...(currency === base
				? { amount: round2(amount) }
				: { amount: 0, currency, native_amount: roundCurrency(amount, currency) }),
		}
		rows.push({
			data: row,
			started,
			time: minutes(row.datetime),
			key: activityKey(row),
			exchange: statement.Type === "Exchange",
			state,
		})
	}
	return rows
}

async function revolutFiles(
	files: Row[][],
	{ accountId, rates = [] }: Extract<ImportInput, { bank: "revolut" }>,
	turn: Turn,
	run: Run,
): Promise<Settle> {
	const combineFiles = combineRevolut.bind(null, run)
	const settlePending = settleRevolut.bind(null, run)
	const valueForeign = valueRevolut.bind(null, run)
	const id = accountId.trim()
	const read: RevolutRow[][] = []
	const base = baseCurrency()
	for (const data of files) read.push(await revolutRows(data, id, base, turn))
	return async () => {
		const stored = await db.statements.where("account_id").equals(id).toArray()
		const combined = combineFiles(read, stored)
		const confirmed = await settlePending(combined, stored)
		const rows = combined.filter(row => row.state !== "REVERTED")
		for (const { data, state } of rows) data.is_pending = state === "PENDING" ? 1 : 0
		await valueForeign(id, rows, stored, rates)
		return { rows, confirmed, skipped: read.flat().length - rows.length }
	}
}

const isRevolutState = (state: string): state is RevolutState => state in REVOLUT_STATES

const parsers = {
	dbs: {
		indexed: true,
		normalize: dbsDescriptionKey,
		async read([data = []], _input, turn, run) {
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
			const accountName = (kids ? info.slice(0, -1).join(" ") : info[0]) || accountId

			const references = kids
				? ["Transaction Ref1", "Transaction Ref2", "Transaction Ref3"]
				: ["Supplementary Code", "Client Reference", "Additional Reference"]
			const settle = await bankRows(
				statementRows(data, [
					"Transaction Date",
					"Status",
					...references,
					"Debit Amount",
					"Credit Amount",
				]),
				statement => {
					if (statement.Status !== "Settled") {
						throw new ValidationError({
							files: ["This export contains an unsettled Statement."],
						})
					}
					return {
						account_id: accountId,
						datetime: parseStatementDate(statement["Transaction Date"]),
						description: references
							.map(reference => statement[reference])
							.filter(v => v && v.trim() !== "" && v.trim() !== "-")
							.join(", "),
						amount: debitCreditAmount(
							statement["Debit Amount"],
							statement["Credit Amount"],
						),
						is_pending: 0,
					}
				},
				turn,
			).catch(refuse)
			return async () => {
				await openAccount(run, accountId, accountName, "DBS")
				return settle()
			}
		},
	},
	uob: {
		indexed: true,
		normalize: descriptionKey,
		async read([data = []], _input, turn, run) {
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
			const settle = await bankRows(
				statementRows(data, [
					"Transaction Date",
					"Transaction Description",
					"Withdrawal",
					"Deposit",
				]),
				statement => ({
					account_id: accountId,
					datetime: parseStatementDate(statement["Transaction Date"]),
					description: descriptionKey(statement["Transaction Description"]),
					amount: debitCreditAmount(statement.Withdrawal, statement.Deposit),
					is_pending: 0,
				}),
				turn,
			).catch(refuse)
			return async () => {
				await openAccount(run, accountId, typeRow[1] ?? accountId, "UOB")
				return settle()
			}
		},
	},
	ocbc: {
		indexed: true,
		normalize: descriptionKey,
		async read([data = []], _input, turn, run) {
			const details = data.shift()
			const account = /^OCBC\s+(.+?)\s+(\d[\d-]*)$/.exec(details?.[1]?.trim() ?? "")
			if (details?.[0] !== "Account details for:" || !account) {
				throw new ValidationError({
					files: ["OCBC Account details are missing from this export."],
				})
			}
			const accountId = account[2]?.replace(/-/g, "") ?? ""
			const accountName = account[1] ?? ""
			const settle = await bankRows(
				statementRows(data, [
					"Transaction date",
					"Value date",
					"Description",
					"Withdrawals(SGD)",
					"Deposits(SGD)",
				]),
				statement => ({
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
				}),
				turn,
			)
			return async () => {
				await openAccount(run, accountId, accountName, "OCBC")
				return settle()
			}
		},
	},
	revolut: {
		indexed: false,
		combined: true,
		normalize: revolutDescriptionKey,
		async read(files, input: Extract<ImportInput, { bank: "revolut" }>, turn, run) {
			const settle = await revolutFiles(files, input, turn, run).catch(refuse)
			return async () => {
				await selectedAccount(run, input.accountId, input.accountName, "Revolut")
				return settle()
			}
		},
	},
} satisfies Record<BankId, Parser>
