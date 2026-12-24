/**
 * Display metadata for the banks the importer understands. `picksAccount` marks an
 * export that carries no account details, so the user picks the Account.
 */
export const BANKS = [
	{
		value: "dbs",
		label: "DBS",
		short: "DBS",
		color: "#e60000",
		formats: "CSV · many files",
		picksAccount: false,
	},
	{
		value: "ocbc",
		label: "OCBC",
		short: "OC",
		color: "#d4111a",
		formats: "CSV · many files",
		picksAccount: false,
	},
	{
		value: "uob",
		label: "UOB",
		short: "UOB",
		color: "#0b3b8c",
		formats: "XLS · many files",
		picksAccount: false,
	},
	{
		value: "revolut",
		label: "Revolut",
		short: "R",
		color: "#191c1f",
		formats: "CSV · many files",
		picksAccount: true,
	},
] as const

export type BankId = (typeof BANKS)[number]["value"]

export function bankMeta(bank: string) {
	return (
		BANKS.find(item => item.value === bank.toLowerCase()) ?? {
			value: bank,
			label: bank,
			short: bank.slice(0, 2).toUpperCase(),
			color: "#71717a",
			formats: "",
			picksAccount: false,
		}
	)
}
