// Signing an AI app in to the MCP server step by step, as an app and a browser would, over HTTP. Tests change
// a step to try what must be refused; `signIn` does all of them.
import type { driveServer } from "./drive-server"

type Google = Awaited<ReturnType<typeof driveServer>>["google"]

export const APP = {
	id: "https://assistant.example/client.json",
	redirect: "https://assistant.example/callback",
	name: "Assistant",
}
export const DOCUMENT = {
	client_id: APP.id,
	client_name: APP.name,
	redirect_uris: [APP.redirect],
	token_endpoint_auth_method: "none",
}

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
	btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "")

export async function newVerifier() {
	const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
	return { verifier, challenge: base64url(hash) }
}

/** An app's sign-in link, without its address; a change of `undefined` leaves that field out. */
export function linkOf(
	origin: string,
	challenge: string,
	changes: Record<string, string | undefined> = {},
) {
	const fields = {
		response_type: "code",
		client_id: APP.id,
		redirect_uri: APP.redirect,
		code_challenge: challenge,
		code_challenge_method: "S256",
		state: "state-of-the-app",
		resource: `${origin}/api/mcp`,
		...changes,
	}
	return new URLSearchParams(
		Object.entries(fields).flatMap(([name, value]) =>
			value === undefined ? [] : [[name, value]],
		),
	).toString()
}

/** One browser: it keeps cookies, and never follows a redirect by itself. */
export function browser(origin: string) {
	const cookies = new Map<string, string>()
	const address = `test-${crypto.randomUUID()}`
	const go = async (url: string, init: RequestInit = {}) => {
		const response = await fetch(url, {
			...init,
			redirect: "manual",
			headers: {
				cookie: [...cookies].map(pair => pair.join("=")).join("; "),
				"x-forwarded-for": address,
				...init.headers,
			},
		})
		for (const line of response.headers.getSetCookie()) {
			const [name = "", value = ""] = (line.split(";")[0] ?? "").split("=")
			if (value) cookies.set(name, value)
			else cookies.delete(name)
		}
		return response
	}
	const ask = (question: unknown, headers: Record<string, string> = {}) =>
		go(`${origin}/api/mcp/connect`, {
			method: "POST",
			body: JSON.stringify(question),
			headers: { "content-type": "application/json", origin, ...headers },
		})
	return {
		cookies,
		go,
		ask,
		show: async (link: string) => (await ask({ link })).json(),
		/** Where the consent page would go after this answer. */
		answer: async (ticket: string, agrees = true): Promise<string> =>
			(await (await ask({ ticket, agrees })).json()).url,
		/** Follows Google's page back to Finpoint, and gives the address Finpoint then goes to. */
		async throughGoogle(url: string, account?: string) {
			const back =
				(await go(account ? `${url}&login=${account}` : url)).headers.get("location") ?? ""
			return new URL((await go(back)).headers.get("location") ?? "")
		},
	}
}

export const askForTokens = (origin: string, fields: Record<string, string | undefined>) =>
	fetch(`${origin}/api/mcp/token`, {
		method: "POST",
		body: new URLSearchParams(
			Object.entries(fields).flatMap(([name, value]) =>
				value === undefined ? [] : [[name, value]],
			),
		),
	})

/** The form that swaps a code. */
export const codeForm = (origin: string, code: string, verifier: string) => ({
	grant_type: "authorization_code",
	code,
	code_verifier: verifier,
	client_id: APP.id,
	redirect_uri: APP.redirect,
	resource: `${origin}/api/mcp`,
})

export const refreshForm = (origin: string, refresh: string) => ({
	grant_type: "refresh_token",
	refresh_token: refresh,
	client_id: APP.id,
	resource: `${origin}/api/mcp`,
})

/** The code an app is given for `account`, with its verifier. */
export async function codeFor(origin: string, google: Google, account: string) {
	if (!google.documents.has(APP.id)) google.documents.set(APP.id, DOCUMENT)
	const { verifier, challenge } = await newVerifier()
	const user = browser(origin)
	const { ticket } = await user.show(linkOf(origin, challenge))
	const url = await user.answer(ticket)
	const back = await user.throughGoogle(url, account)
	return { code: back.searchParams.get("code") ?? "", verifier, back }
}

export type Tokens = { access_token: string; refresh_token: string; expires_in: number }

export async function signIn(origin: string, google: Google, account: string): Promise<Tokens> {
	const { code, verifier } = await codeFor(origin, google, account)
	const response = await askForTokens(origin, codeForm(origin, code, verifier))
	const tokens = await response.json()
	if (!response.ok) throw new Error(`Signing in was refused: ${JSON.stringify(tokens)}`)
	return tokens
}
