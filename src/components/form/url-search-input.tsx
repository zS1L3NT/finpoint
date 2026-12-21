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
	// Next commits URL updates in a transition; a controlled input would restore stale text meanwhile.
	useLayoutEffect(() => {
		if (input.current && input.current.value !== value) input.current.value = value
	}, [value])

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
