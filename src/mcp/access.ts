// Owns: opening the MCP server for a request: its key, and the addresses it is reached at and calls. Only this
// and `key.ts` read its environment variables.
// Invariants: it opens only while `key.ts` says it is on; Google can be replaced only by a server on
// this machine, which is how it is tested; its own address is never taken from a request, except then.

import { logFailure } from "@/mcp/failures"
import { isOn, resourceOf, SITE } from "@/mcp/key"

const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/

let hasWarned = false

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
	return { key, origin, resource: resourceOf(origin), google, testDocuments }
}
