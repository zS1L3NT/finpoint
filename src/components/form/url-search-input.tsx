"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { Input } from "@/components/ui/input"

export default function UrlSearchInput({
	value,
	param = "query",
	...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "defaultValue" | "ref"> & {
	value: string
	param?: string
}) {
	const input = useRef<HTMLInputElement>(null)
	// URL updates commit in a transition; a controlled input would restore stale text meanwhile.
	useLayoutEffect(() => {
		const element = input.current
		if (!element || element.value === value) return
		// A commit older than the address would undo what is being typed; the newest one follows it.
		const isStale = (new URLSearchParams(window.location.search).get(param) ?? "") !== value
		if (isStale && document.activeElement === element) return
		element.value = value
	}, [value, param])

	useEffect(() => {
		const restore = () => {
			if (input.current)
				input.current.value = new URLSearchParams(window.location.search).get(param) ?? ""
		}
		window.addEventListener("popstate", restore)
		return () => window.removeEventListener("popstate", restore)
	}, [param])

	return <Input {...props} data-search-input ref={input} defaultValue={value} />
}
