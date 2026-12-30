// Owns: who an AI app says it is: the document at the https address it uses as its client id, and which
// addresses it may be sent back to.
// Invariants: the document must name its own address; a user is only ever sent to an address in it: on the
// document's own host by https, so no app can use another site's open redirect and show that site's name, or
// on their own device, where the port alone may differ (RFC 8252, 7.3); the name is the app's own claim, so
// it is cleaned and never decides anything; nothing read here is kept.

import { z } from "zod"
import type { Site } from "@/mcp/access"
import { fetchPublicJson, isPublicUrl } from "@/mcp/public-fetch"

const LONGEST_ID = 512
const LONGEST_NAME = 60

const documentShape = z.object({
	client_id: z.string(),
	client_name: z.string(),
	redirect_uris: z.array(z.string()).min(1).max(50),
	token_endpoint_auth_method: z.string().optional(),
	/** ChatGPT lists every method it can use here, and only its favourite above. */
	token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
})

export type Client = { id: string; name: string; redirects: string[] }

const parseUrl = (text: string) => (URL.canParse(text) ? new URL(text) : null)

const isClientUrl = (url: URL, id: string) =>
	url.href === id && isPublicUrl(url) && url.pathname !== "/" && url.hash === ""

/** Without what can hide or reorder text on the consent page. */
const cleanName = (name: string) =>
	name
		.replace(/[\p{C}\p{Z}]+/gu, " ")
		.trim()
		.slice(0, LONGEST_NAME)
		.trim()

/** The app behind a client id, or null when it cannot be read or does not hold together. */
export async function readClient(site: Site, id: string): Promise<Client | null> {
	const url = id.length <= LONGEST_ID ? parseUrl(id) : null
	if (!url || !isClientUrl(url, id)) return null
	const answer = site.testDocuments
		? await fetch(`${site.testDocuments}?id=${encodeURIComponent(id)}`)
				.then(response => response.json())
				.catch(() => null)
		: await fetchPublicJson(url)
	const { data } = documentShape.safeParse(answer)
	if (!data || data.client_id !== id) return null
	const methods = data.token_endpoint_auth_methods_supported ?? [
		data.token_endpoint_auth_method ?? "none",
	]
	const name = cleanName(data.client_name)
	if (!methods.includes("none") || !name) return null
	return { id, name, redirects: data.redirect_uris }
}

export const isLoopback = (url: URL) =>
	url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)

const withoutPort = (url: URL) => {
	const copy = new URL(url)
	copy.port = ""
	return copy.href
}

/** The address to send the user back to, when the app's document allows it. */
export function allowedRedirect(client: Client, redirect: string): URL | null {
	const url = parseUrl(redirect)
	if (!url || url.username || url.password || redirect.includes("#")) return null
	if (!isLoopback(url)) {
		const isOwn = url.origin === new URL(client.id).origin
		return isOwn && client.redirects.includes(redirect) ? url : null
	}
	const isListed = client.redirects.some(listed => {
		const own = parseUrl(listed)
		return own && isLoopback(own) && withoutPort(own) === withoutPort(url)
	})
	return isListed && url.href === redirect ? url : null
}
