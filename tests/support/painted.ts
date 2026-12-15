// The new suite's frame sampler. It follows the elements a Locator resolves to and records what
// a person sees of each, frame by frame: its painted opacity, where it paints, and how far it is
// scaled or turned. Nothing is found by markup: the Locator names the items, and inside the page
// the sampler only walks from the elements it resolved.
import type { JSHandle, Locator, Page } from "@playwright/test"
import { expect } from "./browser"
import type { RowAnimationSample } from "./motion"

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

/** What the sampler follows: the elements a Locator resolves to, or one element already found. */
type Target = Locator | JSHandle<Element | null>

/** The recorder that runs in the page; see `record`. */
type Recorder = {
	classify: (target: number, elements: Element[], mode: "track" | "exclude") => void
	arm: () => void
	stillFor: () => number
	stop: () => { times: number[]; targets: (PaintedSample & { connected: boolean })[][] }
}

const isLocator = (target: Target): target is Locator => "evaluateAll" in target

/**
 * Records, frame by frame, the painted motion of every element each target resolves to while
 * `reveal` runs, until `until` ends: "still" waits at least 400ms and then until nothing
 * recorded has changed for 250ms and at least three painted frames; a number waits that many
 * milliseconds.
 *
 * A Locator cannot be resolved inside the page, so the page records every element added to the
 * document from the first frame it paints, and this side resolves each Locator again every few
 * frames: an added element a Locator names keeps the frames recorded before it was named, and
 * one no Locator names within a second of its arrival is dropped. Items that arrive during `reveal` are therefore followed from
 * their first painted frame, and an element that is replaced is followed as a new item. With
 * `fresh`, the elements a target names before `reveal` are left out.
 *
 * Returns, for each target, one sample per element it named, and the time of every frame.
 */
export async function record(
	page: Page,
	targets: Target[],
	reveal: () => Promise<unknown>,
	{ fresh = false, until = "still" }: { fresh?: boolean; until?: "still" | number } = {},
) {
	const state = await page.evaluateHandle(install, targets.length)
	const classify = (index: number, mode: "track" | "exclude") => {
		const target = targets[index] as Target
		return isLocator(target)
			? target.evaluateAll(
					(elements, [state, index, mode]) => state.classify(index, elements, mode),
					[state, index, mode] as const,
				)
			: target.evaluate(
					(element, [state, index, mode]) =>
						state.classify(index, element ? [element] : [], mode),
					[state, index, mode] as const,
				)
	}
	const all = (mode: "track" | "exclude") =>
		Promise.all(targets.map((_, index) => classify(index, mode)))
	await all(fresh ? "exclude" : "track")
	// Frames start only now. Before the Locators were first resolved nothing was followed, so an
	// item already on screen would read as not rendered and then rise into view.
	await state.evaluate(state => state.arm())
	let polling = true
	const poller = (async () => {
		while (polling) {
			for (const [index, target] of targets.entries())
				if (isLocator(target)) await classify(index, "track")
			await new Promise(resolve => setTimeout(resolve, 30))
		}
	})()
	try {
		await reveal()
		if (until === "still") {
			await page.waitForTimeout(400)
			await expect
				.poll(() => state.evaluate(state => state.stillFor()), {
					message: "the recorded elements come to rest",
					timeout: 10_000,
					intervals: [50],
				})
				.toBeGreaterThanOrEqual(250)
		} else await page.waitForTimeout(until)
	} finally {
		polling = false
		await poller
	}
	await all("track")
	const recording = await state.evaluate(state => state.stop())
	await state.dispose()
	return recording
}

