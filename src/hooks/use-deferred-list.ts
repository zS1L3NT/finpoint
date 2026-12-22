"use client"

import { startTransition, useEffect, useRef, useState } from "react"

export function useDeferredList<T>(value: T) {
	const [deferred, setDeferred] = useState(() => value)
	const committed = useRef(value)

	useEffect(() => {
		if (Object.is(committed.current, value)) return
		// URL updates already run in a Next transition; schedule the list after its control commit.
		const frame = requestAnimationFrame(() => {
			committed.current = value
			startTransition(() => setDeferred(() => value))
		})
		return () => cancelAnimationFrame(frame)
	}, [value])

	return deferred
}
