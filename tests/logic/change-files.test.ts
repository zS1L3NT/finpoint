// Core's side of changes made outside the app: reading a file nothing vouches for, what becomes of each
// change, and the log a backup carries.
import { beforeEach, expect, test } from "bun:test"
import {
	type Change,
	type ChangeLog,
	changeIdOf,
	EMPTY_LOG,
	readChange,
	readChangeLog,
	replayChanges,
	trimLog,
	WAITING_LIMITS,
} from "@/core/change-files"
import {
	OPERATION_NAMES,
	type OperationInputs,
	type OperationName,
	type Workspace,
} from "@/core/operations"
import { IDS } from "../fixtures"
import { changeId, changeMaker, EVERY_OPERATION, purchase } from "../support/changes"
import { backupRows } from "../support/core-parity"
import { NOW, workspace } from "../support/database"

workspace("populated")

const now = NOW.toISOString()
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()
let rows: Workspace
beforeEach(async () => {
	rows = await backupRows()
})

const make = () => changeMaker(rows, now)
const replay = (changes: Change[], on = rows, log: ChangeLog = EMPTY_LOG, at = now) =>
	replayChanges(on, log, changes, at)
const kinds = (changes: Change[], on = rows, log = EMPTY_LOG, at = now) =>
	replay(changes, on, log, at).outcomes.map(({ outcome }) => outcome.kind)
const refusal = (changes: Change[], on = rows, log = EMPTY_LOG) => {
	const { outcome } = replay(changes, on, log).outcomes.at(-1) ?? {}
	return outcome?.kind === "refused" ? outcome.message : outcome?.kind
}
const STALE =
	"What this change was based on was changed in Finpoint first, so Finpoint's version was kept."
const UNUSABLE = "This change holds something Finpoint cannot use."
const title = (row: { title: string }) => row.title

test("Changes: every operation has a case, and each is made once however often its file is seen", () => {
	const maker = make()
	for (const { name, input } of EVERY_OPERATION) maker.make(name, input(maker.view()) as never)
	expect(maker.changes.map(c => c.operation).sort()).toEqual([...OPERATION_NAMES].sort())

	const once = replay(maker.changes)
	expect(once.outcomes.every(({ outcome }) => outcome.kind === "applied")).toBe(true)
	expect(once.rows).toEqual(maker.view())
	expect(once.rows.records.map(title)).toContain("Kopi")
	expect(once.rows.accounts.find(a => a.name === "Purse")).toMatchObject({
		opening_balance: 45,
		closed_at: maker.changes.find(c => c.operation === "account.update")?.time,
	})
	const again = replay(maker.changes, once.rows, once.log)
	expect(again.outcomes.every(({ outcome }) => outcome.kind === "handled")).toBe(true)
	expect(again.rows).toEqual(once.rows)
})

test("Changes: they apply in the order of their time, then their id, however they are listed", () => {
	const maker = make()
	const id = rows.records[0]?.id ?? ""
	const edit = (name: string, revision: number) =>
		maker.make("record.update", { id, revision, draft: purchase(name) })
	const { revision } = rows.records[0] ?? { revision: 0 }
	const changes = [edit("One", revision), edit("Two", revision + 1), edit("Three", revision + 2)]
	const tied = changes.map(change => ({ ...change, time: now }))
	for (const list of [changes, tied]) {
		const { rows: after } = replay([...list].reverse())
		expect(after.records.find(r => r.id === id)).toMatchObject({
			title: "Three",
			revision: revision + 3,
		})
	}
})

