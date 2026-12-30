// The MCP endpoint for the domain tests: the route itself behind a local HTTP server, reading a fake Drive.
import { afterAll, afterEach, beforeAll, spyOn } from "bun:test"
import type { Server } from "bun"
import { exportData } from "@/data/export-import"
import * as route from "../../app/api/mcp/route"
import { type DriveUser, driveServer, driveUser } from "./drive-server"
import { mcpClient } from "./mcp-client"

const SWITCH = "FINPOINT_MCP_TEST_DRIVE"

/** Runs the endpoint and its Drive for a test file. */
export function mcpEndpoint() {
	const users = new Map<string, DriveUser>()
	const logged: string[] = []
	const clients: Awaited<ReturnType<typeof mcpClient>>[] = []
	let drive: Awaited<ReturnType<typeof driveServer>>
	let server: Server<undefined>
	const spies = (["log", "info", "warn", "error", "debug"] as const).map(level =>
		spyOn(console, level),
	)

	beforeAll(async () => {
		drive = await driveServer(users)
		process.env[SWITCH] = drive.origin
		server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: request =>
				(route as Record<string, unknown> as typeof route)[request.method as "POST"](
					request,
				),
		})
		for (const spy of spies)
			spy.mockImplementation((...parts: unknown[]) => void logged.push(parts.join(" ")))
	})
	afterEach(async () => {
		await Promise.all(clients.splice(0).map(client => client.close()))
		users.clear()
		logged.length = 0
		drive.reset()
		process.env[SWITCH] = drive.origin
	})
	afterAll(async () => {
		for (const spy of spies) spy.mockRestore()
		delete process.env[SWITCH]
		await server.stop(true)
		await drive.close()
	})

	return {
		users,
		/** Every line written to the console since the test began. */
		logged,
		drive: () => drive,
		url: () => `http://127.0.0.1:${server.port}/api/mcp`,
		turnOff: (value?: string) => {
			if (value === undefined) delete process.env[SWITCH]
			else process.env[SWITCH] = value
		},
		/** A client for a user whose Drive holds this backup, or the app's own workspace. */
		async connect(token = "token", user?: DriveUser, era?: "current" | "2025") {
			if (user || !users.has(token))
				users.set(token, user ?? driveUser(JSON.stringify(await exportData())))
			const client = await mcpClient(`http://127.0.0.1:${server.port}/api/mcp`, token, era)
			clients.push(client)
			return client
		},
	}
}
