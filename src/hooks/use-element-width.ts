import { useLayoutEffect, useState } from "react"

/** The width of the element `ref` is given to, measured before it paints; 0 until then. */
export function useElementWidth() {
	const [element, ref] = useState<HTMLElement | null>(null)
	const [width, setWidth] = useState(0)

	useLayoutEffect(() => {
		if (!element) return
		setWidth(element.clientWidth)
		const observer = new ResizeObserver(() => setWidth(element.clientWidth))
		observer.observe(element)
		return () => observer.disconnect()
	}, [element])

	return { ref, width }
}
