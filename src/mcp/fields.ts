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
type Shown<Value> =
	| "hidden"
	| (string extends Value
			? "plain" | "text"
			: Value extends string | number | boolean
				? "sent"
				: Value extends string[]
					? "text"
					: never)
	| ((value: Value, privacy: Privacy) => unknown)

type Verdict<Value> = Shown<Value> | { as: string; shown: Shown<Value> }

/** Sends a field under a name that tells an assistant more than core's own does. */
export const named = <const Verdict>(as: string, shown: Verdict) => ({ as, shown })

type Fields<Row> = { [Field in keyof Row]-?: Verdict<NonNullable<Row[Field]>> }

const SENT: unknown[] = ["sent", "plain", "text"]

function show(verdict: unknown, value: unknown, privacy: Privacy) {
	if (value === null || value === undefined) return value
	if (typeof verdict === "function") return verdict(value, privacy)
	if (verdict !== "text") return value
	return Array.isArray(value) ? value.map(privacy.text) : privacy.text(String(value))
}

const isRenamed = (verdict: unknown): verdict is ReturnType<typeof named> =>
	typeof verdict === "object" && verdict !== null

export const sending =
	<Row extends object>(fields: Fields<Row>) =>
	(row: Row, privacy: Privacy): Record<string, unknown> =>
		Object.fromEntries(
			Object.entries(fields)
				.map(([field, verdict]) =>
					isRenamed(verdict)
						? { field, name: verdict.as, shown: verdict.shown }
						: { field, name: field, shown: verdict as unknown },
				)
				.filter(({ shown }) => typeof shown === "function" || SENT.includes(shown))
				.map(({ field, name, shown }) => [
					name,
					show(shown, row[field as keyof Row], privacy),
				]),
		)
