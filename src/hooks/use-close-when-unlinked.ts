import { useEffect, useRef } from "react"

export function useCloseWhenUnlinked(linked: string | null, close: () => void) {
	const wasLinked = useRef(false)
	useEffect(() => {
		if (linked) wasLinked.current = true
		else if (wasLinked.current) {
			wasLinked.current = false
			close()
		}
	}, [linked])
}
