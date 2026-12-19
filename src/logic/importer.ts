// Owns: reading bank export files (CSV via PapaParse, XLSX via SheetJS) into Statements.
// Entry points: importStatements (one parser per bank in the `parsers` table).
// Invariants: files are read before the IndexedDB transaction opens; a row matches a stored one by
// Account, time, description and amount (indexed banks also by position in the day), and any bad
// row rejects the whole import; Revolut skips REVERTED and imports PENDING as Pending (D-096).

import { DateTime } from "luxon"
import Papa from "papaparse"
import * as XLSX from "xlsx"
import { db } from "@/data/db"
import { type BankId, bankMeta } from "@/lib/banks"
import { round2 } from "@/lib/utils"
import { ensureAccount } from "@/logic/accounts"
import { newId } from "@/logic/shared"
import { ValidationError, Validator } from "@/logic/validate"

export type ImportResult = { imported: number; reindexed: number; skipped: number }

export type ImportInput =
	| { bank: "dbs" | "uob" | "ocbc"; files: File[] }
	| { bank: "revolut"; files: File[]; accountId: string; accountName?: string }

type Row = (string | null)[]
type Parsed = {
	account_id: string
	datetime: string
	description: string
	amount: number
	is_pending?: number
}

export async function importStatements(input: ImportInput): Promise<ImportResult> {
	const parser: Parser = parsers[input.bank]
	const { single } = bankMeta(input.bank)
	if (!input.files.length) {
		throw new ValidationError({
			files: [single ? "Select a file." : "Select at least one file."],
		})
	}

	// Read files before opening IndexedDB's transaction; file I/O can outlive it.
	const exports = await Promise.all(
		(single ? input.files.slice(0, 1) : input.files).map(readFile),
	)
	return db.transaction("rw", db.accounts, db.statements, async () => {
		const totals = { imported: 0, reindexed: 0, skipped: 0 }
		for (const data of exports) {
			const { rows, skipped = 0 } = await parser.parse(data, input)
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
			totals.reindexed += result.reindexed
			totals.skipped += result.skipped + skipped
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
	} else if (!(await db.accounts.get(id))) {
		throw new ValidationError({ account_select: ["Select an Account."] })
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
			String(row.amount),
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
					s.amount === data.amount &&
					s.is_pending === (data.is_pending ?? 0),
			)
			.toArray()
		// Without an index, the nth identical row in the file matches the nth stored one.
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
				index: withIndex ? index : 0,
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
	/** Whether the bank's rows carry a position within their day, which also numbers repeats. */
	indexed: boolean
	normalize: (description: string | null | undefined) => string
	// A method, so a bank can narrow `input` to its own shape.
	parse(data: Row[], input: ImportInput): Promise<{ rows: Parsed[]; skipped?: number }>
}

const parsers = {
	dbs: {
		indexed: true,
		normalize: dbsDescriptionKey,
		async parse(data) {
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
		async parse(data) {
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
		async parse(data) {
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
		normalize: descriptionKey,
		async parse(data, input: Extract<ImportInput, { bank: "revolut" }>) {
			const id = await selectedAccount(input.accountId, input.accountName, "Revolut")
			const rows: Parsed[] = []
			let skipped = 0
			for (const statement of statementRows(data, [
				"State",
				"Started Date",
				"Description",
				"Amount",
				"Fee",
			])) {
				if (statement.State === "REVERTED") {
					skipped++
					continue
				}
				if (statement.State !== "COMPLETED" && statement.State !== "PENDING") {
					throw new ValidationError({
						files: ["This export contains a Statement with an unsupported status."],
					})
				}
				rows.push({
					account_id: id,
					datetime: (statement["Started Date"] ?? "").slice(0, 16).replace("T", " "),
					description: descriptionKey(statement.Description),
					amount: round2(parseAmount(statement.Amount) - parseAmount(statement.Fee)),
					is_pending: statement.State === "PENDING" ? 1 : 0,
				})
			}
			return { rows, skipped }
		},
	},
} satisfies Record<BankId, Parser>
