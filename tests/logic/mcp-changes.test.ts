// The MCP server's write tools with the app on the same Drive: a change is only ever one new file, the app
// applies it with the ids the tool gave, and the assistant hears of one the app refused.
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test"
import { type Change, WAITING_LIMITS } from "@/core/change-files"
import { db } from "@/data/db"
import { setSyncPaused } from "@/logic/auto-sync"
import { pushDrive } from "@/logic/drive-sync"
import { getRecord } from "@/logic/records"
import { IDS } from "../fixtures"
import { changeId, changeMaker, purchase, waiting } from "../support/changes"
import { backupRows } from "../support/core-parity"
import { NOW, workspace } from "../support/database"
import { type DriveUser, driveUser } from "../support/drive-server"
import { fakeDrive } from "../support/fake-drive"
import { mcpEndpoint } from "../support/mcp"
import { updateRecord } from "../support/record-writes"

workspace("populated")
const mcp = mcpEndpoint()
const app = fakeDrive()
/** The app's Drive folder, which the server reads over HTTP. */
const folder = app as typeof app & DriveUser
let clock = 0

beforeEach(async () => {
	clock = NOW.getTime()
	await app.install()
	folder.connection = driveUser("").connection
	await pushDrive()
	await sync()
	await pushDrive()
})
afterEach(() => {
	app.restore()
})

/** One background check of the app, a minute later. */
const sync = () => {
	clock += 60_000
	setSystemTime(new Date(clock))
	return setSyncPaused(false)
}
const connect = () => mcp.connect("token", folder)
const kopi = {
	title: "Kopi",
	amount: -3.2,
	datetime: "2026-10-14T09:30",
	category_id: IDS.categories.dining,
}
const pendingChanges = () => app.changes.map(file => JSON.parse(file.text) as Change)

test("MCP changes: a created Record appears in the app after a sync, under the id the tool gave", async () => {
	const { call } = await connect()
	const { data } = await call("create_record", {
		...kopi,
		people: ["Jia Le"],
		location: "Ya Kun, Bugis",
		description: "Two cups",
		monthly_budget_id: IDS.monthlyBudgets.recurring,
		analytics_treatment: "spending",
		statements: [{ id: "t1-s-free-1", amount: -3.2 }],
	})
	expect(data.status).toBe("waiting for Finpoint to sync")
	expect(data.sync.waiting_changes).toBe(1)
	expect(data.record).toMatchObject({
		title: "Kopi",
		amount: -3.2,
		datetime: "2026-10-14 09:30",
		people: ["Jia Le"],
		location: "Ya Kun, Bugis",
		description: "Two cups",
		monthly_budget: { id: IDS.monthlyBudgets.recurring, name: "Recurring" },
		analytics_treatment: "spending",
		is_incomplete: false,
	})
	const { id } = data.record
	expect(await db.records.get(id)).toBeUndefined()
	expect((await call("get_record", { id })).data.record).toEqual(data.record)
	expect((await call("workspace_info")).data.waiting_change_ids).toEqual([data.change_id])

	await sync()
	const record = await getRecord(id)
	expect(record).toMatchObject({ title: "Kopi", location: "Ya Kun, Bugis", revision: 1 })
	expect(record.statements.map(s => [s.id, s.pivot.amount])).toEqual([["t1-s-free-1", -3.2]])
	const after = await call("get_record", { id })
	expect(after.data.record).toEqual(data.record)
	expect(after.data.sync).toMatchObject({ waiting_changes: 0, refused_changes: [] })

	await sync()
	expect(app.changes).toEqual([])
	expect((await call("get_record", { id })).data.record).toEqual(data.record)
})

test("MCP changes: an edit changes the fields it names and keeps the rest, Statements included", async () => {
	const { call } = await connect()
	const before = await getRecord(IDS.records.split)
	const { data } = await call("update_record", {
		id: before.id,
		revision: 1,
		title: "Uniqlo",
		description: "Socks",
	})
	expect(data.record).toMatchObject({ title: "Uniqlo", description: "Socks", revision: 2 })
	await sync()
	expect(await getRecord(before.id)).toEqual({
		...before,
		title: "Uniqlo",
		description: "Socks",
		revision: 2,
	})

	const cleared = await call("update_record", {
		id: before.id,
		revision: 2,
		location: null,
		statements: [{ id: "t1-s-split-a", amount: -60 }],
	})
	expect(cleared.data.record).toMatchObject({ location: null, is_incomplete: true })
	await sync()
	const after = await getRecord(before.id)
	expect([after.location, after.statements.map(s => s.id)]).toEqual([null, ["t1-s-split-a"]])
})

