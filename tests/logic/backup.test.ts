import { expect, test } from "bun:test"
import Dexie, { liveQuery } from "dexie"
import { db } from "@/data/db"
import { exportData, type FinpointExport, parseImportFile } from "@/data/export-import"
import { createManualAccount } from "@/logic/accounts"
import { dismissedDuplicatePairs } from "@/logic/duplicates"
import { getRecord, listRecords } from "@/logic/records"
import { getSettings } from "@/logic/settings"
import {
	listStatementRules,
	recommendationAutofill,
	statementRecommendations,
} from "@/logic/statement-rules"
import { createStatement } from "@/logic/statements"
import {
	clearWorkspace,
	countWorkspaceRows,
	hasWorkspaceActivity,
	importWorkspace,
	loadDemoWorkspace,
} from "@/logic/workspace"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"

workspace("populated")

type Row = Record<string, unknown>
type Backup = {
	app: string
	version: number
	settings: Row
	tables: Record<keyof FinpointExport["tables"], Row[]> & Record<string, Row[]>
}

const download = async (): Promise<Backup> => JSON.parse(JSON.stringify(await exportData()))
const restore = (backup: Backup) => importWorkspace(JSON.stringify(backup))
const stored = async () => (await exportData()).tables as Backup["tables"]

/**
 * The same workspace as an older app version wrote it: no Locations table, each Record's place
 * as text, and the tables that version did not have left out.
 */
async function older(version: number, backup?: Backup): Promise<Backup> {
	const old = backup ?? (await download())
	const names = new Map(old.tables.locations.map(row => [row.id, row.name]))
	old.version = version
	old.tables.records = old.tables.records.map(({ location_id, to_location_id, ...row }) => ({
		...row,
		location: location_id ? names.get(String(location_id)) : null,
		to_location: to_location_id ? names.get(String(to_location_id)) : null,
	}))
	delete (old.tables as Partial<Backup["tables"]>).locations
	if (version < 6) delete (old.tables as Partial<Backup["tables"]>).statement_rules
	if (version < 4) delete (old.tables as Partial<Backup["tables"]>).duplicate_dismissals
	return old
}

test("Backup: restoring a backup with every reference intact brings back every row unchanged", async () => {
	const before = await stored()
	const backup = await download()

	await clearWorkspace()
	await restore(backup)

	expect(await stored()).toEqual(before)
})

test("Backup: a backup with a reference to a missing row is refused and leaves the current data in place", async () => {
	const before = await stored()
	const breaks: ((t: Backup["tables"]) => void)[] = [
		t => {
			t.statements[0].account_id = "missing"
		},
		t => {
			t.records[0].category_id = "missing"
		},
		t => {
			t.allocations[0].record_id = "missing"
		},
		t => {
			t.allocations[0].statement_id = "missing"
		},
		t => {
			t.budget_records[0].record_id = "missing"
		},
		t => {
			t.budget_records[0].budget_id = "missing"
		},
		t => {
			const groceries = t.categories.find(c => c.id === IDS.categories.groceries) as Row
			groceries.default_monthly_budget_id = "missing"
		},
		t => {
			const rule = t.statement_rules.find(r => r.id === "t1-rule-starbucks") as {
				actions: { category_id: { value: string } }
			}
			rule.actions.category_id.value = "missing"
		},
	]
	for (const [index, breakOne] of breaks.entries()) {
		const backup = await download()
		breakOne(backup.tables)
		await expect(restore(backup), `break ${index}`).rejects.toThrow("not in it")
		expect(await stored()).toEqual(before)
	}
})

