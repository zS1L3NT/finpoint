// Owns: Statement Rule mining: proposing autofill rules from repeated decisions.
// Invariants: a phrase qualifies only with RULE_SUPPORT agreeing labelled Statements, RULE_PURITY
// of them in one Category; each proposal carries its dry run as evidence; rules only autofill
// (D-094).

import { db, type StatementRow } from "@/data/db"
import { type Turn, timeSlices } from "@/lib/time-slices"
import { statementMatcher } from "@/logic/statement-rules"
import { FIELD_VALUES, fromPlaceKey, type LearnedRecord } from "@/logic/suggestion-engine"
import { readSnapshot, watchWorkspace } from "@/logic/suggestion-snapshot"
import type { RuleActions, RuleField, StatementRule } from "@/types"

const RULE_SUPPORT = 3

const RULE_PURITY = 0.9

const MAX_SUGGESTIONS = 6

type RuleSuggestion = {
	key: string
	name: string
	conditions: StatementRule["conditions"]
	actions: RuleActions
	matches: number
	agreeing: number
}

/**
 * Proposes autofill rules from repeated decisions: a phrase from the bank descriptions
 * qualifies when enough labelled Statements contain it and nearly all went to one Category.
 * Each proposal carries its own dry run (matches and agreeing Statements) as evidence.
 */
export async function suggestedStatementRules(): Promise<RuleSuggestion[]> {
	const [rules] = await Promise.all([db.statement_rules.toArray(), watchWorkspace()])
	const { tables, model } = await readSnapshot(async snapshot => ({
		tables: await snapshot.tables(),
		model: await snapshot.model(),
	}))
	const labelled = new Map<string, LearnedRecord>()
	for (const example of model.examples) labelled.set(example.statement.id, example.record)

	const spread = new Map<string, Set<string>>()
	for (const example of model.examples)
		for (const token of example.tokens)
			spread.set(token, (spread.get(token) ?? new Set()).add(example.record.category_id))
	const crowded = Math.max(
		3,
		Math.ceil(new Set(model.examples.map(e => e.record.category_id)).size / 4),
	)
	const turn = timeSlices()
	const phrases = new Map<string, string[]>()
	for (const example of model.examples) {
		await turn()
		const tokens = example.tokens.filter(
			token => model.shared(token) && (spread.get(token)?.size ?? 0) < crowded,
		)
		for (const [i, token] of tokens.entries()) {
			if (token.length >= 4) phrases.set(token, [token])
			const next = tokens[i + 1]
			if (next) phrases.set(`${token} ${next}`, [token, next])
		}
	}

	const descriptions = tables.statements.map(s => s.description.toLowerCase())
	const containing = await statementsContaining(
		new Set([...phrases.values()].flat()),
		descriptions,
		turn,
	)
	const candidates = []
	for (const [phrase, words] of phrases) {
		await turn()
		const [rarest = []] = words
			.map(word => containing.get(word) ?? [])
			.sort((a, b) => a.length - b.length)
		const matched = rarest
			.filter(i => words.length === 1 || descriptions[i]?.includes(phrase))
			.flatMap(i => tables.statements[i] ?? [])
		const records = matched.flatMap(s => labelled.get(s.id) ?? [])
		if (records.length < RULE_SUPPORT) continue
		const consensus = (field: RuleField) => {
			const counts = new Map<string, number>()
			for (const record of records)
				for (const value of FIELD_VALUES[field](record))
					counts.set(value, (counts.get(value) ?? 0) + 1)
			return [...counts.entries()]
				.filter(([, count]) => count / records.length >= RULE_PURITY)
				.sort(([, a], [, b]) => b - a)
				.map(([value, count]) => ({ value, count }))
		}
		const [category] = consensus("category_id")
		if (category) candidates.push({ phrase, matched, category, consensus })
	}
	candidates.sort(
		(a, b) => b.category.count - a.category.count || b.phrase.length - a.phrase.length,
	)

	const matchers = rules.map(statementMatcher)
	const ruled = new Map<string, boolean>()
	const isRuled = (statement: StatementRow) => {
		const known = ruled.get(statement.id) ?? matchers.some(matches => matches(statement))
		ruled.set(statement.id, known)
		return known
	}
	const covered = new Set<string>()
	const suggestions: RuleSuggestion[] = []
	for (const candidate of candidates) {
		if (suggestions.length === MAX_SUGGESTIONS) break
		await turn()
		const ids = candidate.matched.map(s => s.id)
		if (ids.filter(id => covered.has(id)).length * 2 >= ids.length) continue
		if (candidate.matched.filter(isRuled).length * 2 >= ids.length) continue
		const isPartOfLonger = candidates.some(
			other =>
				other.phrase.length > candidate.phrase.length &&
				other.category.count >= candidate.category.count * 0.9 &&
				other.category.value === candidate.category.value &&
				other.phrase.includes(candidate.phrase),
		)
		if (isPartOfLonger) continue
		for (const id of ids) covered.add(id)

		const actions: RuleActions = { category_id: { value: candidate.category.value } }
		const [title] = candidate.consensus("title")
		const people = candidate.consensus("people").map(p => p.value)
		const [location] = candidate.consensus("location")
		const [monthlyBudget] = candidate.consensus("monthly_budget_id")
		if (title) actions.title = { value: title.value }
		if (people.length) actions.people = { value: people }
		if (location) actions.location = { value: fromPlaceKey(location.value) }
		if (monthlyBudget)
			actions.monthly_budget_id = {
				value: monthlyBudget.value === "unbudgeted" ? null : monthlyBudget.value,
			}
		const sample = candidate.matched[0]?.description ?? candidate.phrase
		const start = sample.toLowerCase().indexOf(candidate.phrase)
		const text =
			start >= 0 ? sample.slice(start, start + candidate.phrase.length) : candidate.phrase
		suggestions.push({
			key: candidate.phrase,
			name:
				actions.title?.value ??
				text.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase()),
			conditions: { mode: "all", items: [{ operator: "contains", value: text }] },
			actions,
			matches: candidate.matched.length,
			agreeing: candidate.category.count,
		})
	}
	return suggestions
}

const LETTER_RUN = /[\p{L}\p{M}]+/gu

/**
 * The descriptions, by position, that hold each word anywhere in them, also inside a longer word.
 * A word is only letters and marks (`descriptionTokens`), so it never crosses a run of them.
 */
async function statementsContaining(words: Set<string>, descriptions: string[], turn: Turn) {
	const lengths = [...new Set([...words].map(word => word.length))]
	const wordsIn = new Map<string, string[]>()
	const containing = new Map<string, number[]>()
	for (const [i, description] of descriptions.entries()) {
		await turn()
		const found = new Set<string>()
		for (const run of description.match(LETTER_RUN) ?? []) {
			let held = wordsIn.get(run)
			if (!held) {
				held = []
				for (const length of lengths)
					for (let at = 0; at + length <= run.length; at++) {
						const word = run.slice(at, at + length)
						if (words.has(word)) held.push(word)
					}
				wordsIn.set(run, held)
			}
			for (const word of held) found.add(word)
		}
		for (const word of found) {
			const positions = containing.get(word)
			if (positions) positions.push(i)
			else containing.set(word, [i])
		}
	}
	return containing
}
