// Owns: keeping bank account and card numbers out of what an assistant reads, and the reference an Account
// goes by instead of its id, which for an Imported Account is its number.
// Invariants: every text a person or a bank wrote passes through `text`; a number shows its last four
// characters at most; `restore` puts the numbers back into text the assistant read and sends again; a
// reference finds its Account only while the Accounts are the ones it was made from.

import type { AccountRow } from "@/core/rows"
import { maskDescription, unmaskDescription } from "@/core/statement-enrichment"
import { ToolError } from "@/mcp/failures"

const DIGIT_RUN = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g
const LONGEST_REFERENCE_FREE_ID = 7

/** The Luhn check every card number passes. */
function isCardNumber(text: string) {
	const digits = text.replace(/\D/g, "")
	const sum = [...digits].reverse().reduce((total, digit, i) => {
		const value = Number(digit) * (i % 2 ? 2 : 1)
		return total + (value > 9 ? value - 9 : value)
	}, 0)
	return sum % 10 === 0
}

/** Whether its last four characters leave most of a number unsaid, or it holds none. */
const canShowEnd = (id: string) => id.length > LONGEST_REFERENCE_FREE_ID || !/\d/.test(id)

const holdsNumber = (id: string) => (id.match(/\d/g)?.length ?? 0) >= 6
const lastFour = (text: string) => text.replace(/[ -]/g, "").slice(-4)
const masked = (number: string) => `XXXX${lastFour(number)}`

/** Finds an Account's number however it is spaced. */
const spaced = (id: string) =>
	[...id.replace(/[ -]/g, "")].map(c => c.replace(/\W/, "\\$&")).join("[ -]?")

export function privacyOf(accounts: AccountRow[]) {
	const ids = accounts.map(account => account.id)
	const numbers = ids.filter(holdsNumber).map(spaced)
	const accountNumbers = numbers.length
		? new RegExp(`(?<![A-Za-z0-9])(?:${numbers.join("|")})(?![A-Za-z0-9])`, "g")
		: null
	const hide = (text: string) => {
		const withoutAccounts = accountNumbers ? text.replace(accountNumbers, masked) : text
		return withoutAccounts.replace(DIGIT_RUN, run => (isCardNumber(run) ? masked(run) : run))
	}
	const references = ids.map((id, i) =>
		[i + 1, ...(canShowEnd(id) ? [lastFour(id)] : [])].join("-"),
	)
	return {
		text: (value: string) => hide(maskDescription(value)),
		restore(edited: string, stored: string) {
			const kept = maskDescription(stored)
			return unmaskDescription(
				[
					...(accountNumbers ? (kept.match(accountNumbers) ?? []) : []),
					...(kept.match(DIGIT_RUN) ?? []).filter(isCardNumber),
				].reduce((text, number) => text.replace(masked(number), number), edited),
				stored,
			)
		},
		reference: (id: string) => references[ids.indexOf(id)] ?? "unknown",
		accountId(reference: string) {
			const id = ids[references.indexOf(reference)]
			if (id === undefined)
				throw new ToolError(
					"No Account has this reference. Call workspace_info for the current ones.",
				)
			return id
		},
	}
}

export type Privacy = ReturnType<typeof privacyOf>
