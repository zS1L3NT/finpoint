// The MCP server for the domain tests: its own routes behind a local HTTP server, with a fake Google.
import { afterAll, afterEach, beforeAll, spyOn } from "bun:test"
import type { Server } from "bun"
import { readSwitch } from "@/core/assistants"
import { exportData } from "@/data/export-import"
import * as authorisation from "../../app/.well-known/oauth-authorization-server/route"
import * as resource from "../../app/.well-known/oauth-protected-resource/api/mcp/route"
import * as callback from "../../app/api/mcp/callback/route"
import * as connect from "../../app/api/mcp/connect/route"
import * as mcp from "../../app/api/mcp/route"
import * as token from "../../app/api/mcp/token/route"
import { type DriveUser, driveServer, driveUser } from "./drive-server"
import { mcpClient } from "./mcp-client"
import { signIn } from "./sign-in"

export const KEY = "5a".repeat(32)

export const ROUTES: Record<string, Record<string, unknown>> = {
	"/api/mcp": mcp,
	"/api/mcp/connect": connect,
	"/api/mcp/callback": callback,
	"/api/mcp/token": token,
	"/.well-known/oauth-authorization-server": authorisation,
	"/.well-known/oauth-protected-resource/api/mcp": resource,
}

/** Runs the server and its Google for a test file. */
export function mcpEndpoint() {
	const users = new Map<string, DriveUser>()
	const logged: string[] = []
	const clients: Awaited<ReturnType<typeof mcpClient>>[] = []
	let drive: Awaited<ReturnType<typeof driveServer>>
	let server: Server<undefined>
	const spies = (["log", "info", "warn", "error", "debug"] as const).map(level =>
		spyOn(console, level),
	)
	const turnOn = () => {
		process.env.MCP_TOKEN_KEY = KEY
		process.env.FINPOINT_MCP_TEST_GOOGLE = drive.origin
		process.env.GOOGLE_CLIENT_ID = "finpoint-client"
		process.env.GOOGLE_CLIENT_SECRET = "finpoint-secret"
	}
	const origin = () => `http://127.0.0.1:${server.port}`

	beforeAll(async () => {
		drive = await driveServer(users)
		turnOn()
		server = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch: request => {
				const route = ROUTES[new URL(request.url).pathname]
				const handle = route?.[request.method] as typeof mcp.POST | undefined
				return handle?.(request) ?? new Response("no route", { status: 418 })
			},
		})
		for (const spy of spies)
			spy.mockImplementation((...parts: unknown[]) => void logged.push(parts.join(" ")))
	})
	afterEach(async () => {
		await Promise.all(clients.splice(0).map(client => client.close()))
		users.clear()
		logged.length = 0
		drive.reset()
		turnOn()
	})
	afterAll(async () => {
		for (const spy of spies) spy.mockRestore()
		for (const name of ["MCP_TOKEN_KEY", "FINPOINT_MCP_TEST_GOOGLE", "GOOGLE_CLIENT_ID"])
			delete process.env[name]
		delete process.env.GOOGLE_CLIENT_SECRET
		await server.stop(true)
		await drive.close()
	})

	const endpoint = {
		users,
		/** Every line written to the console since the test began. */
		logged,
		drive: () => drive,
		origin,
		url: () => `${origin()}/api/mcp`,
		setKey: (value?: string) => {
			if (value === undefined) delete process.env.MCP_TOKEN_KEY
			else process.env.MCP_TOKEN_KEY = value
		},
		/** Signs an app in for a user, whose first Google access token is `token`. */
		async signIn(token = "token") {
			const tokens = await signIn(origin(), drive.google, token)
			drive.requests.length = 0
			return tokens
		},
		/** A client for a user whose Drive holds this backup, or the app's own workspace. */
		async connect(token = "token", user?: DriveUser, era?: "current" | "2025") {
			const own = user ?? users.get(token) ?? driveUser(JSON.stringify(await exportData()))
			// They connected while their switch was on, whatever it says now.
			const isOn = readSwitch(own.connection).kind === "on"
			users.set(token, isOn ? own : driveUser(""))
			const { access_token } = await endpoint.signIn(token)
			users.set(token, own)
			const client = await mcpClient(endpoint.url(), access_token, era)
			clients.push(client)
			return client
		},
	}
	return endpoint
}