test("Backup: an export is one snapshot, even when a Statement, its Record and their Allocation are written while it reads", async () => {
	const [statement] = await db.statements.toArray()
	const [record] = await db.records.toArray()
	const original = db.table.bind(db)
	let writing: Promise<unknown> | undefined
	db.table = ((name: string) => {
		const table = original(name)
		if (name === "statements") {
			const read = table.toArray.bind(table)
			table.toArray = () => {
				const rows = read()
				if (writing) return rows
				writing = Dexie.ignoreTransaction(() =>
					db.transaction("rw", [db.statements, db.records, db.allocations], async () => {
						await db.statements.add({ ...statement, id: "written-statement" })
						await db.records.add({ ...record, id: "written-record" })
						await db.allocations.add({
							statement_id: "written-statement",
							record_id: "written-record",
							amount: 1,
						})
					}),
				)
				return rows
			}
		}
		return table
	}) as typeof db.table
	let backup: Awaited<ReturnType<typeof exportData>>
	try {
		backup = await exportData()
	} finally {
		db.table = original
	}
	await writing

	expect(() => parseImportFile(JSON.stringify(backup))).not.toThrow()
	const named = (rows: Row[], id: string) => rows.some(row => row.id === id)
	const tables = backup.tables as Backup["tables"]
	expect([
		named(tables.statements, "written-statement"),
		named(tables.records, "written-record"),
		tables.allocations.some(row => row.statement_id === "written-statement"),
	]).toSatisfy((seen: boolean[]) => seen.every(Boolean) || !seen.some(Boolean))
})

const outcome = (backup: Backup) =>
	restore(backup).then(
		() => "restored",
		(cause: Error) => cause.message,
	)

test("Backup: a backup with a wrongly typed field is refused and leaves the current data in place", async () => {
	const before = await stored()
	const breaks: [string, keyof Backup["tables"], string, unknown][] = [
		["Account", "accounts", "name", 7],
		["Account", "accounts", "opening_balance", "12"],
		["Account", "accounts", "closed_at", 20261015],
		["Statement", "statements", "description", 12345],
		["Statement", "statements", "amount", "-4.5"],
		["Statement", "statements", "is_pending", true],
		["Category", "categories", "name", null],
		["Record", "records", "title", 12345],
		["Record", "records", "amount", "10"],
		["Record", "records", "datetime", 20261015],
		["Record", "records", "revision", undefined],
		["Allocation", "allocations", "amount", "5"],
		["Budget", "budgets", "start_date", 20261001],
		["Monthly Budget", "monthly_budgets", "archived", "no"],
		["Monthly Budget amount", "monthly_budget_amounts", "month", 1],
	]
	for (const [index, [label, table, field, value]] of breaks.entries()) {
		const backup = await download()
		backup.tables[table][0][field] = value
		expect({ index, answer: await outcome(backup) }).toEqual({
			index,
			answer: `This backup contains an invalid ${label}.`,
		})
		expect(await stored()).toEqual(before)
	}
})

test("Backup: a backup with a malformed Statement Rule is refused and leaves the current data in place", async () => {
	const before = await stored()
	type Rule = Row & { conditions: { items: Row[] | string }; actions: Row }
	const breaks: [string, (rule: Rule) => void][] = [
		["numeric name", rule => (rule.name = 7)],
		["text enabled", rule => (rule.enabled = "yes")],
		["no conditions", rule => delete (rule as Partial<Rule>).conditions],
		["numeric condition value", rule => ((rule.conditions.items as Row[])[0].value = 7)],
		["no condition list", rule => (rule.conditions.items = "starbucks")],
		["numeric title action", rule => (rule.actions = { title: { value: 7 } })],
		["text People action", rule => (rule.actions = { people: { value: "Mum" } })],
		["Location action without from", rule => (rule.actions = { location: { value: {} } })],
	]
	for (const [name, change] of breaks) {
		const backup = await download()
		change(backup.tables.statement_rules[0] as Rule)
		expect({ name, answer: await outcome(backup) }).toEqual({
			name,
			answer: "This backup contains an invalid Statement Rule.",
		})
		expect(await stored()).toEqual(before)
	}
})

