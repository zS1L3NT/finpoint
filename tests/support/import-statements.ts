// The one place tests import bank files. When L03 folds the four bank importers into one
// importStatements, only this file changes.
import {
	type ImportResult,
	importDbs,
	importOcbc,
	importRevolut,
	importUob,
} from "@/logic/importer"

export type StatementFile =
	| { bank: "DBS" | "UOB" | "OCBC"; files: File[] }
	| { bank: "Revolut"; file: File | null; accountId: string; accountName?: string }

export function importStatements(input: StatementFile): Promise<ImportResult> {
	switch (input.bank) {
		case "DBS":
			return importDbs(input.files)
		case "UOB":
			return importUob(input.files)
		case "OCBC":
			return importOcbc(input.files)
		case "Revolut":
			return importRevolut(input.file, input.accountId, input.accountName)
	}
}
