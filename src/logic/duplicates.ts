// Owns: reading what core needs to find Duplicate Statements, marking a Separate pair, and Fix
// Duplicates.
// Invariants: the kept Statement's own Allocations win; Allocations are read only when there are
// Duplicates to count them for.

import * as core from "@/core/duplicates"
import { allocationOutcome, type DuplicateGroup, eligible } from "@/core/duplicates"
import { type AccountRow, db, type StatementRow } from "@/data/db"
import { pairIds, toCents } from "@/logic/shared"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { Validator } from "@/logic/validate"

export { allocationOutcome, type DuplicateGroup } from "@/core/duplicates"

export type DuplicateStatement = StatementRow

/** Reading the dismissals between the two halves of the work keeps it from being one long browser task. */
async function readGroups(accounts: AccountRow[], ignoreDescriptions?: boolean) {
	const prepared = core.prepareDuplicates({ accounts, statements: await db.statements.toArray() })
	const dismissals = await db.duplicate_dismissals.toArray()
	return core.groupDuplicates(prepared, dismissals, ignoreDescriptions)
}

export async function duplicateGroups(ignoreDescriptions = false): Promise<DuplicateGroup[]> {
	const groups = await readGroups(await db.accounts.toArray(), ignoreDescriptions)
	return core.countAllocations(groups, groups.length ? await db.allocations.toArray() : [])
}

export async function dismissedDuplicatePairs() {
	return core.separateDuplicates({
		statements: await db.statements.toArray(),
		duplicate_dismissals: await db.duplicate_dismissals.toArray(),
	})
}

export async function duplicateStatementIds(accounts?: AccountRow[]) {
	return core.idsIn(await readGroups(accounts ?? (await db.accounts.toArray())))
}

export async function dismissDuplicatePair(first: string, second: string) {
	const v = new Validator()
	const a = v.text(first, "statement_id")
	const b = v.text(second, "other_statement_id")
	v.throwIfInvalid()
	await db.transaction("rw", [db.statements, db.accounts, db.duplicate_dismissals], async () => {
		const left = await db.statements.get(a)
		const right = await db.statements.get(b)
		if (
			!left ||
			!right ||
			!eligible(left, right) ||
			(await db.accounts.get(left.account_id))?.origin === "manual"
		)
			v.reject(
				"statements",
				"Choose two imported Statements with the same Account, day, and signed amount.",
			)
		v.throwIfInvalid()
		const [statement_id, other_statement_id] = pairIds(a, b)
		await db.duplicate_dismissals.put({ statement_id, other_statement_id })
	})
}

export async function restoreDuplicatePair(first: string, second: string) {
	const v = new Validator()
	const a = v.text(first, "statement_id")
	const b = v.text(second, "other_statement_id")
	v.throwIfInvalid()
	await db.duplicate_dismissals.delete(pairIds(a, b))
}

export async function removeStatementDismissals(ids: string[]) {
	if (!ids.length) return
	await db.duplicate_dismissals.where("statement_id").anyOf(ids).delete()
	await db.duplicate_dismissals.where("other_statement_id").anyOf(ids).delete()
}

export type FixDuplicatesInput = {
	keep_id: string
	delete_ids: string[]
	allocation_source_id?: string
}

export async function duplicateReview(ids: string[]) {
	const statements = (await db.statements.bulkGet(ids)).filter(s => !!s)
	const allocations = await db.allocations.where("statement_id").anyOf(ids).toArray()
	const records = await db.records.bulkGet([...new Set(allocations.map(a => a.record_id))])
	return core.duplicateReview({ statements, allocations, records: records.filter(r => !!r) }, ids)
}

export async function fixDuplicates(input: FixDuplicatesInput) {
	const v = new Validator()
	const keepId = v.text(input.keep_id, "keep_id")
	const deletedIds = input.delete_ids.map(id => v.text(id, "delete_ids"))
	if (
		!deletedIds.length ||
		new Set(deletedIds).size !== deletedIds.length ||
		deletedIds.includes(keepId)
	)
		v.reject(
			"delete_ids",
			"Select distinct duplicate Statements to delete, excluding the kept Statement.",
		)
	const sourceId =
		input.allocation_source_id === undefined
			? undefined
			: v.text(input.allocation_source_id, "allocation_source_id")
	v.throwIfInvalid()

	await db.transaction(
		"rw",
		[db.statements, db.accounts, db.allocations, db.duplicate_dismissals],
		async () => {
			const kept = await db.statements.get(keepId)
			const deleted = await db.statements.bulkGet(deletedIds)
			if (
				!kept ||
				(await db.accounts.get(kept.account_id))?.origin === "manual" ||
				deleted.some(s => !s || !eligible(kept, s))
			) {
				v.reject(
					"statements",
					"Statements changed. Choose imported Statements with the same Account, day, and signed amount.",
				)
				return v.throwIfInvalid()
			}
			const allocations = await db.allocations
				.where("statement_id")
				.anyOf([keepId, ...deletedIds])
				.toArray()
			const { keptAllocated, sources, mustChoose, source } = allocationOutcome(
				keepId,
				allocations,
				sourceId,
			)
			if (sourceId && (keptAllocated ? sourceId !== keepId : !sources.includes(sourceId)))
				v.reject(
					"allocation_source_id",
					"Choose an allocated Statement from this selection.",
				)
			if (mustChoose && !sourceId)
				v.reject(
					"allocation_source_id",
					"Choose which Statement's Allocations to preserve.",
				)
			const moved =
				source && source !== keepId
					? allocations.filter(a => a.statement_id === source)
					: []
			const cents = moved.map(a => toCents(a.amount))
			if (
				cents.some(a => !Number.isFinite(a) || a === 0) ||
				isOverAllocated(
					kept.amount,
					cents.reduce((left, a) => left - a, toCents(kept.amount)),
				)
			)
				v.reject(
					"allocation_source_id",
					"The selected Allocations exceed the kept Statement's capacity.",
				)
			v.throwIfInvalid()
			await db.allocations.where("statement_id").anyOf(deletedIds).delete()
			if (moved.length)
				await db.allocations.bulkAdd(moved.map(a => ({ ...a, statement_id: keepId })))
			await removeStatementDismissals(deletedIds)
			await db.statements.bulkDelete(deletedIds)
		},
	)
}