test("MCP changes: a Record can take on another currency and go back to the base one", async () => {
	const { call } = await connect()
	const { data } = await call("create_record", {
		...kopi,
		amount: -9,
		currency: "JPY",
		native_amount: -1000,
	})
	const { id } = data.record
	expect(data.record).toMatchObject({ amount: -9, currency: "JPY", native_amount: -1000 })
	const kept = await call("update_record", { id, revision: 1, title: "Tea" })
	expect(kept.data.record).toMatchObject({ currency: "JPY", native_amount: -1000 })
	const back = await call("update_record", { id, revision: 2, currency: "SGD", amount: -8 })
	expect(back.data.record).toMatchObject({ amount: -8, revision: 3 })
	expect(back.data.record.currency).toBeUndefined()
	await sync()
	expect(await db.records.get(id)).toMatchObject({ amount: -8, title: "Tea", revision: 3 })
	expect((await db.records.get(id))?.native_amount).toBeUndefined()
})

test("MCP changes: a Record's own Treatment and Monthly Budget can be set, and handed back to its Category", async () => {
	const { call } = await connect()
	const choices = async (name: string, input: object) => {
		const { record } = (await call(name, { ...input })).data
		const { id, treatment_choice, monthly_budget_choice, monthly_budget } = record
		return [id, treatment_choice, monthly_budget_choice, monthly_budget?.name ?? null]
	}
	const daily = IDS.monthlyBudgets.daily
	const [id, ...first] = await choices("create_record", {
		...kopi,
		analytics_treatment: "neutral",
		monthly_budget_id: daily,
	})
	expect(first).toEqual(["neutral", daily, null])
	const edit = (revision: number, input: object) =>
		choices("update_record", { id, revision, ...input })
	expect(await edit(1, { analytics_treatment: "spending" })).toEqual([
		id,
		"spending",
		daily,
		"Daily",
	])
	expect(await edit(2, { monthly_budget_id: "unbudgeted" })).toEqual([
		id,
		"spending",
		"unbudgeted",
		null,
	])
	expect(
		await edit(3, { analytics_treatment: "category", monthly_budget_id: "category" }),
	).toEqual([id, "category", "category", "Daily"])
	await sync()
	expect(await db.records.get(String(id))).toMatchObject({
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		people: [],
	})
})

test("MCP changes: every answer carries the 5 latest refusals, and the overview all of them", async () => {
	const { call } = await connect()
	const backup = JSON.parse(folder.file?.text ?? "")
	backup.changes.refused = Array.from({ length: 7 }, (_, i) => ({
		id: `refusal-${i}`,
		time: NOW.toISOString(),
		operation: "record.delete",
		message: "Gone.",
		refused_at: NOW.toISOString(),
	}))
	if (folder.file) folder.file.text = JSON.stringify(backup)
	const { sync: state, all_refused_changes } = (await call("workspace_info")).data
	const ids = (list: { id: string }[]) => list.map(({ id }) => id)
	expect(ids(state.refused_changes)).toEqual([2, 3, 4, 5, 6].map(i => `refusal-${i}`))
	expect(ids(all_refused_changes).length).toBe(7)
	expect(all_refused_changes[0]).toEqual({
		id: "refusal-0",
		time: NOW.toISOString(),
		operation: "record.delete",
		message: "Gone.",
	})
})

test("MCP changes: a delete reaches the app, and a Record already gone is said to be", async () => {
	const { call } = await connect()
	const id = IDS.records.groceries
	expect((await call("delete_record", { id, revision: 1 })).data.deleted_record_id).toBe(id)
	expect((await call("delete_record", { id, revision: 1 })).text).toBe(
		"No Record has this id. It may have been deleted.",
	)
	expect(app.changes.length).toBe(1)
	await sync()
	expect(await db.records.get(id)).toBeUndefined()
	expect(await db.allocations.where("record_id").equals(id).count()).toBe(0)
})