test("Changes: one based on rows that differ now is refused, for each table without a revision", () => {
	const statement = {
		id: "waiting",
		account_id: IDS.accounts.dbs,
		datetime: "2026-10-01 08:00",
		description: "Waiting",
		amount: -20,
		index: 0,
		is_pending: 1,
	}
	rows = { ...rows, statements: [...rows.statements, statement] }
	const allocation = rows.allocations[0]
	if (!allocation) throw new Error("The scenario has no Allocation.")
	const { daily } = IDS.monthlyBudgets
	const { manual } = IDS.budgets
	const { dining } = IDS.categories
	const taken = rows.statements.find(s => s.id === allocation.statement_id)
	const more = {
		statement_id: statement.id,
		record_id: rows.records.at(-1)?.id ?? "",
		amount: 0.01,
	}
	const linked = rows.budget_records.find(link => link.budget_id === manual)
	const unlinked = rows.records.find(r => !rows.budget_records.some(l => l.record_id === r.id))
	const budget = { name: "B", amount: 1, start_date: "2026-10-01", end_date: "2026-10-02" }
	const edited = {
		budget: { budgets: rows.budgets.map(b => ({ ...b, amount: b.amount + 1 })) },
		category: { categories: rows.categories.map(c => ({ ...c, icon: "square" })) },
		monthly: {
			monthly_budget_amounts: rows.monthly_budget_amounts.map(a => ({ ...a, amount: 77 })),
		},
		allocated: { allocations: [...rows.allocations, more] },
		statement: {
			statements: rows.statements.map(s =>
				s.id === statement.id ? { ...s, description: "Edited" } : s,
			),
		},
		links: {
			budget_records: [
				...rows.budget_records,
				{ budget_id: manual, record_id: unlinked?.id ?? "" },
			],
		},
		own: {
			allocations: rows.allocations.map(a =>
				a === allocation ? { ...a, statement_id: statement.id } : a,
			),
		},
	}
	const make = <Name extends OperationName>(name: Name, input: OperationInputs[Name]) =>
		changeMaker(rows, now).make(name, input)
	const record = rows.records.find(r => r.id === allocation.record_id)
	const cases: [Change, Partial<Workspace>][] = [
		[make("budget.update", { id: manual, budget }), edited.budget],
		[make("budget.delete", { id: manual }), edited.budget],
		[make("budget.attach", { id: manual, record_ids: [unlinked?.id ?? ""] }), edited.links],
		[
			make("budget.detach", {
				id: manual,
				record_ids: [linked?.record_id ?? "", unlinked?.id ?? ""],
			}),
			edited.links,
		],
		[
			make("category.update", {
				id: dining,
				category: { name: "Dining", icon: "circle", color: "#000000" },
			}),
			edited.category,
		],
		[
			make("monthly_budget.save", {
				monthly_budget: {
					id: daily,
					name: "Daily",
					color: "#000000",
					month: "2026-10-01",
					amount: 5,
					scope: "month",
				},
			}),
			edited.monthly,
		],
		[make("statement.delete", { id: statement.id }), edited.allocated],
		[
			make("statement.update", {
				id: statement.id,
				statement: {
					account_id: statement.account_id,
					datetime: "2026-10-01T08:00",
					description: "Mine",
					amount: statement.amount,
				},
			}),
			edited.statement,
		],
		[
			make("record.create", {
				draft: {
					...purchase("Paid", statement.amount),
					statements: [{ id: statement.id, amount: statement.amount }],
				},
			}),
			edited.allocated,
		],
		[
			make("record.update", {
				id: allocation.record_id,
				revision: record?.revision ?? 0,
				draft: purchase("Mine", taken?.amount),
			}),
			edited.own,
		],
	]
	for (const [change, now] of cases) {
		expect([change.operation, refusal([change], { ...rows, ...now })]).toEqual([
			change.operation,
			STALE,
		])
		expect([change.operation, kinds([change])]).toEqual([change.operation, ["applied"]])
	}
})

