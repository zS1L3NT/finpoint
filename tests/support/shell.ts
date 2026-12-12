// Helpers for the shell, lists and Records feature tests (writer slice T14). Everything here
// finds elements by role, label or text, and reads only what a person sees: the URL, focus,
// geometry and painted styles.
import type { Locator, Page } from "@playwright/test"
import { expect } from "./browser"
import type { RowAnimationSample } from "./motion"

/**
 * Opens `url` and waits until the app's navigation history has loaded. Before then a link
 * click is a plain browser navigation and records no Back origin. The persisted `history`
 * key is a durable contract (a reload restores it), so waiting on it is a readiness check.
 */
export async function gotoReady(page: Page, url: string) {
	await page.goto(url)
	await expect.poll(() => page.evaluate(() => localStorage.getItem("history"))).not.toBeNull()
}

/** Starts again with the empty navigation history a fresh browser would have. */
export async function resetHistory(page: Page, url: string) {
	await page.evaluate(() => localStorage.clear())
	await gotoReady(page, url)
}

/** The page's own heading: the first level-2 heading in the main region. */
export const pageHeading = (page: Page) =>
	page.getByRole("main").getByRole("heading", { level: 2 }).first()

/** A Back control that is absent must stay absent after the page settles, not only at once. */
export async function expectNoBack(page: Page) {
	const back = page.getByRole("button", { name: /^Back to / })
	await expect(back).toHaveCount(0)
	await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)))
	await expect(back).toHaveCount(0)
}

/** The named Back control is visible and sits above the page heading. */
export async function expectBackAboveHeading(page: Page, name: string) {
	const back = page.getByRole("button", { name, exact: true })
	await expect(back).toBeVisible()
	// Poll: the heading may still be in its entrance animation.
	await expect
		.poll(async () => {
			const [backBox, headingBox] = await Promise.all([
				back.boundingBox(),
				pageHeading(page).boundingBox(),
			])
			if (!backBox || !headingBox) return Number.NaN
			return headingBox.y - (backBox.y + backBox.height)
		}, "Back sits above the heading")
		.toBeGreaterThan(0)
}

/** Waits for every running animation in the document to finish. */
export async function settle(page: Page) {
	await expect
		.poll(() =>
			page.evaluate(
				() => document.getAnimations().filter(a => a.playState === "running").length,
			),
		)
		.toBe(0)
}

/**
 * The alpha of whatever paints over the page corner once motion settles: the backdrop of an
 * open modal. A point 4px in from the top-left corner lies outside every dialog and sheet
 * (dialogs are centred, side sheets open on the right and bottom sheets on the bottom).
 */
