// A real MCP client on the MCP endpoint, for one made-up user.
import {
	Client,
	type OAuthClientProvider,
	type OAuthTokens,
	StreamableHTTPClientTransport,
	UnauthorizedError,
} from "@modelcontextprotocol/client"
import { APP, browser } from "./sign-in"

export type Answer = {
	isError: boolean
	text: string
	/** The answer as an object; empty for an error. */
	data: Record<string, any>
}

/** What `call` says when the server answers 401. */
export const MUST_SIGN_IN = "401: sign in again"

/** `era` is the protocol it speaks: the current one, or the 2025 one most assistants still use. */
type Era = "current" | "2025"

const newClient = (era: Era) =>
	new Client(
		{ name: "finpoint-tests", version: "1.0.0" },
		{ versionNegotiation: { mode: era === "current" ? { pin: "2026-07-28" } : "legacy" } },
	)

const callerOf =
	(client: Client) =>
	async (name: string, input: Record<string, unknown> = {}): Promise<Answer> => {
		const answer = await client.callTool({ name, arguments: input }).catch(cause => {
			if (cause instanceof UnauthorizedError) return null
			throw cause
		})
		if (!answer) return { isError: true, text: MUST_SIGN_IN, data: {} }
		const { content, isError = false } = answer
		const text = (content as { text: string }[]).map(part => part.text).join("")
		return { isError, text, data: isError ? {} : JSON.parse(text) }
	}

/** A client that was given an access token, and cannot get another. */
export async function mcpClient(url: string, token: string, era: Era = "2025") {
	const client = newClient(era)
	await client.connect(
		new StreamableHTTPClientTransport(new URL(url), {
			authProvider: { token: async () => token },
		}),
	)
	return { client, call: callerOf(client), close: () => client.close() }
}

/** An AI app as the SDK makes one: it finds the sign-in by itself, and refreshes when it hears 401. */
export async function signedInClient(url: string, account: string, era: Era = "2025") {
	const { origin } = new URL(url)
	const kept: { verifier: string; tokens?: OAuthTokens; back?: URL } = { verifier: "" }
	const provider: OAuthClientProvider = {
		redirectUrl: APP.redirect,
		clientMetadataUrl: APP.id,
		clientMetadata: { redirect_uris: [APP.redirect], client_name: APP.name },
		sdkLogger: {},
		state: () => crypto.randomUUID(),
		clientInformation: () => ({ client_id: APP.id }),
		tokens: () => kept.tokens,
		saveTokens: tokens => void Object.assign(kept, { tokens }),
		invalidateCredentials: () => void Object.assign(kept, { tokens: undefined }),
		saveCodeVerifier: verifier => void Object.assign(kept, { verifier }),
		codeVerifier: () => kept.verifier,
		async redirectToAuthorization(page) {
			const user = browser(origin)
			const { ticket } = await user.show(page.search.slice(1))
			kept.back = await user.throughGoogle(await user.answer(ticket), account)
		},
	}
	const open = async () => {
		const client = newClient(era)
		const transport = new StreamableHTTPClientTransport(new URL(url), {
			authProvider: provider,
		})
		try {
			await client.connect(transport)
		} catch (cause) {
			if (!(cause instanceof UnauthorizedError) || !kept.back) throw cause
			await transport.finishAuth(kept.back.searchParams)
			kept.back = undefined
			return open()
		}
		return client
	}
	const client = await open()
	return {
		client,
		kept,
		call: callerOf(client),
		/** Makes the next request answer 401, as when the access token has ended. */
		endAccess: () => {
			if (kept.tokens) kept.tokens = { ...kept.tokens, access_token: "ended" }
		},
		close: () => client.close(),
	}
}