test("Backup: a backup missing a required reference is refused and leaves the current data in place", async () => {
	const before = await stored()
	const breaks: [keyof Backup["tables"], string, unknown, string][] = [
		["statements", "account_id", undefined, "1 Statements with a missing Account"],
		["statements", "account_id", null, "1 Statements with a missing Account"],
		["records", "category_id", undefined, "1 Records with a missing Category"],
		["allocations", "statement_id", undefined, "1 allocations with a missing Statement"],
		["allocations", "record_id", undefined, "1 allocations with a missing Record"],
		["budget_records", "budget_id", undefined, "1 Budget links with a missing Budget"],
		["budget_records", "record_id", undefined, "1 Budget links with a missing Record"],
		[
			"monthly_budget_defaults",
			"monthly_budget_id",
			undefined,
			"1 Monthly Budget amounts with a missing Monthly Budget",
		],
		[
			"monthly_budget_amounts",
			"monthly_budget_id",
			undefined,
			"1 Monthly Budget amounts with a missing Monthly Budget",
		],
	]
	for (const [index, [table, field, value, missing]] of breaks.entries()) {
		const backup = await download()
		backup.tables[table][0][field] = value
		expect({ index, answer: await outcome(backup) }).toEqual({
			index,
			answer: `This backup refers to rows that are not in it: ${missing}. Nothing was changed.`,
		})
		expect(await stored()).toEqual(before)
	}
})

test("Backup: a backup without rows per page restores 25, and an invalid rows per page is refused", async () => {
	const backup = await download()
	const { default_page_size: _, ...settings } = backup.settings

	await restore({ ...backup, settings: { ...settings, default_page_size: 0 } }).then(
		() => expect.unreachable(),
		error => expect(String(error)).toContain("invalid default rows per page"),
	)
	await restore({ ...backup, settings: { ...settings, default_page_size: 50 } })
	expect((await getSettings()).default_page_size).toBe(50)
	await restore({ ...backup, settings })
	expect((await getSettings()).default_page_size).toBe(25)
})

test("Backup: restore, earlier backups and reset all carry the dismissed duplicate pairs", async () => {
	const backup = await download()
	expect(backup.tables.duplicate_dismissals).toHaveLength(1)
	const pairs = async (): Promise<(readonly string[])[]> =>
		(await dismissedDuplicatePairs()).map(p => p.statements.map(s => s.id))

	await clearWorkspace()
	expect(await pairs()).toEqual([])
	await restore(backup)
	expect(await pairs()).toEqual([IDS.statements.separatePair])

	// Version 2 named Monthly Budgets "buckets" and had no dismissals.
	const two = await older(2)
	for (const [current, legacy] of [
		["monthly_budgets", "buckets"],
		["monthly_budget_defaults", "bucket_defaults"],
		["monthly_budget_amounts", "bucket_targets"],
	] as const) {
		const rows = two.tables[current]
		delete (two.tables as Partial<Backup["tables"]>)[current]
		;(two.tables as Record<string, Row[]>)[legacy] = rows.map(
			({ monthly_budget_id, ...row }) =>
				current === "monthly_budgets" ? row : { ...row, bucket_id: monthly_budget_id },
		)
	}
	two.tables.records = two.tables.records.map(
		({ treatment_choice: _, monthly_budget_choice: __, ...row }) => row,
	)
	await restore(two)
	expect(await pairs()).toEqual([])
	expect((await countWorkspaceRows()).monthly_budgets).toBe(backup.tables.monthly_budgets.length)

	await restore(await older(3, backup))
	expect(await pairs()).toEqual([])
})

test("Backup: a version 4 or later backup without the dismissal table is refused as incomplete", async () => {
	const before = await stored()
	for (const version of [4, 10]) {
		const backup = version === 10 ? await download() : await older(version)
		delete (backup.tables as Partial<Backup["tables"]>).duplicate_dismissals
		await expect(restore(backup)).rejects.toThrow("incomplete")
	}
	expect(await stored()).toEqual(before)
})