export async function backdropAlpha(page: Page) {
	await settle(page)
	return page.evaluate(() => {
		const element = document.elementFromPoint(4, 4)
		if (!element) return 0
		const canvas = document.createElement("canvas")
		canvas.width = canvas.height = 1
		const context = canvas.getContext("2d")
		if (!context) throw new Error("Canvas is required to measure backdrop alpha")
		context.fillStyle = getComputedStyle(element).backgroundColor
		context.fillRect(0, 0, 1, 1)
		return (context.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255
	})
}

/** Whether the page keeps its scrollbar, width and scroll position. */
async function pageScroll(page: Page) {
	return page.evaluate(() => {
		const html = document.documentElement
		return {
			overflow: [html, document.body].map(node => {
				const style = getComputedStyle(node)
				return [style.overflowY, style.paddingRight, style.marginRight].join(" ")
			}),
			width: html.clientWidth,
			top: Math.round(scrollY),
		}
	})
}

/**
 * Scrolls the page to `top`, opens `trigger` from the keyboard, and checks that the popup it
 * opens leaves the page's scrollbar, width and scroll position as they were.
 */
export async function expectOpenKeepsScroll(page: Page, trigger: Locator, top = 120) {
	await page.evaluate(y => scrollTo(0, y), top)
	await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBeGreaterThan(0)
	const before = await pageScroll(page)
	// Focus without scrolling and press Enter, as a pointer click would first scroll its target.
	await trigger.evaluate(element => (element as HTMLElement).focus({ preventScroll: true }))
	await page.keyboard.press("Enter")
	await expect(page.getByRole("listbox").or(page.getByRole("dialog")).first()).toBeVisible()
	await settle(page)
	expect(await pageScroll(page)).toEqual(before)
}

/** The element's box, after waiting for it to be visible. */
export async function box(locator: Locator) {
	await expect(locator).toBeVisible()
	const rect = await locator.boundingBox()
	if (!rect) throw new Error("Expected a layout box")
	return rect
}

/** What a painted-motion recording follows: list items, list items with their day headers, or cards. */
export type PaintedKind = "items" | "days" | "cards"

/**
 * One frame of what a person sees of an element: its painted opacity (its own times every
 * ancestor's), its on-screen box, and the scale and rotation every transform on it and its
 * ancestors adds up to. Every field is measured; none is filled in.
 */
export type PaintedFrame = {
	time: number
	opacity: number
	x: number
	y: number
	width: number
	height: number
	scaleX: number
	scaleY: number
	angle: number
	/** When each opacity animation on the item or a wrapper of its own is scheduled to start,
	 * so a cascade's order does not depend on how often frames are painted. */
	starts: number[]
}

export type PaintedSample = { text: string; frames: PaintedFrame[] }

/**
 * Records the painted motion of what a person sees enter while `reveal` runs, frame by frame.
 * Nothing is marked or selected by DOM shape:
 * - an item is a visible link that opens a Record or Statement (one per destination);
 * - a day header is the visible "N Records" count text;
 * - a card is an article.
 * Opacity, scale and rotation are composed over the element and all its ancestors, and the
 * box is where it is painted, so the result does not depend on which wrapper the app
 * animates. With `fresh`, items already on screen before `reveal` are left out. Samples come
 * in visible order: top to bottom, then left to right.
 */
export async function paintedRows(
	page: Page,
	kind: PaintedKind,
	reveal: () => Promise<unknown>,
	{ fresh = false } = {},
): Promise<PaintedSample[]> {
	await page.evaluate(
		([kind, fresh]) => {
			type Frame = {
				time: number
				opacity: number
				x: number
				y: number
				width: number
				height: number
				scaleX: number
				scaleY: number
				angle: number
				starts: number[]
			}
			const tracks = new Map<string, { text: string; frames: Frame[] }>()
			const visible = (element: Element) => {
				const rect = element.getBoundingClientRect()
				return (
					rect.width > 0 &&
					rect.height > 0 &&
					rect.bottom > 0 &&
					rect.top < innerHeight &&
					getComputedStyle(element).visibility !== "hidden"
				)
			}
			const find = () => {
				const found = new Map<string, Element>()
				if (kind === "cards") {
					for (const [index, card] of [
						...document.getElementsByTagName("article"),
					].entries())
						if (visible(card))
							found.set(
								`card ${index} ${card.textContent?.trim().slice(0, 60)}`,
								card,
							)
					return found
				}
				for (const link of [...document.links]) {
					const target = new URL(link.href).searchParams
					if (!target.has("record") && !target.has("statement")) continue
					const key = `item ${target.get("record") ?? target.get("statement")}`
					if (!found.has(key) && visible(link)) found.set(key, link)
				}
				if (kind === "days") {
					// The count is split over several text nodes, so match whole leaf elements.
					const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT)
					for (let node = walker.nextNode(); node; node = walker.nextNode()) {
						const element = node as Element
						if (element.childElementCount) continue
						const text = element.textContent?.replace(/\s+/g, " ").trim() ?? ""
						if (text.match(/^\d+ records?$/i) && visible(element))
							found.set(`day ${element.parentElement?.textContent?.trim()}`, element)
					}
				}
				return found
			}
			const before = fresh ? new Set(find().keys()) : new Set<string>()
			// Per frame, each element's painted opacity and the linear part of its painted
			// transform: its own translate, rotate, scale and transform after its ancestors'.
			const painted = new Map<Element, { opacity: number; matrix: DOMMatrix }>()
			const own = (style: CSSStyleDeclaration) => {
				const matrix = new DOMMatrix()
				const rotate = style.rotate.match(/^(-?[\d.]+)deg$/)
				if (rotate) matrix.rotateSelf(Number(rotate[1]))
				if (style.scale !== "none") {
					const [x = 1, y = x] = style.scale.split(" ").map(Number)
					matrix.scaleSelf(x, y)
				}
				if (style.transform !== "none") matrix.multiplySelf(new DOMMatrix(style.transform))
				return matrix
			}
			const paint = (element: Element | null): { opacity: number; matrix: DOMMatrix } => {
				if (!element) return { opacity: 1, matrix: new DOMMatrix() }
				const cached = painted.get(element)
				if (cached) return cached
				const style = getComputedStyle(element)
				const parent = paint(element.parentElement)
				const value = {
					opacity: Number(style.opacity) * parent.opacity,
					matrix: parent.matrix.multiply(own(style)),
				}
				painted.set(element, value)
				return value
			}
			// The scheduled starts of opacity animations on the item and on wrappers that hold no
			// other item: a fade shared with other items (the page's) is not the item's entrance.
			const starts = (element: Element, items: Element[]) => {
				const found: number[] = []
				for (
					let node: Element | null = element;
					node && items.every(item => item === element || !node?.contains(item));
					node = node.parentElement
				)
					for (const animation of node.getAnimations()) {
						const effect = animation.effect
						if (!(effect instanceof KeyframeEffect)) continue
						if (!effect.getKeyframes().some(frame => "opacity" in frame)) continue
						if (typeof animation.startTime !== "number") continue
						found.push(animation.startTime + Number(effect.getComputedTiming().delay))
					}
				return found
			}
			let stop = false
			const tick = (time: number) => {
				if (stop) return
				painted.clear()
				const current = find()
				const items = [...current.values()]
				for (const [key, element] of current) {
					if (before.has(key)) continue
					const rect = element.getBoundingClientRect()
					const { opacity, matrix } = paint(element)
					let track = tracks.get(key)
					if (!track) {
						track = { text: key, frames: [] }
						tracks.set(key, track)
					}
					track.frames.push({
						time,
						opacity,
						x: rect.x,
						y: rect.y,
						width: rect.width,
						height: rect.height,
						scaleX: Math.hypot(matrix.a, matrix.b),
						scaleY: Math.hypot(matrix.c, matrix.d),
						angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
						starts: starts(element, items),
					})
				}
				requestAnimationFrame(tick)
			}
			requestAnimationFrame(tick)
			Reflect.set(window, "__paintedRows", () => {
				stop = true
				return [...tracks.values()]
			})
		},
		[kind, fresh] as const,
	)
	await reveal()
	// Let every entrance finish before reading the recording.
	await page.waitForTimeout(300)
	await settle(page)
	await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)))
	const tracks: PaintedSample[] = await page.evaluate(() =>
		Reflect.get(window, "__paintedRows")(),
	)
	const rest = (sample: PaintedSample) => sample.frames.at(-1) ?? { x: 0, y: 0 }
	return tracks
		.filter(track => track.frames.length > 0)
		.sort((a, b) => Math.round(rest(a).y) - Math.round(rest(b).y) || rest(a).x - rest(b).x)
}

