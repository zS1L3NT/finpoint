import { NextResponse } from "next/server"
import { isOn } from "@/mcp/access"

/** Keeps the consent page off while the MCP server is, and out of frames when it is on. */
export function proxy(request: Request) {
	// No route has this address, so it answers with the app's own "Page not found".
	if (!isOn()) return NextResponse.rewrite(new URL("/connect/off", request.url))
	return NextResponse.next({
		headers: {
			"Content-Security-Policy":
				"frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
			"X-Frame-Options": "DENY",
			"Referrer-Policy": "no-referrer",
		},
	})
}

export const config = { matcher: "/connect" }
