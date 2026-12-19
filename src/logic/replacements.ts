// Owns: the Replace Pending workflow: the rules for replacing a Pending Statement with an imported
// one, the ranked candidates and their review, and the replacement itself.
// Entry points: replacePendingStatement, replacementCandidates, suggestedReplacementCounts,
// replacementReview; statements.ts re-exports them. replacementReason, ensureCanReplace and
// replacementComparison are the pure rules.
// Invariants: same Account, an imported Statement with no Allocations, the same direction, and room
// for the pending Allocations; the pending Allocations move to the replacement and the Pending
// Statement is deleted in one transaction; candidates rank by the Statement similarity model
// (D-082), and suggestions follow the description or an equal amount, never a date window.

import { db, type StatementRow } from "@/data/db"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { paginateItems } from "@/logic/pagination"
import { toCents } from "@/logic/shared"
import { descriptionSimilarity, SAME_ACTIVITY } from "@/logic/similarity"
import { enrichStatements, maskDescription } from "@/logic/statement-enrichment"
import { ValidationError } from "@/logic/validate"

type ReplacementStatement = {
	id: string
	account_id: string
	amount: number
	datetime: string
	is_pending: boolean
}

type ReplacementAllocation = { amount: number }

export function replacementReason(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	statementAllocations: ReplacementAllocation[] = [],
): string | null {
	if (statement.is_pending) return "Choose an imported Statement as the replacement."
	if (!pendingStatement.is_pending) return "Choose a Pending Statement to replace."
	if (statement.account_id !== pendingStatement.account_id) {
		return "The imported and Pending Statements must belong to the same Account."
	}
	if (statementAllocations.length > 0) {
		return "The imported Statement must be fully unallocated."
	}
	if (pendingAllocations.length === 0) return null

	const amount = toCents(statement.amount)
	const allocations = pendingAllocations.map(a => toCents(a.amount))
	const wrongSign = amount > 0 ? allocations.some(a => a <= 0) : allocations.some(a => a >= 0)
	if (wrongSign) {
		return "The pending Allocations and imported Statement must have the same direction."
	}

	const allocated = allocations.reduce((sum, a) => sum + a, 0)
	if ((amount > 0 && allocated > amount) || (amount < 0 && allocated < amount)) {
		return "The imported Statement does not have enough capacity for the pending Allocations."
	}
	return null
}

export function ensureCanReplace(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	statementAllocations: ReplacementAllocation[] = [],
): void {
	const reason = replacementReason(
		statement,
		pendingStatement,
		pendingAllocations,
		statementAllocations,
	)
	if (reason) throw new Error(reason)
}

function dayDifference(a: string, b: string): number {
	const startOfDay = (value: string) => {
		const date = value.split(" ")[0] ?? ""
		const [y = 0, m = 1, d = 1] = date.split("-").map(Number)
		return Date.UTC(y, m - 1, d)
	}
	return Math.round((startOfDay(a) - startOfDay(b)) / 86400000)
}

export function replacementComparison(
	statement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	allocations: ReplacementAllocation[],
) {
	const statementAmount = toCents(statement.amount)
	const pendingAmount = toCents(pendingStatement.amount)
	const allocated = allocations.reduce((sum, a) => sum + toCents(a.amount), 0)
	return {
		amount_difference: Math.abs(statementAmount - pendingAmount) / 100,
		day_difference: dayDifference(statement.datetime, pendingStatement.datetime),
		is_exact_amount: statementAmount === pendingAmount,
		allocated_amount: allocated / 100,
		remaining_allocable_amount: (statementAmount - allocated) / 100,
	}
}

export async function replacePendingStatement(statementId: string, pendingId: string) {
	return db.transaction(
		"rw",
		[db.statements, db.allocations, db.duplicate_dismissals],
		async () => {
			const statement = await db.statements.get(statementId)
			const pending = await db.statements.get(pendingId)
			if (!statement || !pending) throw new Error("Statement not found.")
			const statementAllocations = await db.allocations
				.where("statement_id")
				.equals(statementId)
				.toArray()
			const pendingAllocations = await db.allocations
				.where("statement_id")
				.equals(pendingId)
				.toArray()
			ensureCanReplace(
				{ ...statement, is_pending: statement.is_pending === 1 },
				{ ...pending, is_pending: pending.is_pending === 1 },
				pendingAllocations,
				statementAllocations,
			)

			await db.allocations
				.where("statement_id")
				.equals(pendingId)
				.modify({ statement_id: statementId })
			await removeStatementDismissals([pendingId])
			await db.statements.delete(pendingId)
			const replacement = await db.statements.get(statementId)
			if (!replacement) throw new Error("Statement not found.")

			return replacement
		},
	)
}

const enrich = (statements: StatementRow[]) => enrichStatements(statements, duplicateStatementIds)

type ReplacementOptions = {
	query?: string
	scope?: "suggested" | "all"
	page?: number
	per_page?: number
}

/**
 * How alike each imported Statement is to a Pending Statement: to its handwritten description,
 * or to the bank text behind past Records titled like the Records it is allocated to, since a
 * placeholder written as "Lunch" rarely reads like the bank's own wording.
 */
