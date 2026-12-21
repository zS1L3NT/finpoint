"use client"

import { useSearchParams } from "next/navigation"
import { createContext, useCallback, useContext, useRef } from "react"

type Replace = boolean | ((committed: URLSearchParams) => boolean)

type UrlParams = {
	params: URLSearchParams
	setParams: (
		changes: Record<string, string | null | undefined>,
		options?: { replace?: Replace },
	) => void
}

const UrlParamsContext = createContext<UrlParams | null>(null)

export function UrlParamsProvider({ children }: { children: React.ReactNode }) {
	const params = useSearchParams()
	const pending = useRef<{ params: URLSearchParams; modes: Replace[] } | null>(null)
	const setParams = useCallback<UrlParams["setParams"]>((changes, { replace = false } = {}) => {
		const queued = pending.current
		const next = new URLSearchParams(queued?.params ?? window.location.search)
		for (const [key, value] of Object.entries(changes)) {
			if (value) next.set(key, value)
			else next.delete(key)
		}
		pending.current = { params: next, modes: [...(queued?.modes ?? []), replace] }
		if (queued) return
		// Coalesce handlers in the same task without delaying a keystroke to another frame.
		queueMicrotask(() => {
			const waiting = pending.current
			pending.current = null
			if (!waiting) return
			const committed = new URLSearchParams(window.location.search)
			const suffix = waiting.params.toString()
			if (suffix === committed.toString()) return
			const href = suffix ? `${window.location.pathname}?${suffix}` : window.location.pathname
			const shouldReplace = waiting.modes.every(mode =>
				typeof mode === "function" ? mode(committed) : mode,
			)
			// Next copies its router state and synchronises useSearchParams for native history calls.
			// Copying Next's private markers ourselves bypasses that integration.
			const state = { finpointHistory: window.history.state?.finpointHistory }
			if (shouldReplace) window.history.replaceState(state, "", href)
			else window.history.pushState(state, "", href)
		})
	}, [])

	return <UrlParamsContext value={{ params, setParams }}>{children}</UrlParamsContext>
}

export function useUrlParams() {
	const context = useContext(UrlParamsContext)
	if (!context) throw new Error("useUrlParams needs UrlParamsProvider")
	return context
}
