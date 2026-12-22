import { useSyncExternalStore } from "react"

export const MOBILE_BREAKPOINT = 768

const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(callback: () => void) {
	const mql = window.matchMedia(QUERY)
	mql.addEventListener("change", callback)
	return () => mql.removeEventListener("change", callback)
}

function getSnapshot() {
	return window.innerWidth < MOBILE_BREAKPOINT
}

function getServerSnapshot() {
	return false
}

export function useIsMobile() {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
