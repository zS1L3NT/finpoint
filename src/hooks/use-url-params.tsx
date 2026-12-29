"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import {
	createContext,
	startTransition,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react"
import { flushSync } from "react-dom"

type Replace = boolean | ((committed: URLSearchParams) => boolean)

type Override = { key: string; params: URLSearchParams; restored: boolean }

type UrlParams = {
	params: URLSearchParams
	/** Back or Forward brought these params, and the browser restores the scroll position. */
	restored: boolean
	setParams: (
		changes: Record<string, string | null | undefined>,
		/** `urgent` renders with the click, for a sheet or panel that opens; a list may follow. */
		options?: { replace?: Replace; urgent?: boolean },
	) => void
}

const UrlParamsContext = createContext<UrlParams | null>(null)
const NavigateContext = createContext<((href: string) => void) | null>(null)

export function UrlParamsProvider({ children }: { children: React.ReactNode }) {
	const pathname = usePathname()
	const committed = useSearchParams()
	const committedSearch = committed.toString()
	const committedKey = `${pathname}?${committedSearch}`
	const committedRef = useRef({ key: committedKey, search: committedSearch })
	committedRef.current = { key: committedKey, search: committedSearch }

	const [override, setOverride] = useState<Override | null>(null)
	const [shownKey, setShownKey] = useState(committedKey)
	// An override belongs to one visit: opening the same address again later starts clean.
	if (shownKey !== committedKey) {
		setShownKey(committedKey)
		setOverride(null)
	}
	// Next is still opening another address of this page, after a link, Back or Forward.
	const isPaging = useRef(false)
	useLayoutEffect(() => {
		isPaging.current = false
	}, [committedKey])
	const hasOverride = override?.key === committedKey
	const hasOverrideRef = useRef(hasOverride)
	hasOverrideRef.current = hasOverride
	const params = hasOverride ? override.params : committed
	const restored = hasOverride && override.restored
	const pending = useRef<{
		params: URLSearchParams
		modes: Replace[]
		urgent: boolean
	} | null>(null)
	// The newest change in the address that the page does not show yet.
	const unrendered = useRef<Override | null>(null)
	useLayoutEffect(() => {
		if (unrendered.current === override) unrendered.current = null
	}, [override])

	const leaveFor = useCallback((destination: URL) => {
		pending.current = null
		if (
			destination.origin !== window.location.origin ||
			destination.pathname !== window.location.pathname
		)
			return
		isPaging.current = destination.searchParams.toString() !== committedRef.current.search
		// Opening the exact URL Next already holds changes no `committed` reference, so clear our
		// local override to match it.
		if (hasOverrideRef.current && !isPaging.current) startTransition(() => setOverride(null))
	}, [])
	const router = useRouter()
	const navigate = useCallback(
		(href: string) => {
			leaveFor(new URL(href, window.location.href))
			router.push(href)
		},
		[leaveFor, router],
	)

	useEffect(() => {
		const abandon = (event: MouseEvent) => {
			// A click acts on what the address says, so links and handlers built from older params
			// render first; otherwise a quick second click would undo the change before it.
			const late = unrendered.current
			if (late?.key === committedRef.current.key) flushSync(() => setOverride(late))
			if (
				event.button !== 0 ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey
			)
				return
			const link =
				event.target instanceof Element
					? event.target.closest<HTMLAnchorElement>("a[href]")
					: null
			if (
				!link ||
				link.getAttribute("target") === "_blank" ||
				link.getAttribute("aria-disabled") === "true" ||
				link.hasAttribute("download") ||
				link.hasAttribute("data-opens-in-place")
			)
				return
			leaveFor(new URL(link.href, window.location.href))
		}
		const syncPopState = () => {
			pending.current = null
			unrendered.current = null
			const params = new URLSearchParams(window.location.search)
			isPaging.current = `${window.location.pathname}?${params}` !== committedRef.current.key
			setOverride({
				key: committedRef.current.key,
				params,
				restored: true,
			})
		}
		document.addEventListener("click", abandon, true)
		window.addEventListener("popstate", syncPopState)
		return () => {
			document.removeEventListener("click", abandon, true)
			window.removeEventListener("popstate", syncPopState)
		}
	}, [])

	const setParams = useCallback<UrlParams["setParams"]>((changes, options = {}) => {
		const { replace = false, urgent = false } = options
		const queued = pending.current
		const next = new URLSearchParams(queued?.params ?? window.location.search)
		for (const [key, value] of Object.entries(changes)) {
			if (value) next.set(key, value)
			else next.delete(key)
		}
		pending.current = {
			params: next,
			modes: [...(queued?.modes ?? []), replace],
			urgent: urgent || !!queued?.urgent,
		}
		if (queued) return
		// Coalesce handlers in the same task without delaying a keystroke to another frame.
		queueMicrotask(() => {
			const waiting = pending.current
			pending.current = null
			if (!waiting) return
			const current = new URLSearchParams(window.location.search)
			const suffix = waiting.params.toString()
			if (suffix === current.toString()) return
			const href = suffix ? `${window.location.pathname}?${suffix}` : window.location.pathname
			const shouldReplace = waiting.modes.every(mode =>
				typeof mode === "function" ? mode(current) : mode,
			)
			// Preserve Next's history markers so pushState/replaceState skips Next's async
			// ACTION_RESTORE (which drops startTransition and flushes synchronously before paint)
			// while popstate still restores Next's router tree. Without them Next drops the page it
			// is still opening, which it would otherwise write over this address.
			const { finpointHistory } = window.history.state ?? {}
			const state = isPaging.current
				? { finpointHistory }
				: { ...window.history.state, finpointHistory }
			if (shouldReplace) window.history.replaceState(state, "", href)
			else window.history.pushState(state, "", href)
			const next = { key: committedRef.current.key, params: waiting.params, restored: false }
			unrendered.current = next
			if (waiting.urgent) setOverride(next)
			else startTransition(() => setOverride(next))
		})
	}, [])

	const value = useMemo(() => ({ params, restored, setParams }), [params, restored, setParams])
	return (
		<NavigateContext value={navigate}>
			<UrlParamsContext value={value}>{children}</UrlParamsContext>
		</NavigateContext>
	)
}

export function useUrlParams() {
	const context = useContext(UrlParamsContext)
	if (!context) throw new Error("useUrlParams needs UrlParamsProvider")
	return context
}

/** Opens an address as a link does. `router.push` alone keeps the params changed on this page. */
export function useNavigate() {
	const navigate = useContext(NavigateContext)
	if (!navigate) throw new Error("useNavigate needs UrlParamsProvider")
	return navigate
}
