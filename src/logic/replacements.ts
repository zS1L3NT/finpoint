// Owns: the Replace Pending workflow: the rules for replacing a Pending Statement with a confirmed
// one, the ranked candidates and their review, and the replacement itself.
// Invariants: same Account, a confirmed Statement with no Allocations, the same direction, and room
// for the pending Allocations; the pending Allocations move to the replacement and the Pending
// Statement is deleted in one transaction; only a bank copy may have Allocations: it keeps them, and
// the pending ones go only when the caller says so; the bank copy leads the candidates, and the rest rank by the Statement similarity model
// (D-082), and suggestions follow the description or an equal amount, never a date window.

import { db, type StatementRow } from "@/data/db"
import { duplicateStatementIds, removeStatementDismissals } from "@/logic/duplicates"
import { paginateItems } from "@/logic/pagination"
import { pendingPairs, separatePairs } from "@/logic/pending-copies"
import { getRecord } from "@/logic/records"
import { pairIds, pairKey, toCents } from "@/logic/shared"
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
			const isBankCopy = (await pendingPairs()).get(pendingId)?.copy_id === statementId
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
		if ((await pendingPairs()).get(pendingId)?.copy_id !== copyId)
			throw new ValidationError({
				statement: ["This is no longer the likely match. Check the list again."],
			})
		const [statement_id, other_statement_id] = pairIds(pendingId, copyId)
		await db.duplicate_dismissals.put({ statement_id, other_statement_id })
	})
}

const enrich = (statements: StatementRow[]) => enrichStatements(statements, duplicateStatementIds)

type ReplacementOptions = {
	query?: string
	scope?: "suggested" | "all"
	page?: number
	per_page?: number
}

async function replacementSimilarity() {
	const [statements, allocations, records] = await Promise.all([
		db.statements.toArray(),
		db.allocations.toArray(),
		db.records.toArray(),
	])
	const similarity = descriptionSimilarity(statements)
	const titles = new Map(records.map(r => [r.id, r.title.toLowerCase()]))
	const pendingIds = new Set(statements.filter(s => s.is_pending === 1).map(s => s.id))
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

async function replacementContext() {
	return {
		similarity: await replacementSimilarity(),
		pairs: await pendingPairs(),
		separate: await separatePairs(),
	}
}

export async function replacementCandidates(pendingId: string, options: ReplacementOptions = {}) {
	return rankReplacements(pendingId, options, await replacementContext())
}

export async function suggestedReplacementCounts(pendingIds: string[]) {
	const counts: Record<string, number> = {}
	const context = await replacementContext()
	for (const id of pendingIds) {
		const pending = await db.statements.get(id)
		if (pending?.is_pending !== 1) continue
		counts[id] = (
			await rankReplacements(id, { scope: "suggested", per_page: 1 }, context)
		).total
	}
	return counts
}

async function rankReplacements(
	pendingId: string,
	options: ReplacementOptions,
	{ similarity, pairs, separate }: Awaited<ReturnType<typeof replacementContext>>,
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
	const copyId = pairs.get(pendingId)?.copy_id
	const isSeparate = (id: string) => separate.has(pairKey(pendingId, id))
	const allocated = await db.allocations
		.where("statement_id")
		.anyOf(rows.map(s => s.id))
		.toArray()
	const allocatedIds = new Set(allocated.map(a => a.statement_id))
	rows = rows.filter(s => !allocatedIds.has(s.id) || s.id === copyId || isSeparate(s.id))

	if (scope === "suggested")
		rows = rows.filter(s => (pending.amount > 0 ? s.amount > 0 : s.amount < 0))
	if (options.query?.trim()) {
		const q = options.query.trim().toLowerCase()
		rows = rows.filter(s => maskDescription(s.description).toLowerCase().includes(q))
	}

	const pendingShape = { ...pending, is_pending: true }
	const similarTo = similarity(pendingId)

	let candidates = (await enrich(rows)).map(candidate => {
		const { moving, blocking, removes_allocations } = weighAllocations(
			candidate.id === copyId,
			pendingAllocations,
			allocated.filter(a => a.statement_id === candidate.id),
		)
		const reason = replacementReason(
			{ ...candidate, account_id: pending.account_id, is_pending: false },
			pendingShape,
			moving,
			blocking,
		)
		return {
			...candidate,
			...replacementComparison(
				{ ...candidate, account_id: pending.account_id, is_pending: false },
				pendingShape,
				moving,
			),
			similarity: similarTo(candidate.id),
			is_bank_copy: candidate.id === copyId,
			is_separate: isSeparate(candidate.id),
			removes_allocations,
			can_replace: reason === null,
			disabled_reason: reason,
		}
	})

	if (scope === "suggested")
		candidates = candidates.filter(
			c =>
				c.is_bank_copy ||
				(c.can_replace &&
					!c.is_separate &&
					(c.similarity >= SAME_ACTIVITY || c.is_exact_amount)),
		)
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

	const { moving, blocking, removes_allocations } = weighAllocations(
		(await pendingPairs()).get(pendingId)?.copy_id === statementId,
		pendingAllocations,
		statementAllocations,
	)
	const reason = replacementReason(
		{ ...statement, is_pending: statement.is_pending === 1 },
		{ ...pending, is_pending: true },
		moving,
		blocking,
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
			reason === null && !moving.length ? statementAllocations : moving,
		),
		allocated_amount: moving.reduce((sum, a) => sum + toCents(a.amount), 0) / 100,
		removes_allocations,
		can_replace: reason === null,
		disabled_reason: reason,
	}
}
