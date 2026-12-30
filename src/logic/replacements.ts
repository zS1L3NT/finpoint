// Owns: the Replace Pending workflow: the rules for replacing a Pending Statement with a confirmed
// one, the ranked candidates and their review, and the replacement itself.
// Invariants: same Account, a confirmed Statement with no Allocations, the same direction, and room
// for the pending Allocations; the pending Allocations move to the replacement and the Pending
// Statement is deleted in one transaction; only a bank copy may have Allocations: it keeps them, and
// the pending ones go only when the caller says so; the bank copy leads the candidates, and the rest rank by the Statement similarity model
// (D-082), suggestions follow the description or an equal amount, never a date window, and
// suggestion counts apply that same eligibility rule over one full-corpus snapshot.

import { pairStatements } from "@/core/pending-copies"
import { type AllocationRow, db, type StatementRow } from "@/data/db"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { paginateItems } from "@/logic/pagination"
import { type PendingPair, pendingPairs, separatePairs } from "@/logic/pending-copies"
import { getRecord } from "@/logic/records"
import { pairIds, pairKey, toCents } from "@/logic/shared"
import { descriptionSimilarity, SAME_ACTIVITY } from "@/logic/similarity"
import { enrichStatements, isOverAllocated, maskDescription } from "@/logic/statement-enrichment"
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
	if (Math.sign(amount) !== Math.sign(pendingStatement.amount)) {
		return "Not the same direction as the Pending Statement."
	}

	const left = pendingAllocations.reduce((left, a) => left - toCents(a.amount), amount)
	if (isOverAllocated(amount, left)) {
		return "Not enough capacity for the pending Allocations."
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

/** The Allocations the replacement rules weigh: none when a bank copy keeps its own. */
function weighAllocations<T>(isBankCopy: boolean, pendingAllocations: T[], copyAllocations: T[]) {
	const keepsOwn = isBankCopy && copyAllocations.length > 0
	return {
		moving: keepsOwn ? [] : pendingAllocations,
		blocking: keepsOwn ? [] : copyAllocations,
		removes_allocations: keepsOwn && pendingAllocations.length > 0,
	}
}

export async function replacePendingStatement(
	statementId: string,
	pendingId: string,
	removeAllocations = false,
) {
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
			const isBankCopy =
				(await pendingPairs([pending])).get(pendingId)?.copy_id === statementId
			const { moving, blocking, removes_allocations } = weighAllocations(
				isBankCopy && (removeAllocations || !pendingAllocations.length),
				pendingAllocations,
				statementAllocations,
			)
			ensureCanReplace(
				{ ...statement, is_pending: statement.is_pending === 1 },
				{ ...pending, is_pending: pending.is_pending === 1 },
				moving,
				blocking,
			)

			if (removes_allocations)
				await db.allocations.where("statement_id").equals(pendingId).delete()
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

export async function separateBankCopy(pendingId: string, copyId: string) {
	await db.transaction("rw", [db.statements, db.duplicate_dismissals], async () => {
		const pending = await db.statements.get(pendingId)
		const pairs = await pendingPairs(pending ? [pending] : [])
		if (pairs.get(pendingId)?.copy_id !== copyId)
			throw new ValidationError({
				statement: ["This is no longer the likely match. Check the list again."],
			})
		const [statement_id, other_statement_id] = pairIds(pendingId, copyId)
		await db.duplicate_dismissals.put({ statement_id, other_statement_id })
	})
}

const enrich = (statements: StatementRow[], pairs: Map<string, PendingPair>) =>
	enrichStatements(statements, duplicateStatementIds, async () => pairs)

type ReplacementOptions = {
	query?: string
	scope?: "suggested" | "all"
	page?: number
	per_page?: number
}

type ReplacementSnapshot = {
	statementsById: Map<string, StatementRow>
	confirmedByAccount: Map<string, StatementRow[]>
	allocationsByStatement: Map<string, AllocationRow[]>
	pairs: Map<string, PendingPair>
	separate: Set<string>
	similarity: (pendingId: string) => (statementId: string) => number
}

async function replacementSnapshot(): Promise<ReplacementSnapshot> {
	const [statements, allocations, records, separate] = await Promise.all([
		db.statements.toArray(),
		db.allocations.toArray(),
		db.records.toArray(),
		separatePairs(),
	])
	const statementsById = new Map<string, StatementRow>()
	const confirmedByAccount = new Map<string, StatementRow[]>()
	for (const statement of statements) {
		statementsById.set(statement.id, statement)
		if (statement.is_pending !== 0) continue
		const list = confirmedByAccount.get(statement.account_id)
		if (list) list.push(statement)
		else confirmedByAccount.set(statement.account_id, [statement])
	}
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

	const similarity = descriptionSimilarity(statements)

	return {
		statementsById,
		confirmedByAccount,
		allocationsByStatement,
		pairs: pairStatements(statements, separate, statements),
		separate,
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

function pendingContext(pending: StatementRow, snapshot: ReplacementSnapshot) {
	const shape = { ...pending, is_pending: true }
	const allocations = snapshot.allocationsByStatement.get(pending.id) ?? []
	const similarTo = snapshot.similarity(pending.id)
	const isBankCopy = (id: string) => snapshot.pairs.get(pending.id)?.copy_id === id
	const isSeparate = (id: string) => snapshot.separate.has(pairKey(pending.id, id))
	const isAllocated = (id: string) => snapshot.allocationsByStatement.has(id)
	const confirmed = snapshot.confirmedByAccount.get(pending.account_id) ?? []

	return {
		shape,
		allocations,
		similarTo,
		isBankCopy,
		isSeparate,
		listed: () =>
			confirmed.filter(s => !isAllocated(s.id) || isBankCopy(s.id) || isSeparate(s.id)),
		suggested: () =>
			confirmed.filter(s => {
				if (!(pending.amount > 0 ? s.amount > 0 : s.amount < 0)) return false
				if (isBankCopy(s.id)) return true
				if (isAllocated(s.id)) return false
				if (replacementReason({ ...s, is_pending: false }, shape, allocations)) return false
				return (
					(toCents(s.amount) === toCents(pending.amount) ||
						similarTo(s.id) >= SAME_ACTIVITY) &&
					!isSeparate(s.id)
				)
			}),
	}
}

export async function replacementCandidates(pendingId: string, options: ReplacementOptions = {}) {
	const snapshot = await replacementSnapshot()
	const pending = snapshot.statementsById.get(pendingId)
	if (!pending) throw new Error("Statement not found.")
	if (pending.is_pending !== 1)
		throw new ValidationError({ pending_statement: ["Choose a Pending Statement to replace."] })

	const context = pendingContext(pending, snapshot)
	let rows = options.scope === "all" ? context.listed() : context.suggested()
	if (options.query?.trim()) {
		const q = options.query.trim().toLowerCase()
		rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	}

	const candidates = (await enrich(rows, snapshot.pairs)).map(candidate => {
		const shape = { ...candidate, account_id: pending.account_id, is_pending: false }
		const is_bank_copy = context.isBankCopy(candidate.id)
		const { moving, blocking, removes_allocations } = weighAllocations(
			is_bank_copy,
			context.allocations,
			snapshot.allocationsByStatement.get(candidate.id) ?? [],
		)
		const reason = replacementReason(shape, context.shape, moving, blocking)
		return {
			...candidate,
			...replacementComparison(shape, context.shape, moving),
			similarity: context.similarTo(candidate.id),
			is_bank_copy,
			is_separate: context.isSeparate(candidate.id),
			removes_allocations,
			can_replace: reason === null,
			disabled_reason: reason,
		}
	})

	candidates.sort(
		(a, b) =>
			Number(b.is_bank_copy) - Number(a.is_bank_copy) ||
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

export async function suggestedReplacementCounts(pendingIds: string[]) {
	if (!pendingIds.length) return {}
	const snapshot = await replacementSnapshot()
	const counts: Record<string, number> = {}
	for (const id of pendingIds) {
		const pending = snapshot.statementsById.get(id)
		if (pending?.is_pending !== 1) continue
		counts[id] = pendingContext(pending, snapshot).suggested().length
	}
	return counts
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

	const pairs = await pendingPairs([pending, statement])
	const { moving, blocking, removes_allocations } = weighAllocations(
		pairs.get(pendingId)?.copy_id === statementId,
		pendingAllocations,
		statementAllocations,
	)
	const reason = replacementReason(
		{ ...statement, is_pending: statement.is_pending === 1 },
		{ ...pending, is_pending: true },
		moving,
		blocking,
	)
	const [pendingEnriched, statementEnriched] = await enrich([pending, statement], pairs)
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
			reason === null && !moving.length ? statementAllocations : moving,
		),
		allocated_amount: moving.reduce((sum, a) => sum + toCents(a.amount), 0) / 100,
		removes_allocations,
		can_replace: reason === null,
		disabled_reason: reason,
	}
}
