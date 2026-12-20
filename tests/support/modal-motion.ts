// Modal motion for the new suite: a modal is the element a Locator names, such as
// page.getByRole("dialog", { name: "Edit Record" }), and its backdrop is what the page paints
// behind it, found by walking from the modal itself.
import type { Locator, Page } from "@playwright/test"
import { expect, test } from "./browser"
import { pose, record } from "./painted"

/**
 * Opens and closes a modal twice: with motion it must enter and exit through rendered frames
 * over a fading backdrop; under reduced motion it must appear and leave without moving.
 * Tag the test @motion and annotate it { type: "modal", description: "<source file>" }; the
 * modals check in scripts/check-tests.ts needs both.
 */
export async function expectModalMotion(
	page: Page,
	modal: Locator,
	{ open, close }: { open: () => Promise<unknown>; close: () => Promise<unknown> },
) {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await expectModalEntrance(page, modal, open)
		await expectModalExit(page, modal, close)
	}
}

const reduced = (page: Page) =>
	page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)

/**
 * The modal's backdrop: the nearest element painted before the modal, as an earlier sibling of
 * the modal or of one of its ancestors, that covers the whole viewport.
 */
function backdropOf(modal: Element) {
	for (
		let node: Element | null = modal;
		node && node !== document.body;
		node = node.parentElement
	)
		for (
			let sibling = node.previousElementSibling;
			sibling;
			sibling = sibling.previousElementSibling
		) {
			// Short of the viewport by at most a scrollbar, whose gutter a scroll lock may keep.
			const rect = sibling.getBoundingClientRect()
			if (
				rect.left <= 0 &&
				rect.top <= 0 &&
				rect.right >= innerWidth - 20 &&
				rect.bottom >= innerHeight - 20
			)
				return sibling
		}
	return null
}

/**
 * The modal paints a visible backdrop: one that covers the viewport, dims it (its colour's
 * alpha times its painted opacity), and sits above the page at a corner, under nothing but the
 * modal itself.
 */
