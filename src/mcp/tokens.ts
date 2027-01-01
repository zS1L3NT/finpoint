// Owns: the token endpoint: swapping a code or a refresh token for new tokens (OAuth 2.1, RFC 6749 errors).
// Invariants: a code or token works only for the app it was made for; the PKCE verifier and the address are
// checked before Google hears of the code; tokens are made only while the user's switch is on, for that
// connection; an access token ends before Google's does, and no token outlives 30 days from when the user agreed.

import { timingSafeEqual } from "node:crypto"
import { readRequestBody } from "@modelcontextprotocol/server"
import { openSite, type Site } from "@/mcp/access"
import { readConnection } from "@/mcp/connection"
import { openDrive } from "@/mcp/drive"
import { DriveError, logFailure, ToolError } from "@/mcp/failures"
import { type Grant, s256, swapCode, swapRefresh } from "@/mcp/google"
import { isWithin, WINDOW_SECONDS } from "@/mcp/limits"
import { nowInSeconds, seal, unseal } from "@/mcp/seal"

const MAX_BODY_BYTES = 32 * 1024
const CONNECTION_SECONDS = 30 * 24 * 60 * 60
const EARLY_SECONDS = 60
const MOST_A_MINUTE = 20

export const SCOPE = "finpoint"

type ErrorCode =
	| "access_denied"
	| "invalid_grant"
	| "invalid_request"
	| "invalid_target"
	| "temporarily_unavailable"
	| "unsupported_grant_type"

const NO_STORE = { "Cache-Control": "no-store" }

class Refusal extends Error {
	constructor(
		readonly code: ErrorCode,
		description: string,
		readonly status = 400,
	) {
		super(description)
	}
}

const ENDED = "This sign-in has ended. Connect to Finpoint again."
const unavailable = () =>
	new Refusal("temporarily_unavailable", "Google did not answer. Try again in a minute.", 503)

async function readForm(request: Request) {
	const type = request.headers.get("content-type") ?? ""
	const body = type.toLowerCase().startsWith("application/x-www-form-urlencoded")
		? await readRequestBody(request, MAX_BODY_BYTES).catch(() => null)
		: null
	if (!body || body.tooLarge) throw new Refusal("invalid_request", "Send a short form.")
	const form = new URLSearchParams(body.text)
	return (name: string) => {
		const [value, ...others] = form.getAll(name)
		if (others.length) throw new Refusal("invalid_request", `Send ${name} once.`)
		return value ?? ""
	}
}

function matchesChallenge(verifier: string, challenge: string) {
	if (!/^[\w.~-]{43,128}$/.test(verifier)) return false
	const own = Buffer.from(s256(verifier))
	const asked = Buffer.from(challenge)
	return own.length === asked.length && timingSafeEqual(own, asked)
}

/** The connection the user's switch names now; `grant` is not kept when there is none. */
async function connectionId(site: Site, grant: Grant, refusal: ErrorCode, id?: string) {
	try {
		const { connection_id } = await readConnection(
			openDrive(grant.access, site.google.drive),
			id,
		)
		return connection_id
	} catch (cause) {
		if (cause instanceof DriveError) {
			logFailure("drive", cause.status)
			throw unavailable()
		}
		if (cause instanceof ToolError) throw new Refusal(refusal, cause.message)
		throw cause
	}
}

async function issue(
	site: Site,
	{ client, agreed }: { client: string; agreed: number },
	grant: Grant,
	connection: string,
) {
	const last = agreed + CONNECTION_SECONDS
	const end = Math.min(grant.end - EARLY_SECONDS, last)
	const expires_in = end - nowInSeconds()
	if (expires_in <= 0) throw new Refusal("invalid_grant", ENDED)
	const [access_token, refresh_token] = await Promise.all([
		seal(site, "access", { google: grant.access, client, connection }, end),
		seal(site, "refresh", { google: grant.refresh, client, connection, agreed }, last),
	])
	return { access_token, token_type: "Bearer", expires_in, refresh_token, scope: SCOPE }
}

type Field = Awaited<ReturnType<typeof readForm>>

async function fromCode(site: Site, field: Field) {
	const code = await unseal(site, "code", field("code"))
	if (
		!code ||
		field("client_id") !== code.client ||
		field("redirect_uri") !== code.redirect ||
		!matchesChallenge(field("code_verifier"), code.challenge)
	)
		throw new Refusal("invalid_grant", "This code is not valid. Connect to Finpoint again.")
	limit("code", code.google)
	const grant = await swapCode(site, code.google, code.browser)
	if (grant === "unavailable") throw unavailable()
	if (grant === "refused") throw new Refusal("invalid_grant", ENDED)
	if (grant === "incomplete")
		throw new Refusal(
			"access_denied",
			"Google did not give Finpoint lasting access to its Drive folder. Connect again and allow it.",
		)
	return issue(site, code, grant, await connectionId(site, grant, "access_denied"))
}

async function fromRefresh(site: Site, field: Field) {
	const token = await unseal(site, "refresh", field("refresh_token"))
	if (!token || field("client_id") !== token.client) throw new Refusal("invalid_grant", ENDED)
	limit("refresh", token.connection)
	const grant = await swapRefresh(site, token.google)
	if (grant === "unavailable") throw unavailable()
	if (grant === "refused" || grant === "incomplete") throw new Refusal("invalid_grant", ENDED)
	const connection = await connectionId(site, grant, "invalid_grant", token.connection)
	return issue(site, token, grant, connection)
}

function limit(kind: string, who: string) {
	if (!isWithin(MOST_A_MINUTE, kind, who))
		throw new Refusal("temporarily_unavailable", "Too many requests. Try again shortly.", 429)
}

export async function handleToken(request: Request): Promise<Response> {
	const site = openSite(request)
	if (!site) return new Response(null, { status: 404 })
	if (request.method !== "POST")
		return new Response(null, { status: 405, headers: { Allow: "POST" } })
	try {
		const field = await readForm(request)
		const grantType = field("grant_type")
		const resource = field("resource")
		if (resource && resource !== site.resource)
			throw new Refusal("invalid_target", "Finpoint signs in to its own server only.")
		if (grantType !== "authorization_code" && grantType !== "refresh_token")
			throw new Refusal("unsupported_grant_type", "Use a code or a refresh token.")
		const tokens = await (grantType === "refresh_token" ? fromRefresh : fromCode)(site, field)
		return Response.json(tokens, { headers: NO_STORE })
	} catch (cause) {
		if (!(cause instanceof Refusal)) {
			logFailure("unexpected")
			return Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE })
		}
		return Response.json(
			{ error: cause.code, error_description: cause.message },
			{
				status: cause.status,
				headers: {
					...NO_STORE,
					...(cause.status > 400 && { "Retry-After": `${WINDOW_SECONDS}` }),
				},
			},
		)
	}
}
