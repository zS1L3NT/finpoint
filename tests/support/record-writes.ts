// The one place tests write Records (ruling D3). Tests describe a Record the way the Record
// editor does; this file turns that into whatever the logic takes today. When F02 changes
// createRecord/updateRecord to take a RecordDraft, only this file changes.
import {
	createRecord as create,
	createMatchingRecords as createMatching,
	type RecordInput,
	updateRecord as update,
} from "@/logic/records"
import type { AnalyticsTreatment } from "@/types"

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
	return (await create(toInput(record))).id
}

/** Saves an edit to a Record. `revision` is the revision the editor opened, for conflicts. */
export async function updateRecord(id: string, record: TestRecord, revision?: number) {
	await update(id, { ...toInput(record), ...(revision === undefined ? {} : { revision }) })
}

/** Creates one Record per Statement, each for that Statement's unallocated amount; returns the count. */
export async function createMatchingRecords(
	record: RecordDetails,
	statementIds: string[],
): Promise<number> {
	return createMatching(details(record), statementIds)
}

type RecordDetails = Omit<TestRecord, "amount" | "datetime" | "allocations">

function toInput(record: TestRecord): RecordInput {
	return {
		...details(record),
		amount: record.amount,
		datetime: record.datetime,
		...(record.allocations === undefined
			? {}
			: {
					statements: record.allocations.map(a => ({
						id: a.statementId,
						amount: a.amount,
					})),
				}),
	}
}

function details(record: RecordDetails): Omit<RecordInput, "amount" | "datetime" | "statements"> {
	const { treatment, monthlyBudget } = record
	return {
		title: record.title,
		category_id: record.categoryId,
		...(record.people === undefined ? {} : { people: record.people }),
		...(record.location === undefined ? {} : { location: record.location }),
		...(record.toLocation === undefined ? {} : { to_location: record.toLocation }),
		...(record.description === undefined ? {} : { description: record.description }),
		...(treatment === undefined
			? {}
			: { analytics_treatment: treatment === "category" ? null : treatment }),
		...(monthlyBudget === undefined
			? {}
			: monthlyBudget === "category"
				? { monthly_budget_source: "category" }
				: { monthly_budget_id: monthlyBudget === "unbudgeted" ? null : monthlyBudget.id }),
	}
}
