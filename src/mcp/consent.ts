// Owns: the way from an AI app's sign-in link to its code: what the consent page shows, the user's answer,
// and the return from Google.
// Invariants: only Finpoint's own page can ask or answer, for the browser it was shown in; the browser gets
// the sign-in state only once the user has agreed; nobody is sent to an app's address before that address
// was checked and the user answered, so a bad link shows a message here and never redirects; the code an app
// gets holds Google's own, unused.

import { randomBytes } from "node:crypto"
import { readRequestBody } from "@modelcontextprotocol/server"
import { z } from "zod"
import { clientIp } from "@/lib/auth-vault"
import { openSite, type Site } from "@/mcp/access"
import { allowedRedirect, isLoopback, readClient } from "@/mcp/clients"
import { signInUrl } from "@/mcp/google"
import { isWithin } from "@/mcp/limits"
import { nowInSeconds, type Sealed, seal, unseal } from "@/mcp/seal"
import { pathConnect } from "@/routes"

const ANSWER_SECONDS = 10 * 60
const CODE_SECONDS = 5 * 60
const MAX_BODY_BYTES = 32 * 1024
const LONGEST_STATE = 1024
const LONGEST_REDIRECT = 512
const MOST_A_MINUTE = 20

// The __Host- prefix keeps a sibling subdomain from setting them.
const SHOWN_COOKIE = "__Host-finpoint_connect"
const STATE_COOKIE = "__Host-finpoint_connect_state"

const newSecret = () => randomBytes(32).toString("base64url")

const cookieOf = (request: Request, name: string) =>
	request.headers
		.get("cookie")
		?.split("; ")
		.find(pair => pair.startsWith(`${name}=`))
		?.slice(name.length + 1)

const setCookie = (name: string, value: string, sameSite: "Strict" | "Lax", seconds: number) => ({
	"Set-Cookie": `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${sameSite}; Max-Age=${seconds}`,
})

const PRIVATE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }

const refuse = (status: number, error: string) =>
	Response.json({ error }, { status, headers: PRIVATE })

const goTo = (address: string, headers?: HeadersInit) =>
	new Response(null, { status: 302, headers: { ...PRIVATE, ...headers, Location: address } })

const INVALID = "This sign-in link is not valid. Start again from your AI app."
const EXPIRED = "This sign-in has expired. Start again from your AI app."

const questionShape = z.object({ link: z.string() })
const answerShape = z.object({ ticket: z.string(), agrees: z.boolean() })

/** The app's address with an answer added (RFC 6749, 4.1.2; `iss` from RFC 9207). */
function returnTo(
	site: Site,
	{ redirect, state }: Pick<Sealed<"ticket">, "redirect" | "state">,
	answer: { code: string } | { error: string },
) {
	const url = new URL(redirect)
	for (const [name, value] of Object.entries({ ...answer, state, iss: site.origin }))
		if (value !== undefined) url.searchParams.set(name, value)
	return url.href
}

/** The link's parameters, or null when one is missing, repeated or not one we accept. */
function readLink(site: Site, link: string) {
	const params = new URLSearchParams(link)
	const names = [...params.keys()]
	if (new Set(names).size !== names.length) return null
	const field = (name: string) => params.get(name) ?? ""
	const resource = params.get("resource")
	const isAccepted =
		field("response_type") === "code" &&
		field("code_challenge_method") === "S256" &&
		/^[\w-]{43}$/.test(field("code_challenge")) &&
		(resource === null || resource === site.resource) &&
		field("redirect_uri").length <= LONGEST_REDIRECT &&
		field("state").length <= LONGEST_STATE
	return isAccepted
		? {
				client: field("client_id"),
				redirect: field("redirect_uri"),
				challenge: field("code_challenge"),
				state: params.get("state") ?? undefined,
			}
		: null
}

