import { expect } from "bun:test"
import { ValidationError } from "@/logic/validate"

type Operation = Promise<unknown> | (() => Promise<unknown>)

export async function validationErrors(
	run: Operation,
	{ required = false }: { required?: boolean } = {},
): Promise<Record<string, string[]>> {
	try {
		await (typeof run === "function" ? run() : run)
	} catch (error) {
		if (required) expect(error).toBeInstanceOf(ValidationError)
		if (error instanceof ValidationError) return error.errors
		throw error
	}
	if (required) expect(null).toBeInstanceOf(ValidationError)
	return {}
}

export const validationFields = async (run: Operation) => Object.keys(await validationErrors(run))
