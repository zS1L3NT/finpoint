"use client"

import { usePathname, useSearchParams } from "next/navigation"
import {
	createContext,
	startTransition,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react"
import { useNavigate } from "@/hooks/use-url-params"
import { pathDashboard } from "@/routes"

export type HistoryItem = { name: string; url: string }

type HistoryUpdate = HistoryItem[] | ((current: HistoryItem[]) => HistoryItem[])

const NOOP = () => undefined

const TAB_LINKS = '[data-sidebar], [role="tablist"], nav[aria-label="Workflow views"]'
const WORKFLOW_TABS = 'nav[aria-label="Workflow views"]'

const normaliseUrl = (url: string) => {
	const destination = new URL(url, window.location.origin)
	return destination.pathname + (destination.search ? `?${destination.searchParams}` : "")
}

const withoutTrailingSelf = (history: HistoryItem[], url: string) => {
	let end = history.length
	while (end) {
		const item = history[end - 1]
		if (!item || normaliseUrl(item.url) !== url) break
		end--
	}
	return end === history.length ? history : history.slice(0, end)
}

const getValidHistory = (stored: unknown): HistoryItem[] => {
	if (!Array.isArray(stored)) return []
	return stored.filter((item): item is HistoryItem => {
		if (
			item === null ||
			typeof item !== "object" ||
			typeof item.name !== "string" ||
			item.name.trim() === "" ||
			typeof item.url !== "string" ||
			!item.url.startsWith("/")
		)
			return false
		try {
			return new URL(item.url, location.origin).origin === location.origin
		} catch {
			return false
		}
	})
}

const getStoredHistory = (): HistoryItem[] => {
	try {
		return getValidHistory(JSON.parse(localStorage.getItem("history") || "[]"))
	} catch {
		return []
	}
}

function useHistoryStack() {
	const [entries, setEntries] = useState<HistoryItem[]>([])
	const [isLoaded, setIsLoaded] = useState(false)
	const latest = useRef<HistoryItem[]>([])

	const read = useCallback(() => latest.current, [])

	const update = useCallback((next: HistoryUpdate) => {
		const value = typeof next === "function" ? next(latest.current) : next
		latest.current = value
		setEntries(value)
	}, [])

	const restore = (state: { finpointHistory?: unknown } | null) =>
		update(getValidHistory(state?.finpointHistory))

	// Next keeps its router state in `history.state`, so the entry's origins join it.
	const snapshot = (url: string) => {
		if (!isLoaded || normaliseUrl(window.location.href) !== url) return
		const next = withoutTrailingSelf(latest.current, url)
		const stored = window.history.state?.finpointHistory
		if (
			Array.isArray(stored) &&
			stored.length === next.length &&
			stored.every(
				(item, index) => item?.name === next[index]?.name && item?.url === next[index]?.url,
			)
		)
			return
		window.history.replaceState({ ...window.history.state, finpointHistory: next }, "")
	}

	useEffect(() => {
		update(withoutTrailingSelf(getStoredHistory(), normaliseUrl(window.location.href)))
		setIsLoaded(true)
	}, [])

	useEffect(() => {
		if (isLoaded) localStorage.setItem("history", JSON.stringify(entries))
	}, [isLoaded, entries])

	return { entries, isLoaded, read, update, restore, snapshot }
}

const HistoryContext = createContext<{
	latest: HistoryItem | null
	isNavigatingBack: boolean
	handlePush: (name: string) => () => void
	handlePop: () => void
	handleClear: () => void
	navigateBack: (fallback: HistoryItem) => void
}>({
	latest: null,
	isNavigatingBack: false,
	handlePush: () => NOOP,
	handlePop: NOOP,
	handleClear: NOOP,
	navigateBack: NOOP,
})

export const HistoryProvider = ({ children }: { children: React.ReactNode }) => {
	const stack = useHistoryStack()
	const [isNavigatingBack, setIsNavigatingBack] = useState(false)
	const navigate = useNavigate()
	const pathname = usePathname()
	const searchParams = useSearchParams()
	const here = pathname + (searchParams.size ? `?${searchParams}` : "")
	const pathnameRef = useRef(pathname)
	pathnameRef.current = pathname
	const pendingLink = useRef<{ destination: string; origin: HistoryItem } | null>(null)
	const isNavigatingBackRef = useRef(false)
	const pushedOrigin = useRef<string | null>(null)

	useEffect(() => {
		const rememberLink = (event: MouseEvent) => {
			if (
				event.defaultPrevented ||
				event.button !== 0 ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey
			)
				return
			const link = event.target instanceof Element ? event.target.closest("a[href]") : null
			if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("data-opens-in-place"))
				return
			if (link.closest(TAB_LINKS)) {
				pendingLink.current = null
				// Sidebar and monthly tabs clear the stack in their own onClick; Workflow tabs have none.
				if (link.closest(WORKFLOW_TABS)) stack.update([])
				return
			}
			if (link.hasAttribute("download") || (link.target && link.target !== "_self")) return
			const destination = new URL(link.href)
			const url = window.location.pathname + window.location.search
			const opensRecordsSheet =
				destination.pathname === pathDashboard() && destination.searchParams.has("records")
			if (
				destination.origin !== window.location.origin ||
				destination.pathname + destination.search === url ||
				opensRecordsSheet
			)
				return
			const name = document.querySelector("main h2")?.textContent?.trim() || document.title
			pendingLink.current = {
				destination:
					destination.pathname +
					(destination.search ? `?${destination.searchParams}` : ""),
				origin: { name, url },
			}
		}
		document.addEventListener("click", rememberLink, true)
		return () => document.removeEventListener("click", rememberLink, true)
	}, [])

	useEffect(() => {
		// Next can commit the route before this listener runs, so the stack is restored here.
		const restoreHistory = (event: PopStateEvent) => {
			pendingLink.current = null
			pushedOrigin.current = null
			stack.restore(event.state)
		}
		window.addEventListener("popstate", restoreHistory)
		return () => window.removeEventListener("popstate", restoreHistory)
	}, [])

	useEffect(() => {
		const pending = pendingLink.current
		pushedOrigin.current = null
		isNavigatingBackRef.current = false
		setIsNavigatingBack(false)
		const settledOnOrigin =
			pending &&
			pending.destination !== here &&
			new URL(pending.origin.url, window.location.origin).pathname === pathname
		if (settledOnOrigin) return
		pendingLink.current = null
		if (pending?.destination !== here) return
		stack.update(current =>
			current.at(-1)?.url === pending.origin.url ? current : [...current, pending.origin],
		)
	}, [pathname, searchParams])

	useEffect(() => {
		if (!isNavigatingBackRef.current) stack.snapshot(here)
	}, [stack.isLoaded, stack.entries, pathname, searchParams])

	const latest = stack.entries[stack.entries.length - 1] ?? null
	const { read: readStack, update: updateStack } = stack
	const contextValue = useMemo(
		() => ({
			latest,
			isNavigatingBack,
			handlePush: (name: string) => () => {
				const url = pathnameRef.current + window.location.search
				pushedOrigin.current = normaliseUrl(url)
				startTransition(() => {
					updateStack(history => [
						...(history.at(-1)?.url === url ? history.slice(0, -1) : history),
						{ name, url },
					])
				})
			},
			handlePop: () => {
				updateStack(history => history.slice(0, -1))
			},
			handleClear: () => {
				updateStack([])
			},
			navigateBack: (fallback: HistoryItem) => {
				if (isNavigatingBackRef.current) return
				const currentHere = normaliseUrl(window.location.href)
				let current = readStack()
				const top = current[current.length - 1]
				const skipsUnrenderedDrillEntry =
					pushedOrigin.current === currentHere &&
					top &&
					normaliseUrl(top.url) === currentHere
				if (skipsUnrenderedDrillEntry) current = current.slice(0, -1)
				pushedOrigin.current = null
				const target = current[current.length - 1] ?? fallback
				updateStack(current.length ? current.slice(0, -1) : current)
				if (normaliseUrl(target.url) === currentHere) return
				isNavigatingBackRef.current = true
				setIsNavigatingBack(true)
				navigate(target.url)
			},
		}),
		[latest, isNavigatingBack, readStack, updateStack, navigate],
	)

	return <HistoryContext.Provider value={contextValue}>{children}</HistoryContext.Provider>
}

export const useHistory = () => useContext(HistoryContext)