// Runs in the page: the recorder `record` drives. Element frames are read once per animation
// frame; an element's painted opacity and transform are composed over its ancestors.
function install(count: number): Recorder {
	// A frame as recorded: the fades that may be the element's own, each with the element that
	// holds it (an id), until the end decides which holders are the item's own.
	type Raw = PaintedFrame & { held: [number, number][] }
	const times: number[] = []
	const tracked = Array.from(
		{ length: count },
		() => new Map<Element, { text: string; frames: Raw[] }>(),
	)
	const excluded = Array.from({ length: count }, () => new Set<Element>())
	// Elements added since recording began that no target has yet named or declined. An element
	// may take its role or name a while after it is added, or be hidden from the accessibility
	// tree while a sheet closes over it, so a target declines it only after GRACE ms.
	const GRACE = 1000
	const pending = new Map<Element, { added: number; frames: Raw[]; unchecked: Set<number> }>()
	const observer = new MutationObserver(mutations => {
		for (const mutation of mutations)
			for (const node of mutation.addedNodes) {
				if (!(node instanceof Element)) continue
				const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT)
				for (let element: Node | null = node; element; element = walker.nextNode())
					if (
						element instanceof Element &&
						!pending.has(element) &&
						!tracked.some(target => target.has(element as Element))
					)
						pending.set(element, {
							added: performance.now(),
							frames: [],
							unchecked: new Set(tracked.map((_, index) => index)),
						})
			}
	})
	observer.observe(document, { childList: true, subtree: true })

	const label = (element: Element) =>
		(element.getAttribute("aria-label") || element.textContent || "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 80)
	// Per frame, each element's painted opacity and the linear part of its painted transform:
	// its own translate, rotate, scale and transform after its ancestors'.
	let painted = new Map<Element, { opacity: number; matrix: DOMMatrix }>()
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
	const rendered = (element: Element) => {
		if (!element.isConnected) return false
		const rect = element.getBoundingClientRect()
		return (
			rect.width > 0 &&
			rect.height > 0 &&
			rect.bottom > 0 &&
			rect.top < innerHeight &&
			getComputedStyle(element).visibility !== "hidden"
		)
	}
	// Per frame, the scheduled start of every opacity animation, by the element it runs on.
	let fades = new Map<Element, number[]>()
	const ids = new Map<Element, number>()
	const idOf = (element: Element) => {
		const id = ids.get(element) ?? ids.size
		ids.set(element, id)
		return id
	}
	const frame = (element: Element, time: number): Raw => {
		const rect = element.getBoundingClientRect()
		const { opacity, matrix } = paint(element)
		const held: [number, number][] = []
		for (let node: Element | null = element; node; node = node.parentElement)
			for (const start of fades.get(node) ?? []) held.push([idOf(node), start])
		return {
			time,
			opacity,
			x: rect.x,
			y: rect.y,
			width: rect.width,
			height: rect.height,
			scaleX: Math.hypot(matrix.a, matrix.b),
			scaleY: Math.hypot(matrix.c, matrix.d),
			angle: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
			starts: [],
			held,
		}
	}

	let stopped = false
	let armed = false
	let previous = ""
	let changed = performance.now()
	// Frames painted since the last change: a starved runner can go 250ms without painting in the
	// middle of a fade, so rest needs painted frames that show no change, not just quiet time.
	let unchanged = 0
	const tick = (time: number) => {
		if (stopped) return
		if (!armed) return void requestAnimationFrame(tick)
		painted = new Map()
		fades = new Map()
		for (const animation of document.getAnimations()) {
			const effect = animation.effect
			if (!(effect instanceof KeyframeEffect) || !effect.target) continue
			if (typeof animation.startTime !== "number") continue
			if (!effect.getKeyframes().some(keyframe => "opacity" in keyframe)) continue
			const start = animation.startTime + Number(effect.getComputedTiming().delay)
			fades.set(effect.target, [...(fades.get(effect.target) ?? []), start])
		}
		times.push(time)
		const signature: number[] = []
		for (const target of tracked) {
			for (const [element, sample] of target) {
				if (!rendered(element)) continue
				const value = frame(element, time)
				sample.frames.push(value)
				signature.push(value.opacity, value.x, value.y, value.width, value.height)
				signature.push(value.scaleX, value.scaleY, value.angle)
			}
		}
		for (const [element, entry] of pending)
			if (rendered(element)) entry.frames.push(frame(element, time))
		const running = document
			.getAnimations()
			.some(
				animation =>
					animation.playState === "running" &&
					Number.isFinite(animation.effect?.getComputedTiming().endTime),
			)
		const now = JSON.stringify(signature)
		if (now !== previous || running || pending.size) {
			changed = time
			unchanged = 0
		} else unchanged++
		previous = now
		requestAnimationFrame(tick)
	}
	requestAnimationFrame(tick)

	return {
		classify(index, elements, mode) {
			const target = tracked[index]
			const skip = excluded[index]
			if (!target || !skip) throw new Error(`No target ${index}`)
			if (mode === "exclude") {
				for (const element of elements) skip.add(element)
				return
			}
			for (const element of elements) {
				if (skip.has(element) || target.has(element)) continue
				target.set(element, {
					text: label(element),
					frames: [...(pending.get(element)?.frames ?? [])],
				})
			}
			const now = performance.now()
			for (const [element, entry] of pending) {
				if (target.has(element) || now - entry.added >= GRACE) entry.unchecked.delete(index)
				if (!entry.unchecked.size) pending.delete(element)
			}
		},
		arm() {
			armed = true
			changed = performance.now()
			unchanged = 0
		},
		stillFor: () => (unchanged >= 3 ? performance.now() - changed : 0),
		stop() {
			stopped = true
			observer.disconnect()
			// An item's own fades run on it or on wrappers that hold no other item, whichever
			// target named it: a fade shared with other items (the page's) is not its entrance.
			const items = tracked.flatMap(target => [...target.keys()])
			const own = (element: Element) => {
				const holders = new Set<number>()
				for (
					let node: Element | null = element;
					node && items.every(item => item === element || !node?.contains(item));
					node = node.parentElement
				)
					holders.add(idOf(node))
				return holders
			}
			return {
				times,
				targets: tracked.map(target =>
					[...target].map(([element, { text, frames }]) => {
						const holders = own(element)
						return {
							text,
							connected: element.isConnected,
							frames: frames.map(({ held, ...frame }) => ({
								...frame,
								starts: held.flatMap(([id, start]) =>
									holders.has(id) ? [start] : [],
								),
							})),
						}
					}),
				),
			}
		},
	}
}