async function expectVisibleBackdrop(modal: Locator) {
	await expect
		.poll(
			async () => {
				const backdrop = await modal.evaluateHandle(backdropOf)
				try {
					return await modal.evaluate((element, backdrop) => {
						if (!backdrop) return "no element covers the viewport behind the modal"
						const canvas = document.createElement("canvas")
						canvas.width = canvas.height = 1
						const context = canvas.getContext("2d")
						if (!context)
							throw new Error("Canvas is required to measure backdrop alpha")
						context.fillStyle = "rgba(0,0,0,0)"
						context.fillStyle = getComputedStyle(backdrop).backgroundColor
						context.fillRect(0, 0, 1, 1)
						const alpha = (context.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255
						let opacity = 1
						for (let node: Element | null = backdrop; node; node = node.parentElement)
							opacity *= Number(getComputedStyle(node).opacity)
						if (alpha * opacity <= 0.05)
							return `the backdrop paints at alpha ${alpha * opacity}`
						const above = [
							[5, 5],
							[innerWidth - 5, 5],
							[5, innerHeight - 5],
							[innerWidth - 5, innerHeight - 5],
						].some(([x, y]) => {
							const stack = document.elementsFromPoint(x ?? 0, y ?? 0)
							const index = stack.indexOf(backdrop)
							// A full-screen sheet may cover every corner; only the modal may paint above.
							return (
								index >= 0 &&
								stack.slice(0, index).every(node => element.contains(node))
							)
						})
						return above
							? "visible"
							: "the page paints above the backdrop at every corner"
					}, backdrop)
				} finally {
					await backdrop.dispose()
				}
			},
			{ message: "Backdrop must visibly dim the page" },
		)
		.toBe("visible")
}

/**
 * The modal enters: exactly one element `modal` names appears, ends fully visible over a visible
 * backdrop, and (with motion) passes through in-between frames of opacity or pose; under reduced
 * motion it may snap once but never moves through in-between poses.
 */
export async function expectModalEntrance(
	page: Page,
	modal: Locator,
	open: () => Promise<unknown>,
) {
	const { targets } = await record(page, [modal], open, { fresh: true })
	const samples = (targets[0] ?? []).filter(sample => sample.frames.length > 0)
	expect(samples, "one modal opens").toHaveLength(1)
	const frames = samples[0]?.frames ?? []
	const last = frames.at(-1)
	if (!last) throw new Error("The modal was not painted")
	expect(last.opacity, "the modal ends fully visible").toBeGreaterThan(0.99)
	const poses = new Set(frames.map(frame => pose(frame, last)))
	if (await reduced(page)) expect(poses.size, "no in-between poses").toBeLessThanOrEqual(2)
	else
		expect(
			frames.filter(frame => frame.opacity > 0.01 && frame.opacity < 0.99).length > 1 ||
				poses.size > 2,
			"Modal must enter through rendered frames",
		).toBe(true)
	await expectVisibleBackdrop(modal)
}

/**
 * Observes the modal `modal` names and its backdrop until both are removed. Both must fade (a
 * sheet, which rests against a viewport edge, may slide out instead of fading), never brighten
 * again, and no modal of the same role may reappear. Under reduced motion the modal may snap
 * once but never moves through in-between poses.
 */
export async function expectModalExit(page: Page, modal: Locator, close: () => Promise<unknown>) {
	await expect(modal).toHaveCount(1)
	await modal.evaluate(async element => {
		await Promise.all(
			element
				.getAnimations({ subtree: true })
				.filter(animation => animation.effect?.getTiming().iterations !== Infinity)
				.map(animation => animation.finished.catch(() => undefined)),
		)
	})
	const backdrop = await modal.evaluateHandle(backdropOf)
	const recorder = await modal.evaluateHandle((element, backdrop) => {
		if (!backdrop) throw new Error("Modal backdrop missing before close")
		const role = element.getAttribute("role")
		const kin = () =>
			[
				...document.querySelectorAll('[role="dialog"]'),
				...document.querySelectorAll('[role="alertdialog"]'),
			].filter(node => node.getAttribute("role") === role)
		const painted = (node: Element) => {
			let opacity = 1
			for (let up: Element | null = node; up; up = up.parentElement) {
				const style = getComputedStyle(up)
				if (style.visibility === "hidden" && up === node) return 0
				opacity *= Number(style.opacity)
			}
			return opacity
		}
		const place = (node: Element) => {
			const rect = node.getBoundingClientRect()
			let matrix = new DOMMatrix()
			for (let up: Element | null = node; up; up = up.parentElement) {
				const style = getComputedStyle(up)
				if (style.transform !== "none")
					matrix = new DOMMatrix(style.transform).multiply(matrix)
			}
			const round = (value: number) => Math.round(value * 2) / 2
			return [rect.x, rect.y, rect.width, rect.height, matrix.a, matrix.b, matrix.c, matrix.d]
				.map(round)
				.join("|")
		}
		const rest = element.getBoundingClientRect()
		const frames: {
			popup: number | null
			backdrop: number | null
			pose: string | null
			visiblePopups: number
		}[] = []
		let stopped = false
		const sample = () => {
			frames.push({
				visiblePopups: kin().filter(node => painted(node) > 0.01).length,
				popup: element.isConnected ? painted(element) : null,
				backdrop: backdrop.isConnected ? painted(backdrop) : null,
				pose: element.isConnected ? place(element) : null,
			})
			if (!stopped) requestAnimationFrame(sample)
		}
		sample()
		return {
			frames,
			// A sheet rests against a viewport edge and may slide out; a centred dialog fades.
			slides:
				rest.left <= 1 ||
				rest.top <= 1 ||
				rest.right >= innerWidth - 1 ||
				rest.bottom >= innerHeight - 1,
			removed: () => !element.isConnected && !backdrop.isConnected,
			stop: () => {
				stopped = true
				sample()
			},
		}
	}, backdrop)
	try {
		await close()
		await expect(modal).toHaveCount(0)
		await expect.poll(() => recorder.evaluate(state => state.removed())).toBe(true)
		// Observe beyond the 300ms motion budget: an exiting parent can remount a new portal.
		await page.evaluate(
			() =>
				new Promise<void>(resolve => {
					const start = performance.now()
					const sample = () =>
						performance.now() - start >= 400 ? resolve() : requestAnimationFrame(sample)
					requestAnimationFrame(sample)
				}),
		)
		await recorder.evaluate(state => state.stop())
		const { frames, slides } = await recorder.evaluate(state => ({
			frames: state.frames,
			slides: state.slides,
		}))
		await test.info().attach("modal-exit-frames", {
			body: JSON.stringify(frames),
			contentType: "application/json",
		})
		let disappeared = false
		for (const frame of frames) {
			if (frame.visiblePopups === 0) disappeared = true
			if (disappeared)
				expect(frame.visiblePopups, "Modal must not reappear after exit").toBe(0)
		}
		expect(frames[0]?.popup).toBe(1)
		expect(frames.at(-1)?.popup).toBeNull()
		expect(frames.at(-1)?.backdrop).toBeNull()
		for (const surface of ["popup", "backdrop"] as const) {
			let previous = 1
			for (const frame of frames) {
				const opacity = frame[surface] ?? 0
				expect(opacity, `${surface} must never flash back during exit`).toBeLessThanOrEqual(
					previous + 0.01,
				)
				previous = opacity
			}
		}
		const poses = new Set(frames.map(frame => frame.pose).filter(pose => pose !== null))
		if (await reduced(page)) {
			expect(poses.size, "no in-between poses").toBeLessThanOrEqual(2)
		} else {
			const fading = frames.filter(
				frame => frame.popup !== null && frame.popup > 0 && frame.popup < 1,
			)
			expect(
				fading.length > 1 || (slides && poses.size > 2),
				"Popup must animate before removal",
			).toBe(true)
			expect(
				frames.filter(
					frame => frame.backdrop !== null && frame.backdrop > 0 && frame.backdrop < 1,
				).length,
				"Backdrop must fade before removal",
			).toBeGreaterThan(1)
		}
		return frames
	} finally {
		await recorder.evaluate(state => state.stop()).catch(() => undefined)
		await recorder.dispose()
		await backdrop.dispose()
	}
}
