import { useCallback, useState } from "react"
import { toast } from "sonner"
import { ValidationError } from "@/logic/validate"

export type FieldErrorItem = { message?: string }

const toDotPath = (path: string) => path.replace(/\[(\d+)\]/g, ".$1")

export function useApiFormErrors() {
	const [apiErrors, setApiErrors] = useState<Record<string, string[]>>({})

	const getApiFieldErrors = useCallback(
		(path: string): FieldErrorItem[] =>
			(apiErrors[toDotPath(path)] ?? []).map(message => ({ message })),
		[apiErrors],
	)

	const mergeErrors = useCallback(
		(errors: unknown[] | undefined, path: string): FieldErrorItem[] => [
			...((errors ?? []) as FieldErrorItem[]),
			...getApiFieldErrors(path),
		],
		[getApiFieldErrors],
	)

	const clearApiError = useCallback((path: string) => {
		const dotPath = toDotPath(path)
		setApiErrors(current => {
			if (!(dotPath in current)) {
				return current
			}

			const next = { ...current }
			delete next[dotPath]
			return next
		})
	}, [])

	const resetApiErrors = useCallback(() => setApiErrors({}), [])

	/** Shows a save failure: a ValidationError fills the field errors, anything else toasts `message`. */
	const failSave = useCallback((cause: unknown, message: string): false => {
		if (cause instanceof ValidationError) setApiErrors(cause.errors)
		else toast.error(message)
		return false
	}, [])

	return {
		apiErrors,
		setApiErrors,
		getApiFieldErrors,
		mergeErrors,
		clearApiError,
		resetApiErrors,
		failSave,
	}
}
