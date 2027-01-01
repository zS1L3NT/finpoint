// Owns: validation for the logic layer: core's Validator with the current base currency.
// Invariants: errors are Laravel-shaped { field: string[] } and the UI feeds them to setApiErrors.

import { Validator as CoreValidator, ValidationError } from "@/core/validate"
import { baseCurrency } from "@/lib/currencies"

export { ValidationError }

export class Validator extends CoreValidator {
	constructor() {
		super(baseCurrency())
	}
}

/** The reason the logic layer gave for refusing a delete, or the caller's own fallback. */
export const deleteFailureMessage = (cause: unknown, fallback: string) =>
	cause instanceof ValidationError ? (Object.values(cause.errors)[0]?.[0] ?? fallback) : fallback
