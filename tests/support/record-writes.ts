// The one place tests write Records (ruling D3). Tests describe a Record the way the Record
// editor does; this file turns that into the RecordDraft the logic takes.

import type { AnalyticsTreatment } from "@/lib/analytics"
import {
	createRecord as create,
	createMatchingRecords as createMatching,
	getRecord,
	type RecordDraft,
	updateRecord as update,
} from "@/logic/records"
import type { Record as AppRecord } from "@/types"

export type TestRecord = {
	title: string
	amount: number
	/** "YYYY-MM-DDTHH:mm", the form the editor submits. */
	datetime: string
	categoryId: string
	people?: string[]
	location?: string | null
	/** Set (even to "") to split the Location into From and To. */
	toLocation?: string | null
	description?: string | null
	/** Left out: keep the current choice (on create, the Category's). */
	treatment?: "category" | AnalyticsTreatment
	/** Left out: keep the current choice (on create, the Category's). */
	monthlyBudget?: "category" | "unbudgeted" | { id: string }
	/** The Statements this Record is allocated to, with each Allocation's amount. */
	allocations?: { statementId: string; amount: number }[]
}

/** Creates a Record and returns its id. */
export async function createRecord(record: TestRecord): Promise<string> {
	return (await create(toDraft(record))).id
}

/**
 * Saves an edit to a Record. `revision` is the revision the editor opened, for conflicts; left
 * out, it is the current one. A choice left out keeps the Record's current one.
 */
export async function updateRecord(id: string, record: TestRecord, revision?: number) {
	const current = await getRecord(id)
	await update(id, toDraft(record, current), revision ?? current.revision)
}

/** Creates one Record per Statement, each for that Statement's unallocated amount; returns the count. */
export async function createMatchingRecords(
	record: RecordDetails,
	statementIds: string[],
): Promise<number> {
	return createMatching(details(record), statementIds)
}

type Current = Pick<AppRecord, "treatment_choice" | "monthly_budget_choice">

type RecordDetails = Omit<TestRecord, "amount" | "datetime" | "allocations">

function toDraft(record: TestRecord, current?: Current): RecordDraft {
	return {
		...details(record, current),
		amount: record.amount,
		datetime: record.datetime,
		statements: (record.allocations ?? []).map(a => ({ id: a.statementId, amount: a.amount })),
	}
}

function details(
	record: RecordDetails,
	current?: Current,
): Omit<RecordDraft, "amount" | "datetime" | "statements"> {
	const { treatment, monthlyBudget } = record
	return {
		title: record.title,
		category_id: record.categoryId,
		people: record.people ?? [],
		location: record.location ?? null,
		to_location: record.toLocation ?? null,
		description: record.description ?? null,
		treatment:
			treatment === undefined
				? (current?.treatment_choice ?? { kind: "category" })
				: treatment === "category"
					? { kind: "category" }
					: { kind: "explicit", value: treatment },
		monthly_budget:
			monthlyBudget === undefined
				? (current?.monthly_budget_choice ?? { kind: "category" })
				: monthlyBudget === "category"
					? { kind: "category" }
					: monthlyBudget === "unbudgeted"
						? { kind: "unbudgeted" }
						: { kind: "explicit", id: monthlyBudget.id },
	}
}
