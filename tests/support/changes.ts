// Changes made outside the app, as an MCP leaves them on Drive, for one of each operation on the
// populated scenario.
import {
	type Change,
	changeFileName,
	EMPTY_LOG,
	makeChange,
	replayChanges,
} from "@/core/change-files"
import type { OperationInputs, OperationName, Workspace } from "@/core/operations"
import type { TreatmentChoice } from "@/types"
import { IDS } from "../fixtures"
import type { WaitingFile } from "./fake-drive"
import { toDraft } from "./record-writes"

/** The id of the nth change. */
export const changeId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`

export const purchase = (title: string, amount = 12) =>
	toDraft({ title, amount, datetime: "2026-10-14T09:30", categoryId: IDS.categories.dining })

type Step = {
	[Name in OperationName]: { name: Name; input: (rows: Workspace) => OperationInputs[Name] }
}[OperationName]

const step = <Name extends OperationName>(
	name: Name,
	input: (rows: Workspace) => OperationInputs[Name],
) => ({ name, input }) as Step

const first = <T>(rows: T[], matches: (row: T) => unknown) => {
	const row = rows.find(matches)
	if (!row) throw new Error("The scenario has no such row.")
	return row
}

const editOf = (rows: Workspace, title: string) => {
	const record = rows.records.at(-1)
	if (!record) throw new Error("The scenario has no Record.")
	return {
		id: record.id,
		revision: record.revision,
		draft: { ...purchase(title, record.amount), category_id: record.category_id },
	}
}

const category = { name: "Hobbies", icon: "circle", color: "#123456" }
const treatment: TreatmentChoice = { kind: "category" }

/** Each builds its input from the rows the steps before it leave. */
export const EVERY_OPERATION: Step[] = [
	step("record.create", () => ({ draft: { ...purchase("Kopi"), location: "Kyoto, Japan" } })),
	step("record.update", rows => editOf(rows, "Renamed Record")),
	step("statement.create", () => ({
		statement: {
			account_id: IDS.accounts.dbs,
			datetime: "2026-10-12T08:00",
			description: "Tea",
			amount: -7,
		},
	})),
	step("record.create_matching", rows => ({
		details: {
			title: "Matched",
			people: [],
			location: null,
			to_location: null,
			description: null,
			category_id: IDS.categories.dining,
			treatment,
			monthly_budget: treatment,
		},
		statement_ids: [first(rows.statements, s => s.description === "Tea").id],
	})),
	step("statement.update", rows => ({
		id: first(rows.statements, s => s.description === "Tea").id,
		statement: {
			account_id: IDS.accounts.dbs,
			datetime: "2026-10-12T08:00",
			description: "Green tea",
			amount: -7,
		},
	})),
	step("statement.delete", rows => ({
		id: first(rows.statements, s => s.description === "Green tea").id,
	})),
	step("account.create", () => ({ account: { name: "Wallet", balance: 50 } })),
	step("record.create_manual", rows => {
		const { statements: _statements, ...draft } = purchase("Paid in cash", -5)
		return { account_id: first(rows.accounts, a => a.name === "Wallet").id, draft }
	}),
	step("account.update", rows => ({
		id: first(rows.accounts, a => a.name === "Wallet").id,
		account: { name: "Purse", balance: 40, closed: true },
	})),
	step("budget.create", () => ({
		budget: {
			name: "October",
			amount: 300,
			start_date: "2026-10-01",
			end_date: "2026-10-31",
			automatic: true,
		},
	})),
	step("budget.update", rows => ({
		id: first(rows.budgets, b => b.name === "October").id,
		budget: { name: "Autumn", amount: 400, start_date: "2026-10-01", end_date: "2026-11-30" },
	})),
	step("budget.detach", rows => {
		const { id } = first(rows.budgets, b => b.name === "Autumn")
		return { id, record_ids: [first(rows.budget_records, l => l.budget_id === id).record_id] }
	}),
	step("budget.attach", rows => {
		const { id } = first(rows.budgets, b => b.name === "Autumn")
		const linked = new Set(
			rows.budget_records.filter(l => l.budget_id === id).map(l => l.record_id),
		)
		return { id, record_ids: [first(rows.records, r => !linked.has(r.id)).id] }
	}),
	step("budget.delete", rows => ({ id: first(rows.budgets, b => b.name === "Autumn").id })),
	step("monthly_budget.save", () => ({
		monthly_budget: {
			id: IDS.monthlyBudgets.daily,
			name: "Every day",
			color: "#123456",
			month: "2026-10-01",
			amount: 250,
			scope: "month",
		},
	})),
	step("category.create", () => ({ category })),
	step("category.update", () => ({ id: "hobbies", category: { ...category, name: "Crafts" } })),
	step("category.delete", () => ({ id: "crafts" })),
	step("record.delete", rows => {
		const { id, revision } = first(rows.records, r => r.title === "Renamed Record")
		return { id, revision }
	}),
]

/** Makes changes on a backup's rows as an MCP does: each on the view the ones before it leave. */
export function changeMaker(rows: Workspace, start: string, from = 0) {
	let made = from
	const changes: Change[] = []
	return {
		changes,
		view: () => rows,
		make<Name extends OperationName>(name: Name, input: OperationInputs[Name]) {
			const time = new Date(Date.parse(start) + made * 1000).toISOString()
			const change = plain(makeChange(rows, name, input, { id: changeId(++made), time }))
			const replayed = replayChanges(rows, EMPTY_LOG, [change], time)
			const outcome = replayed.outcomes[0]?.outcome
			if (outcome?.kind !== "applied")
				throw new Error(`${name} is ${outcome?.kind}: ${JSON.stringify(outcome)}`)
			rows = replayed.rows
			changes.push(change)
			return change
		},
	}
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))

let files = 0

/** The file a change waits in, under an id of its own, as Drive gives each. */
export const waiting = (change: Change, text = JSON.stringify(change)): WaitingFile => ({
	id: `change-${change.id}-${++files}`,
	name: changeFileName(change.id),
	createdTime: change.time,
	text,
})