test("Backup: dismissed pairs restore in one order, once each, and pairs naming a missing Statement are dropped", async () => {
	const [a, b] = IDS.statements.separatePair
	const backup = await download()
	backup.tables.duplicate_dismissals = [
		{ statement_id: b, other_statement_id: a },
		{ statement_id: a, other_statement_id: b },
		{ statement_id: a, other_statement_id: "missing" },
	]

	await restore(backup)

	expect((await stored()).duplicate_dismissals).toEqual([
		{ statement_id: a, other_statement_id: b },
	])
})

test("Backup: version 6 to 8 backups drop retired Monthly Budget fields and restore the current ones", async () => {
	const current = (await download()).tables.monthly_budgets
	for (const version of [6, 7, 8]) {
		const old = await older(version)
		old.tables.monthly_budgets = old.tables.monthly_budgets.map(row => ({
			...row,
			group: "core",
			pace_kind: "daily",
		}))
		await restore(old)
		expect((await stored()).monthly_budgets).toEqual(current)
		expect((await exportData()).version).toBe(14)
	}
})

test("Backup: a version 6 backup's treatment and Monthly Budget fields become the same Record choices", async () => {
	const current = await download()
	current.tables.records[0].monthly_budget_choice = {
		kind: "explicit",
		id: IDS.monthlyBudgets.daily,
	}
	current.tables.records[1].monthly_budget_choice = { kind: "unbudgeted" }
	await restore(current)
	const records = (await download()).tables.records
	const old = await older(6)
	old.tables.records = old.tables.records.map(
		({ treatment_choice, monthly_budget_choice, ...row }) => {
			const treatment = treatment_choice as { kind: string; value?: string }
			const budget = monthly_budget_choice as { kind: string; id?: string }
			return {
				...row,
				analytics_treatment: treatment.kind === "explicit" ? treatment.value : "automatic",
				analytics_treatment_source: treatment.kind === "explicit" ? "manual" : "category",
				monthly_budget_id: budget.kind === "explicit" ? budget.id : null,
				monthly_budget_source: budget.kind === "category" ? "category" : "manual",
			}
		},
	)

	await restore(old)

	const choices = (rows: Row[]) =>
		Object.fromEntries(rows.map(r => [r.id, [r.treatment_choice, r.monthly_budget_choice]]))
	expect(choices((await stored()).records)).toEqual(choices(records))
	expect(new Set(records.map(r => (r.treatment_choice as { kind: string }).kind))).toEqual(
		new Set(["category", "explicit"]),
	)
	expect(new Set(records.map(r => (r.monthly_budget_choice as { kind: string }).kind))).toEqual(
		new Set(["category", "explicit", "unbudgeted"]),
	)
})

test("Backup: a Record choice holding a coerced value is refused and the workspace stays as it was", async () => {
	const before = await stored()
	for (const choice of [
		{ treatment_choice: { kind: "explicit", value: ["income"] } },
		{ monthly_budget_choice: { kind: ["unbudgeted"] } },
	]) {
		const backup = await download()
		backup.tables.records = backup.tables.records.map(row => ({ ...row, ...choice }))
		await expect(restore(backup)).rejects.toThrow("invalid Record choice")
		expect(await stored()).toEqual(before)
	}
})

test("Backup: an older backup turns Location and People text into a Location and a People list, and a current one must name its Locations", async () => {
	const old = await older(8)
	const trip = old.tables.records.find(r => r.id === IDS.records.groceries) as Row
	Object.assign(trip, { people: "Sam & Alex", location: "Home", to_location: "Changi Airport" })
	const unsplit = old.tables.records.find(r => r.id === IDS.records.salaryIncome) as Row
	unsplit.location = "Din Tai Fung, Paradigm Mall"

	await restore(old)

	expect(await getRecord(IDS.records.groceries)).toMatchObject({
		people: ["Sam & Alex"],
		location: "Home",
		to_location: "Changi Airport",
	})
	expect((await getRecord(IDS.records.salaryIncome)).location).toBe("Din Tai Fung, Paradigm Mall")

	const current = await download()
	current.tables.locations = []
	await expect(restore(current)).rejects.toThrow("missing Location")
	const text = await download()
	text.tables.records[0].location = "Home"
	await expect(restore(text)).rejects.toThrow("invalid Record People or Location")
})

