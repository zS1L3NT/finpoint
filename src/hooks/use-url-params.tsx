"use client"

// `useSearchParams()` only changes when a navigation commits, so a URL built from it while another
// navigation is pending drops that navigation's changes.

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { createContext, useContext, useEffect, useRef, useState } from "react"

type Replace = boolean | ((committed: URLSearchParams) => boolean)

type UrlParams = {
	params: URLSearchParams
	setParams: (
		changes: Record<string, string | null | undefined>,
		options?: { replace?: Replace },
	) => void
}

type Navigation = { href: string; suffix: string; modes: Replace[] }

type Pending = { head: URLSearchParams | null; waiting: Navigation | null }

type Phase =
	| { name: "idle" }
	| { name: "draining" }
	| { name: "awaiting-commit"; settle: () => void }

const COMMIT_TIMEOUT_MS = 3000

const NOTHING_PENDING: Pending = { head: null, waiting: null }

const UrlParamsContext = createContext<UrlParams | null>(null)

export function UrlParamsProvider({ children }: { children: React.ReactNode }) {
	const committed = useSearchParams()
	const router = useRouter()
	const pathname = usePathname()
	// The params requested but not committed yet. A plain state, not a transition: the router
	// commits inside its own transition, which React would hold back behind one that waits for it.
	const [requested, setRequested] = useState<URLSearchParams | null>(null)
	const params = requested ?? committed

	// The router drops navigations started while another is in flight, and not always the older
	// one, so only one is sent at a time. Changes requested meanwhile wait as one navigation to
	// the latest params; it pushes when any of them asked for a new history entry.
	const latest = useRef(committed)
	const pending = useRef<Pending>(NOTHING_PENDING)
	const phase = useRef<Phase>({ name: "idle" })
	const url = `${pathname}?${committed}`
	useEffect(() => {
		latest.current = committed
		if (phase.current.name === "awaiting-commit") phase.current.settle()
	}, [url])

	useEffect(() => {
		const abandon = (event: MouseEvent) => {
			if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
			const link = event.target instanceof Element ? event.target.closest("a[href]") : null
			if (
				!link ||
				link.getAttribute("target") === "_blank" ||
				link.hasAttribute("data-opens-in-place")
			)
				return
			pending.current = NOTHING_PENDING
		}
		document.addEventListener("click", abandon, true)
		return () => document.removeEventListener("click", abandon, true)
	}, [])

	const drain = async () => {
		await Promise.resolve()
		while (pending.current.waiting) {
			const { href, suffix, modes } = pending.current.waiting
			pending.current = { ...pending.current, waiting: null }
			// A navigation to the URL already shown never commits, so there is nothing to wait for.
			if (suffix === latest.current.toString()) continue
			const replace = modes.every(mode =>
				typeof mode === "function" ? mode(latest.current) : mode,
			)
			const commit = new Promise<void>(resolve => {
				phase.current = { name: "awaiting-commit", settle: resolve }
				setTimeout(resolve, COMMIT_TIMEOUT_MS)
			})
			if (replace) router.replace(href, { scroll: false })
			else router.push(href, { scroll: false })
			await commit
			phase.current = { name: "draining" }
		}
	}

	const setParams: UrlParams["setParams"] = (changes, { replace = false } = {}) => {
		const next = new URLSearchParams(pending.current.head ?? params)
		for (const [key, value] of Object.entries(changes)) {
			if (value) next.set(key, value)
			else next.delete(key)
		}
		const suffix = next.toString()
		const href = suffix ? `${pathname}?${suffix}` : pathname
		const waiting = {
			href,
			suffix,
			modes: [...(pending.current.waiting?.modes ?? []), replace],
		}
		pending.current = { head: next, waiting }
		setRequested(next)
		if (phase.current.name !== "idle") return
		phase.current = { name: "draining" }
		void drain().finally(() => {
			phase.current = { name: "idle" }
			pending.current = { ...pending.current, head: null }
			setRequested(null)
		})
	}

	return <UrlParamsContext value={{ params, setParams }}>{children}</UrlParamsContext>
}

export function useUrlParams() {
	const context = useContext(UrlParamsContext)
	if (!context) throw new Error("useUrlParams needs UrlParamsProvider")
	return context
}
