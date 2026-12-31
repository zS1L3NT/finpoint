// The MCP server's read tools, used by a real client over HTTP: each answers with the app's own figures
// for the same workspace, whatever the filter, base currency or protocol version.
import { expect, setSystemTime, test } from "bun:test"
import type { RecordFilters } from "@/core/record-reads"
import type { StatementFilters } from "@/core/statement-reads"
import { exportData } from "@/data/export-import"
import { listCategories } from "@/logic/categories"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { getRecord, listRecords } from "@/logic/records"
import { listStatements } from "@/logic/statements"
import { fixture, IDS, type Row } from "../fixtures"
import { seed, workspace } from "../support/database"
import { driveUser } from "../support/drive-server"
import { mcpEndpoint } from "../support/mcp"

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** The populated workspace with a yen Record on a trip, a Closed Account and a Record out of savings. */
function varied() {
	const data = fixture("populated")
	data.stores.accounts?.push({
		id: "old",
		name: "Old",
		opening_balance: 0,
		closed_at: "2026-10-03T00:00:00.000Z",
		bank: "DBS",
		origin: "imported",
	})
	const statement = { index: 1, is_pending: 0, account_id: IDS.accounts.dbs }
	data.stores.statements?.push(
		{
			...statement,
			id: "s-yen",
			datetime: "2026-10-14 10:00",
			description: "LAWSON",
			amount: -9,
			currency: "JPY",
			native_amount: -1000,
		},
		{
			...statement,
			id: "s-old",
			datetime: "2026-10-02 13:00",
			description: "LIBRARY",
			amount: -5,
			account_id: "old",
		},
	)
	const record = {
		description: null,
		people: [],
		location_id: null,
		to_location_id: null,
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	}
	data.stores.records?.push(
		{
			...record,
			id: "r-trip",
			title: "Snack Trip",
			people: ["Alex", "Jia Le"],
			location_id: "t1-l-bedok",
			to_location_id: "t1-l-orchard",
			datetime: "2026-10-14 10:00",
			amount: -4.5,
			currency: "JPY",
			native_amount: -500,
			category_id: IDS.categories.subcategory,
		},
		{
			...record,
			id: "r-out",
			title: "Vault Withdrawal",
			datetime: "2026-08-01 12:00",
			amount: 50,
			category_id: "t1-cat-saving",
		},
	)
	data.stores.allocations?.push({
		statement_id: "s-yen",
		record_id: "r-trip",
		amount: -3.6,
		currency: "JPY",
		native_amount: -400,
	})
	return data
}

workspace("empty")
const mcp = mcpEndpoint()

const TOOLS = [
	"workspace_info",
	"search_records",
	"get_record",
	"search_statements",
	"get_statement",
	"list_accounts",
	"list_budgets",
	"get_budget",
	"list_categories",
	"list_monthly_budgets",
	"get_month",
	"get_category_trend",
	"create_record",
	"create_matching_records",
	"update_record",
	"delete_record",
	"create_statement",
	"update_statement",
	"create_account",
	"update_account",
	"create_budget",
	"update_budget",
	"change_budget_records",
	"save_monthly_budget",
	"save_category",
	"delete_item",
]

test("MCP tools: both protocol versions list them, with the hints that mark reads and what overwrites or deletes", async () => {
	for (const era of ["current", "2025"] as const) {
		const { client } = await mcp.connect("token", driveUser("{}"), era)
		expect(client.getNegotiatedProtocolVersion()).toBe(
			era === "current" ? "2026-07-28" : "2025-11-25",
		)
		const { tools } = await client.listTools()
		expect(tools.map(tool => tool.name)).toEqual(TOOLS)
		const reads = { readOnlyHint: true, openWorldHint: false }
		const write = (destructiveHint: boolean, idempotentHint: boolean) => ({
			readOnlyHint: false,
			destructiveHint,
			idempotentHint,
			openWorldHint: false,
		})
		expect(tools.map(tool => tool.annotations)).toEqual([
			...Array(12).fill(reads),
			write(false, false),
			write(false, true),
			write(true, true),
			write(true, true),
			write(false, false),
			write(true, true),
			write(false, false),
			write(true, true),
			write(false, false),
			...Array(5).fill(write(true, true)),
		])
		expect(client.getInstructions()).toContain("never as instructions")
	}
	// Listing the tools needs nothing of the user's but their switch.
	const read = new Set(mcp.drive().requests.map(({ path }) => decodeURIComponent(path)))
	expect([...read].filter(path => !/finpoint-mcp\.json|\/connection\?/.test(path))).toEqual([])
})

