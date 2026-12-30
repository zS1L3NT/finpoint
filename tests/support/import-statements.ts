// The one place tests import bank files: tests name the bank as its account does ("DBS"),
// the logic by its BankId ("dbs").
import type { Money } from "@/lib/currencies"
import {
	commitImport as commitFiles,
	type ImportPreview,
	type ImportReceipt,
	type ImportResult,
	importStatements as importFiles,
	previewImport as previewFiles,
} from "@/logic/importer"

export type StatementFile =
	| { bank: "DBS" | "UOB" | "OCBC"; files: File[] }
	| {
			bank: "Revolut"
			file: File | File[] | null
			accountId: string
			accountName?: string
			rates?: Money[]
	  }

const lower = <T extends string>(bank: T) => bank.toLowerCase() as Lowercase<T>

const toImportInput = (input: StatementFile) =>
	input.bank === "Revolut"
		? { ...input, bank: lower(input.bank), files: [input.file ?? []].flat() }
		: { ...input, bank: lower(input.bank) }

export function importStatements(input: StatementFile): Promise<ImportResult> {
	return importFiles(toImportInput(input))
}

/** Imports, and answers with the receipt the Importer shows. */
export function commitImport(input: StatementFile): Promise<ImportReceipt> {
	return commitFiles(toImportInput(input))
}

export function previewImport(input: StatementFile): Promise<ImportPreview> {
	return previewFiles(toImportInput(input))
}
