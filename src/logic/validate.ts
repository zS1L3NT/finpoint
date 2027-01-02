// Owns: the single validation surface for the logic layer.
// Invariants: errors are Laravel-shaped { field: string[] } and the UI feeds them to setApiErrors;
// a message names a field as its form shows it (FIELD_LABELS: color reads as Colour).

import { baseCurrency, isForeignCurrency, type Money, roundCurrency } from "@/lib/currencies"
import { round2, slugify } from "@/lib/utils"

type FieldErrors = Record<string, string[]>

export class ValidationError extends Error {
	errors: FieldErrors

	constructor(errors: Record<string, string[] | string>) {
		super(Object.values(errors).flat().join(" "))
		this.name = "ValidationError"
		this.errors = Object.fromEntries(
			Object.entries(errors).map(([key, value]) => [
				key,
				Array.isArray(value) ? value : [value],
			]),
		)
	}
}

const FIELD_LABELS: Record<string, string> = { color: "Colour" }

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

function onCalendar(value: string): boolean {
	const date = new Date(`${value}:00Z`)
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value
}

export class Validator {
	errors: FieldErrors = {}

	reject(field: string, message: string): void {
		const list = this.errors[field]
		if (list) list.push(message)
		else this.errors[field] = [message]
	}

	/** Required trimmed text; "" when missing. */
	text(value: unknown, field: string, message?: string): string {
		const out = typeof value === "string" ? value.trim() : ""
		if (!out)
			this.reject(field, message ?? `The ${FIELD_LABELS[field] ?? field} field is required.`)
		return out
	}

	nullableText(value: unknown): string | null {
		const out = typeof value === "string" ? value.trim() : ""
		return out || null
	}

	/** Finite number rounded to 2dp; 0 when invalid. */
	amount(value: unknown, field: string, message = "Enter a valid amount."): number {
		const out = Number(value)
		if (!Number.isFinite(out)) {
			this.reject(field, message)
			return 0
		}
		return round2(out) || 0
	}

	/**
	 * Money's base `amount` and, in another currency, the `native` amount. A non-zero native amount
	 * needs a base value on the same side of zero.
	 */
	money(
		value: Partial<Money>,
		fields = { amount: "amount", currency: "currency", native: "native_amount" },
	): Money {
		const { currency } = value
		if (currency === undefined) return { amount: this.amount(value.amount, fields.amount) }
		if (!isForeignCurrency(currency)) {
			this.reject(fields.currency, "Select a currency.")
			return { amount: 0 }
		}
		const native_amount = roundCurrency(
			this.amount(value.native_amount, fields.native),
			currency,
		)
		const amount = this.amount(value.amount, fields.amount)
		if (
			native_amount !== 0 &&
			!this.errors[fields.amount] &&
			Math.sign(amount) !== Math.sign(native_amount)
		) {
			this.reject(
				fields.amount,
				`Enter a ${native_amount < 0 ? "negative" : "positive"} ${baseCurrency()} value.`,
			)
		}
		return { amount, currency, native_amount }
	}

	/** "yyyy-MM-dd"; "" when invalid. */
	date(value: unknown, field: string, message = "Enter a valid date."): string {
		const out = typeof value === "string" ? value : ""
		if (!DATE_PATTERN.test(out) || !onCalendar(`${out}T00:00`)) {
			this.reject(field, message)
			return ""
		}
		return out
	}

	/** "yyyy-MM-ddTHH:mm"; "" when invalid. */
	datetime(value: unknown, field: string, message = "Enter a valid date and time."): string {
		const out = typeof value === "string" ? value : ""
		if (!DATETIME_PATTERN.test(out) || !onCalendar(out)) {
			this.reject(field, message)
			return ""
		}
		return out
	}

	/** Membership in a fixed set; null when invalid. */
	oneOf<T extends string>(
		value: unknown,
		field: string,
		allowed: readonly T[],
		message = "Invalid value.",
	): T | null {
		if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
			return value as T
		}
		this.reject(field, message)
		return null
	}

	/** URL-style slug; "" when the name has no letters or numbers. */
	slug(value: unknown, field = "name"): string {
		const out = slugify(String(value ?? ""))
		if (!out) this.reject(field, "The name must contain letters or numbers.")
		return out
	}

	throwIfInvalid(): void {
		if (Object.keys(this.errors).length) throw new ValidationError(this.errors)
	}
}

/** The reason the logic layer gave for refusing a delete, or the caller's own fallback. */
export const deleteFailureMessage = (cause: unknown, fallback: string) =>
	cause instanceof ValidationError ? (Object.values(cause.errors)[0]?.[0] ?? fallback) : fallback