test("Backup: a version 10 backup's Account balance restores as its opening balance, and every Account restores open", async () => {
	const balances = [120.5, -42, 0]
	const old = await download()
	old.version = 10
	old.tables.accounts = old.tables.accounts.map(
		({ opening_balance: _, closed_at: __, ...row }, index) => ({
			...row,
			balance: balances[index],
		}),
	)

	await restore(old)

	const accounts = (await stored()).accounts
	expect(accounts.map(account => account.opening_balance)).toEqual(balances)
	expect(accounts.every(account => account.closed_at === null && !("balance" in account))).toBe(
		true,
	)
	delete old.tables.accounts[0].balance
	await expect(restore(old)).rejects.toThrow("This backup contains an invalid Account.")
})

test("Backup: restore, a version 4 backup without rules, and reset all carry Statement Rules", async () => {
	const backup = await download()
	const rules = (await listStatementRules()).map(r => r.name)
	expect(rules.length).toBeGreaterThan(0)

	await clearWorkspace()
	expect(await listStatementRules()).toEqual([])
	await restore(backup)
	expect((await listStatementRules()).map(r => r.name)).toEqual(rules)

	await restore(await older(4, backup))
	expect(await listStatementRules()).toEqual([])
	expect((await countWorkspaceRows()).statements).toBe(backup.tables.statements.length)
})

test("Backup: a version 5 backup's suggest-mode rule actions restore as autofill", async () => {
	const old = await older(5, await download())
	old.tables.statement_rules = [
		{
			id: "coffee",
			name: "Coffee",
			enabled: true,
			conditions: { mode: "all", items: [{ operator: "contains", value: "starbucks" }] },
			actions: {
				title: { mode: "suggest", value: "Coffee" },
				category_id: { mode: "autofill", value: IDS.categories.dining },
			},
			created_at: "2026-10-01T00:00:00.000Z",
			updated_at: "2026-10-01T00:00:00.000Z",
		},
	]

	await restore(old)

	expect((await listStatementRules()).map(r => r.actions)).toEqual([
		{ title: { value: "Coffee" }, category_id: { value: IDS.categories.dining } },
	])
	const starbucks = old.tables.statements.find(s =>
		String(s.description).toLowerCase().includes("starbucks"),
	)
	expect(recommendationAutofill(await statementRecommendations([String(starbucks?.id)]))).toEqual(
		{
			title: "Coffee",
			category_id: IDS.categories.dining,
		},
	)
})

test("Backup: an older backup's Categories without a treatment restore as Automatic, leaving Records unchanged", async () => {
	const records = (await download()).tables.records
	for (const treatment of [null, undefined]) {
		const old = await older(6)
		old.tables.categories = old.tables.categories.map(row => ({
			...row,
			analytics_treatment: treatment,
		}))

		await restore(old)

		const categories = (await stored()).categories
		expect(new Set(categories.map(c => c.analytics_treatment))).toEqual(new Set(["automatic"]))
		const choices = (rows: Row[]) =>
			rows.map(r => [r.id, r.treatment_choice, r.monthly_budget_choice, r.amount])
		expect(choices((await stored()).records)).toEqual(choices(records))
	}
})