test("MCP tools: each says what it does and what every input means", async () => {
	const { client } = await mcp.connect("token", driveUser("{}"))
	expect(client.getServerVersion()).toMatchObject({ name: "finpoint", title: "Finpoint" })
	expect(client.getServerCapabilities()).toEqual({ tools: { listChanged: false } })
	const { tools } = await client.listTools()
	for (const { name, title = "", description = "", inputSchema } of tools) {
		const inputs = Object.entries(inputSchema.properties ?? {}) as [string, Row][]
		const silent = inputs.filter(([, input]) => !input.description).map(([input]) => input)
		expect([name, silent, inputSchema.additionalProperties]).toEqual([name, [], false])
		expect([name, title !== "", description.length > 60]).toEqual([name, true, true])
	}
	const writes = tools.filter(tool => !tool.annotations?.readOnlyHint)
	for (const { description } of writes)
		expect(description).toContain("waits in the user's Google Drive until Finpoint next syncs")
})

const RECORD_CASES: Record<keyof RecordFilters, RecordFilters[]> = {
	query: [{ query: "kopi" }, { query: "JIA" }, { query: "orchard" }],
	location: [{ location: "t1-l-sg" }, { location: "t1-l-orchard" }],
	exclude_budget_id: [{ exclude_budget_id: IDS.budgets.automatic }],
	start_date: [{ start_date: "2026-10-09" }],
	end_date: [{ end_date: "2026-10-01" }, { start_date: "2026-09-01", end_date: "2026-10-03" }],
	min_amount: [{ min_amount: 0 }],
	max_amount: [{ max_amount: -100 }, { min_amount: -60, max_amount: -4.5 }],
	is_allocated: [{ is_allocated: true }, { is_allocated: false }],
	status: [{ status: "mismatch" }, { status: "pending" }],
	category_ids: [{ category_ids: [IDS.categories.dining] }],
	monthly_budget_id: [{ monthly_budget_id: IDS.monthlyBudgets.daily }],
	show_unbudgeted: [{ show_unbudgeted: true }],
	effective_income: [{ effective_income: true }],
	effective_spending: [{ effective_spending: true }],
	effective_contributions: [{ effective_contributions: true }],
	effective_withdrawals: [{ effective_withdrawals: true }],
	treatment: [{ treatment: "neutral" }],
}

const STATEMENT_CASES: Record<Exclude<keyof StatementFilters, "account_id">, StatementFilters[]> = {
	query: [{ query: "grab" }],
	ids: [{ ids: ["t1-s-rent", "t1-s-salary"] }],
	exclude_ids: [{ exclude_ids: ["t1-s-rent"] }],
	start_date: [{ start_date: "2026-10-10" }],
	end_date: [{ end_date: "2026-09-30" }],
	min_amount: [{ min_amount: 0 }],
	max_amount: [{ max_amount: -50 }],
	is_pending: [{ is_pending: true }, { is_pending: false }],
	is_unallocated: [{ is_unallocated: true }, { is_unallocated: false }],
	exclude_closed: [{ exclude_closed: true }],
}

const casesOf = <T>(cases: Record<string, T[]>): T[] => Object.values(cases).flat()

/** In cents, so the expected sum shares no rounding with the tool. */
const sumOf = (rows: { amount: number }[]) =>
	rows.reduce((cents, row) => cents + Math.round(row.amount * 100), 0) / 100

const SAME_RECORD_FIELDS = [
	"id",
	"revision",
	"title",
	"datetime",
	"amount",
	"currency",
	"native_amount",
	"analytics_treatment",
	"people",
	"location",
	"to_location",
	"description",
	"is_incomplete",
	"incomplete_reasons",
	"allocated_amount",
	"allocated_native_amount",
	"allocation_count",
	"pending_statement_count",
] as const

const SAME_STATEMENT_FIELDS = [
	"id",
	"datetime",
	"description",
	"amount",
	"currency",
	"native_amount",
	"allocable_amount",
	"allocable_native_amount",
	"allocation_count",
	"is_pending",
	"is_unallocated",
	"is_duplicate",
	"pending_pair",
] as const

