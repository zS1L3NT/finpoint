// The MCP endpoint in the production bundle: off on the site as it ships, and, with its test switch and a
// fake Drive, many made-up users at once each getting only their own data. No browser page is involved.
import { spawn } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "@playwright/test"
import { EXPORT_VERSION } from "@/core/backup"
import { CURRENCIES } from "@/core/currencies"
import { DEFAULT_SETTINGS } from "@/core/settings"
import { fixture, IDS } from "../fixtures"
import { driveServer, driveUser } from "../support/drive-server"
import { mcpClient } from "../support/mcp-client"
import { CHECKOUT, PORT_BASE, PRODUCTION } from "../support/servers"

test.skip(!PRODUCTION, "What ships is the production bundle.")
test.skip(({ isMobile }) => isMobile, "Nothing here depends on the screen.")

test("MCP route: the site as it ships answers 404 to every method, with a token or without", async ({
	request,
}) => {
	for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])
		for (const headers of [undefined, { authorization: "Bearer token" }]) {
			const response = await request.fetch("/api/mcp", { method, headers })
			expect([method, response.status()]).toEqual([method, 404])
		}
})

test("MCP route: none of its code is in what the browser downloads", () => {
	const folder = join(CHECKOUT, ".next", "static")
	const scripts = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(file =>
		file.endsWith(".js"),
	)
	expect(scripts.length).toBeGreaterThan(10)
	const holding = scripts.filter(file =>
		/modelcontextprotocol|finpoint-mcp|search_statements/.test(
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
const LANES = 2
const ROUNDS = 6
const CALLS = 8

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

async function mcpSite(drive: string) {
	const port = PORT_BASE + 3
	const url = `http://127.0.0.1:${port}/api/mcp`
	const output: string[] = []
	const site = spawn(
		process.execPath,
		[
			"node_modules/next/dist/bin/next",
			"start",
			"--hostname",
			"127.0.0.1",
			"--port",
			`${port}`,
		],
		{ cwd: CHECKOUT, env: { ...process.env, FINPOINT_MCP_TEST_DRIVE: drive } },
	)
	for (const stream of [site.stdout, site.stderr])
		stream.on("data", (chunk: Buffer) => output.push(chunk.toString()))
	await expect
		.poll(
			() =>
				fetch(url).then(
					response => response.status,
					() => 0,
				),
			{ timeout: 30_000 },
		)
		.toBe(401)
	return {
		url,
		output,
		stop: async () => {
			const stopped = new Promise(resolve => site.once("exit", resolve))
			site.kill()
			await stopped
		},
	}
}

test("MCP users: over 1,000 requests from many users at once, no answer holds another user's data", async () => {
	test.setTimeout(240_000)
	const users = ZONES.map((_, index) => madeUpUser(index))
	const drive = await driveServer(new Map(users.map(user => [user.token, user.drive])))
	let turn = 0
	// Uneven answers from Drive, so requests overtake each other.
	const uneven = () => new Promise<void>(resolve => setTimeout(resolve, (turn++ * 7) % 23))
	drive.set({ before: uneven })
	const site = await mcpSite(drive.origin)
	const wrong: unknown[] = []
	let answers = 0

	async function lane(user: (typeof users)[number], number: number) {
		const { call, close } = await mcpClient(
			site.url,
			user.token,
			number % 2 ? "current" : "2025",
		)
		const ask = async (name: string, input: Record<string, unknown>, own: object) => {
			const { text, data } = await call(name, input)
			answers++
			const marks = new Set(text.match(/user-\d\d/g))
			const isOwn = marks.size === 1 && marks.has(user.mark)
			const differs = Object.entries(own).filter(([field, value]) => data[field] !== value)
			if (!isOwn || differs.length)
				wrong.push([user.mark, name, [...marks], differs, text.slice(0, 200)])
			return data
		}
		for (let round = 0; round < ROUNDS; round++) {
			await ask("workspace_info", {}, { base_currency: user.currency, time_zone: user.zone })
			const mine = { sum_currency: user.currency }
			await ask(
				"search_records",
				{ query: "Monthly Salary" },
				{ ...mine, total: 1, sum_amount: user.salary },
			)
			await ask("search_statements", { limit: 5 }, { ...mine, total: 20 })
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
		}
		await close()
	}

	try {
		await Promise.all(
			users.flatMap(user => Array.from({ length: LANES }, (_, number) => lane(user, number))),
		)
	} finally {
		await site.stop()
		await drive.close()
	}
	expect(wrong).toEqual([])
	expect(answers).toBe(ZONES.length * LANES * ROUNDS * CALLS)
	expect(answers).toBeGreaterThan(1000)
	for (const { mark, drive: folder } of users) {
		expect(folder.changes.length).toBe(LANES * ROUNDS * 2)
		const marks = new Set(folder.changes.flatMap(({ text }) => text.match(/user-\d\d/g)))
		expect([...marks]).toEqual([mark])
	}
	expect(site.output.join("")).not.toMatch(/user-\d\d|mcp:/)
})
