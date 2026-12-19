// Owns: Statement description similarity, shared by learned Record suggestions, Duplicate
// Statements and Pending Statement replacement, so every workflow agrees on the same activity.
// Invariants: numbers and reference codes drop out of the tokens; a change here changes all three
// workflows at once (D-082).

/** Statements this alike are the same kind of activity. */
export const SAME_ACTIVITY = 0.8

export function descriptionTokens(description: string): string[] {
	const tokens = description
		.toLowerCase()
		.match(/[\p{L}\p{M}\p{N}]+/gu)
		?.flatMap(chunk => {
			const letters = chunk.match(/^\p{N}*([\p{L}\p{M}]+)\p{N}*$/u)?.[1]
			if (!letters) return []
			if (
				/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
					letters,
				)
			) {
				const chars = [...letters]
				return chars.length === 1
					? chars
					: chars.slice(1).map((char, i) => `${chars[i]}${char}`)
			}
			return letters.length > 1 ? [letters] : []
		})
	return [...new Set(tokens)]
}

export function descriptionSimilarity(statements: { id: string; description: string }[]) {
	const frequency = new Map<string, number>()
	const tokensOf = new Map<string, string[]>()
	for (const statement of statements) {
		const words = descriptionTokens(statement.description)
		const tokens = words.length ? words : ["∅"]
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
		shared: (token: string) => (frequency.get(token) ?? 0) > 1,
		similarity,
		compare: (a: string, b: string) => similarity(tokensOf.get(a) ?? [], tokensOf.get(b) ?? []),
	}
}
