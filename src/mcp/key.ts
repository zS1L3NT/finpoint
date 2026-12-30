// Owns: what turns the MCP server on, and the address users give their AI app while it is.
// Invariants: it is on only while MCP_TOKEN_KEY holds a good key, which never leaves the server; it imports
// nothing, since next.config.ts loads it, and Next resolves no alias in what a config's imports import.

export const SITE = "https://finpoint.zectan.com"

export const isOn = () => /^[\da-f]{64}$/i.test(process.env.MCP_TOKEN_KEY ?? "")

export const resourceOf = (origin: string) => `${origin}/api/mcp`

/** The address on the live site, or null while the server is off. */
export const publicAddress = () => (isOn() ? resourceOf(SITE) : null)