/** A frame's spatial pose relative to where the element comes to rest, rounded to what shows. */
function pose(frame: PaintedFrame, rest: PaintedFrame) {
	const round = (value: number, step: number) => Math.round(value / step) * step
	return [
		round(frame.x - rest.x, 0.5),
		round(frame.y - rest.y, 0.5),
		round(frame.width, 0.5),
		round(frame.height, 0.5),
		round(frame.scaleX, 0.005),
		round(frame.scaleY, 0.005),
		round(frame.angle, 0.5),
	].join("|")
}

/** Whether every frame of a sample sits in its resting pose: nothing moved, resized or turned. */
export function restsThroughout(sample: PaintedSample) {
	const last = sample.frames.at(-1)
	return !!last && sample.frames.every(frame => pose(frame, last) === pose(last, last))
}

/**
 * Reduced motion, from painted geometry: each sample may fade, and may snap once from an
 * initial pose to its resting one, but never moves, resizes, scales or turns through
 * in-between poses, and never leaves its resting pose again.
 */
export function expectPaintedStill(samples: PaintedSample[], minimumRows = 1) {
	expect(samples.length).toBeGreaterThanOrEqual(minimumRows)
	for (const sample of samples) {
		const last = sample.frames.at(-1)
		expect(sample.frames.length, `${sample.text}: frames`).toBeGreaterThan(2)
		if (!last) throw new Error(`${sample.text}: no frames`)
		expect(sample.frames[0]?.height, `${sample.text}: occupies layout`).toBeGreaterThan(0)
		expect(last.opacity, `${sample.text}: settled opacity`).toBeGreaterThan(0.99)
		const poses = sample.frames.map(frame => pose(frame, last))
		expect(new Set(poses).size, `${sample.text}: no in-between poses`).toBeLessThanOrEqual(2)
		const resting = pose(last, last)
		const settled = poses.indexOf(resting)
		expect(
			poses.slice(settled).every(value => value === resting),
			`${sample.text}: the resting pose does not replay`,
		).toBe(true)
	}
}