test("MCP changes: matching Records take what is left of each Statement, and skip one with nothing", async () => {
	const { call } = await connect()
	const details = { title: "Errand", category_id: IDS.categories.groceries }
	const { data } = await call("create_matching_records", {
		...details,
		statement_ids: ["t1-s-free-1", "t1-s-salary", "t1-s-free-2", "t1-s-free-1"],
	})
	expect(data).toMatchObject({ created: 2, skipped_statement_ids: ["t1-s-salary"] })
	expect(data.records.map((r: { amount: number }) => r.amount).sort()).toEqual([-52.4, -6.8])
	await sync()
	for (const { id, amount } of data.records)
		expect(await db.records.get(id)).toMatchObject({ title: "Errand", amount })

	const none = await call("create_matching_records", {
		...details,
		statement_ids: ["t1-s-free-1", "t1-s-salary"],
	})
	expect(none.text).toBe("statement_ids: None of these has anything left to allocate.")
	const unknown = await call("create_matching_records", { ...details, statement_ids: ["no"] })
	expect(unknown.text).toBe("statement_ids: No Statement has the id no.")
	await sync()
	expect(app.changes).toEqual([])
})

test("MCP changes: a Record edited on the device meanwhile keeps the device's version, and the assistant hears", async () => {
	const { call } = await connect()
	const id = IDS.records.groceries
	const edit = await call("update_record", { id, revision: 1, title: "From the assistant" })
	await updateRecord(id, {
		title: "From the device",
		amount: -84.2,
		datetime: "2026-10-05T18:24",
		categoryId: IDS.categories.groceries,
		allocations: [{ statementId: "t1-s-groceries", amount: -84.2 }],
	})
	await sync()
	expect((await getRecord(id)).title).toBe("From the device")
	await sync()

	const { data } = await call("get_record", { id })
	expect(data.record).toMatchObject({ title: "From the device", revision: 2 })
	expect(data.sync.refused_changes).toEqual([
		{
			id: edit.data.change_id,
			time: expect.any(String),
			operation: "record.update",
			message: "This Record was changed in Finpoint first, so Finpoint's version was kept.",
		},
	])
	expect((await call("workspace_info")).data.all_refused_changes.length).toBe(1)
})

test("MCP changes: an edit or delete from an older revision is refused at once, with nothing written", async () => {
	const { call } = await connect()
	const id = IDS.records.groceries
	await call("update_record", { id, revision: 1, title: "Second" })
	for (const [name, input] of [
		["update_record", { title: "Third" }],
		["delete_record", {}],
	] as const) {
		const { isError, text } = await call(name, { id, revision: 1, ...input })
		expect(isError).toBe(true)
		expect(text).toContain("its revision is 2 now, not 1")
	}
	expect(app.changes.length).toBe(1)
})

test("MCP changes: a refusal names each field, and nothing is written", async () => {
	const { call } = await connect()
	const refused = async (name: string, input: object) => (await call(name, { ...input })).text
	expect(
		await refused("create_record", { ...kopi, title: " ", datetime: "2026-02-30T09:00" }),
	).toBe("title: The title field is required.\ndatetime: Enter a valid date and time.")
	expect(await refused("create_record", { ...kopi, category_id: "none" })).toBe(
		"category_id: Select a Category.",
	)
	expect(
		await refused("create_record", {
			...kopi,
			monthly_budget_id: IDS.monthlyBudgets.travelArchived,
		}),
	).toBe("monthly_budget_id: Select an active Monthly Budget.")
	expect(
		await refused("create_record", { ...kopi, statements: [{ id: "t1-s-salary", amount: 1 }] }),
	).toBe("statements.0.amount: This Statement has nothing left to allocate.")
	expect(await refused("update_record", { id: IDS.records.zero, revision: 1 })).toBe(
		"Give at least one field to change.",
	)
	expect(app.changes).toEqual([])
})

