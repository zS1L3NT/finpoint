// Helpers for the Dashboard and Budgets feature tests (writer slice T17). Cards have no role,
// so a card is found by its visible text: the smallest element whose text starts with the
// card's title and runs on to a line only that card shows. Chart readings are found by the
// live region a chart announces them in. Roles, labels and visible text only.
import type { Locator, Page } from "@playwright/test"
import { expect } from "./browser"
import { paintedRegion } from "./record-editing"

/** The Dashboard's Summary in October 2026; without `view` the Dashboard opens Journal. */
export const OVERVIEW = "/?month=October&year=2026&view=summary"

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The smallest element whose text starts with `title` and goes on to `last`: the card that
 * holds both. A wrapper added around a card's parts keeps the same answer, because the
 * smallest element holding both is still the card.
 */
export function card(scope: Page | Locator, title: string, last: string | RegExp) {
	const tail = typeof last === "string" ? literal(last) : last.source
	return scope.getByText(new RegExp(`^${literal(title)}[\\s\\S]*${tail}`)).first()
}

/** The live regions charts announce their readings in; filter by the reading's text. */
export const readouts = (page: Page) => page.locator('[aria-live="polite"]')

/** A chart's reading that names `title`, such as a day ("October 5") or a month. */
export const readout = (page: Page, title: string | RegExp) =>
	readouts(page).filter({ hasText: title })

/** The painted box of a live region's reading (the region itself is not in flow). */
export async function readingBox(region: Locator) {
	const rect = await region.evaluate(element => {
		const first = element.firstElementChild
		return first ? first.getBoundingClientRect().toJSON() : null
	})
	if (!rect) throw new Error("The live region shows no reading")
	return rect as { x: number; y: number; width: number; height: number }
}

/** Focuses a chart surface from the keyboard and presses `keys` in turn. */
export async function sweep(chart: Locator, ...keys: string[]) {
	await chart.scrollIntoViewIfNeeded()
	await chart.focus()
	for (const key of keys) await chart.press(key)
}

/** Waits until the Dashboard's last staged section has mounted. */
export async function dashboardReady(page: Page) {
	await expect(
		page.getByRole("region", { name: "Saving and investment movements", exact: true }),
	).toBeVisible()
}

/** The open Records sheet: the dialog the Dashboard opens with `records=1`. */
export const sheet = (page: Page) => page.getByRole("dialog").first()

/** The painted colour of a viewport point, as [r, g, b]. */
export async function paintedAt(page: Page, point: { x: number; y: number }) {
	const [row] = await paintedRegion(page, { x: point.x, y: point.y, width: 1, height: 1 })
	return row?.[0] ?? [0, 0, 0]
}

/** Pixels of a region that differ from its commonest colour (its background) by over `by`. */
export async function inkPixels(
	page: Page,
	region: { x: number; y: number; width: number; height: number },
	by = 24,
) {
	const rows = await paintedRegion(page, region)
	const counts = new Map<string, number>()
	for (const row of rows)
		for (const pixel of row) counts.set(pixel.join(","), (counts.get(pixel.join(",")) ?? 0) + 1)
	const background = ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "0,0,0")
		.split(",")
		.map(Number)
	return rows
		.flat()
		.filter(
			pixel =>
				Math.max(...pixel.map((value, i) => Math.abs(value - (background[i] ?? 0)))) > by,
		)
}

/**
 * The box, in viewport pixels, of everything painted in a region that differs from its
 * commonest colour (its background) by over `by`, or null when nothing is.
 */
export async function inkBounds(
	page: Page,
	region: { x: number; y: number; width: number; height: number },
	by = 24,
) {
	const rows = await paintedRegion(page, region)
	const counts = new Map<string, number>()
	for (const row of rows)
		for (const pixel of row) counts.set(pixel.join(","), (counts.get(pixel.join(",")) ?? 0) + 1)
	const background = ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "0,0,0")
		.split(",")
		.map(Number)
	let [left, top, right, bottom] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, -1, -1]
	for (const [y, row] of rows.entries())
		for (const [x, pixel] of row.entries())
			if (Math.max(...pixel.map((value, i) => Math.abs(value - (background[i] ?? 0)))) > by) {
				left = Math.min(left, x)
				right = Math.max(right, x)
				top = Math.min(top, y)
				bottom = Math.max(bottom, y)
			}
	if (right < 0) return null
	const x0 = Math.max(0, Math.round(region.x))
	const y0 = Math.max(0, Math.round(region.y))
	return { x: x0 + left, y: y0 + top, width: right - left + 1, height: bottom - top + 1 }
}

/** The largest channel difference between two colours. */
export const distance = (a: readonly number[], b: readonly number[]) =>
	Math.max(...[0, 1, 2].map(i => Math.abs((a[i] ?? 0) - (b[i] ?? 0))))

/** One frame of an element as a person sees it. */
export type Frame = {
	time: number
	/** Its opacity times every ancestor's. */
	opacity: number
	x: number
	y: number
	width: number
	height: number
	background: string
}

/**
 * Records `target` frame by frame while `action` runs and for `ms` after it: its painted
 * opacity (composed over its ancestors), its box and its background colour. Tests that call
 * it sample frames, so they carry the @motion tag.
 */
export async function recordFrames(
	page: Page,
	target: Locator,
	action: () => Promise<unknown>,
	ms = 700,
): Promise<Frame[]> {
	const handle = await target.elementHandle()
	if (!handle) throw new Error("Nothing to record")
	await handle.evaluate(element => {
		const frames: Frame[] = []
		let stop = false
		const tick = (time: number) => {
			if (stop) return
			let opacity = 1
			for (let node: Element | null = element; node; node = node.parentElement)
				opacity *= Number(getComputedStyle(node).opacity)
			const rect = element.getBoundingClientRect()
			frames.push({
				time,
				opacity,
				x: rect.x,
				y: rect.y,
				width: rect.width,
				height: rect.height,
				background: getComputedStyle(element).backgroundColor,
			})
			requestAnimationFrame(tick)
		}
		requestAnimationFrame(tick)
		Reflect.set(window, "__t17Frames", () => {
			stop = true
			return frames
		})
		type Frame = {
			time: number
			opacity: number
			x: number
			y: number
			width: number
			height: number
			background: string
		}
	})
	await action()
	await page.waitForTimeout(ms)
	const frames: Frame[] = await page.evaluate(() => Reflect.get(window, "__t17Frames")())
	await handle.dispose()
	return frames
}