test("Changes: deleting or detaching what is already gone is no refusal", () => {
	const { manual } = IDS.budgets
	const maker = make()
	maker.make("category.create", { category: { name: "Spare", icon: "circle", color: "#000000" } })
	const made = maker.make("statement.create", {
		statement: {
			account_id: IDS.accounts.dbs,
			datetime: "2026-10-12T08:00",
			description: "Tea",
			amount: -7,
		},
	})
	const before = maker.view()
	const linked = before.budget_records.find(link => link.budget_id === manual)
	const on = <Name extends OperationName>(name: Name, input: OperationInputs[Name]) =>
		changeMaker(before, now, 50).make(name, input)
	const changes = [
		on("budget.detach", { id: manual, record_ids: [linked?.record_id ?? ""] }),
		on("budget.delete", { id: manual }),
		on("category.delete", { id: "spare" }),
		on("statement.delete", { id: `${made.id}-1` }),
	]
	for (const change of changes) {
		const once = replay([change], before)
		expect([change.operation, kinds([change], once.rows)]).toEqual([
			change.operation,
			["applied"],
		])
		expect(replay([change], once.rows).rows).toEqual(once.rows)
	}
	const recoloured = {
		...before,
		categories: before.categories.map(c => ({ ...c, color: "#ffffff" })),
	}
	expect(changes[2] && refusal([changes[2]], recoloured)).toBe(STALE)
})

test("Changes: edits to rows a change was not based on do not refuse it", () => {
	const { manual, automatic } = IDS.budgets
	const record = rows.records.find(r => !rows.budget_records.some(l => l.record_id === r.id))
	const other = rows.records.find(r => r !== record)
	const attach = make().make("budget.attach", { id: manual, record_ids: [record?.id ?? ""] })
	const links = [
		{ budget_id: automatic, record_id: record?.id ?? "" },
		{ budget_id: manual, record_id: other?.id ?? "" },
	]
	expect(
		kinds([attach], {
			...rows,
			budget_records: [
				...rows.budget_records.filter(l => l.record_id !== other?.id),
				...links,
			],
		}),
	).toEqual(["applied"])

	const balance = make().make("account.update", {
		id: IDS.accounts.dbs,
		account: { name: "DBS", balance: 500, closed: false },
	})
	const elsewhere = {
		id: "elsewhere",
		account_id: IDS.accounts.uob,
		datetime: "2026-10-15 10:00",
		description: "Elsewhere",
		amount: -20,
		index: 0,
		is_pending: 1,
	}
	const apart = { ...rows, statements: [...rows.statements, elsewhere] }
	expect(kinds([balance], apart)).toEqual(["applied"])

	const edit = make().make("record.update", {
		id: other?.id ?? "",
		revision: other?.revision ?? 0,
		draft: purchase("Mine", other?.amount),
	})
	const allocation = { statement_id: "elsewhere", record_id: record?.id ?? "", amount: -1 }
	expect(kinds([edit], { ...apart, allocations: [...rows.allocations, allocation] })).toEqual([
		"applied",
	])
})

test("Changes: a matching create is refused once one of its Statements was allocated", () => {
	const statement_ids = [IDS.statements.unallocated[2] ?? ""]
	const { title: _title, ...details } = purchase("Matched")
	const change = make().make("record.create_matching", {
		details: { ...details, title: "Matched" },
		statement_ids,
	})
	const taken = {
		statement_id: statement_ids[0] ?? "",
		record_id: rows.records[0]?.id ?? "",
		amount: 0.01,
	}
	expect(refusal([change], { ...rows, allocations: [...rows.allocations, taken] })).toBe(STALE)
})

test("Changes: an entered balance is refused once a Statement moved it, and a rename is not", () => {
	const id = IDS.accounts.dbs
	const maker = make()
	const balance = maker.make("account.update", {
		id,
		account: { name: "DBS", balance: 500, closed: false },
	})
	const renamed = changeMaker(rows, now, 5).make("account.update", {
		id,
		account: { name: "Everyday", closed: false },
	})
	const later = {
		...rows,
		statements: [
			...rows.statements,
			{
				id: "later",
				account_id: id,
				datetime: "2026-10-15 10:00",
				description: "Later",
				amount: -20,
				index: 0,
				is_pending: 1,
			},
		],
	}
	expect(refusal([balance], later)).toBe(STALE)
	expect(kinds([renamed], later)).toEqual(["applied"])
	expect(kinds([balance])).toEqual(["applied"])
})

