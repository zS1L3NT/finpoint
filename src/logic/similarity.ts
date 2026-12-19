// Owns: Statement description similarity, shared by learned Record suggestions, Duplicate
// Statements and Pending Statement replacement, so every workflow agrees on the same activity.
// Invariants: numbers and reference codes drop out of the tokens; a change here changes all three
// workflows at once (D-082).

/** Statements this alike are the same kind of activity. */
export const SAME_ACTIVITY = 0.8

const WORD_CHUNK = /[\p{L}\p{M}\p{N}]+/gu
const LETTERS_WITH_EDGE_DIGITS = /^\p{N}*([\p{L}\p{M}]+)\p{N}*$/u
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const BLANK_DESCRIPTION = ["∅"]

const characterPairs = (letters: string) => {
	const chars = [...letters]
	return chars.length === 1 ? chars : chars.slice(1).map((char, i) => `${chars[i]}${char}`)
}

/** Lower-case words of a bank description in any script; numbers and reference codes drop out. */
export function descriptionTokens(description: string): string[] {
	const tokens = description
		.toLowerCase()
		.match(WORD_CHUNK)
		?.flatMap(chunk => {
			const letters = chunk.match(LETTERS_WITH_EDGE_DIGITS)?.[1]
			if (!letters) return []
			if (UNSPACED_SCRIPT.test(letters)) return characterPairs(letters)
			return letters.length > 1 ? [letters] : []
		})
	return [...new Set(tokens)]
}

/**
 * Words weigh by how rare they are across every Statement (inverse document frequency), so
 * bank boilerplate shared by many merchants ("SGD", "Contactless", "Singapore") counts for
 * little while merchant names decide.
 */
export function descriptionSimilarity(statements: { id: string; description: string }[]) {
	const frequency = new Map<string, number>()
	const tokensOf = new Map<string, string[]>()
	for (const statement of statements) {
		const words = descriptionTokens(statement.description)
		const tokens = words.length ? words : BLANK_DESCRIPTION
		tokensOf.set(statement.id, tokens)
		for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1)
	}
	const weight = (token: string) => {
		const count = frequency.get(token) ?? 0
		return count < 2
			? Math.log((statements.length + 1) / 2) / 2
			: Math.log(1 + (statements.length - count + 0.5) / (count + 0.5))
	}
	const norm = (tokens: string[]) => tokens.reduce((sum, token) => sum + weight(token), 0)
	const similarity = (a: string[], b: string[]) => {
		const other = new Set(b)
		const shared = a.reduce((sum, token) => sum + (other.has(token) ? weight(token) : 0), 0)
		const scale = Math.sqrt(norm(a) * norm(b))
		return scale ? shared / scale : 0
	}

	return {
		tokensOf,
		weight,
		/** Whether a word appears in more than one Statement, so it can match anything. */
		shared: (token: string) => (frequency.get(token) ?? 0) > 1,
		similarity,
		/** How alike two of the given Statements are, by id. */
		compare: (a: string, b: string) => similarity(tokensOf.get(a) ?? [], tokensOf.get(b) ?? []),
	}
}
