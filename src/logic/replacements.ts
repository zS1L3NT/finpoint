// Owns: the Replace Pending workflow: the rules for replacing a Pending Statement with a confirmed
// one, the ranked candidates and their review, and the replacement itself.
// Invariants: same Account, a confirmed Statement with no Allocations, the same direction, and room
// for the pending Allocations; the pending Allocations move to the replacement and the Pending
// Statement is deleted in one transaction; candidates rank by the Statement similarity model
// (D-082), suggestions follow the description or an equal amount, never a date window, and
// suggestion counts apply that same eligibility rule over one full-corpus snapshot.

import { type AllocationRow, db, type StatementRow } from "@/data/db"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { paginateItems } from "@/logic/pagination"
import { getRecord } from "@/logic/records"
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
	confirmedStatement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	confirmedAllocations: ReplacementAllocation[] = [],
): string | null {
	if (confirmedStatement.is_pending) return "Choose an imported Statement as the replacement."
	if (!pendingStatement.is_pending) return "Choose a Pending Statement to replace."
	if (confirmedStatement.account_id !== pendingStatement.account_id) {
		return "The imported and Pending Statements must belong to the same Account."
	}
	if (confirmedAllocations.length > 0) {
		return "The imported Statement must be fully unallocated."
	}
	if (pendingAllocations.length === 0) return null

	const amount = toCents(confirmedStatement.amount)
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
	confirmedStatement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	confirmedAllocations: ReplacementAllocation[] = [],
): void {
	const reason = replacementReason(
		confirmedStatement,
		pendingStatement,
		pendingAllocations,
		confirmedAllocations,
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
	confirmedStatement: ReplacementStatement,
	pendingStatement: ReplacementStatement,
	allocations: ReplacementAllocation[],
) {
	const confirmedAmount = toCents(confirmedStatement.amount)
	const pendingAmount = toCents(pendingStatement.amount)
	const allocated = allocations.reduce((sum, a) => sum + toCents(a.amount), 0)
	return {
		amount_difference: Math.abs(confirmedAmount - pendingAmount) / 100,
		day_difference: dayDifference(confirmedStatement.datetime, pendingStatement.datetime),
		is_exact_amount: confirmedAmount === pendingAmount,
		allocated_amount: allocated / 100,
		remaining_allocable_amount: (confirmedAmount - allocated) / 100,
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

type ReplacementSnapshot = {
	statementsById: Map<string, StatementRow>
	unallocatedConfirmedByAccount: Map<string, StatementRow[]>
	allocationsByStatement: Map<string, AllocationRow[]>
	similarity: (pendingId: string) => (statementId: string) => number
}

function isSuggestedReplacement(
	candidate: ReplacementStatement,
	pending: ReplacementStatement,
	pendingAllocations: ReplacementAllocation[],
	similarityScore: () => number,
): boolean {
	if (!(pending.amount > 0 ? candidate.amount > 0 : candidate.amount < 0)) return false
	if (replacementReason(candidate, pending, pendingAllocations, []) !== null) return false
	return (
		toCents(candidate.amount) === toCents(pending.amount) || similarityScore() >= SAME_ACTIVITY
	)
}

async function replacementSnapshot(): Promise<ReplacementSnapshot> {
	const [statements, allocations, records] = await Promise.all([
		db.statements.toArray(),
		db.allocations.toArray(),
		db.records.toArray(),
	])
	const statementsById = new Map<string, StatementRow>()
	for (const statement of statements) statementsById.set(statement.id, statement)
	const titles = new Map(records.map(r => [r.id, r.title.toLowerCase()]))
	const allocationsByStatement = new Map<string, AllocationRow[]>()
	const byTitle = new Map<string, string[]>()
	for (const allocation of allocations) {
		const list = allocationsByStatement.get(allocation.statement_id)
		if (list) list.push(allocation)
		else allocationsByStatement.set(allocation.statement_id, [allocation])

		const title = titles.get(allocation.record_id)
		if (title === undefined || statementsById.get(allocation.statement_id)?.is_pending === 1)
			continue
		const history = byTitle.get(title)
		if (history) history.push(allocation.statement_id)
		else byTitle.set(title, [allocation.statement_id])
	}
	const unallocatedConfirmedByAccount = new Map<string, StatementRow[]>()
	for (const statement of statements) {
		if (statement.is_pending !== 0 || allocationsByStatement.has(statement.id)) continue
		const list = unallocatedConfirmedByAccount.get(statement.account_id)
		if (list) list.push(statement)
		else unallocatedConfirmedByAccount.set(statement.account_id, [statement])
	}

	const similarity = descriptionSimilarity(statements)

	return {
		statementsById,
		unallocatedConfirmedByAccount,
		allocationsByStatement,
		similarity: (pendingId: string) => {
			const examples = [
				...new Set([
					pendingId,
					...(allocationsByStatement.get(pendingId) ?? []).flatMap(
						a => byTitle.get(titles.get(a.record_id) ?? "") ?? [],
					),
				]),
			]
			return (statementId: string) =>
				Math.max(...examples.map(id => similarity.compare(id, statementId)))
		},
	}
}

export async function replacementCandidates(pendingId: string, options: ReplacementOptions = {}) {
	return rankReplacements(pendingId, options, await replacementSnapshot())
}

export async function suggestedReplacementCounts(pendingIds: string[]) {
	if (!pendingIds.length) return {}
	const snapshot = await replacementSnapshot()
	const counts: Record<string, number> = {}
	for (const id of pendingIds) {
		const pending = snapshot.statementsById.get(id)
		if (pending?.is_pending !== 1) continue
		const pendingShape = { ...pending, is_pending: true }
		const pendingAllocations = snapshot.allocationsByStatement.get(id) ?? []
		const candidates = snapshot.unallocatedConfirmedByAccount.get(pending.account_id) ?? []
		const similarTo = snapshot.similarity(id)
		let count = 0
		for (const candidate of candidates) {
			if (
				isSuggestedReplacement(
					{ ...candidate, is_pending: false },
					pendingShape,
					pendingAllocations,
					() => similarTo(candidate.id),
				)
			)
				count++
		}
		counts[id] = count
	}
	return counts
}

async function rankReplacements(
	pendingId: string,
	options: ReplacementOptions,
	snapshot: ReplacementSnapshot,
) {
	const pending = snapshot.statementsById.get(pendingId)
	if (!pending) throw new Error("Statement not found.")
	if (pending.is_pending !== 1)
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })

	const scope = options.scope ?? "suggested"
	const pendingShape = { ...pending, is_pending: true }
	const pendingAllocations = snapshot.allocationsByStatement.get(pendingId) ?? []
	const similarTo = snapshot.similarity(pendingId)

	let rows = snapshot.unallocatedConfirmedByAccount.get(pending.account_id) ?? []
	if (options.query?.trim()) {
		const q = options.query.trim().toLowerCase()
		rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	}
	if (scope === "suggested")
		rows = rows.filter(s =>
			isSuggestedReplacement(
				{ ...s, is_pending: false },
				pendingShape,
				pendingAllocations,
				() => similarTo(s.id),
			),
		)

	const candidates = (await enrich(rows)).map(candidate => {
		const candidateShape = { ...candidate, account_id: pending.account_id, is_pending: false }
		const reason = replacementReason(candidateShape, pendingShape, pendingAllocations, [])
		return {
			...candidate,
			...replacementComparison(candidateShape, pendingShape, pendingAllocations),
			similarity: similarTo(candidate.id),
			can_replace: reason === null,
			disabled_reason: reason,
		}
	})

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
	const allocations = await Promise.all(
		pendingAllocations.map(async a => ({
			...(await getRecord(a.record_id)),
			allocation_amount: a.amount,
		})),
	)

	return {
		pending_statement: pendingEnriched,
		statement: statementEnriched,
		allocations,
		...replacementComparison(
			{ ...statement, is_pending: statement.is_pending === 1 },
			{ ...pending, is_pending: true },
			pendingAllocations,
		),
		can_replace: reason === null,
		disabled_reason: reason,
	}
}
