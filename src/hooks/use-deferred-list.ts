"use client"

import { startTransition, useEffect, useRef, useState } from "react"

/**
 * The list's inputs, one frame behind its controls. `isUrgent` names the changes that swap with
 * the address instead: paging, and Back or Forward, where the browser restores the scroll
 * position as soon as the address changes and needs the page's full height then.
 */
export function useDeferredList<T>(value: T, isUrgent?: (shown: T, next: T) => boolean) {
	const [deferred, setDeferred] = useState(() => value)
	const committed = useRef(value)
	const urgent = !Object.is(deferred, value) && !!isUrgent?.(deferred, value)
	if (urgent) setDeferred(() => value)

	useEffect(() => {
		if (Object.is(committed.current, value) && Object.is(deferred, value)) return
		// URL updates already run in a Next transition; schedule the list after its control commit.
		const frame = requestAnimationFrame(() => {
			committed.current = value
			startTransition(() => setDeferred(() => value))
		})
		return () => cancelAnimationFrame(frame)
	}, [value, deferred])

	return urgent ? value : deferred
}