test("Changes: a Record edited since, a renamed Category and another base currency are refused", () => {
	const record = rows.records[0]
	if (!record) throw new Error("The scenario has no Record.")
	const { id, revision } = record
	const edited = {
		...rows,
		records: rows.records.map(r => (r.id === id ? { ...r, revision: revision + 1 } : r)),
	}
	for (const change of [
		make().make("record.update", { id, revision, draft: purchase("Mine") }),
		make().make("record.delete", { id, revision }),
	])
		expect(refusal([change], edited)).toBe(
			"This Record was changed in Finpoint first, so Finpoint's version was kept.",
		)

	const rename = make().make("category.update", {
		id: IDS.categories.dining,
		category: { name: "Eating out", icon: "circle", color: "#000000" },
	})
	const create = changeMaker(rows, now, 5).make("record.create", { draft: purchase("Lunch") })
	expect(refusal([rename, create])).toBe("Its Category is no longer in Finpoint.")
	const usd = { ...rows, settings: { ...rows.settings, base_currency: "USD" as const } }
	expect(refusal([create], usd)).toBe("The base currency changed after the change was made.")
})

test("Changes: without a log, what the rows show was made is not made again, and a claimed one is refused", () => {
	const maker = make()
	const create = maker.make("record.create", { draft: purchase("Once") })
	const made = maker.view()
	const record = made.records.find(r => r.title === "Once")
	const edited = {
		...made,
		records: made.records.map(r => (r === record ? { ...r, title: "Edited since" } : r)),
	}
	expect(replay([create], edited).rows).toEqual(edited)

	const remove = maker.make("record.delete", { id: record?.id ?? "", revision: 1 })
	expect(kinds([remove])).toEqual(["applied"])
	expect(replay([remove]).rows).toEqual(rows)

	const claimed = replayChanges(rows, EMPTY_LOG, [create], now, new Set([create.id]))
	expect(claimed.outcomes[0]?.outcome).toMatchObject({
		kind: "refused",
		message: expect.stringContaining("may already have been made"),
	})
	expect(claimed.rows).toBe(rows)
})

test("Changes: one from a newer version waits 30 days, and a change it may hold up waits with it", () => {
	const maker = make()
	const parent = maker.make("record.create", { draft: purchase("Parent") })
	const child = maker.make("record.delete", { id: `${parent.id}-1`, revision: 1 })
	const other = maker.make("record.create", { draft: purchase("Unrelated") })
	const unknown = { ...parent, operation: "record.teleport" }
	const stale = {
		...child,
		operation: "record.update",
		input: { ...(child.input as object), draft: purchase("X") },
	}
	expect(kinds([unknown, stale, other])).toEqual(["waiting", "waiting", "applied"])
	expect(replay([unknown, stale, other]).log.handled.map(h => h.id)).toEqual([other.id])
	expect(kinds([{ ...unknown, operation: "constructor" }])).toEqual(["waiting"])

	const at = (days: number) =>
		new Date(Date.parse(unknown.time) + days * 86_400_000).toISOString()
	expect(kinds([unknown], rows, EMPTY_LOG, at(30))).toEqual(["waiting"])
	const expired = replay([unknown], rows, EMPTY_LOG, at(30.01))
	expect(expired.log.refused).toEqual([
		{
			id: unknown.id,
			time: unknown.time,
			operation: "",
			message: "This change needs a newer version of Finpoint.",
			refused_at: at(30.01),
		},
	])
})

test("Changes: one made before the workspace was cleared or restored is refused, and a later one applies", () => {
	const create = make().make("record.create", { draft: purchase("Before") })
	const cleared = (replaced_at: string) => ({ ...EMPTY_LOG, replaced_at })
	const after = new Date(Date.parse(create.time) + 1).toISOString()
	expect(refusal([create], rows, cleared(after))).toBe(
		"The workspace was cleared or restored after this change was made.",
	)
	expect(kinds([create], rows, cleared(create.time))).toEqual(["applied"])
})