/**
 * Records the painted motion of the elements `items` names while `reveal` runs, until they
 * rest. Samples come in visible order (top to bottom, then left to right), one per item still in
 * the document at the end that was painted at least once. With `fresh`, items named before
 * `reveal` are left out.
 */
export async function paintedRows(
	page: Page,
	items: Locator,
	reveal: () => Promise<unknown>,
	{ fresh = false } = {},
): Promise<PaintedSample[]> {
	const { targets } = await record(page, [items], reveal, { fresh })
	const rest = (sample: PaintedSample) => sample.frames.at(-1) ?? { x: 0, y: 0 }
	return (targets[0] ?? [])
		.filter(sample => sample.connected && sample.frames.length > 0)
		.map(({ text, frames }) => ({ text, frames }))
		.sort((a, b) => Math.round(rest(a).y) - Math.round(rest(b).y) || rest(a).x - rest(b).x)
}

/**
 * A painted recording of one visible text, with the times it was not on screen at all and, for
 * every frame, the painted opacity of each rendered copy of it.
 */
export type TextSample = PaintedSample & {
	missing: number[]
	copies: { time: number; opacities: number[] }[]
}

/**
 * Records, frame by frame from just before `reveal` until `duration` ms after it, the painted
 * motion of each of `texts` inside `scope`: the elements whose whole text it is (a text split by
 * a search highlight still counts once). `frames` follows the first rendered copy in document
 * order, `missing` lists the frames where no copy was on screen, and `copies` every rendered
 * copy's opacity. A copy that is not rendered (display: none, hidden, zero size or off screen)
 * never counts.
 */
export async function paintedTexts(
	page: Page,
	scope: Page | Locator,
	texts: string[],
	reveal: () => Promise<unknown>,
	duration = 1500,
): Promise<TextSample[]> {
	const { times, targets } = await record(
		page,
		texts.map(text => scope.getByText(text, { exact: true })),
		reveal,
		{ until: duration },
	)
	return texts.map((text, index) => {
		const copies = targets[index] ?? []
		const at = (time: number) =>
			copies.flatMap(copy => copy.frames.filter(frame => frame.time === time))
		return {
			text,
			frames: times.flatMap(time => at(time).slice(0, 1)),
			missing: times.filter(time => at(time).length === 0),
			copies: times.map(time => ({
				time,
				opacities: at(time).map(frame => frame.opacity),
			})),
		}
	})
}

/**
 * How many times a text comes into view: each rise of its painted opacity through one half,
 * counting a frame where it is not on screen as fully transparent.
 */
export function entrances(sample: TextSample) {
	const timeline = [
		...sample.frames.map(frame => ({ time: frame.time, opacity: frame.opacity })),
		...sample.missing.map(time => ({ time, opacity: 0 })),
	].sort((a, b) => a.time - b.time)
	let count = 0
	for (const [index, frame] of timeline.entries())
		if (frame.opacity >= 0.5 && (index === 0 ? 0 : (timeline[index - 1]?.opacity ?? 0)) < 0.5)
			count++
	return count
}

