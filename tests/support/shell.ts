// Helpers for the shell, lists and Records feature tests (writer slice T14). Everything here
// finds elements by role, label or text, and reads only what a person sees: the URL, focus,
// geometry and painted styles.
import type { Locator, Page } from "@playwright/test"
import { expect } from "./browser"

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

/**
 * Opens a list's filters and returns the panel that holds them: the sidebar docked beside a wide
 * list, or the sheet elsewhere, which hides the page's roles until `closeFilters`.
 */
export async function openFilters(page: Page) {
	const button = page.getByRole("button", { name: /^Filters/ })
	await expect(button).toBeVisible()
	if ((await button.getAttribute("aria-expanded")) !== "true") await button.click()
	const panel = page
		.getByRole("dialog", { name: "Filters", exact: true })
		.or(page.getByRole("complementary", { name: "Filters", exact: true }))
	await expect(panel).toBeVisible()
	await settle(page)
	return panel
}

export async function closeFilters(page: Page) {
	await page.getByRole("button", { name: "Close filters", exact: true }).click()
	await expect(page.getByRole("button", { name: "Close filters", exact: true })).toHaveCount(0)
}

/** The chips above a list that name its active filters. */
export const activeFilters = (page: Page) =>
	page.getByRole("list", { name: "Active filters", exact: true }).getByRole("listitem")