test("Workspace: counts as in use once it holds an Account, a Statement or a Record, and the demo workspace holds all three", async () => {
	const backup = await download()
	const only = async (table: "accounts" | "statements" | "records") => {
		await clearWorkspace()
		const rows = backup.tables[table] as { id: string }[]
		await db.table(table).bulkPut(rows.slice(0, 1))
		return hasWorkspaceActivity()
	}

	await clearWorkspace()
	expect(await hasWorkspaceActivity()).toBe(false)
	expect(await only("accounts")).toBe(true)
	expect(await only("statements")).toBe(true)
	expect(await only("records")).toBe(true)

	await clearWorkspace()
	await loadDemoWorkspace()
	const counts = await countWorkspaceRows()
	expect(counts.accounts).toBeGreaterThan(0)
	expect(counts.statements).toBeGreaterThan(0)
	expect(counts.records).toBeGreaterThan(0)
	expect(await hasWorkspaceActivity()).toBe(true)
})

test("Workspace counts: a live read of the row counts refreshes when a row is added to any table", async () => {
	const names = Object.keys((await exportData()).tables)
	let latest: Awaited<ReturnType<typeof countWorkspaceRows>> | undefined
	const subscription = liveQuery(() => countWorkspaceRows()).subscribe(counts => {
		latest = counts
	})
	const until = async (done: () => boolean) => {
		for (let waited = 0; !done() && waited < 1000; waited += 10) await Bun.sleep(10)
		expect(done()).toBe(true)
	}
	try {
		await until(() => latest !== undefined)
		for (const name of names) {
			const before = latest?.[name as keyof typeof latest] ?? 0
			const keyPath = db.table(name).schema.primKey.keyPath
			const keys = Array.isArray(keyPath) ? keyPath : [keyPath ?? "id"]
			await db.table(name).add(Object.fromEntries(keys.map(key => [key, `new-${name}`])))
			await until(() => latest?.[name as keyof typeof latest] === before + 1)
		}
	} finally {
		subscription.unsubscribe()
	}
})

test("Backup: a Category with an unknown Treatment restores and counts as Automatic", async () => {
	const backup = await download()
	const record = backup.tables.records.find(r => Number(r.amount) < 0)
	const category = backup.tables.categories.find(c => c.id === record?.category_id)
	expect(category).toBeDefined()
	if (category) category.analytics_treatment = "unknown"
	await clearWorkspace()
	await restore(backup)

	const spending = await listRecords({ effective_spending: true })

	expect(spending.some(r => r.id === record?.id)).toBe(true)
})

test("Backup: Account origins survive restore and older Accounts are imported", async () => {
	const backup = await download()
	backup.tables.accounts[0].origin = "manual"
	await restore(backup)
	expect((await stored()).accounts).toEqual(backup.tables.accounts)
	backup.tables.accounts[0].origin = "mixed"
	await expect(restore(backup)).rejects.toThrow("invalid Account")
	backup.version = 11
	for (const row of backup.tables.accounts) delete row.origin
	await restore(backup)
	expect((await stored()).accounts.every(row => row.origin === "imported")).toBe(true)
})