/** A frame's spatial pose relative to where the element comes to rest, rounded to what shows. */
export function pose(frame: PaintedFrame, rest: PaintedFrame) {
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
 * The samples in the old frame sampler's shape, for its cascade assertion, which reads opacity
 * over time. The measured painted pose becomes a transform matrix.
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

/** One painted frame of a growth recording; see paintedGrowth. */
export type GrowthFrame = { time: number; extent: number; peak: number; opacity: number }

/**
 * How far right the ink inside `region` reaches, frame by frame, while `act` runs and for `after`
 * ms more: for each frame Chromium paints, the right edge of the saturated pixels inside the
 * region's box at that moment, as a fraction of its width (-1 when there is none, NaN while the
 * region is not on screen). Read from the painted frames themselves, so it follows a chart's
 * marks however the app reveals them. A frame is paired with the last box recorded before it,
 * so use it where the region does not reflow; paintedExtents reads a resize. `opacity` is the
 * region's painted opacity (its own times every ancestor's) in that box, and ink is judged
 * against a threshold scaled by it, so a page fading in around the chart does not read as the
 * chart's own ink falling short.
 */
export async function paintedGrowth(
	page: Page,
	region: Locator,
	act: () => Promise<unknown>,
	after = 800,
) {
	const cdp = await page.context().newCDPSession(page)
	const shots: { time: number; data: string; width: number }[] = []
	cdp.on("Page.screencastFrame", frame => {
		shots.push({
			time: frame.metadata.timestamp ? frame.metadata.timestamp * 1000 : Number.NaN,
			data: frame.data,
			width: frame.metadata.deviceWidth,
		})
		void cdp
			.send("Page.screencastFrameAck", { sessionId: frame.sessionId })
			.catch(() => undefined)
	})
	// JPEG frames encode quickly, so many arrive while something grows, even under load. A large
	// viewport's frames are halved for the same reason; a phone's stay whole, or its chart would
	// be too few pixels wide to read.
	const { width = 1440, height = 900 } = page.viewportSize() ?? {}
	const scale = width * height > 1_500_000 ? 0.5 : 1
	await cdp.send("Page.startScreencast", {
		format: "jpeg",
		quality: 90,
		maxWidth: Math.ceil(width * scale),
		maxHeight: Math.ceil(height * scale),
		everyNthFrame: 1,
	})
	const origin = await page.evaluate(() => performance.timeOrigin)
	let boxes: PaintedFrame[] = []
	try {
		const { targets } = await record(page, [region], act, { until: after })
		boxes = (targets[0] ?? []).flatMap(sample => sample.frames)
	} finally {
		await cdp.send("Page.stopScreencast").catch(() => undefined)
		await cdp.detach().catch(() => undefined)
	}
	const growth: GrowthFrame[] = []
	for (const shot of shots) {
		// The region where it was painted in the last frame recorded before this one.
		const box = boxes.filter(frame => origin + frame.time <= shot.time + 1).at(-1)
		if (!box) {
			growth.push({
				time: shot.time - origin,
				extent: Number.NaN,
				peak: Number.NaN,
				opacity: Number.NaN,
			})
			continue
		}
		const reach = await page.evaluate(inkReach, {
			base64: shot.data,
			box,
			width: shot.width,
			threshold: INK * Math.min(1, box.opacity),
		})
		growth.push({ time: shot.time - origin, ...reach, opacity: box.opacity })
	}
	return growth
}

/**
 * How far right the ink inside `region` reaches in shots taken one after another from the start
 * of `act` until `duration` ms after it ends, each of the region's box as it is then: the fraction
 * of its width up to its last saturated pixel, or -1 when it has none. For a page that settles at
 * once (a resize), where pairing screencast frames with boxes over time would be unreliable.
 */
export async function paintedExtents(
	page: Page,
	region: Locator,
	act: () => Promise<unknown>,
	duration = 600,
) {
	let until = Number.POSITIVE_INFINITY
	const acting = act().finally(() => {
		until = Date.now() + duration
	})
	const extents: number[] = []
	while (Date.now() < until) {
		const box = await region.boundingBox()
		if (!box) continue
		const png = await page.screenshot({ clip: box })
		const whole = { x: 0, y: 0, width: box.width, height: box.height }
		const reach = await page.evaluate(inkReach, {
			base64: png.toString("base64"),
			box: whole,
			width: box.width,
		})
		extents.push(reach.extent)
	}
	await acting
	return extents
}

/**
 * How much of the series ink inside `region` stays drawn while `act` runs and for `duration` ms
 * after it: the columns of `region` holding saturated ink with nothing happening are the
 * reference, and each shot taken meanwhile gives the share of them that still hold ink. Columns
 * under the rectangles `cover` returns at that moment (a hover readout) are left out of both,
 * so what covers the chart is not taken for the chart.
 */
export async function paintedCoverage(
	page: Page,
	region: Locator,
	act: () => Promise<unknown>,
	{
		duration = 400,
		cover = async () => [] as { x: number; width: number }[],
	}: { duration?: number; cover?: () => Promise<{ x: number; width: number }[]> } = {},
) {
	const columns = async () => {
		const box = await region.boundingBox()
		if (!box) return null
		// What covers the region is read before and after the shot, as it may move between.
		const before = await cover()
		const png = await page.screenshot({ clip: box })
		const covered = [...before, ...(await cover())].map(rect => ({
			from: rect.x - box.x - 4,
			to: rect.x - box.x + rect.width + 4,
		}))
		const ink = await page.evaluate(inkColumns, png.toString("base64"))
		return ink.map((inked, x) => ({
			inked,
			covered: covered.some(rect => x >= rect.from && x <= rect.to),
		}))
	}
	const reference = await columns()
	if (!reference) throw new Error("The region is not laid out")
	let until = Number.POSITIVE_INFINITY
	const acting = act().finally(() => {
		until = Date.now() + duration
	})
	const shares: number[] = []
	while (Date.now() < until) {
		const shot = await columns()
		if (!shot) continue
		let drawn = 0
		let total = 0
		for (const [x, column] of shot.entries()) {
			if (!reference[x]?.inked || column.covered) continue
			total++
			if (column.inked) drawn++
		}
		shares.push(total ? drawn / total : Number.NaN)
	}
	await acting
	return shares
}

/** Runs in the page: for each column of a PNG, whether it holds a saturated pixel. */
async function inkColumns(base64: string) {
	const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
	const bitmap = await createImageBitmap(new Blob([bytes]))
	const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
	const context = canvas.getContext("2d")
	if (!context) throw new Error("No 2D canvas")
	context.drawImage(bitmap, 0, 0)
	const data = context.getImageData(0, 0, canvas.width, canvas.height).data
	return Array.from({ length: canvas.width }, (_, x) => {
		for (let y = 0; y < canvas.height; y++) {
			const i = (y * canvas.width + x) * 4
			const [r = 0, g = 0, b = 0] = [data[i], data[i + 1], data[i + 2]]
			if (Math.max(r, g, b) - Math.min(r, g, b) > 60) return true
		}
		return false
	})
}

/**
 * Runs in the page: the right edge of the saturated pixels inside `box` of a PNG of a viewport
 * `width` CSS pixels wide, as a fraction of the box's width, or -1 when there are none, and the
 * strongest saturation there, which falls when the whole region dims.
 */
/** The saturation, out of 255, that counts as series ink at full opacity. */
const INK = 60

async function inkReach({
	base64,
	box,
	width,
	threshold = 60,
}: {
	base64: string
	box: { x: number; y: number; width: number; height: number }
	width: number
	threshold?: number
}) {
	const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
	const bitmap = await createImageBitmap(new Blob([bytes]))
	const scale = bitmap.width / width
	const [x = 0, y = 0, w = 1, h = 1] = [box.x, box.y, box.width, box.height].map(value =>
		Math.max(0, Math.round(value * scale)),
	)
	const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h))
	const context = canvas.getContext("2d")
	if (!context) throw new Error("No 2D canvas")
	context.drawImage(bitmap, -x, -y)
	const data = context.getImageData(0, 0, canvas.width, canvas.height).data
	let right = -1
	let peak = 0
	for (let i = 0; i < data.length; i += 4) {
		const [r = 0, g = 0, b = 0] = [data[i], data[i + 1], data[i + 2]]
		const saturation = Math.max(r, g, b) - Math.min(r, g, b)
		peak = Math.max(peak, saturation)
		if (saturation > threshold) right = Math.max(right, (i / 4) % canvas.width)
	}
	return { extent: right < 0 ? -1 : (right + 1) / canvas.width, peak }
}
