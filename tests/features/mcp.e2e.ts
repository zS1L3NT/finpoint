// The MCP server in the production bundle: off on the site as it ships, and, with a key and a fake Google,
// a real client signing in, refreshing and connecting again, and many made-up users at once each getting
// only their own data. No browser page is involved.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import { EXPORT_VERSION } from "@/core/backup"
import { CURRENCIES } from "@/core/currencies"
import { DEFAULT_SETTINGS } from "@/core/settings"
import { fixture, IDS } from "../fixtures"
import { driveServer, driveUser } from "../support/drive-server"
import { MUST_SIGN_IN, signedInClient } from "../support/mcp-client"
import { mcpSite, SITE_KEY } from "../support/mcp-site"
import { CHECKOUT, PRODUCTION } from "../support/servers"
import { APP, DOCUMENT } from "../support/sign-in"

test.skip(!PRODUCTION, "What ships is the production bundle.")
test.skip(({ isMobile }) => isMobile, "Nothing here depends on the screen.")

const ADDRESSES = [
	"/api/mcp",
	"/api/mcp/connect",
	"/api/mcp/callback",
	"/api/mcp/token",
	"/connect",
	"/.well-known/oauth-authorization-server",
	"/.well-known/oauth-protected-resource/api/mcp",
]

test("MCP route: the site as it ships answers 404 at every address to every method, with a token or without", async ({
	request,
}) => {
	for (const address of ADDRESSES)
		for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
			for (const headers of [undefined, { authorization: "Bearer token" }]) {
				const response = await request.fetch(address, { method, headers })
				expect([address, method, response.status()]).toEqual([address, method, 404])
			}
	// The service worker saves every page it lists, and would fail to install over this 404.
	expect(await (await request.get("/sw.js")).text()).not.toContain('"/connect"')
})

test("MCP route: a malformed key leaves it off, with one line in the log", async () => {
	const site = await mcpSite("", { MCP_TOKEN_KEY: SITE_KEY.slice(2) })
	try {
		for (const address of [...ADDRESSES, ...ADDRESSES])
			expect([address, (await fetch(`${site.origin}${address}`)).status]).toEqual([
				address,
				404,
			])
	} finally {
		await site.stop()
	}
	const lines = site.output.join("").split("\n")
	expect(lines.filter(line => /mcp/i.test(line))).toEqual([
		"mcp: off, because MCP_TOKEN_KEY is not 32 bytes as hex",
	])
	expect(lines.join("\n")).not.toContain(SITE_KEY.slice(2, 20))
})

test("MCP route: none of its code is in what the browser downloads", () => {
	const folder = join(CHECKOUT, ".next", "static")
	const scripts = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(file =>
		file.endsWith(".js"),
	)
	expect(scripts.length).toBeGreaterThan(10)
	const holding = scripts.filter(file =>
		/modelcontextprotocol|finpoint-mcp-|search_statements|invalid_grant|MCP_TOKEN_KEY/.test(
			readFileSync(join(folder, file), "utf8"),
		),
	)
	expect(holding).toEqual([])
})

