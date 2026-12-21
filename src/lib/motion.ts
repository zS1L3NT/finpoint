import type { Transition } from "framer-motion"

export const EASE_OUT = [0.23, 1, 0.32, 1] as const

const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const

/** Durations in seconds. UI motion stays under 300ms; frequent actions sit at the low end. */
export const DURATION = {
	instant: 0.12,
	fast: 0.16,
	base: 0.22,
	slow: 0.3,
} as const

/** Chart data intro, in milliseconds: the marks reveal once per data context. */
export const CHART_INTRO_MS = 450

export const TRANSITION = {
	fast: { duration: DURATION.fast, ease: EASE_OUT },
	base: { duration: DURATION.base, ease: EASE_OUT },
	move: { duration: DURATION.slow, ease: EASE_IN_OUT },
} satisfies Record<string, Transition>

export const SPRING = {
	snappy: { type: "spring", duration: 0.3, bounce: 0 },
	smooth: { type: "spring", duration: 0.45, bounce: 0 },
	lively: { type: "spring", duration: 0.4, bounce: 0.15 },
} satisfies Record<string, Transition>

/**
 * How a table's rows enter:
 * - `cascade`: first arrival of the data; the rows on screen rise in one after another.
 * - `refilter`: the rows changed on the same page (filters, search, edits that add or remove
 *   rows); the same rise, but quicker and shorter so repeated changes stay light.
 * - `fade`: everything else (a new page, rows joining later); a plain brief fade.
 */
export type RowEntrance = "cascade" | "refilter" | "fade"

const cascadeDelay = (index: number) => (0.45 * index) / (index + 15)

const ROW_ENTER_CLASS: Record<RowEntrance, string> = {
	cascade: "row-enter-cascade",
	refilter: "row-enter-refilter",
	fade: "row-enter-fade",
}

export const rowEnter = (
	index: number,
	entrance: RowEntrance,
): { className: string; style?: React.CSSProperties } => {
	const className = ROW_ENTER_CLASS[entrance]
	if (entrance === "fade") return { className }
	const delay = cascadeDelay(index) * (entrance === "refilter" ? 2 / 3 : 1)
	return {
		className,
		style: { "--row-delay": `${delay * 1000}ms` } as React.CSSProperties,
	}
}

// Critically damped spring matching SPRING.snappy (duration 0.3, bounce 0), sampled at 5ms steps
// so WAAPI compositor slides follow Framer Motion's exact trajectory within sub-pixel bounds.
const ROW_LEAVE_FADE_MS = DURATION.fast * 1000
const ROW_LEAVE_EASE = `cubic-bezier(${EASE_OUT.join(", ")})`
const ROW_SLIDE_MS = DURATION.slow * 1000
const ROW_SLIDE_EASING =
	"linear(0,0.0107,0.0387,0.0788,0.1271,0.1803,0.2361,0.2926,0.3486,0.403,0.4551,0.5045,0.5509,0.5941,0.6342,0.6711,0.7049,0.7357,0.7638,0.7892,0.8122,0.8329,0.8515,0.8682,0.8832,0.8966,0.9085,0.9191,0.9286,0.937,0.9445,0.9511,0.957,0.9621,0.9667,0.9708,0.9743,0.9775,0.9802,0.9827,0.9848,0.9867,0.9884,0.9898,0.9911,0.9922,0.9932,0.9941,0.9948,0.9955,0.996,0.9965,0.997,0.9974,0.9977,0.998,0.9983,0.9985,0.9987,0.9989,1)"

/**
 * Plays the exit fade of a leaving selected row while it holds layout space.
 */
export function animateRowLeave(element: HTMLElement) {
	return element.animate([{ opacity: 1 }, { opacity: 0 }], {
		duration: ROW_LEAVE_FADE_MS,
		easing: ROW_LEAVE_EASE,
		fill: "forwards",
	})
}

/**
 * Slides a remaining row up into the gap closed by a leaving selected row, following SPRING.snappy.
 */
export function animateRowSlide(element: HTMLElement, dy: number) {
	return element.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
		duration: ROW_SLIDE_MS,
		easing: ROW_SLIDE_EASING,
	})
}

export const cardEnter = (index: number) => ({
	initial: { opacity: 0, y: 6 },
	animate: { opacity: 1, y: 0 },
	transition: { ...TRANSITION.base, delay: cascadeDelay(index) },
})

export const cardEnterProps = (
	index: number,
): { className: string; style: React.CSSProperties } => ({
	className: "card-enter-cascade",
	style: { "--row-delay": `${cascadeDelay(index) * 1000}ms` } as React.CSSProperties,
})

/**
 * Motion props for a block that collapses to nothing: height and margin close together. It
 * clips only while moving, so focus rings of the fields inside stay whole once it is open.
 */
export const COLLAPSE_MOTION = {
	initial: { opacity: 0, height: 0, marginTop: -16, overflow: "hidden" },
	animate: {
		opacity: 1,
		height: "auto",
		marginTop: 0,
		transitionEnd: { overflow: "visible" },
	},
	exit: {
		opacity: 0,
		height: 0,
		marginTop: -16,
		overflow: "hidden",
		transition: TRANSITION.fast,
	},
	transition: {
		height: SPRING.smooth,
		marginTop: SPRING.smooth,
		opacity: TRANSITION.base,
	},
} as const

/**
 * COLLAPSE_MOTION for a note that belongs to the field above it. It opens 8px under that field,
 * where the field's own notes sit, instead of a whole 16px gap between fields.
 */
export const FIELD_NOTE_COLLAPSE_MOTION = {
	...COLLAPSE_MOTION,
	animate: { ...COLLAPSE_MOTION.animate, marginTop: -8 },
} as const
