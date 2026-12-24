// Owns: moving an Account's one fixed currency, from the first foreign currency format, onto its
// opening balance and Statements.
// Invariants: rows without a foreign currency keep their fields, less the Account's SGD marker.

type Row = Record<string, unknown>

export function splitAccountCurrencies(accounts: Row[], statements: Row[]) {
	const foreign = new Map(
		accounts
			.filter(({ currency }) => currency !== undefined && currency !== "SGD")
			.map(({ id, currency }) => [id, currency]),
	)
	return {
		accounts: accounts.map(({ currency, native_opening_balance, ...row }) =>
			foreign.has(row.id)
				? {
						...row,
						opening_balance: 0,
						opening_currencies: [
							{
								currency,
								amount: row.opening_balance,
								native_amount: native_opening_balance ?? 0,
							},
						],
					}
				: row,
		),
		statements: statements.map(row =>
			foreign.has(row.account_id) && row.currency === undefined
				? { ...row, currency: foreign.get(row.account_id) }
				: row,
		),
	}
}