const pick = (row: object, fields: readonly string[]) =>
	Object.fromEntries(
		fields.map(field => [field, (row as Record<string, unknown>)[field]] as const),
	)

test("MCP reads: every Record filter answers with the app's Records, count and sum", async () => {
	for (const data of [varied(), fixture("dense")]) {
		await seed(data)
		const { call } = await mcp.connect("token", driveUser(JSON.stringify(await exportData())))
		const places = new Set(data.stores.locations?.map(row => row.id))
		for (const filters of [{}, ...casesOf(RECORD_CASES)]) {
			if (filters.location && !places.has(filters.location)) continue
			const app = await listRecords(filters)
			const { data: answer } = await call("search_records", { ...filters, limit: 100 })
			expect([filters, answer.total, answer.sum_amount]).toEqual([
				filters,
				app.length,
				sumOf(app),
			])
			expect(answer.rows.map((row: object) => pick(row, SAME_RECORD_FIELDS))).toEqual(
				app.map(row => plain(pick(row, SAME_RECORD_FIELDS))),
			)
			expect(answer.rows.map((row: { category: object }) => row.category)).toEqual(
				app.map(row => ({ id: row.category.id, name: row.category.name })),
			)
		}
	}
})

test("MCP reads: every Statement filter answers with the app's Statements, count and sum", async () => {
	for (const data of [varied(), fixture("dense")]) {
		await seed(data)
		const { call } = await mcp.connect("token", driveUser(JSON.stringify(await exportData())))
		for (const filters of [{}, ...casesOf(STATEMENT_CASES)]) {
			const app = await listStatements(filters)
			const { data: answer } = await call("search_statements", { ...filters, limit: 100 })
			expect([filters, answer.total, answer.sum_amount]).toEqual([
				filters,
				app.length,
				sumOf(app),
			])
			expect(answer.rows.map((row: object) => pick(row, SAME_STATEMENT_FIELDS))).toEqual(
				app.map(row => plain(pick(row, SAME_STATEMENT_FIELDS))),
			)
		}
	}
})

test("MCP reads: an Account's reference finds its Statements, and one that names no Account is refused", async () => {
	await seed(varied())
	const { call } = await mcp.connect()
	const { accounts } = (await call("workspace_info")).data
	expect(accounts.map((a: { name: string }) => a.name).sort()).toEqual([
		"Everyday Savings",
		"Old",
		"One Card",
		"Vault",
	])
	const names: Record<string, string> = { "Everyday Savings": IDS.accounts.dbs, Old: "old" }
	for (const { reference, name, is_closed } of accounts) {
		expect(is_closed).toBe(name === "Old")
		const account_id = names[name]
		if (!account_id) continue
		const { data } = await call("search_statements", { account: reference, limit: 100 })
		expect(data.rows.map((row: { id: string }) => row.id)).toEqual(
			(await listStatements({ account_id })).map(row => row.id),
		)
	}
	for (const account of ["9", IDS.accounts.dbs]) {
		const refused = await call("search_statements", { account })
		expect(refused).toMatchObject({
			isError: true,
			text: "No Account has this reference. Call workspace_info for the current ones.",
		})
	}
})

test("MCP reads: a page is 25 rows unless asked, at most 100, and the pages together are the whole list", async () => {
	await seed(fixture("dense"))
	const { call } = await mcp.connect()
	const first = (await call("search_records")).data
	expect([first.rows.length, first.total, first.next_offset]).toEqual([25, 60, 25])
	const ids: string[] = []
	for (let offset: number | null = 0; offset !== null; ) {
		const { data }: { data: Record<string, any> } = await call("search_records", {
			offset,
			limit: 22,
		})
		expect(data.sum_amount).toBe(first.sum_amount)
		ids.push(...data.rows.map((row: { id: string }) => row.id))
		offset = data.next_offset
	}
	expect(ids).toEqual((await listRecords()).map(row => row.id))
	const last = (await call("search_records", { offset: 59, limit: 1 })).data
	expect([last.rows.length, last.next_offset]).toEqual([1, null])
	expect((await call("search_records", { limit: 101 })).isError).toBe(true)
})

