// What the MCP endpoint must never do: answer while it is off, repeat an account number, a card number or
// a token, or fail in a way the assistant cannot act on.
import { expect, test } from "bun:test"
import { EMPTY_LOG } from "@/core/change-files"
import { exportData } from "@/data/export-import"
import { fixture, IDS, type Row } from "../fixtures"
import { seed, workspace } from "../support/database"
import { type DriveUser, driveUser, type Fault } from "../support/drive-server"
import { mcpEndpoint } from "../support/mcp"

workspace("populated")
const mcp = mcpEndpoint()

const backup = async () => JSON.parse(JSON.stringify(await exportData()))
const userOf = (data: unknown) => driveUser(JSON.stringify(data))
const kopi = {
	title: "Kopi",
	amount: -3.2,
	datetime: "2026-10-14T09:30",
	category_id: IDS.categories.dining,
}

const post = (body: string, headers: Record<string, string> = {}) =>
	fetch(mcp.url(), {
		method: "POST",
		body,
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			authorization: "Bearer token",
			...headers,
		},
	})
const listTools = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })

test("MCP route: without its test switch, or with one that is not on this machine, every method is 404", async () => {
	for (const value of [
		undefined,
		"",
		"1",
		"https://www.googleapis.com",
		"http://127.0.0.1.example.com:80",
		"http://localhost:80",
		`${mcp.drive().origin}/elsewhere`,
		`x${mcp.drive().origin}`,
	]) {
		mcp.turnOff(value)
		for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
			const response = await fetch(mcp.url(), {
				method,
				headers: { authorization: "Bearer token" },
			})
			expect([value, method, response.status, await response.text()]).toEqual([
				value,
				method,
				404,
				"",
			])
		}
	}
	expect(mcp.drive().requests).toEqual([])
})

test("MCP route: a request without a token, from another site, or that is not one message is refused unread", async () => {
	mcp.users.set("token", userOf(await backup()))
	expect((await post(listTools)).status).toBe(200)
	const refused = async (response: Promise<Response>) => (await response).status
	expect(await refused(post(listTools, { authorization: "" }))).toBe(401)
	for (const authorization of ["Basic token", "x Bearer token", "Bearer token x", "Bearer"])
		expect(await refused(post(listTools, { authorization }))).toBe(401)
	expect(await refused(post(listTools, { origin: "https://example.com" }))).toBe(403)
	expect(await refused(post(`[${listTools}]`))).toBe(400)
	expect(await refused(post("{"))).toBe(400)
	expect(await refused(post(`{"a":"${"x".repeat(300_000)}"}`))).toBe(413)
	expect(await refused(post(listTools, { "content-type": "text/plain" }))).toBe(415)
	const read = await fetch(mcp.url(), { headers: { authorization: "Bearer token" } })
	expect([read.status, read.headers.get("allow")]).toEqual([405, "POST"])
	expect(mcp.drive().requests).toEqual([])
})

const ACCOUNT = "120456789"
const CARD_ACCOUNT = "4929-1234-5678-9019"
const CARD = "4111111111111111"
const TOKEN = "ya29.planted-secret-token"
/** Every way a planted number could show, without its last four digits. */
const PLANTED = [ACCOUNT, "120-45678-9", "120 45678 9", "4929-1234", "49291234", CARD, "4111 1111"]

/** The populated workspace with account and card numbers wherever text can hold one. */
async function planted() {
	const data = fixture("populated")
	const { accounts = [], statements = [], records = [], monthly_budgets = [] } = data.stores
	const edit = (rows: Row[], id: string, change: Row) =>
		Object.assign(rows.find(row => row.id === id) ?? {}, change)
	const rename = (from: string, to: string, name: string) => {
		edit(accounts, from, { id: to, name, origin: "imported" })
		for (const row of statements) if (row.account_id === from) row.account_id = to
	}
	rename(IDS.accounts.dbs, ACCOUNT, "DBS 120-45678-9")
	rename(IDS.accounts.uob, CARD_ACCOUNT, CARD_ACCOUNT)
	edit(statements, "t1-s-groceries", {
		description: `TRANSFER 120 45678 9 CARD ${CARD} REF 4929-1234-5678-9019`,
	})
	edit(records, IDS.records.groceries, {
		title: `Paid from ${ACCOUNT}`,
		description: "Card 4111 1111 1111 1111, order 12345678901234",
		people: [`Owner of ${ACCOUNT}`, IDS.accounts.revolut],
	})
	edit(monthly_budgets, IDS.monthlyBudgets.daily, { name: `Daily ${ACCOUNT}` })
	await seed(data)
	const text = await backup()
	text.changes = {
		...EMPTY_LOG,
		refused: [
			{
				id: "x",
				time: "2026-10-14T00:00:00.000Z",
				operation: "record.update",
				message: `Still used by ${ACCOUNT}.`,
				refused_at: new Date().toISOString(),
			},
		],
	}
	return userOf(text)
}