async function show(site: Site, request: Request, link: string) {
	if (!isWithin(MOST_A_MINUTE, "connect", clientIp(request)))
		return refuse(429, "Too many sign-ins were started here. Try again in a minute.")
	const asked = readLink(site, link)
	if (!asked) return refuse(400, INVALID)
	const client = await readClient(site, asked.client)
	if (!client)
		return refuse(400, "Finpoint could not check which app this is, so it cannot be connected.")
	const redirect = allowedRedirect(client, asked.redirect)
	if (!redirect) return refuse(400, INVALID)
	const browser = cookieOf(request, SHOWN_COOKIE) ?? newSecret()
	const ticket = await seal(
		site,
		"ticket",
		{ ...asked, browser },
		nowInSeconds() + ANSWER_SECONDS,
	)
	return Response.json(
		{
			name: client.name,
			host: redirect.hostname,
			described_by: new URL(client.id).hostname,
			is_on_device: isLoopback(redirect),
			ticket,
		},
		{
			headers: {
				...PRIVATE,
				...setCookie(SHOWN_COOKIE, browser, "Strict", ANSWER_SECONDS),
			},
		},
	)
}

async function answer(site: Site, request: Request, sealed: string, agrees: boolean) {
	const ticket = await unseal(site, "ticket", sealed)
	if (!ticket || ticket.browser !== cookieOf(request, SHOWN_COOKIE)) return refuse(400, EXPIRED)
	if (!agrees)
		return Response.json(
			{ url: returnTo(site, ticket, { error: "access_denied" }) },
			{ headers: PRIVATE },
		)
	const agreed = nowInSeconds()
	const browser = newSecret()
	const state = await seal(site, "state", { ...ticket, browser, agreed }, agreed + ANSWER_SECONDS)
	return Response.json(
		{ url: signInUrl(site, state, browser) },
		{ headers: { ...PRIVATE, ...setCookie(STATE_COOKIE, browser, "Lax", ANSWER_SECONDS) } },
	)
}

/** What Finpoint's consent page asks: who a link is from, and then the user's answer. */
export async function handleConsent(request: Request): Promise<Response> {
	const site = openSite(request)
	if (!site) return new Response(null, { status: 404 })
	if (request.method !== "POST")
		return new Response(null, { status: 405, headers: { Allow: "POST" } })
	if (request.headers.get("origin") !== site.origin) return refuse(403, INVALID)
	const body = await readRequestBody(request, MAX_BODY_BYTES).catch(() => null)
	let message: unknown = null
	try {
		message = body && !body.tooLarge ? JSON.parse(body.text) : null
	} catch {
		return refuse(400, INVALID)
	}
	const given = answerShape.safeParse(message).data
	if (given) return answer(site, request, given.ticket, given.agrees)
	const question = questionShape.safeParse(message).data
	return question ? show(site, request, question.link) : refuse(400, INVALID)
}

/** Google sending the user back. */
export async function handleCallback(request: Request): Promise<Response> {
	const site = openSite(request)
	if (!site) return new Response(null, { status: 404 })
	if (request.method !== "GET")
		return new Response(null, { status: 405, headers: { Allow: "GET" } })
	const params = new URL(request.url).searchParams
	const state = await unseal(site, "state", params.get("state"))
	// The consent page without a link says that the sign-in cannot go on.
	if (!state || state.browser !== cookieOf(request, STATE_COOKIE))
		return goTo(`${site.origin}${pathConnect()}`)
	const used = setCookie(STATE_COOKIE, "", "Lax", 0)
	const google = params.get("code")
	if (!google || params.has("error")) {
		const isDeclined = params.get("error") === "access_denied"
		const error = isDeclined ? "access_denied" : "server_error"
		return goTo(returnTo(site, state, { error }), used)
	}
	const { client, redirect, challenge, browser, agreed } = state
	const code = await seal(
		site,
		"code",
		{ client, redirect, challenge, browser, agreed, google },
		nowInSeconds() + CODE_SECONDS,
	)
	return goTo(returnTo(site, state, { code }), used)
}
