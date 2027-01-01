import { realpathSync } from "node:fs"
import type { NextConfig } from "next"
import { PHASE_DEVELOPMENT_SERVER } from "next/constants"
import { publicAddress } from "@/mcp/key"

const assistantsAddress = publicAddress()

const nextConfig = (phase: string): NextConfig => ({
	reactCompiler: true,
	// What the pages know of the MCP server's key: whether it was there when they were built.
	...(assistantsAddress && { env: { NEXT_PUBLIC_ASSISTANTS_ADDRESS: assistantsAddress } }),
	// Dev servers name their checkout so a browser test run never drives another
	// worktree's server (tests/support/servers.ts). Production builds never send it.
	...(phase === PHASE_DEVELOPMENT_SERVER && {
		async headers() {
			const value = encodeURIComponent(realpathSync(process.cwd()))
			return [{ source: "/:path*", headers: [{ key: "x-finpoint-checkout", value }] }]
		},
	}),
	async redirects() {
		return [
			{ source: "/settings/data", destination: "/sync", permanent: true },
			// Monthly Records became the Dashboard's Records sheet; the query carries over.
			{ source: "/records/monthly", destination: "/?records=1", permanent: true },
			// Records and Statements have no pages of their own; they open over their list.
			{ source: "/records/:id", destination: "/records?record=:id", permanent: false },
			{
				source: "/statements/:id",
				destination: "/statements?statement=:id",
				permanent: false,
			},
		]
	},
})

export default nextConfig
