// The one place tests import bank files: tests name the bank as its account does ("DBS"),
// the logic by its BankId ("dbs").
import type { Money } from "@/lib/currencies"
import { type ImportResult, importStatements as importFiles } from "@/logic/importer"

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

export function importStatements(input: StatementFile): Promise<ImportResult> {
	return input.bank === "Revolut"
		? importFiles({ ...input, bank: lower(input.bank), files: [input.file ?? []].flat() })
		: importFiles({ ...input, bank: lower(input.bank) })
}