test("Changes: a hostile input changes nothing and stops nothing else", () => {
	const good = make().make("record.create", { draft: purchase("Good") })
	const expected = replay([good]).rows
	const draft = purchase("Bad")
	const { manual } = IDS.budgets
	const hostile: [string, unknown, unknown?][] = [
		["record.create", {}],
		["record.create", { draft: { ...draft, people: "all" } }],
		["record.create", { draft: { ...draft, statements: null } }],
		["record.create", { draft: { ...draft, treatment: { kind: "other" } } }],
		["record.create", { draft: { ...draft, monthly_budget: { kind: "category", id: "x" } } }],
		["record.create", { draft: { ...draft, amount: "NaN" } }],
		["record.delete", { id: rows.records[0]?.id, revision: null }],
		["budget.detach", { id: manual, record_ids: [{}] }, []],
		["budget.attach", { id: manual, record_ids: "abc" }, []],
		[
			"category.create",
			{ category: { name: "X", icon: "a", color: "b", default_monthly_budget_id: 7 } },
		],
		["__proto__", {}],
		["toString", {}],
	]
	const based = { statements: [], allocations: [] }
	hostile.forEach(([operation, input, basis = based], i) => {
		const bad = {
			...good,
			id: changeId(100 + i),
			time: daysAgo(31),
			operation,
			input,
			based_on: basis,
		}
		const { outcomes, rows: after, log } = replay([bad, good])
		const label = `${operation} ${JSON.stringify(input)}`
		expect([label, outcomes.map(({ outcome }) => outcome.kind)]).toEqual([
			label,
			["refused", "applied"],
		])
		expect(log.handled).toHaveLength(2)
		expect(after).toEqual(expected)
	})
	const choice = { ...good, input: { draft: { ...draft, treatment: { kind: "other" } } } }
	expect(refusal([choice as Change])).toBe(UNUSABLE)
})

test("Change file: only a small, whole file named after its own id is read", () => {
	const change = make().make("record.create", { draft: purchase("Kopi") })
	const read = (patch: object, id = change.id, savedAt = change.time) =>
		readChange(JSON.stringify({ ...change, ...patch }), id, savedAt)
	expect(read({})).toEqual(change)
	expect(changeIdOf(`finpoint-change-${change.id}.json`)).toBe(change.id)
	for (const name of [
		"finpoint-change-1.json",
		`finpoint-change-${change.id}`,
		`finpoint-change-${change.id}.txt!`,
		"finpoint-backup.json",
	])
		expect([name, changeIdOf(name)]).toEqual([name, null])

	const size = JSON.stringify({ ...change, pad: "" }).length
	const room = WAITING_LIMITS.fileBytes - size
	expect(read({ pad: "x".repeat(room) })).toEqual(change)
	expect(read({ pad: "x".repeat(room + 1) })).toBeNull()
	expect(read({ pad: "é".repeat(room / 2 + 1) })).toBeNull()
	for (const text of ["", "{", "null", "[]", "7", '"text"'])
		expect([text, readChange(text, change.id, change.time)]).toEqual([text, null])
	for (const patch of [
		{ id: changeId(9) },
		{ format: 0 },
		{ format: "1" },
		{ format: 1.5 },
		{ time: "yesterday" },
		{ time: 5 },
		{ time: "2026-10-15" },
		{ time: new Date(Date.parse(change.time) + 86_400_001).toISOString() },
		{ base: "XXX" },
		{ operation: 1 },
		{ input: null },
		{ input: [] },
	])
		expect([patch, read(patch)]).toEqual([patch, null])
	expect(
		read({ time: new Date(Date.parse(change.time) + 86_400_000).toISOString() }),
	).not.toBeNull()
	expect(read({ format: 2, time: "a new kind of time" })).toMatchObject({
		id: change.id,
		time: change.time,
		operation: "",
	})
})

