// The production bundle served with the MCP server on, against a fake Google, on a free port of its own.
import { spawn } from "node:child_process"
import type { AddressInfo } from "node:net"
import { createServer } from "node:net"
import { join } from "node:path"
import { expect } from "@playwright/test"
import { CHECKOUT } from "./servers"

export const SITE_KEY = "7c".repeat(32)

const freePort = () =>
	new Promise<number>(resolve => {
		const probe = createServer().listen(0, "127.0.0.1", () => {
			const { port } = probe.address() as AddressInfo
			probe.close(() => resolve(port))
		})
	})

export async function mcpSite(
	google: string,
	env: Record<string, string> = {},
	checkout = CHECKOUT,
) {
	const port = await freePort()
	const origin = `http://127.0.0.1:${port}`
	const output: string[] = []
	const site = spawn(
		process.execPath,
		[
			join(CHECKOUT, "node_modules/next/dist/bin/next"),
			"start",
			"--hostname",
			"127.0.0.1",
			"--port",
			`${port}`,
		],
		{
			cwd: checkout,
			env: {
				...process.env,
				MCP_TOKEN_KEY: SITE_KEY,
				FINPOINT_MCP_TEST_GOOGLE: google,
				GOOGLE_CLIENT_ID: "finpoint-client",
				GOOGLE_CLIENT_SECRET: "finpoint-secret",
				...env,
			},
		},
	)
	for (const stream of [site.stdout, site.stderr])
		stream.on("data", (chunk: Buffer) => output.push(chunk.toString()))
	await expect
		.poll(
			() =>
				fetch(`${origin}/privacy`).then(
					response => response.status,
					() => 0,
				),
			{ timeout: 30_000 },
		)
		.toBe(200)
	return {
		origin,
		url: `${origin}/api/mcp`,
		output,
		stop: async () => {
			const stopped = new Promise(resolve => site.once("exit", resolve))
			site.kill()
			await stopped
		},
	}
}
