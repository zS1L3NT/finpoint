import { expect, test } from "@playwright/test"
import { expectModalExit } from "../support/motion"

// A sheet slides out without fading; a dialog fades. The exit check must judge each by the
// element it observes, so finding the modal by its role gives the same verdict as any other
// way of finding it (review-T13 finding 3).
const modal = (slot: string) => `
	<div data-slot="${slot.replace("content", "overlay")}" style="position:fixed;inset:0;background:#0008"></div>
	<div data-slot="${slot}" role="dialog" aria-label="Probe" style="position:fixed;right:0;top:0;width:300px;height:500px;background:white">Probe</div>`
const slideOut = (page: import("@playwright/test").Page) =>
	page.evaluate(() => {
		const [overlay, popup] = [...document.body.children] as HTMLElement[]
		const slide = popup?.animate(
			[{ transform: "translateX(0)" }, { transform: "translateX(100%)" }],
			{
				duration: 200,
				fill: "forwards",
			},
		)
		const fade = overlay?.animate([{ opacity: 1 }, { opacity: 0 }], {
			duration: 200,
			fill: "forwards",
		})
		void Promise.all([slide?.finished, fade?.finished]).then(() => {
			popup?.remove()
			overlay?.remove()
		})
	})

test("modal exit check: a sheet that slides out passes when found by its role", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setContent(modal("sheet-content"))
	await expectModalExit(page, '[role="dialog"]', () => slideOut(page))
})

test("modal exit check: a dialog that slides out without fading fails when found by its role", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setContent(modal("dialog-content"))
	await expect(expectModalExit(page, '[role="dialog"]', () => slideOut(page))).rejects.toThrow(
		/Popup must animate before removal/,
	)
})
