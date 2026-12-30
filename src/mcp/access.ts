// Owns: whether the MCP server is on, its key, and the addresses it is reached at and calls: the only place
// that reads its environment variables.
// Invariants: it is on only while MCP_TOKEN_KEY holds a good key; Google can be replaced only by a server on
// this machine, which is how it is tested; its own address is never taken from a request, except then.

import { logFailure } from "@/mcp/failures"

const SITE = "https://finpoint.zectan.com"
const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/

let hasWarned = false

export const isOn = () => /^[\da-f]{64}$/i.test(process.env.MCP_TOKEN_KEY ?? "")

function masterKey() {
	const hex = process.env.MCP_TOKEN_KEY
	if (hex && isOn()) return Buffer.from(hex, "hex")
	if (hex && !hasWarned) {
		hasWarned = true
		logFailure("off, because MCP_TOKEN_KEY is not 32 bytes as hex")
	}
	return null
}

function addresses(request: Request) {
	const fake = process.env.FINPOINT_MCP_TEST_GOOGLE ?? ""
	if (!LOCAL_ORIGIN.test(fake))
		return {
			origin: SITE,
			google: {
				signIn: "https://accounts.google.com/o/oauth2/v2/auth",
				token: "https://oauth2.googleapis.com/token",
				drive: "https://www.googleapis.com",
			},
			testDocuments: null,
		}
	const own = `http://${request.headers.get("host")}`
	return {
		origin: LOCAL_ORIGIN.test(own) ? own : SITE,
		google: { signIn: `${fake}/o/oauth2/v2/auth`, token: `${fake}/token`, drive: fake },
		/** Serves the documents apps describe themselves with, in place of the internet. */
		testDocuments: `${fake}/client-document`,
	}
}

export type Site = NonNullable<ReturnType<typeof openSite>>

/** The server as this request sees it, or null while it is off. */
export function openSite(request: Request) {
	const key = masterKey()
	if (!key) return null
	const { origin, google, testDocuments } = addresses(request)
	return { key, origin, resource: `${origin}/api/mcp`, google, testDocuments }
}