const ZONES = [
	"Asia/Singapore",
	"Europe/London",
	"America/New_York",
	"Pacific/Auckland",
	"Asia/Tokyo",
	"Australia/Perth",
	"America/Los_Angeles",
	"Asia/Kolkata",
	"Europe/Paris",
	"Africa/Cairo",
	"America/Sao_Paulo",
	"Asia/Dubai",
]
test("MCP sign-in: a real client finds the sign-in, connects, refreshes, and connects again after the switch changes", async () => {
	const [user] = [madeUpUser(0)]
	const drive = await driveServer(new Map([[user.token, user.drive]]))
	drive.google.documents.set(APP.id, DOCUMENT)
	const site = await mcpSite(drive.origin)
	const kinds = () => drive.google.asked.splice(0).map(({ kind }) => kind)
	try {
		for (const era of ["current", "2025"] as const) {
			const app = await signedInClient(site.url, user.token, era)
			expect((await app.call("workspace_info")).data.time_zone).toBe(user.zone)
			expect(kinds()).toEqual(["sign in", "code"])
			const first = app.kept.tokens
			app.endAccess()
			expect((await app.call("workspace_info")).isError).toBe(false)
			expect(kinds()).toEqual(["refresh"])
			expect(app.kept.tokens?.refresh_token).not.toBe(first?.refresh_token)

			// Turned off, the assistant hears why; turned on again, it has to connect again.
			const { connection } = user.drive
			user.drive.connection = null
			expect((await app.call("workspace_info")).text).toContain("turned off in Finpoint")
			user.drive.connection = driveUser("", user.zone).connection
			expect((await app.call("workspace_info")).text).toBe(MUST_SIGN_IN)
			expect(kinds()).toEqual(["refresh", "sign in"])
			await app.close()
			const again = await signedInClient(site.url, user.token, era)
			expect((await again.call("workspace_info")).isError).toBe(false)
			expect(kinds()).toEqual(["sign in", "code"])
			await again.close()
			user.drive.connection = connection
		}
		user.drive.connection = null
		await expect(signedInClient(site.url, user.token)).rejects.toThrow(
			"AI assistants are turned off in Finpoint.",
		)
	} finally {
		await site.stop()
		await drive.close()
	}
	expect(site.output.join("")).not.toMatch(/mcp:|token-of|google-code|user-\d\d/)
})

const LANES = 2
const ROUNDS = 6
const CALLS = 17

/** A user whose every name, title and description holds their own mark, and whose salary is their own. */
function madeUpUser(index: number) {
	const mark = `user-${String(index).padStart(2, "0")}`
	const { settings: _settings, meta: _meta, ...tables } = fixture("populated").stores
	for (const table of ["accounts", "categories", "monthly_budgets", "budgets", "statement_rules"])
		for (const row of tables[table] ?? []) row.name = `${row.name} ${mark}`
	for (const row of tables.accounts ?? []) row.origin = "imported"
	for (const row of tables.statements ?? []) row.description = `${row.description} ${mark}`
	for (const row of tables.records ?? []) row.title = `${row.title} ${mark}`
	const salary = 5000 + index
	for (const row of tables.records ?? [])
		if (row.id === IDS.records.salaryIncome) row.amount = salary
	const currency = CURRENCIES[index]?.code ?? "SGD"
	const zone = ZONES[index] ?? "UTC"
	const backup = {
		app: "finpoint",
		version: EXPORT_VERSION,
		exported_at: "2026-10-15T03:00:00.000Z",
		settings: { ...DEFAULT_SETTINGS, base_currency: currency },
		tables,
	}
	return {
		mark,
		salary,
		currency,
		zone,
		token: `token-of-${mark}`,
		drive: driveUser(JSON.stringify(backup), zone),
	}
}

