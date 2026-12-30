// The Playwright `test` for the consent page: each worker serves the production bundle with the MCP server on.
import { test as base, expect } from "@playwright/test"
import { driveServer, driveUser } from "./drive-server"
import { mcpSite } from "./mcp-site"

export { expect }

export type Site = { origin: string; google: Awaited<ReturnType<typeof driveServer>>["google"] }

export const test = base.extend<object, { site: Site }>({
	site: [
		// biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from this pattern.
		async ({}, use) => {
			const drive = await driveServer(new Map([["token", driveUser("{}")]]))
			const { origin, stop } = await mcpSite(drive.origin)
			await use({ origin, google: drive.google })
			await stop()
			await drive.close()
		},
		{ scope: "worker" },
	],
})