function expectNoneIn(said: string[], secrets: string[]) {
	for (const secret of secrets)
		expect([secret, said.filter(text => text.includes(secret))]).toEqual([secret, []])
}

test("MCP privacy: planted account numbers, card numbers and tokens are in no answer, error or log line", async () => {
	const user = await planted()
	const { call } = await mcp.connect(TOKEN, user)
	const said: string[] = []
	const ask = async (name: string, input: object = {}) => {
		const answer = await call(name, { ...input })
		said.push(answer.text)
		return answer
	}
	const { accounts } = (await ask("workspace_info")).data
	expect(accounts.map((a: Row) => [a.reference, a.name])).toEqual([
		["1-6789", "DBS XXXX6789"],
		["2-9019", "XXXX-XXXX-XXXX-9019"],
		["3-olut", "Vault"],
	])
	const id = IDS.records.groceries
	const { record } = (await ask("get_record", { id })).data
	expect(record).toMatchObject({
		title: "Paid from XXXX6789",
		description: "Card XXXX1111, order 12345678901234",
		people: ["Owner of XXXX6789", IDS.accounts.revolut],
	})
	expect(record.statements[0].description).toBe(
		"TRANSFER XXXX6789 CARD XXXX1111 REF XXXX-XXXX-XXXX-9019",
	)
	await ask("search_records", { limit: 100 })
	await ask("search_statements", { limit: 100 })
	await ask("search_statements", { account: "1-6789" })
	await ask("list_categories")
	await ask("list_monthly_budgets")
	await ask("create_record", { ...kopi, statements: [{ id: "t1-s-free-1", amount: -6.8 }] })
	await ask("update_record", { id, revision: 9, title: "x" })
	await ask("create_record", { ...kopi, category_id: "none" })
	await ask("get_record", { id: "none" })
	await ask("search_records", { limit: "many" })
	const edited = await ask("update_record", { id, revision: 1, amount: -80 })
	await ask("delete_record", { id, revision: edited.data.record.revision })

	const faults: Fault[] = [
		() => 401,
		() => 403,
		() => 500,
		() => "hang up",
		({ path }) => (path.includes("alt=media") ? 500 : undefined),
		({ method }) => (method === "POST" ? 503 : undefined),
	]
	for (const fault of faults) {
		mcp.drive().set({ fault })
		expect((await ask("create_record", kopi)).isError).toBe(true)
	}
	mcp.drive().set({ fault: () => undefined })
	const { text = "" } = user.file ?? {}
	for (const broken of [text.slice(0, -40), text.replace("[", "{")]) {
		if (user.file) user.file.text = broken
		expect((await ask("workspace_info")).isError).toBe(true)
	}

	expect(mcp.logged.length).toBeGreaterThan(0)
	expect(mcp.logged.filter(line => !/^mcp: [a-z ]+( \(\d+\))?$/.test(line))).toEqual([])
	expectNoneIn([...said, ...mcp.logged], [...PLANTED, TOKEN])
})

test("MCP privacy: text read with its numbers masked and sent back keeps the numbers in the app", async () => {
	const user = await planted()
	const { call } = await mcp.connect("token", user)
	const id = IDS.records.groceries
	const { record } = (await call("get_record", { id })).data
	await call("update_record", {
		id,
		revision: 1,
		title: `${record.title} today`,
		description: record.description,
		people: record.people,
	})
	const { draft } = JSON.parse(user.changes[0]?.text ?? "").input
	expect(draft).toMatchObject({
		title: `Paid from ${ACCOUNT} today`,
		description: "Card 4111 1111 1111 1111, order 12345678901234",
		people: [`Owner of ${ACCOUNT}`, IDS.accounts.revolut],
	})
})

test("MCP failures: a backup it cannot use is refused with what the user can do", async () => {
	const current = await backup()
	const old = structuredClone(current)
	old.version = 9
	for (const row of old.tables.records) {
		row.location = row.location_id && "Bedok"
		row.to_location = null
		delete row.location_id
		delete row.to_location_id
	}
	const huge = `{"padding":"${"x".repeat(26 * 1024 * 1024)}"}`
	const file = (text: string | null): DriveUser => ({
		...driveUser(text ?? ""),
		...(text === null && { file: null }),
	})
	const unreadable = "The Finpoint backup in Google Drive could not be read."
	const orphan = structuredClone(current)
	orphan.tables.accounts = []
	const cases: [string, DriveUser, string][] = [
		["broken", file('{"app":"finpoint"'), unreadable],
		["another file", file("[]"), unreadable],
		["null", file("null"), unreadable],
		["missing rows", userOf(orphan), unreadable],
		[
			"newer",
			userOf({ ...current, version: 99 }),
			"This Finpoint backup is from a newer version",
		],
		["old", userOf(old), "This Finpoint backup is from an old version"],
		["huge", file(huge), "This Finpoint workspace is too large"],
		["none", file(null), "There is no Finpoint backup in Google Drive yet."],
		["off", { ...userOf(current), connection: null }, "AI assistants are turned off"],
		["bad zone", driveUser("{}", "Mars/Base"), "Finpoint's AI assistant setting could not"],
		["bad setting", { ...userOf(current), connection: "{" }, "Finpoint's AI assistant setting"],
	]
	for (const [label, user, message] of cases) {
		const { call } = await mcp.connect(label.replaceAll(" ", "-"), user)
		const { isError, text } = await call("workspace_info")
		expect([label, isError, text.startsWith(message)]).toEqual([label, true, true])
	}
})