/**
 * The samples in the shared frame sampler's shape, for its cascade assertion, which reads
 * opacity over time. The measured painted pose becomes a transform matrix.
 */
export function asRowSamples(samples: PaintedSample[]): RowAnimationSample[] {
	return samples.map(sample => {
		const last = sample.frames.at(-1)
		return {
			text: sample.text,
			frames: sample.frames.map(frame => {
				const radians = (frame.angle * Math.PI) / 180
				const dx = Math.round((frame.x - (last?.x ?? frame.x)) * 10) / 10
				const dy = Math.round((frame.y - (last?.y ?? frame.y)) * 10) / 10
				const still = last ? pose(frame, last) === pose(last, last) : true
				const matrix = [
					frame.scaleX * Math.cos(radians),
					frame.scaleX * Math.sin(radians),
					-frame.scaleY * Math.sin(radians),
					frame.scaleY * Math.cos(radians),
					dx,
					dy,
				]
				return {
					time: frame.time,
					opacity: frame.opacity,
					transform: still ? "none" : `matrix(${matrix.join(", ")})`,
					translate: "none",
					scale: "none",
					rotate: "none",
					xOverflow: 0,
					yOverflow: 0,
					layoutWidth: frame.width,
					layoutHeight: frame.height,
					layoutX: frame.x,
					layoutY: frame.y,
					animationStarts: frame.starts,
				}
			}),
		}
	})
}

/** A Record row's link, which opens the Record. */
export const openRecord = (scope: Page | Locator, title: string) =>
	scope.getByRole("link", { name: `Open ${title}`, exact: true }).filter({ visible: true })

/**
 * The boxes of the visible copies of `text` on the row a link starts: on the link's line or
 * the line under it. Rows have no role on phones, so a row is the band its link starts.
 */
export async function inRow(scope: Page | Locator, link: Locator, text: string) {
	const start = await box(link.first())
	const top = start.y - 6
	const bottom = start.y + start.height + 28
	const boxes: { x: number; y: number; width: number; height: number }[] = await scope
		.getByText(text, { exact: true })
		.filter({ visible: true })
		.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().toJSON()))
	return boxes.filter(rect => rect.y + rect.height / 2 > top && rect.y + rect.height / 2 < bottom)
}