test("Backup: currencies survive a restore, and rows that lack or contradict an amount are refused", async () => {
	const wallet = await createManualAccount({
		name: "YouTrip",
		balance: 5,
		currencies: [
			{ currency: "KRW", amount: 100, native_amount: 110000 },
			{ currency: "JPY", amount: 20, native_amount: 2400 },
		],
	})
	await createStatement({
		account_id: wallet.id,
		datetime: "2026-10-12T12:00",
		amount: -10,
		currency: "KRW",
		native_amount: -11000,
		description: "Lunch",
	})
	const before = await stored()
	const backup = await download()
	await clearWorkspace()
	await restore(backup)
	expect(await stored()).toEqual(before)

	const opening = { currency: "KRW", amount: 100, native_amount: 110000 }
	const breaks: [string, "accounts" | "statements", Row][] = [
		["Account", "accounts", { opening_currencies: {} }],
		["Account", "accounts", { opening_currencies: [{ ...opening, currency: "XXX" }] }],
		["Account", "accounts", { opening_currencies: [{ ...opening, currency: "SGD" }] }],
		["Account", "accounts", { opening_currencies: [{ ...opening, native_amount: "1" }] }],
		["Account", "accounts", { opening_currencies: [{ ...opening, amount: null }] }],
		["Account", "accounts", { opening_currencies: [opening, opening] }],
		["Statement", "statements", { native_amount: undefined }],
		["Statement", "statements", { native_amount: 11000 }],
		["Statement", "statements", { currency: undefined }],
		["Statement", "statements", { currency: "SGD" }],
	]
	for (const [index, [label, table, change]] of breaks.entries()) {
		const broken = structuredClone(backup)
		const row = broken.tables[table].find(row =>
			table === "accounts" ? row.id === wallet.id : row.account_id === wallet.id,
		)
		if (!row) throw new Error("The backup lost the wallet.")
		Object.assign(row, change)
		expect({ index, answer: await outcome(broken) }).toEqual({
			index,
			answer: `This backup contains an invalid ${label}.`,
		})
	}
	expect(await stored()).toEqual(before)
})

test("Backup: Expected Payments survive a restore, and malformed ones are refused", async () => {
	const backup = await download()
	const [row] = backup.tables.records
	const payment = {
		id: "aaron",
		person: "Aaron",
		amount: 30,
		due_date: "2026-12-31",
		notes: "Trip",
	}
	row.expected_payments = [payment, { id: "chloe", person: "Chloe", amount: -12.5 }]
	await restore(backup)
	const before = await stored()
	expect(before.records.find(({ id }) => id === row.id)).toEqual(row)

	const won = { currency: "KRW", native_amount: -1000, amount: -1 }
	const breaks: [Row[] | Row, Row?][] = [
		[{}],
		[[{ ...payment, id: "" }]],
		[[{ ...payment, id: undefined }]],
		[[payment, { ...payment, person: "Chloe" }]],
		[[{ ...payment, person: " " }]],
		[[{ ...payment, amount: "30" }]],
		[[{ ...payment, amount: 0 }]],
		[[{ ...payment, native_amount: 30000 }]],
		[[{ ...payment, due_date: "2026-02-30" }]],
		[[{ ...payment, notes: 7 }]],
		[[payment], won],
		[[{ ...payment, native_amount: -30000 }], won],
	]
	for (const [index, [expected_payments, money]] of breaks.entries()) {
		const broken = structuredClone(backup)
		Object.assign(broken.tables.records[0], { expected_payments, ...money })
		expect({ index, answer: await outcome(broken) }).toEqual({
			index,
			answer: "This backup contains an invalid Record.",
		})
	}
	expect(await stored()).toEqual(before)
})

test("Backup: a version 13 Account's one currency moves to its opening balance and Statements", async () => {
	const wallet = await createManualAccount({ name: "Won wallet", balance: 100 })
	await createStatement({
		account_id: wallet.id,
		datetime: "2026-10-12T12:00",
		amount: -10,
		description: "Lunch",
	})
	const backup = await download()
	backup.version = 13
	for (const row of backup.tables.accounts)
		Object.assign(
			row,
			row.id === wallet.id
				? { currency: "KRW", native_opening_balance: 110000 }
				: { currency: "SGD" },
		)
	for (const row of backup.tables.statements)
		if (row.account_id === wallet.id) row.native_amount = -11000
	await restore(backup)
	const { accounts, statements } = await stored()
	expect(accounts.some(row => "currency" in row || "native_opening_balance" in row)).toBe(false)
	expect(accounts.find(row => row.id === wallet.id)).toMatchObject({
		opening_balance: 0,
		opening_currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
	})
	expect(statements.filter(row => row.currency !== undefined)).toMatchObject([
		{ account_id: wallet.id, currency: "KRW", amount: -10, native_amount: -11000 },
	])
})
