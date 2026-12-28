import { useLayoutEffect, useState } from "react"

/**
 * A virtualizer's `shouldAdjustScrollPositionOnItemSizeChange`: Safari cancels a smooth scroll,
 * such as the End key's, when a script writes the scroll position.
 */
export const leaveScrollToBrowser = () => false

export function useVirtualScrollMargin(
	targetRef: React.RefObject<HTMLElement | null>,
	scrollElement?: HTMLElement | null,
	extraOffsetRef?: React.RefObject<HTMLElement | null>,
) {
	const [margin, setMargin] = useState(0)

	useLayoutEffect(() => {
		const node = targetRef.current
		if (!node) return
		const measure = () => {
			const el = targetRef.current
			if (!el) return
			const extra = extraOffsetRef?.current?.offsetHeight ?? 0
			const next =
				scrollElement !== undefined
					? scrollElement
						? Math.round(
								el.getBoundingClientRect().top -
									scrollElement.getBoundingClientRect().top +
									scrollElement.scrollTop +
									extra,
							)
						: 0
					: Math.round(el.getBoundingClientRect().top + window.scrollY + extra)
			setMargin(prev => (prev === next ? prev : next))
		}
		measure()
		window.addEventListener("resize", measure, { passive: true })
		const observer = new ResizeObserver(measure)
		observer.observe(node)
		if (scrollElement) {
			observer.observe(scrollElement)
			for (const child of scrollElement.children) observer.observe(child)
		} else {
			observer.observe(document.body)
		}
		return () => {
			window.removeEventListener("resize", measure)
			observer.disconnect()
		}
	}, [targetRef, scrollElement, extraOffsetRef])

	return margin
}
