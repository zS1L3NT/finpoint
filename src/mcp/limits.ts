// Owns: how often one connection or one browser may ask.
// Invariants: a count is kept in memory for at most a minute, under a hash whose key is random and thrown
// away with it, so it names no one, even to someone holding the server's own keys; each instance of the
// server counts for itself.

import { createHmac, randomBytes } from "node:crypto"

export const WINDOW_SECONDS = 60

const newWindow = () => ({
	start: Date.now(),
	key: randomBytes(32),
	counts: new Map<string, number>(),
})
let current = newWindow()

/** Counts one more, and says whether that is still within `most` a minute. */
export function isWithin(most: number, kind: string, who: string) {
	const age = Date.now() - current.start
	if (age < 0 || age >= WINDOW_SECONDS * 1000) current = newWindow()
	const id = createHmac("sha256", current.key).update(`${kind}\n${who}`).digest("base64url")
	const count = (current.counts.get(id) ?? 0) + 1
	current.counts.set(id, count)
	return count <= most
}
