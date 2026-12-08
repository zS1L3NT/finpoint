import { AnimatePresence, motion } from "framer-motion"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useSidebar } from "@/components/ui/sidebar"
import { DURATION, EASE_OUT, SPRING } from "@/lib/motion"

export default function SelectionBar({
	open,
	summary,
	children,
	message,
	onClear,
}: {
	open: boolean
	summary: React.ReactNode
	children: React.ReactNode
	message?: React.ReactNode
	/** Clears the selection: beside the summary on phones, after the actions on wider screens. */
	onClear?: () => void
}) {
	const { state, isMobile } = useSidebar()
	// The bar floats over the page, so it reserves its own height below the content: every row
	// can still scroll clear of it, which matters on phones, where the bar is tall.
	const [height, setHeight] = useState(0)
	const measure = (node: HTMLElement | null) => {
		if (!node) return
		const observer = new ResizeObserver(() => setHeight(node.offsetHeight))
		observer.observe(node)
		return () => observer.disconnect()
	}
	// Centre over the content column rather than the window, so the bar never runs under the
	// floating sidebar (its gap is the icon rail plus padding when collapsed).
	const sidebarGap = isMobile
		? "0px"
		: state === "expanded"
			? "var(--sidebar-width)"
			: "calc(var(--sidebar-width-icon) + 1rem)"
	return (
		<>
			{open ? (
				<div
					aria-hidden
					style={{ height: `calc(${height}px + 0.75rem + env(safe-area-inset-bottom))` }}
				/>
			) : null}
			<AnimatePresence>
				{open ? (
					<motion.aside
						ref={measure}
						layout="position"
						initial={{ opacity: 0, y: 20, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{
							opacity: 0,
							y: 8,
							scale: 0.98,
							transition: { duration: DURATION.instant, ease: EASE_OUT },
						}}
						transition={SPRING.snappy}
						style={{ left: `calc(${sidebarGap} + 0.75rem)` }}
						className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto flex max-w-4xl flex-col gap-3 rounded-2xl border bg-background/95 p-3 shadow-2xl backdrop-blur-md motion-reduce:transform-none motion-reduce:transition-none"
					>
						<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
							<div className="flex min-h-7 items-center justify-between gap-2 sm:mr-auto">
								{/* Only the summary is announced, so a change never re-reads every button. */}
								<strong className="text-sm tabular-nums" aria-live="polite">
									{summary}
								</strong>
								{onClear ? (
									<Button
										variant="ghost"
										size="sm"
										className="sm:hidden"
										onClick={onClear}
									>
										Clear
									</Button>
								) : null}
							</div>
							<div className="grid auto-cols-fr grid-flow-col gap-2 sm:flex sm:items-center">
								{children}
								{onClear ? (
									<Button
										variant="ghost"
										className="hidden sm:inline-flex"
										onClick={onClear}
									>
										Clear
									</Button>
								) : null}
							</div>
						</div>
						{message ? (
							<motion.div
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								transition={{ duration: DURATION.base, ease: EASE_OUT }}
								className="text-sm"
							>
								{message}
							</motion.div>
						) : null}
					</motion.aside>
				) : null}
			</AnimatePresence>
		</>
	)
}
