// A real MCP client on the MCP endpoint, for one made-up user.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"

export type Answer = {
	isError: boolean
	text: string
	/** The answer as an object; empty for an error. */
	data: Record<string, any>
}

/** `era` is the protocol it speaks: the current one, or the 2025 one most assistants still use. */
export async function mcpClient(url: string, token: string, era: "current" | "2025" = "2025") {
	const client = new Client(
		{ name: "finpoint-tests", version: "1.0.0" },
		{ versionNegotiation: { mode: era === "current" ? { pin: "2026-07-28" } : "legacy" } },
	)
	await client.connect(
		new StreamableHTTPClientTransport(new URL(url), {
			authProvider: { token: async () => token },
		}),
	)
	return {
		client,
		async call(name: string, input: Record<string, unknown> = {}): Promise<Answer> {
			const { content, isError = false } = await client.callTool({ name, arguments: input })
			const text = (content as { text: string }[]).map(part => part.text).join("")
			return { isError, text, data: isError ? {} : JSON.parse(text) }
		},
		close: () => client.close(),
	}
}