async function replacementSimilarity() {
	const [statements, allocations, records] = await Promise.all([
		db.statements.toArray(),
		db.allocations.toArray(),
		db.records.toArray(),
	])
	const similarity = descriptionSimilarity(statements)
	const titles = new Map(records.map(r => [r.id, r.title.toLowerCase()]))
	const pendingIds = new Set(statements.filter(s => s.is_pending === 1).map(s => s.id))
	// Imported Statements by the titles of the Records they were allocated to.
	const byTitle = new Map<string, string[]>()
	for (const a of allocations) {
		const title = titles.get(a.record_id)
		if (title === undefined || pendingIds.has(a.statement_id)) continue
		const list = byTitle.get(title)
		if (list) list.push(a.statement_id)
		else byTitle.set(title, [a.statement_id])
	}

	return (pendingId: string) => {
		const examples = [
			pendingId,
			...allocations
				.filter(a => a.statement_id === pendingId)
				.flatMap(a => byTitle.get(titles.get(a.record_id) ?? "") ?? []),
		]
		return (statementId: string) =>
			Math.max(...examples.map(id => similarity.compare(id, statementId)))
	}
}

export async function replacementCandidates(pendingId: string, options: ReplacementOptions = {}) {
	return rankReplacements(pendingId, options, await replacementSimilarity())
}

/** Suggested replacement count per pending Statement, using the same rules as `replacementCandidates`. */
export async function suggestedReplacementCounts(pendingIds: string[]) {
	const counts: Record<string, number> = {}
	const similarity = await replacementSimilarity()
	for (const id of pendingIds) {
		// A pending Statement replaced mid-query is gone or no longer pending; skip it.
		const pending = await db.statements.get(id)
		if (pending?.is_pending !== 1) continue
		counts[id] = (
			await rankReplacements(id, { scope: "suggested", per_page: 1 }, similarity)
		).total
	}
	return counts
}

// Suggestions follow the description, never a date window or amount tolerance: an import alike
// enough to the placeholder, or one for the very same amount, may replace it whenever it posts.
async function rankReplacements(
	pendingId: string,
	options: ReplacementOptions,
	similarity: Awaited<ReturnType<typeof replacementSimilarity>>,
) {
	const pending = await db.statements.get(pendingId)
	if (!pending) throw new Error("Statement not found.")
	if (pending.is_pending !== 1)
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })

	const scope = options.scope ?? "suggested"
	const pendingAllocations = await db.allocations
		.where("statement_id")
		.equals(pendingId)
		.toArray()

	let rows = await db.statements.where("account_id").equals(pending.account_id).toArray()
	rows = rows.filter(s => s.is_pending === 0)
	const allocatedIds = new Set(
		(
			await db.allocations
				.where("statement_id")
				.anyOf(rows.map(s => s.id))
				.toArray()
		).map(a => a.statement_id),
	)
	rows = rows.filter(s => !allocatedIds.has(s.id))

	if (scope === "suggested")
		rows = rows.filter(s => (pending.amount > 0 ? s.amount > 0 : s.amount < 0))
	if (options.query?.trim()) {
		const q = options.query.trim().toLowerCase()
		rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	}

	const pendingShape = { ...pending, is_pending: true }
	const similarTo = similarity(pendingId)

	let candidates = (await enrich(rows)).map(candidate => {
		const reason = replacementReason(
			{ ...candidate, account_id: pending.account_id, is_pending: false },
			pendingShape,
			pendingAllocations,
			[],
		)
		return {
			...candidate,
			...replacementComparison(
				{ ...candidate, account_id: pending.account_id, is_pending: false },
				pendingShape,
				pendingAllocations,
			),
			similarity: similarTo(candidate.id),
			can_replace: reason === null,
			disabled_reason: reason,
		}
	})

	if (scope === "suggested")
		candidates = candidates.filter(
			c => c.can_replace && (c.similarity >= SAME_ACTIVITY || c.is_exact_amount),
		)
	candidates.sort(
		(a, b) =>
			Number(b.similarity >= SAME_ACTIVITY) - Number(a.similarity >= SAME_ACTIVITY) ||
			Number(b.is_exact_amount) - Number(a.is_exact_amount) ||
			b.similarity - a.similarity ||
			a.amount_difference - b.amount_difference ||
			Math.abs(a.day_difference) - Math.abs(b.day_difference) ||
			a.id.localeCompare(b.id),
	)

	const page = options.page ?? 1
	const perPage = Math.min(Math.max(1, options.per_page ?? 25), 100)

	return paginateItems(candidates, page, perPage)
}

export async function replacementReview(pendingId: string, statementId: string) {
	const pending = await db.statements.get(pendingId)
	const statement = await db.statements.get(statementId)
	if (!pending || !statement) throw new Error("Statement not found.")
	if (pending.is_pending !== 1) {
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })
	}
	const pendingAllocations = await db.allocations
		.where("statement_id")
		.equals(pendingId)
		.toArray()
	const statementAllocations = await db.allocations
		.where("statement_id")
		.equals(statementId)
		.toArray()

	const reason = replacementReason(
		{ ...statement, is_pending: statement.is_pending === 1 },
		{ ...pending, is_pending: true },
		pendingAllocations,
		statementAllocations,
	)
	const [pendingEnriched, statementEnriched] = await enrich([pending, statement])
	if (!pendingEnriched || !statementEnriched) throw new Error("Statement not found.")
	const recordIds = pendingAllocations.map(a => a.record_id)
	const records = recordIds.length ? await db.records.where("id").anyOf(recordIds).toArray() : []
	const amountByRecord = new Map(pendingAllocations.map(a => [a.record_id, a.amount]))

	return {
		pending_statement: pendingEnriched,
		statement: statementEnriched,
		allocations: records.map(record => ({
			...record,
			allocation_amount: amountByRecord.get(record.id) ?? 0,
		})),
		...replacementComparison(
			{ ...statement, is_pending: statement.is_pending === 1 },
			{ ...pending, is_pending: true },
			pendingAllocations,
		),
		can_replace: reason === null,
		disabled_reason: reason,
	}
}
