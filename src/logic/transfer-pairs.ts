// Owns: writing and clearing the link between a transfer's two Statements.
// Invariants: `transfer_id` names the other side and `transfer_amount` is the base value both sides
// share, signed like its own Statement; both sides are written together, inside the caller's
// transaction over Statements and Allocations; a link that would leave either side over-allocated
// is refused.

import { db } from "@/data/db"
import { round2 } from "@/lib/utils"
import { ownAmount } from "@/logic/statement-enrichment"
import { ValidationError } from "@/logic/validate"

/** Refuses Allocations that do not fit in `amount`. */
export function ensureAllocationsFit(amount: number, allocations: number[], message: string) {
	const allocated = round2(allocations.reduce((sum, a) => sum + a, 0))
	if (
		allocations.some(a => Math.sign(a) !== Math.sign(amount)) ||
		Math.abs(allocated) > Math.abs(amount)
	)
		throw new ValidationError({ amount: [message] })
}

/** Links two Statements, or brings a linked pair up to date after one side changed. */
export async function pairStatements(id: string, otherId: string) {
	const [statement, other] = await db.statements.bulkGet([id, otherId])
	if (!statement || !other) throw new Error("Statement not found.")
	if (statement.amount * other.amount >= 0)
		throw new ValidationError({
			amount: ["A transfer needs money out on one side and money in on the other."],
		})
	const native = ({ amount, native_amount = amount }: typeof statement) => native_amount
	if (statement.account_id === other.account_id && statement.currency === other.currency)
		throw new ValidationError({
			account_id: ["The other side of its transfer is already in this Account."],
		})
	if (statement.currency === other.currency && native(statement) + native(other) > 0)
		throw new ValidationError({ amount: ["More money arrived than was sent."] })

	const shared = Math.min(Math.abs(statement.amount), Math.abs(other.amount))
	const sides = [
		{ ...statement, transfer_id: other.id },
		{ ...other, transfer_id: statement.id },
	]
	for (const side of sides) {
		const transfer_amount = Math.sign(side.amount) * shared
		const allocations = await db.allocations.where("statement_id").equals(side.id).toArray()
		ensureAllocationsFit(
			ownAmount({ ...side, transfer_amount }),
			allocations.map(a => a.amount),
			"This Statement is allocated to a Record. Remove it from the Record first.",
		)
		await db.statements.update(side.id, { transfer_id: side.transfer_id, transfer_amount })
	}
}

/** Turns both sides of these Statements' transfers back into ordinary Statements. */
export async function unpairStatements(ids: string[]) {
	const linked = (await db.statements.bulkGet(ids)).flatMap(row =>
		row?.transfer_id ? [row.id, row.transfer_id] : [],
	)
	for (const id of linked)
		await db.statements.update(id, { transfer_id: undefined, transfer_amount: undefined })
}

/** Moves a transfer from Statements about to be deleted to the one kept in their place. */
export async function movePair(fromIds: string[], keptId: string) {
	const [kept, ...rows] = await db.statements.bulkGet([keptId, ...fromIds])
	const otherId = rows.find(row => row?.transfer_id)?.transfer_id
	await unpairStatements(fromIds)
	if (otherId && !kept?.transfer_id && ![keptId, ...fromIds].includes(otherId))
		await pairStatements(keptId, otherId)
}