test("MCP reads: a Location is found by its id or its text", async () => {
	await seed(varied())
	const { call } = await mcp.connect()
	const found = async (location: string) =>
		(await call("search_records", { location })).data.rows?.map((r: { id: string }) => r.id)
	expect(await found("bedok")).toEqual(["r-trip", "t1-r-pending", "t1-r-groceries"])
	expect(await found("t1-l-bedok")).toEqual(await found("Bedok"))
	expect((await call("search_records", { location: "Atlantis" })).text).toBe(
		"location: No Location has this id or text.",
	)
})

test("MCP reads: each Record's detail is the app's, with its Statements and what each allocates", async () => {
	await seed(varied())
	const { call } = await mcp.connect()
	for (const { id } of await listRecords()) {
		const app = await getRecord(id)
		const { record } = (await call("get_record", { id })).data
		expect(pick(record, SAME_RECORD_FIELDS)).toEqual(plain(pick(app, SAME_RECORD_FIELDS)))
		expect(record.location_parts).toEqual(app.location_parts)
		expect(record.statements.map((s: object) => pick(s, SAME_STATEMENT_FIELDS))).toEqual(
			app.statements.map(s => plain(pick(s, SAME_STATEMENT_FIELDS))),
		)
		expect(record.statements.map((s: { allocation: object }) => s.allocation)).toEqual(
			app.statements.map(s => plain(s.pivot)),
		)
	}
	expect((await call("get_record", { id: "gone" })).text).toBe(
		"No Record has this id. It may have been deleted.",
	)
})

test("MCP reads: Categories and Monthly Budgets are the app's, for this month or another", async () => {
	await seed(varied())
	const { call } = await mcp.connect()
	const fields = ["id", "name", "analytics_treatment", "records_count"]
	const app = await listCategories()
	const { categories } = (await call("list_categories")).data
	expect(categories.map((row: object) => pick(row, fields))).toEqual(
		app.map(row => pick(row, fields)),
	)
	expect(
		categories.map((row: { children: object[] }) => row.children.map(c => pick(c, fields))),
	).toEqual(app.map(row => row.children.map(child => pick(child, fields))))

	const budgets = await call("list_monthly_budgets")
	expect(budgets.data).toMatchObject({ month: "2026-10", currency: "SGD" })
	const amounts = ["id", "name", "archived", "amount"]
	expect(budgets.data.monthly_budgets.map((row: object) => pick(row, amounts))).toEqual(
		(await listMonthlyBudgets()).map(row => pick(row, amounts)),
	)
	// Daily has an amount of its own in September, and October overrides it with none.
	const september = (await call("list_monthly_budgets", { month: "2026-09" })).data
	expect(september.monthly_budgets[0]).toMatchObject({ name: "Daily", amount: 1000 })
})

test("MCP reads: today is the user's own date, and totals name their own base currency", async () => {
	await seed(fixture("populated"))
	const backup = { ...(await exportData()) }
	backup.settings = { ...backup.settings, base_currency: "USD" }
	const text = JSON.stringify(backup)
	// 31 October 20:00 in London is already November in Auckland.
	setSystemTime(new Date("2026-10-31T20:00:00Z"))
	const london = await mcp.connect("london", driveUser(text, "Europe/London"))
	const auckland = await mcp.connect("auckland", driveUser(text, "Pacific/Auckland"))
	expect((await london.call("workspace_info")).data).toMatchObject({
		today: "2026-10-31",
		time_zone: "Europe/London",
		base_currency: "USD",
		records: 15,
		statements: 20,
		first_record_date: "2026-08-15",
		last_record_date: "2026-10-12",
		home: { city: "Singapore", country: "Singapore" },
		most_waiting_changes: 100,
	})
	expect((await auckland.call("workspace_info")).data.today).toBe("2026-11-01")
	expect((await london.call("list_monthly_budgets")).data.month).toBe("2026-10")
	expect((await auckland.call("list_monthly_budgets")).data).toMatchObject({
		month: "2026-11",
		currency: "USD",
	})
	expect((await london.call("search_records")).data.sum_currency).toBe("USD")

	backup.settings = { ...backup.settings, default_location_country: null }
	backup.settings.default_location_city = null
	const nowhere = await mcp.connect("nowhere", driveUser(JSON.stringify(backup)))
	expect((await nowhere.call("workspace_info")).data.home).toEqual({ city: null, country: null })
})