test("MCP failures: while assistants are off, the backup is never downloaded", async () => {
	const { call } = await mcp.connect("token", { ...userOf(await backup()), connection: null })
	await call("search_records")
	await call("create_record", kopi)
	expect(mcp.drive().requests.length).toBe(2)
	expect(mcp.drive().requests.every(({ path }) => path.includes("finpoint-mcp.json"))).toBe(true)
})

test("MCP failures: a Drive error says what to do, and an unconfirmed change says it may exist", async () => {
	const { call } = await mcp.connect("token", userOf(await backup()))
	const with_ = async (fault: Fault, name = "workspace_info", input: object = {}) => {
		mcp.drive().set({ fault })
		return (await call(name, { ...input })).text
	}
	const again = "Google Drive did not answer the request. Try again in a minute."
	const expired =
		"Google no longer accepts Finpoint's sign-in. Ask the user to connect this assistant to Finpoint again."
	expect(await with_(() => 401)).toBe(expired)
	expect(await with_(() => 429)).toBe(again)
	expect(await with_(() => "hang up")).toBe(again)
	const onWrite =
		(answer: number | "hang up") =>
		({ method }: { method: string }) =>
			method === "POST" ? answer : undefined
	expect(await with_(onWrite(403), "create_record", kopi)).toBe(again)
	for (const answer of [500, "hang up"] as const)
		expect(await with_(onWrite(answer), "create_record", kopi)).toStartWith(
			"Google Drive did not confirm this change",
		)
	expect(mcp.logged).toEqual([
		"mcp: drive (401)",
		"mcp: drive (429)",
		"mcp: drive (0)",
		"mcp: drive (403)",
		"mcp: drive (500)",
		"mcp: drive (0)",
	])
})

test("MCP failures: unreadable and hostile change files are passed over, and count towards the limit", async () => {
	const user = userOf(await backup())
	const file = (id: string, name: string, text: string) => ({
		id,
		name: `finpoint-change-${name}.json`,
		createdTime: "2026-10-14T00:00:00.000Z",
		text,
	})
	const uuid = "00000000-0000-4000-8000-000000000001"
	const hostile = {
		format: 1,
		id: uuid,
		time: "2026-10-14T00:00:00.000Z",
		base: "SGD",
		operation: "__proto__",
		input: { __proto__: { polluted: true } },
	}
	user.changes = [
		file("change-a", "not-an-id", "{}"),
		file("change-b", uuid, JSON.stringify(hostile)),
		file("change-c", uuid.replace("1", "2"), "x".repeat(200_000)),
	]
	const { call } = await mcp.connect("token", user)
	const { data } = await call("workspace_info")
	expect([data.records, data.sync.waiting_changes]).toEqual([15, 1])
	expect(({} as Row).polluted).toBeUndefined()
})

test("MCP failures: hostile tool input is refused, and changes nothing", async () => {
	const user = userOf(await backup())
	const { call } = await mcp.connect("token", user)
	for (const [name, input] of [
		["create_record", { ...kopi, amount: "1e999" }],
		["create_record", { ...kopi, amount: 1e300 }],
		["create_record", { ...kopi, title: "x".repeat(5000) }],
		["create_record", { ...kopi, revision: 7 }],
		["create_record", { ...kopi, currency: "XYZ", native_amount: 1 }],
		["create_record", { ...kopi, statements: Array(51).fill({ id: "a", amount: 1 }) }],
		["create_record", { ...kopi, statements: [{ id: "__proto__", amount: 1 }] }],
		["create_record", { ...kopi, location: "a, b, c, d, e, f" }],
		[
			"create_matching_records",
			{ title: "a", category_id: "b", statement_ids: Array(51).fill("a") },
		],
		["update_record", { id: "__proto__", revision: 1, title: "x" }],
		["update_record", { id: IDS.records.zero, revision: 1.5, title: "x" }],
		["delete_record", { id: ["t1-r-zero"], revision: 1 }],
		["search_records", { start_date: "2026-02-31" }],
		["search_records", { offset: -1 }],
		["list_monthly_budgets", { month: "2026-13" }],
		["get_record", {}],
	] as const)
		expect([name, input, (await call(name, { ...input })).isError]).toEqual([name, input, true])
	expect(user.changes).toEqual([])
	expect(mcp.logged).toEqual([])
})
