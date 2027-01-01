// Owns: everything the server hands out and must recognise again: consent tickets, Google sign-in states,
// codes, and access and refresh tokens. Each is sealed, so the server itself stores none of them.
// Invariants: each kind has a key of its own, so one never opens as another; each names this server and an
// end; anything that does not open, has ended or is not the right shape is null, with no reason given.

import { hkdfSync } from "node:crypto"
import { EncryptJWT, jwtDecrypt } from "jose"
import { z } from "zod"
import type { Site } from "@/mcp/access"

const LONGEST = 8192

/** What an app asked for, carried from the consent page to its code. */
const asked = {
	client: z.string(),
	redirect: z.string(),
	challenge: z.string(),
}

const SHAPES = {
	/** What the consent page showed, for the browser it was shown in. */
	ticket: z.object({ ...asked, state: z.string().optional(), browser: z.string() }),
	/** The request the user agreed to, on its way through Google. */
	state: z.object({
		...asked,
		state: z.string().optional(),
		browser: z.string(),
		agreed: z.number(),
	}),
	/** Google's own one-time code: Google accepting it only once is what makes this one single-use. */
	code: z.object({
		...asked,
		google: z.string(),
		/** The browser's own secret, which Google's code was asked for with. */
		browser: z.string(),
		agreed: z.number(),
	}),
	access: z.object({ google: z.string(), client: z.string(), connection: z.string() }),
	refresh: z.object({
		google: z.string(),
		client: z.string(),
		connection: z.string(),
		agreed: z.number(),
	}),
}

type Kind = keyof typeof SHAPES
export type Sealed<K extends Kind> = z.output<(typeof SHAPES)[K]>

const typeOf = (kind: Kind) => `finpoint-mcp-${kind}`
const keyOf = (site: Site, kind: Kind) =>
	new Uint8Array(hkdfSync("sha256", site.key, "", typeOf(kind), 32))

export const nowInSeconds = () => Math.floor(Date.now() / 1000)

export const seal = <K extends Kind>(site: Site, kind: K, content: Sealed<K>, end: number) =>
	new EncryptJWT(content)
		.setProtectedHeader({ alg: "dir", enc: "A256GCM", typ: typeOf(kind) })
		.setAudience(site.resource)
		.setExpirationTime(end)
		.encrypt(keyOf(site, kind))

export async function unseal<K extends Kind>(
	site: Site,
	kind: K,
	sealed: string | null | undefined,
): Promise<Sealed<K> | null> {
	if (!sealed || sealed.length > LONGEST) return null
	try {
		const { payload } = await jwtDecrypt(sealed, keyOf(site, kind), {
			typ: typeOf(kind),
			audience: site.resource,
			requiredClaims: ["exp"],
			keyManagementAlgorithms: ["dir"],
			contentEncryptionAlgorithms: ["A256GCM"],
			maxDecompressedLength: 0,
		})
		return SHAPES[kind].parse(payload) as Sealed<K>
	} catch {
		return null
	}
}
