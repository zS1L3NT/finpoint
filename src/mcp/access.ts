// Owns: whether the MCP route is on, which Drive it reads and whose: the only place that knows where a
// request's Google token comes from.
// Invariants: the route is on only while FINPOINT_MCP_TEST_DRIVE names a fake Drive on this machine, so it
// can never reach Google.

const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:\d{1,5}$/

/** The fake Drive's origin, or null while the route is off. */
export function driveOrigin() {
	const origin = process.env.FINPOINT_MCP_TEST_DRIVE ?? ""
	return LOCAL_ORIGIN.test(origin) ? origin : null
}

/** The Google access token a request brings, or null without one. */
export const driveToken = (request: Request) =>
	/^Bearer ([\w.~+/=-]{1,4096})$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? null