test("MCP changes: each builds on those still waiting, and is dated after them", async () => {
	const { call } = await connect()
	const { data } = await call("create_record", kopi)
	const { id } = data.record
	// The clock of the machine that answers next is behind.
	setSystemTime(new Date(clock - 5 * 60_000))
	await call("update_record", { id, revision: 1, title: "Teh" })
	await call("update_record", { id, revision: 2, title: "Milo" })
	const times = pendingChanges().map(change => change.time)
	expect(times).toEqual([...times].sort())
	expect(new Set(times).size).toBe(3)
	setSystemTime(new Date(clock))
	await sync()
	expect(await getRecord(id)).toMatchObject({ title: "Milo", revision: 3 })
})

test("MCP changes: past 100 files or 1 MB waiting, no file is made and the user is asked to sync", async () => {
	const { call } = await connect()
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const fill = (count: number, size = 0) => {
		maker.make("record.create", { draft: purchase("Waiting") })
		const [change] = maker.changes
		if (!change) throw new Error("No change was made.")
		app.changes = Array.from({ length: count }, (_, i) => {
			const own = { ...change, id: changeId(1000 + i), padding: "x".repeat(size) }
			return waiting(own)
		})
	}
	const full = "Too many changes are waiting for Finpoint already"
	fill(WAITING_LIMITS.files)
	expect((await call("create_record", kopi)).text).toStartWith(full)
	fill(WAITING_LIMITS.files - 1)
	expect((await call("create_record", kopi)).isError).toBe(false)
	expect(app.changes.length).toBe(WAITING_LIMITS.files)
	fill(12, 90_000)
	expect((await call("create_record", kopi)).text).toStartWith(full)
	expect(app.changes.length).toBe(12)
})

test("MCP changes: one too large for a file is refused with nothing written", async () => {
	const { call } = await connect()
	const statement_ids = ["t1-s-free-1", "t1-s-free-2"]
	for (const id of statement_ids)
		await db.statements.update(id, { description: "y".repeat(60_000) })
	await pushDrive()
	const { text } = await call("create_matching_records", {
		title: "Errand",
		category_id: IDS.categories.groceries,
		statement_ids,
	})
	expect(text).toBe("This change is too large. Make it in smaller parts.")
	expect(app.changes).toEqual([])
})

test("MCP changes: after one that needs a newer Finpoint, a change that could depend on it is not made", async () => {
	const { call } = await connect()
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const later = { ...maker.make("record.create", { draft: purchase("Later") }), format: 2 }
	app.changes = [waiting(later)]
	expect((await call("workspace_info")).data).toMatchObject({
		held_change_ids: [later.id],
		sync: { waiting_changes: 1 },
	})
	expect((await call("create_record", { ...kopi, category_id: "made-later" })).text).toBe(
		"An earlier change waits for a newer version of Finpoint, and this one may depend on it. Ask the user to update Finpoint and let it sync.",
	)
	expect((await call("create_record", kopi)).isError).toBe(false)
	expect(app.changes.length).toBe(2)
})

test("MCP changes: one the app applies and deletes while the server reads is not missed", async () => {
	const { call } = await connect()
	const { data } = await call("create_record", kopi)
	let isSynced = false
	mcp.drive().set({
		before: async ({ path }) => {
			if (isSynced || !path.includes("/files/change-")) return
			isSynced = true
			await sync()
			await sync()
			expect(app.changes).toEqual([])
		},
	})
	const read = await call("get_record", { id: data.record.id })
	expect(isSynced).toBe(true)
	expect(read.data.record).toEqual(data.record)
	expect(read.data.sync.waiting_changes).toBe(0)
})

test("MCP changes: when an older app dropped the log, a claimed change is not shown as made", async () => {
	const { call } = await connect()
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const [claimed, free] = ["Claimed", "Free"].map(title =>
		waiting(maker.make("record.create", { draft: purchase(title) })),
	)
	if (!claimed || !free) throw new Error("No change was made.")
	claimed.appProperties = { claimed_at: NOW.toISOString() }
	app.changes = [claimed, free]
	const shown = async () => {
		const { data } = await call("search_records", { start_date: "2026-10-14" })
		return [
			data.rows.map((row: { title: string }) => row.title),
			data.sync.refused_changes.map((refusal: { message: string }) => refusal.message),
		]
	}
	expect(await shown()).toEqual([["Claimed", "Free"], []])
	const { changes: _log, ...older } = JSON.parse(folder.file?.text ?? "")
	if (folder.file) folder.file.text = JSON.stringify(older)
	expect(await shown()).toEqual([
		["Free"],
		[expect.stringContaining("this change may already have been made")],
	])
})

