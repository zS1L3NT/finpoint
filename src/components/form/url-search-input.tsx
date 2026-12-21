"use client"

import { useLayoutEffect, useRef } from "react"
import { Input } from "@/components/ui/input"

export default function UrlSearchInput({
	value,
	...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "defaultValue" | "ref"> & {
	value: string
}) {
	const input = useRef<HTMLInputElement>(null)
	// Next commits URL updates in a transition; a controlled input would restore stale text meanwhile.
	useLayoutEffect(() => {
		if (input.current && input.current.value !== value) input.current.value = value
	}, [value])

	return <Input {...props} ref={input} defaultValue={value} />
}
