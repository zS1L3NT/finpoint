// Owns: the tools that change Records.
// Invariants: a tool only builds core's input; core checks it and the change waits in Drive for Finpoint;
// an edit and a delete take the revision the assistant read; an edit keeps every field it does not name.

import { z } from "zod"
import type { Write } from "@/core/changes"
import { recordDetail } from "@/core/details"
import { enrichRecords } from "@/core/record-reads"
import { ConflictError, checkRevision, type RecordDraft } from "@/core/records"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { openAccount } from "@/mcp/account-tools"
import {
	ADDS,
	accountInput,
	change,
	checkNamesAField,
	createdId,
	datetimeInput,
	editedMoney,
	moneyFields,
	moneyOf,
	OVERWRITES,
	restored,
	text,
	typedTime,
	WAITS,
} from "@/mcp/changes"
import { ToolError } from "@/mcp/failures"
import { recordAnswer } from "@/mcp/read-tools"
import { showRecord } from "@/mcp/shown"
import {
	type Call,
	categoryId,
	defineTool,
	idInput,
	MOST_ROWS,
	missing,
	moneyInput,
} from "@/mcp/tool"
import type { View } from "@/mcp/workspace"
import type { MonthlyBudgetChoice, TreatmentChoice } from "@/types"

const details = {
	title: text(300).describe("What it was, in a few words."),
	category_id: idInput.describe("From list_categories."),
	people: z.array(text(100)).max(50).describe("Who it was with."),
	location: text(300)
		.nullable()
		.describe(
			'Where, inner to outer: "McDonald\'s, East Coast Park". Leave out the home city and country.',
		),
	to_location: text(300)
		.nullable()
		.describe("Only for a trip: where it went from `location`. Otherwise leave it out."),
	description: text(5000).nullable().describe("Notes, when the title does not say enough."),
	analytics_treatment: z
		.enum(["category", ...TREATMENT_VALUES])
		.describe('"category" uses the Category\'s Treatment. neutral counts in no total.'),
	monthly_budget_id: idInput.describe(
		'From list_monthly_budgets, "category" for the Category\'s default or "unbudgeted" for none.',
	),
}

const statements = z
	.array(
		z.strictObject({
			id: idInput,
			amount: moneyInput.describe("How much of the Statement, in the base currency."),
			native_amount: moneyInput
				.optional()
				.describe("The same in the Record's currency, when it has one."),
		}),
	)
	.max(MOST_ROWS)
	.describe("Every Statement allocated to the Record. It is complete when they add up to it.")

const treatmentChoice = (value: string): TreatmentChoice =>
	value === "category"
		? { kind: "category" }
		: { kind: "explicit", value: value as (typeof TREATMENT_VALUES)[number] }

const monthlyBudgetChoice = (value: string): MonthlyBudgetChoice =>
	value === "category" || value === "unbudgeted"
		? { kind: value }
		: { kind: "explicit", id: value }

const sharedDetails = z.strictObject({
	...details,
	people: details.people.default([]),
	location: details.location.default(null),
	to_location: details.to_location.default(null),
	description: details.description.default(null),
	analytics_treatment: details.analytics_treatment.default("category"),
	monthly_budget_id: details.monthly_budget_id.default("category"),
})

const detailsOf = (
	call: Call,
	{
		analytics_treatment,
		monthly_budget_id,
		category_id,
		...rest
	}: z.output<typeof sharedDetails>,
) => ({
	...rest,
	category_id: categoryId(call, category_id),
	treatment: treatmentChoice(analytics_treatment),
	monthly_budget: monthlyBudgetChoice(monthly_budget_id),
})

const createRecord = defineTool({
	name: "create_record",
	title: "Create Record",
	description: `Creates one Record, allocated to the Statements given. When it was paid from a Manual Account, such as cash, give account instead: that also creates its Statement there. ${WAITS}`,
	input: sharedDetails.extend({
		datetime: datetimeInput,
		amount: moneyFields.amount,
		currency: moneyFields.currency.optional(),
		native_amount: moneyFields.native_amount.optional(),
		statements: statements.default([]),
		account: accountInput
			.optional()
			.describe("A Manual Account's reference, from list_accounts. Never with statements."),
	}),
	annotations: ADDS,
	run({ datetime, amount, currency, native_amount, statements, account, ...rest }, call) {
		const draft = {
			...detailsOf(call, rest),
			datetime,
			...moneyOf({ amount, currency, native_amount }, call.view.base),
		}
		const created = ({ write, rows }: { write: Write; rows: View["rows"] }) => ({
			record: recordAnswer(call, createdId(write, "records"), rows),
		})
		if (account === undefined)
			return change(call, "record.create", { draft: { ...draft, statements } }, created)
		if (statements.length)
			throw new ToolError(
				"account: Give either account, which creates a Statement, or statements that exist already.",
			)
		const account_id = openAccount(call, account, "Manual").id
		return change(call, "record.create_manual", { account_id, draft }, created)
	},
})