test("MCP changes: every waiting change is read, up to the 100 oldest the app takes at once", async () => {
	const { call } = await connect()
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	for (let i = 0; i < 103; i++) maker.make("record.create", { draft: purchase(`Waiting ${i}`) })
	app.changes = maker.changes.map(change => waiting(change))
	const { data } = await call("search_records", { query: "Waiting", limit: 100 })
	expect(data.total).toBe(100)
	expect(data.sync.waiting_changes).toBe(100)
	const titles = new Set(data.rows.map((row: { title: string }) => row.title))
	expect([titles.has("Waiting 0"), titles.has("Waiting 99")]).toEqual([true, true])
})

test("MCP changes: a Drive that changes on every read is given up on, not answered from", async () => {
	const { call } = await connect()
	await call("create_record", kopi)
	mcp.drive().set({ fault: ({ path }) => (path.includes("/files/change-") ? 404 : undefined) })
	const before = mcp.drive().requests.length
	expect((await call("workspace_info")).text).toBe(
		"Finpoint is syncing right now. Try again in a minute.",
	)
	const reads = mcp.drive().requests.slice(before)
	expect(reads.filter(({ path }) => path.includes("/files/change-")).length).toBe(3)
	mcp.drive().set({ fault: ({ path }) => (path.includes("/files/backup") ? 404 : undefined) })
	expect((await call("workspace_info")).isError).toBe(true)
})

test("MCP changes: across every tool, the only write to Drive is adding a change file", async () => {
	const { call, client } = await connect()
	const backup = folder.file?.text
	const { id } = (await call("create_record", kopi)).data.record
	const account = (await call("workspace_info")).data.accounts[0].reference
	const budget = IDS.budgets.manual
	const steps: [string, Record<string, unknown>][] = [
		["workspace_info", {}],
		["search_records", {}],
		["get_record", { id }],
		["search_statements", {}],
		["list_categories", {}],
		["list_monthly_budgets", {}],
		["update_record", { id, revision: 1, title: "Teh" }],
		["delete_record", { id, revision: 2 }],
		[
			"create_matching_records",
			{ title: "E", category_id: IDS.categories.dining, statement_ids: ["t1-s-free-1"] },
		],
		["get_statement", { id: "t1-s-rent" }],
		["list_accounts", {}],
		["list_budgets", {}],
		["get_budget", { id: budget }],
		["get_month", {}],
		["get_category_trend", {}],
		["create_statement", { account, datetime: kopi.datetime, description: "Tea", amount: -4 }],
		["update_statement", { id: IDS.statements.pending, description: "Snacks" }],
		["update_account", { account, name: "Main" }],
		["create_account", { name: "Cash" }],
		[
			"create_budget",
			{ name: "Trip", amount: 9, start_date: "2026-10-01", end_date: "2026-10-02" },
		],
		["update_budget", { id: budget, amount: 9 }],
		[
			"change_budget_records",
			{ id: budget, action: "attach", record_ids: [IDS.records.split] },
		],
		["save_monthly_budget", { name: "Gifts" }],
		["save_category", { name: "Hobbies" }],
		["delete_item", { type: "category", id: "hobbies" }],
	]
	for (const [name, input] of steps)
		expect([name, (await call(name, input)).isError]).toEqual([name, false])
	const called = new Set(["create_record", ...steps.map(([name]) => name)])
	const { tools } = await client.listTools()
	expect(tools.map(tool => tool.name).filter(name => !called.has(name))).toEqual([])
	const writes = mcp.drive().requests.filter(request => request.method !== "GET")
	expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(
		Array(14).fill("POST /upload/drive/v3/files?uploadType=multipart"),
	)
	expect(app.changes.map(file => file.name)).toEqual(
		pendingChanges().map(change => `finpoint-change-${change.id}.json`),
	)
	expect(folder.file?.text).toBe(backup as string)
})