test("Changes: a refusal says what happened, and never speaks as if its reader had filled in a form", () => {
	const draft = purchase("X")
	const reasons = [
		{ ...draft, category_id: "gone" },
		{ ...draft, monthly_budget: { kind: "explicit", id: "gone" } },
		{ ...draft, title: "" },
	].map(bad => {
		const made = make().make("record.create", { draft })
		return refusal([{ ...made, input: { draft: bad } }])
	})
	const [record] = rows.records
	if (!record) throw new Error("The scenario has no Record.")
	const { id, revision } = record
	const edited = { ...rows, records: rows.records.map(r => ({ ...r, revision: r.revision + 1 })) }
	reasons.push(refusal([make().make("record.update", { id, revision, draft })], edited))
	expect(reasons).toEqual([
		"Its Category is no longer in Finpoint.",
		"Its Monthly Budget is archived or no longer in Finpoint.",
		"This does not fit what Finpoint holds now: The title field is required.",
		"This Record was changed in Finpoint first, so Finpoint's version was kept.",
	])
	for (const reason of reasons) expect(reason).not.toMatch(/\byou\b|\byour\b|Select/)
})

test("Change log: it keeps the 20 latest refusals of the last 30 days, each with a short message", () => {
	const create = make().make("record.create", { draft: purchase("X") })
	const bad = Array.from({ length: 25 }, (_, i) => ({
		...create,
		id: changeId(200 + i),
		time: new Date(Date.parse(now) + i).toISOString(),
		input: { draft: { ...purchase("X"), category_id: "gone" } },
	}))
	const { log } = replay(bad)
	expect(log.refused.map(r => r.id)).toEqual(bad.slice(5).map(c => c.id))
	expect(log.refused[0]).toMatchObject({
		operation: "record.create",
		message: "Its Category is no longer in Finpoint.",
	})
	expect(log.handled).toHaveLength(25)

	const { daily } = IDS.monthlyBudgets
	const archive = make().make("monthly_budget.save", {
		monthly_budget: {
			id: daily,
			name: "Daily",
			color: "#000000",
			month: "2026-10-01",
			amount: 1,
			scope: "month",
		},
	})
	const input = archive.input as { monthly_budget: object }
	const inUse = {
		...rows,
		categories: rows.categories.map(c => ({
			...c,
			name: `${c.name} ${"x".repeat(100)}`,
			default_monthly_budget_id: daily,
		})),
	}
	const long = {
		...archive,
		input: { monthly_budget: { ...input.monthly_budget, archived: true } },
	}
	expect(replay([long], inUse).log.refused[0]?.message).toHaveLength(300)

	const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()
	expect(trimLog(log, later(30)).refused).toHaveLength(20)
	expect(trimLog(log, later(30.01)).refused).toEqual([])
	expect(trimLog(log, later(30.01)).handled).toHaveLength(25)
})

test("Change log: one read from a backup keeps what it can read, and a backup without one says so", () => {
	expect(readChangeLog(undefined)).toBeNull()
	expect(readChangeLog({})).toBeNull()
	expect(readChangeLog([])).toBeNull()
	expect(readChangeLog({ handled: [] })).toEqual(EMPTY_LOG)
	const refused = { id: "a", time: now, operation: "", message: "No.", refused_at: now }
	expect(
		readChangeLog({
			handled: [{ id: "a", at: now }, { id: 1, at: now }, { id: "b" }, null, "c"],
			refused: [refused, { ...refused, message: 1 }, { ...refused, refused_at: "x" }, 4],
			replaced_at: "never",
		}),
	).toEqual({ handled: [{ id: "a", at: now }], refused: [refused], replaced_at: null })
	expect(readChangeLog({ handled: [], replaced_at: now })?.replaced_at).toBe(now)
	expect(readChangeLog({ handled: [], refused: Array(30).fill(refused) })?.refused).toHaveLength(
		20,
	)
})
