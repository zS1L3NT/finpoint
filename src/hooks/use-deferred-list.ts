"use client"

import { startTransition, useEffect, useState } from "react"

export function useDeferredList<T>(value: T) {
	const [deferred, setDeferred] = useState(() => value)

	useEffect(() => {
		// URL updates already run in a Next transition; schedule the list after its control commit.
		const frame = requestAnimationFrame(() => {
			startTransition(() => setDeferred(() => value))
		})
		return () => cancelAnimationFrame(frame)
	}, [value])

	return deferred
}