const createMatchingRecords = defineTool({
	name: "create_matching_records",
	title: "Create matching Records",
	description: `Creates one Record for each Statement given, all with the same details. Each takes its Statement's date and what is left of its amount. Statements with nothing left are skipped. ${WAITS}`,
	input: sharedDetails.extend({
		statement_ids: z.array(idInput).min(1).max(MOST_ROWS).describe("From search_statements."),
	}),
	annotations: { ...ADDS, idempotentHint: true },
	run({ statement_ids, ...rest }, call) {
		const { view, privacy } = call
		const ids = [...new Set(statement_ids)]
		const known = new Set(view.rows.statements.map(statement => statement.id))
		const unknown = ids.filter(id => !known.has(id))
		if (unknown.length)
			throw new ToolError(`statement_ids: No Statement has the id ${unknown.join(", ")}.`)
		return change(
			call,
			"record.create_matching",
			{ details: detailsOf(call, rest), statement_ids: ids },
			({ write, rows }) => {
				if (!write.put.records?.length)
					throw new ToolError(
						"statement_ids: None of these has anything left to allocate.",
					)
				const used = new Set(write.put.allocations?.map(row => row.statement_id))
				const created = enrichRecords(write.put.records, rows, rows.records, view.base)
				return {
					created: created.length,
					skipped_statement_ids: ids.filter(id => !used.has(id)),
					records: created.map(record => showRecord(record, privacy)),
				}
			},
		)
	},
})

/** The Record as an edit starts from it, or a refusal when it is gone or has changed since it was read. */
function readForEdit({ view }: Call, id: string, revision: number) {
	const stored = view.rows.records.find(record => record.id === id)
	if (!stored) throw missing("Record")
	try {
		checkRevision(stored, revision)
	} catch (cause) {
		if (!(cause instanceof ConflictError)) throw cause
		throw new ToolError(
			`This Record changed since you read it: its revision is ${stored.revision} now, not ${revision}. Read it again with get_record, then decide whether your change still fits.`,
		)
	}
	return recordDetail(view.rows, id, view.base)
}

const updateRecord = defineTool({
	name: "update_record",
	title: "Edit Record",
	description: `Changes the fields given of one Record and keeps the rest. Changing the amount does not change its Allocations, so give statements too when they should follow. ${WAITS}`,
	input: z.strictObject({
		id: idInput.describe("The Record's id."),
		revision: z.int().describe("The revision you read. The edit is refused if it is older."),
		...z
			.strictObject({ ...details, ...moneyFields, datetime: datetimeInput, statements })
			.partial().shape,
	}),
	annotations: OVERWRITES,
	run({ id, revision, ...edit }, call) {
		checkNamesAField(edit)
		const { view, privacy } = call
		const record = readForEdit(call, id, revision)
		const draft: RecordDraft = {
			title: restored(privacy, edit.title, record.title),
			people:
				edit.people?.map(person => privacy.restore(person, record.people.join(" "))) ??
				record.people,
			location: restored(privacy, edit.location, record.location),
			to_location: restored(privacy, edit.to_location, record.to_location),
			description: restored(privacy, edit.description, record.description),
			datetime: edit.datetime ?? typedTime(record.datetime),
			...editedMoney(edit, record, view.base),
			category_id: edit.category_id ? categoryId(call, edit.category_id) : record.category.id,
			treatment: edit.analytics_treatment
				? treatmentChoice(edit.analytics_treatment)
				: record.treatment_choice,
			monthly_budget: edit.monthly_budget_id
				? monthlyBudgetChoice(edit.monthly_budget_id)
				: record.monthly_budget_choice,
			statements:
				edit.statements ??
				record.statements.map(({ id, pivot }) => ({
					id,
					amount: pivot.amount,
					native_amount: pivot.native_amount,
				})),
		}
		return change(call, "record.update", { id, draft, revision }, ({ rows }) => ({
			record: recordAnswer(call, id, rows),
		}))
	},
})

const deleteRecord = defineTool({
	name: "delete_record",
	title: "Delete Record",
	description: `Deletes one Record and its Allocations for good. Its Statements stay, with their amounts free to allocate. Confirm with the user first. ${WAITS}`,
	input: z.strictObject({
		id: idInput.describe("The Record's id."),
		revision: z.int().describe("The revision you read. The delete is refused if it is older."),
	}),
	annotations: OVERWRITES,
	run({ id, revision }, call) {
		readForEdit(call, id, revision)
		return change(call, "record.delete", { id, revision }, () => ({ deleted_record_id: id }))
	},
})

export const WRITE_TOOLS = [createRecord, createMatchingRecords, updateRecord, deleteRecord]
