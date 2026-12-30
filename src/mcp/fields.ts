// Owns: choosing, field by field, what of a core answer an assistant is sent.
// Invariants: every field of the answer's type is named, so a new one fails the type check until someone
// decides; a stored field the type leaves out is never sent; an object goes only through fields of its own.

import type { Privacy } from "@/mcp/privacy"

/**
 * - `hidden`: never sent.
 * - `sent`: a number, a flag or one of a fixed set of words.
 * - `plain`: text Finpoint made itself, such as an id or a date.
 * - `text`: text a person or a bank wrote, sent with its account and card numbers masked.
 */
type Verdict<Value> =
	| "hidden"
	| (string extends Value
			? "plain" | "text"
			: Value extends string | number | boolean
				? "sent"
				: Value extends string[]
					? "text"
					: never)
	| ((value: Value, privacy: Privacy) => unknown)

type Fields<Row> = { [Field in keyof Row]-?: Verdict<NonNullable<Row[Field]>> }

const SENT: unknown[] = ["sent", "plain", "text"]

function show(verdict: unknown, value: unknown, privacy: Privacy) {
	if (value === null || value === undefined) return value
	if (typeof verdict === "function") return verdict(value, privacy)
	if (verdict !== "text") return value
	return Array.isArray(value) ? value.map(privacy.text) : privacy.text(String(value))
}

export const sending =
	<Row extends object>(fields: Fields<Row>) =>
	(row: Row, privacy: Privacy): Record<string, unknown> =>
		Object.fromEntries(
			Object.entries(fields)
				.filter(([, verdict]) => typeof verdict === "function" || SENT.includes(verdict))
				.map(([field, verdict]) => [
					field,
					show(verdict, row[field as keyof Row], privacy),
				]),
		)
