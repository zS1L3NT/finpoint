// Owns: signing a user in with Google for an assistant: Google's sign-in address, and swapping its codes and
// refresh tokens.
// Invariants: it asks for Finpoint's own Drive folder and nothing else, and takes no less; a code is good only
// with the secret of the browser it was asked for in, so one taken from another sign-in is not; it never
// revokes, since Google's revoke covers the whole project and would sign Drive sync out; nothing is kept.

import { createHash } from "node:crypto"
import { z } from "zod"
import type { Site } from "@/mcp/access"
import { logFailure } from "@/mcp/failures"
import { nowInSeconds } from "@/mcp/seal"

const SCOPE = "https://www.googleapis.com/auth/drive.appdata"
const TIMEOUT_MS = 8000

export const callbackOf = (site: Site) => `${site.resource}/callback`

export const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url")

export const signInUrl = (site: Site, state: string, browser: string) =>
	`${site.google.signIn}?${new URLSearchParams({
		client_id: process.env.GOOGLE_CLIENT_ID ?? "",
		redirect_uri: callbackOf(site),
		response_type: "code",
		scope: SCOPE,
		access_type: "offline",
		// Without "consent" Google sends a refresh token only the first time.
		prompt: "select_account consent",
		code_challenge: s256(browser),
		code_challenge_method: "S256",
		state,
	})}`

const answerShape = z.object({
	access_token: z.string().min(1),
	expires_in: z.number().positive(),
	refresh_token: z.string().min(1).optional(),
	scope: z.string().optional(),
})

export type Grant = { access: string; end: number; refresh: string }
export type GoogleAnswer = Grant | "refused" | "incomplete" | "unavailable"

async function askGoogle(
	site: Site,
	fields: Record<string, string>,
	known: { refresh?: string; scope?: string },
): Promise<GoogleAnswer> {
	const asked = nowInSeconds()
	const response = await fetch(site.google.token, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: process.env.GOOGLE_CLIENT_ID ?? "",
			client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
			...fields,
		}),
		cache: "no-store",
		redirect: "error",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	}).catch(() => null)
	const body: unknown = await response?.json().catch(() => null)
	if (!response?.ok) {
		if ((body as { error?: unknown } | null)?.error === "invalid_grant") return "refused"
		logFailure("google", response?.status ?? 0)
		return "unavailable"
	}
	const { data } = answerShape.safeParse(body)
	const refresh = data?.refresh_token ?? known.refresh
	const scopes = (data?.scope ?? known.scope ?? "").split(" ")
	if (!data || !refresh || !scopes.includes(SCOPE)) return "incomplete"
	return { access: data.access_token, end: asked + data.expires_in, refresh }
}

export const swapCode = (site: Site, code: string, browser: string) =>
	askGoogle(
		site,
		{
			grant_type: "authorization_code",
			code,
			code_verifier: browser,
			redirect_uri: callbackOf(site),
		},
		{},
	)

/** Google leaves out what has not changed: the refresh token, and the scope. */
export const swapRefresh = (site: Site, refresh: string) =>
	askGoogle(
		site,
		{ grant_type: "refresh_token", refresh_token: refresh },
		{ refresh, scope: SCOPE },
	)