test("MCP users: over 1,000 requests from many users at once, no answer holds another user's data", async () => {
	test.setTimeout(240_000)
	const users = ZONES.map((_, index) => madeUpUser(index))
	const drive = await driveServer(new Map(users.map(user => [user.token, user.drive])))
	drive.google.documents.set(APP.id, DOCUMENT)
	let turn = 0
	// Uneven answers from Drive, so requests overtake each other.
	const uneven = () => new Promise<void>(resolve => setTimeout(resolve, (turn++ * 7) % 23))
	drive.set({ before: uneven })
	const site = await mcpSite(drive.origin)
	const wrong: unknown[] = []
	let answers = 0

	async function lane(user: (typeof users)[number], number: number) {
		const connect = () => signedInClient(site.url, user.token, number % 2 ? "current" : "2025")
		let app = await connect()
		const ask = async (name: string, input: Record<string, unknown>, own: object) => {
			const { text, data } = await app.call(name, input)
			answers++
			const marks = new Set(text.match(/user-\d\d/g))
			const isOwn = marks.size === 1 && marks.has(user.mark)
			const differs = Object.entries(own).filter(([field, value]) => data[field] !== value)
			if (!isOwn || differs.length)
				wrong.push([user.mark, name, [...marks], differs, text.slice(0, 200)])
			return data
		}
		for (let round = 0; round < ROUNDS; round++) {
			// Every round starts with a refresh, and one with a new sign-in.
			if (round === ROUNDS / 2) {
				await app.close()
				app = await connect()
			} else app.endAccess()
			await ask("workspace_info", {}, { base_currency: user.currency, time_zone: user.zone })
			const mine = { sum_currency: user.currency }
			await ask(
				"search_records",
				{ query: "Monthly Salary" },
				{ ...mine, total: 1, sum_amount: user.salary },
			)
			// The Statements made below are dated later.
			await ask(
				"search_statements",
				{ limit: 5, end_date: "2026-10-13" },
				{ ...mine, total: 20 },
			)
			await ask("list_categories", {}, {})
			await ask("list_monthly_budgets", {}, { currency: user.currency })
			const { record } = await ask(
				"create_record",
				{
					title: `Made by ${user.mark}`,
					amount: -1,
					datetime: "2026-10-14T09:00",
					category_id: IDS.categories.dining,
				},
				{},
			)
			const id = record?.id
			await ask("update_record", { id, revision: 1, description: `Edit ${user.mark}` }, {})
			await ask("get_record", { id }, {})

			const { accounts } = await ask("list_accounts", {}, { base_currency: user.currency })
			await ask(
				"create_statement",
				{
					account: accounts?.[0]?.reference,
					datetime: "2026-10-14T09:00",
					description: `Tea ${user.mark}`,
					amount: -1,
				},
				{},
			)
			await ask("get_statement", { id: "t1-s-rent" }, {})
			await ask("list_budgets", {}, { currency: user.currency })
			await ask("get_budget", { id: IDS.budgets.automatic }, { currency: user.currency })
			const october = { month: "2026-10" }
			const { totals } = await ask("get_month", october, {
				...october,
				currency: user.currency,
			})
			// The salary and a refund of 3.50.
			if (totals?.income !== user.salary + 3.5) wrong.push([user.mark, totals])
			await ask("get_category_trend", october, { currency: user.currency })
			await ask(
				"update_budget",
				{ id: IDS.budgets.manual, name: `Buffer ${round} ${user.mark}` },
				{},
			)
			await ask("save_category", { name: `Made ${number} ${round} ${user.mark}` }, {})
		}
		await app.close()
	}

	try {
		await Promise.all(
			users.flatMap(user =>
				Array.from({ length: LANES }, (_, number) =>
					// Reaching another user's Drive can also end in a refusal, since the switch there differs.
					lane(user, number).catch(cause => wrong.push([user.mark, String(cause)])),
				),
			),
		)
	} finally {
		await site.stop()
		await drive.close()
	}
	expect(wrong).toEqual([])
	expect(answers).toBe(ZONES.length * LANES * ROUNDS * CALLS)
	expect(answers).toBeGreaterThan(1000)
	const asked = (kind: string) => drive.google.asked.filter(sent => sent.kind === kind).length
	const lanes = ZONES.length * LANES
	expect([asked("sign in"), asked("code")]).toEqual([lanes * 2, lanes * 2])
	expect(asked("refresh")).toBeGreaterThanOrEqual(lanes * (ROUNDS - 1))
	for (const { mark, drive: folder } of users) {
		expect(folder.changes.length).toBe(LANES * ROUNDS * 5)
		const marks = new Set(folder.changes.flatMap(({ text }) => text.match(/user-\d\d/g)))
		expect([...marks]).toEqual([mark])
	}
	expect(site.output.join("")).not.toMatch(/user-\d\d|mcp:/)
})
