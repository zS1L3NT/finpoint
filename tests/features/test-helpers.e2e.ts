// Self-tests of the test helpers: the date-only clock keeps every clock but Date native, and
// each frame sampler accepts intact motion and rejects every injected fault. They run against
// probe pages, not the app.
import { expect, type Page, test } from "@playwright/test"
import { installDateOnly, setDateOnly } from "../support/date-only"
import {
	expectModalExit,
	expectPopupEntrance,
	expectReducedRowMovement,
	expectVisibleRowCascade,
	sampleVisibleRowAnimations,
} from "../support/motion"
import { expectPaintedStill, paintedRows } from "../support/shell"

const october = new Date("2026-10-15T12:00:00+08:00").getTime()
const september = new Date("2026-09-15T12:00:00+08:00").getTime()

test("date-only clock: keeps Date semantics and native animation and timer clocks", async ({
	page,
}) => {
	const native = await page.evaluateHandle(() => ({
		Date,
		performance,
		now: performance.now,
		origin: performance.timeOrigin,
		setTimeout,
		clearTimeout,
		setInterval,
		clearInterval,
		requestAnimationFrame,
		cancelAnimationFrame,
	}))
	try {
		await setDateOnly(page, october)
		const semantics = await native.evaluate((native, epoch) => {
			class Child extends Date {}
			const child = new Child()
			return {
				noArgs: +new Date() === epoch,
				now: Date.now() === epoch && (0, Date.now)() === epoch,
				call: Date() === new native.Date(epoch).toString(),
				callIgnoresArguments: Reflect.apply(Date, {}, [Symbol()]) === Date(),
				explicitUndefined: Number.isNaN(+new Date(undefined as unknown as number)),
				explicitZero: +new Date(0) === 0,
				explicitISO: +new Date("2026-10-15T04:00:00Z") === epoch,
				copy: +new Date(new native.Date(1234)) === 1234,
				components: +new Date(2026, 9, 15, 12) === +new native.Date(2026, 9, 15, 12),
				invalid: Number.isNaN(+new Date("not a date")),
				statics:
					Date.UTC === native.Date.UTC &&
					Date.parse === native.Date.parse &&
					Date.UTC(2026, 9, 15, 4) === epoch &&
					Date.parse("2026-10-15T04:00:00Z") === epoch,
				instances:
					new Date() instanceof Date &&
					new Date() instanceof native.Date &&
					new native.Date() instanceof Date,
				subclass:
					child instanceof Child &&
					child instanceof Date &&
					child.constructor === Child &&
					+child === epoch,
				prototype: Date.prototype === native.Date.prototype,
				brand: Object.prototype.toString.call(new Date()) === "[object Date]",
				performance:
					performance === native.performance &&
					performance.now === native.now &&
					performance.timeOrigin === native.origin,
				timers:
					setTimeout === native.setTimeout &&
					clearTimeout === native.clearTimeout &&
					setInterval === native.setInterval &&
					clearInterval === native.clearInterval,
				animationFrames:
					requestAnimationFrame === native.requestAnimationFrame &&
					cancelAnimationFrame === native.cancelAnimationFrame,
			}
		}, october)
		for (const [name, passed] of Object.entries(semantics)) expect(passed, name).toBe(true)

		const frames = await page.evaluate(async () => {
			const frames: { time: number; timeline: number | null; now: number }[] = []
			for (let index = 0; index < 3; index++) {
				await new Promise<void>(resolve => {
					requestAnimationFrame(time => {
						const timeline = document.timeline.currentTime
						frames.push({
							time,
							timeline: typeof timeline === "number" ? timeline : null,
							now: performance.now(),
						})
						resolve()
					})
				})
			}
			return frames
		})
		expect(frames.length).toBe(3)
		for (const frame of frames) {
			expect(frame.timeline).not.toBeNull()
			expect(Math.abs(frame.time - Number(frame.timeline))).toBeLessThan(1)
			expect(frame.now).toBeGreaterThanOrEqual(frame.time)
		}
		expect(frames.at(-1)?.time).toBeGreaterThan(frames[0]?.time ?? Infinity)

		const timers = await page.evaluate(async () => {
			const started = performance.now()
			let ticks = 0
			await new Promise<void>(resolve => {
				const interval = setInterval(() => {
					if (++ticks !== 3) return
					clearInterval(interval)
					setTimeout(resolve, 10)
				}, 10)
			})
			return { ticks, elapsed: performance.now() - started, date: Date.now() }
		})
		expect(timers.ticks).toBe(3)
		expect(timers.elapsed).toBeGreaterThanOrEqual(20)
		expect(timers.date).toBe(october)
	} finally {
		await native.dispose()
	}
})

test("date-only clock: the default and a September override survive navigation and reload", async ({
	page,
}) => {
	{
		await setDateOnly(page, october)
		await page.goto("/privacy")
		expect(await page.evaluate(() => Date.now())).toBe(october)
		await page.goto("/privacy")
		expect(await page.evaluate(() => Date.now())).toBe(october)
		const saved = await page.evaluateHandle(() => ({ Date, now: Date.now }))
		try {
			await setDateOnly(page, september)
			// A Date constructor and now() cached before the override both observe the new epoch.
			expect(
				await saved.evaluate(saved => ({ built: +new saved.Date(), now: saved.now() })),
			).toEqual({ built: september, now: september })
		} finally {
			await saved.dispose()
		}
		await page.goto("/terms")
		expect(await page.evaluate(() => +new Date())).toBe(september)
		await page.reload()
		expect(await page.evaluate(() => Date.now())).toBe(september)

		// The chart editor opens a second page; pinning it must not reset its sibling.
		const editor = await page.context().newPage()
		try {
			await setDateOnly(editor, october)
			await editor.goto("/privacy")
			expect(await editor.evaluate(() => Date.now())).toBe(october)
			expect(await page.evaluate(() => Date.now())).toBe(september)
		} finally {
			await editor.close()
		}
	}
})

test("date-only clock: init script replay keeps the newest override in every order", async ({
	context,
}) => {
	for (const order of [
		[1, 2],
		[2, 1],
		[2, 1, 2],
	]) {
		const page = await context.newPage()
		try {
			const versions = order.map(revision => ({
				time: revision === 1 ? october : september,
				revision,
			}))
			// Separate Playwright init scripts have unspecified order. Replay their
			// actual serialised installer explicitly to guarantee both orderings.
			await page.addInitScript({
				content: `(() => {
				const install = ${installDateOnly.toString()};
				for (const version of ${JSON.stringify(versions)}) install(version);
			})();`,
			})
			await page.goto("/privacy")
			expect(await page.evaluate(() => Date.now()), `order ${order}`).toBe(september)
			await page.reload()
			expect(await page.evaluate(() => +new Date()), `reload order ${order}`).toBe(september)
		} finally {
			await page.close()
		}
	}
})

// A sheet slides out without fading; a dialog fades. The exit check must judge each by the
// element it observes, so finding the modal by its role gives the same verdict as any other
// way of finding it (review-T13 finding 3).
const modal = (slot: string) => `
	<div data-slot="${slot.replace("content", "overlay")}" style="position:fixed;inset:0;background:#0008"></div>
	<div data-slot="${slot}" role="dialog" aria-label="Probe" style="position:fixed;right:0;top:0;width:300px;height:500px;background:white">Probe</div>`
const slideOut = (page: Page) =>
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

// Fault injection verifies the sampler assertions themselves; product tests use real components.

// Fault injection verifies the assertions themselves; product suites use real components.
// Probes sharing a helper run as steps of one test: every step rebuilds its own
// document with setContent, so no probe state leaks into the next one.
test("reduced-motion assertion: positional probes accept immediate changes and reject animated movement", {
	tag: "@motion",
}, async ({ page }) => {
	for (const moving of [false, true]) {
		await test.step(`reduced-motion assertion: ${moving ? "rejects animated" : "accepts immediate"} positional changes while retaining fades`, async () => {
			await page.setContent("<button>Show</button>")
			await page.evaluate(moving => {
				document.getElementsByTagName("button")[0]?.addEventListener("click", () => {
					const row = document.createElement("div")
					row.setAttribute("role", "listitem")
					row.setAttribute("aria-roledescription", "reduced")
					row.textContent = "Data row"
					row.style.transform = "translateY(10px)"
					row.style.opacity = "0"
					document.body.append(row)
					if (moving)
						row.animate(
							[
								{ transform: "translateY(10px)", opacity: 0 },
								{ transform: "none", opacity: 1 },
							],
							{ duration: 300, easing: "steps(1, end)", fill: "forwards" },
						)
					else
						requestAnimationFrame(() => {
							row.style.transform = "none"
							row.style.opacity = "1"
							row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 })
						})
				})
			}, moving)
			const samples = await sampleVisibleRowAnimations(
				page,
				'[aria-roledescription="reduced"]',
				() => page.getByRole("button", { name: "Show" }).click(),
			)
			if (moving)
				expect(() => expectReducedRowMovement(samples)).toThrow(/positional animation/)
			else expectReducedRowMovement(samples)
		})
	}
})

test("painted-motion observer: under reduced motion accepts a still or fading card and rejects translation, scale, rotation and a moving wrapper", {
	tag: "@motion",
}, async ({ page }) => {
	for (const fault of ["none", "translate", "scale", "rotate", "wrapper"] as const) {
		await test.step(fault, async () => {
			await page.setContent("<button>Show</button>")
			await page.evaluate(fault => {
				document.getElementsByTagName("button")[0]?.addEventListener("click", () => {
					const wrapper = document.createElement("div")
					const card = document.createElement("article")
					card.textContent = "Card"
					card.style.cssText = "width: 200px; height: 100px; transform-origin: top left"
					wrapper.append(card)
					document.body.append(wrapper)
					const timing = { duration: 300, fill: "forwards" as const }
					// Every case fades in, which reduced motion allows.
					card.animate([{ opacity: 0 }, { opacity: 1 }], timing)
					if (fault === "translate")
						card.animate(
							[{ transform: "translateY(20px)" }, { transform: "none" }],
							timing,
						)
					if (fault === "scale")
						card.animate([{ transform: "scale(0.5)" }, { transform: "none" }], timing)
					if (fault === "rotate")
						card.animate(
							[{ transform: "rotate(10deg)" }, { transform: "none" }],
							timing,
						)
					// The entrance moves to a wrapper; the card itself stays put.
					if (fault === "wrapper")
						wrapper.animate(
							[{ transform: "translateY(20px)" }, { transform: "none" }],
							timing,
						)
				})
			}, fault)
			const samples = await paintedRows(page, "cards", () =>
				page.getByRole("button", { name: "Show" }).click(),
			)
			expect(samples).toHaveLength(1)
			expect(
				Math.min(...(samples[0]?.frames.map(frame => frame.opacity) ?? [])),
				"the fade is observed",
			).toBeLessThan(0.95)
			if (fault === "none") expectPaintedStill(samples)
			else expect(() => expectPaintedStill(samples)).toThrow(/in-between poses/)
		})
	}
})

test("painted-motion observer: sees an entrance on an ancestor wrapper as the card's own", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setContent("<button>Show</button>")
	await page.evaluate(() => {
		document.getElementsByTagName("button")[0]?.addEventListener("click", () => {
			const outer = document.createElement("div")
			const inner = document.createElement("div")
			const card = document.createElement("article")
			card.textContent = "Card"
			card.style.cssText = "width: 200px; height: 100px"
			inner.append(card)
			outer.append(inner)
			document.body.append(outer)
			outer.animate(
				[
					{ opacity: 0, transform: "translateY(10px) scale(0.9)" },
					{ opacity: 1, transform: "none" },
				],
				{ duration: 400, fill: "forwards" },
			)
		})
	})
	const [sample] = await paintedRows(page, "cards", () =>
		page.getByRole("button", { name: "Show" }).click(),
	)
	if (!sample) throw new Error("The card was not observed")
	const first = sample.frames[0]
	const last = sample.frames.at(-1)
	expect(first?.opacity, "starts faded through its wrapper").toBeLessThan(0.5)
	expect(first?.scaleX, "starts scaled through its wrapper").toBeLessThan(0.97)
	expect((first?.y ?? 0) - (last?.y ?? 0), "starts lower through its wrapper").toBeGreaterThan(0)
	expect(last).toMatchObject({ opacity: 1, scaleX: 1, scaleY: 1, angle: 0 })
})

test("popup entrance assertion: accepts intact entrances and rejects each injected fault", {
	tag: "@motion",
}, async ({ page }) => {
	{
		const faults = [
			"none",
			"full viewport",
			"flash",
			"initial flash",
			"child rotation",
			"child height",
			"late child",
			"slow child",
			"changing height",
			"overflow",
			"transparent ancestor",
			"behind page",
		] as const
		for (const fault of faults) {
			await test.step(`popup entrance assertion: ${fault === "none" || fault === "full viewport" ? "accepts" : "rejects"} ${fault}`, async () => {
				await page.setContent(`<style>
@keyframes enter { from { opacity: 0 } to { opacity: 1 } }
@keyframes rotate { from { rotate: 20deg } to { rotate: 0deg } }
@keyframes height { from { height: 250px } to { height: 200px } }
@keyframes overflow { from { height: 500px } to { height: 1px } }
[data-overflow]::after { content:''; position:absolute; top:0; width:1px; animation:overflow 250ms linear; }
[role=dialog] { position:fixed; top:100px; left:20px; width:300px; height:200px; background:white; animation:enter 250ms linear; overflow:auto; }
[data-slot=dialog-overlay] { position:fixed; inset:0; background:rgba(0,0,0,.5); }
</style>`)
				const run = () =>
					expectPopupEntrance(page, () =>
						page.evaluate(fault => {
							const backdrop = document.createElement("div")
							backdrop.setAttribute("data-slot", "dialog-overlay")
							document.body.append(backdrop)
							const popup = document.createElement("div")
							popup.setAttribute("role", "dialog")
							popup.innerHTML = "<p>Initial content</p>"
							document.body.append(popup)
							if (fault === "full viewport")
								popup.style.cssText = "top:0;left:0;width:100vw;height:100vh"
							if (fault === "flash") popup.style.animation = "none"
							if (fault === "initial flash") {
								popup.style.animation = "none"
								setTimeout(() => {
									popup.style.animation = "enter 250ms linear"
								}, 70)
							}
							if (fault === "child height")
								(popup.firstChild as HTMLElement).style.animation =
									"height 250ms linear"
							if (fault === "transparent ancestor") {
								const parent = document.createElement("div")
								parent.style.opacity = "0"
								document.body.append(parent)
								parent.append(backdrop)
							}
							if (fault === "behind page") {
								const cover = document.createElement("div")
								cover.style.cssText =
									"position:fixed;inset:0;background:white;z-index:0"
								document.body.prepend(cover)
								backdrop.style.zIndex = "-1"
								popup.style.zIndex = "5"
							}
							if (fault === "child rotation")
								(popup.firstChild as HTMLElement).style.animation =
									"rotate 250ms linear"
							if (fault === "late child" || fault === "slow child")
								setTimeout(
									() => {
										const child = document.createElement("p")
										child.textContent = "Late content"
										popup.append(child)
									},
									fault === "slow child" ? 750 : 150,
								)
							if (fault === "changing height")
								popup.style.animation = "enter 250ms linear, height 250ms linear"
							if (fault === "overflow") popup.setAttribute("data-overflow", "")
						}, fault),
					)
				if (fault === "none" || fault === "full viewport") await run()
				else
					await expect(run()).rejects.toThrow(
						/whole popup must fade|must not flash|independently transform|initial child layout|already be mounted|remain stable|transient vertical popup overflow|Backdrop must visibly dim/,
					)
			})
		}
	}
})

test("cascade assertion: fault probes accept an intact cascade and reject cutoff, late batch, reverse and flash faults", {
	tag: "@motion",
}, async ({ page }) => {
	for (const fault of ["none", "cutoff", "late batch", "reverse", "flash"] as const) {
		await test.step(`cascade assertion: ${fault === "none" ? "accepts" : "rejects"} ${fault}`, async () => {
			await page.setViewportSize({ width: 1920, height: 1440 })
			await page.setContent("<main></main>")
			const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
				page.evaluate(fault => {
					for (let index = 0; index < 20; index++) {
						const row = document.createElement("div")
						row.setAttribute("role", "listitem")
						row.textContent = `Row ${index}`
						row.style.height = "40px"
						const main = document.getElementsByTagName("main")[0]
						if (!main) throw new Error("Probe surface missing")
						main.append(row)
						if (fault === "cutoff" && index >= 12) continue
						const delay =
							fault === "late batch" && index >= 12
								? 264
								: fault === "reverse"
									? (19 - index) * 22
									: index * 22
						const enter = () =>
							row.animate([{ opacity: 0 }, { opacity: 1 }], {
								duration: 220,
								delay,
								fill: "both",
							})
						if (fault === "flash") setTimeout(enter, 70)
						else enter()
					}
				}, fault),
			)
			expect(samples).toHaveLength(20)
			if (fault === "none") expectVisibleRowCascade(samples, 20)
			else
				expect(() => expectVisibleRowCascade(samples, 20)).toThrow(
					/entrance opacity|must not flash|second half also cascades|beyond twelve|visible item order/,
				)
		})
	}
	await test.step("cascade assertion: rejects a sub-millisecond native delay masquerading as a visible stagger", async () => {
		await page.setContent("<main></main>")
		const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
			page.evaluate(() => {
				for (let index = 0; index < 2; index++) {
					const row = document.createElement("div")
					row.setAttribute("role", "listitem")
					row.textContent = `Row ${index}`
					row.style.height = "40px"
					document.getElementsByTagName("main")[0]?.append(row)
					row.animate([{ opacity: 0 }, { opacity: 1 }], {
						delay: 60 + index * 0.1,
						duration: 220,
						fill: "both",
					})
				}
			}),
		)
		expect(() => expectVisibleRowCascade(samples, 2)).toThrow(/visible item order/)
	})
	await test.step("cascade assertion: rejects a whole scheduled list compressed into ten milliseconds", async () => {
		await page.setViewportSize({ width: 1920, height: 1440 })
		await page.setContent("<main></main>")
		const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
			page.evaluate(() => {
				for (let index = 0; index < 20; index++) {
					const row = document.createElement("div")
					row.setAttribute("role", "listitem")
					row.textContent = `Row ${index}`
					row.style.height = "40px"
					document.getElementsByTagName("main")[0]?.append(row)
					row.animate([{ opacity: 0 }, { opacity: 1 }], {
						delay: 60 + index * 0.5,
						duration: 220,
						fill: "both",
					})
				}
			}),
		)
		expect(() => expectVisibleRowCascade(samples, 20)).toThrow(/span visible cascade progress/)
	})
})

test("stacked popup assertion: probes accept its own backdrop and reject only the previous backdrop", {
	tag: "@motion",
}, async ({ page }) => {
	for (const ownsBackdrop of [false, true]) {
		await test.step(`stacked popup assertion: ${ownsBackdrop ? "accepts" : "rejects"} a stacked popup with ${ownsBackdrop ? "its own" : "only the previous"} backdrop`, async () => {
			await page.setContent(`<style>
@keyframes enter { from { opacity: 0 } to { opacity: 1 } }
[role=dialog] { position:fixed; top:100px; left:20px; width:300px; height:200px; background:white; animation:enter 250ms linear; overflow:auto; }
[data-slot=dialog-overlay] { position:fixed; inset:0; background:rgba(0,0,0,.5); }
</style>
<div data-slot="dialog-overlay"></div>
<div role="dialog" id="old"><p>Old sheet</p></div>`)
			const run = () =>
				expectPopupEntrance(page, () =>
					page.evaluate(ownsBackdrop => {
						if (ownsBackdrop) {
							const backdrop = document.createElement("div")
							backdrop.setAttribute("data-slot", "dialog-overlay")
							document.body.append(backdrop)
						}
						const popup = document.createElement("div")
						popup.setAttribute("role", "dialog")
						popup.innerHTML = "<p>Initial content</p>"
						document.body.append(popup)
						setTimeout(() => document.getElementById("old")?.remove(), 50)
					}, ownsBackdrop),
				)
			if (ownsBackdrop) await run()
			else await expect(run()).rejects.toThrow(/own backdrop/)
		})
	}
})

test("cascade assertion: count probes at 13 and 15 items reject simultaneous tails and accept bounded and frame-tied staggers", {
	tag: "@motion",
}, async ({ page }) => {
	for (const count of [13, 15] as const) {
		await test.step(`cascade assertion: rejects a simultaneous tail with ${count} items`, async () => {
			await page.setViewportSize({ width: 1920, height: 1440 })
			await page.setContent("<main></main>")
			const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
				page.evaluate(count => {
					for (let index = 0; index < count; index++) {
						const row = document.createElement("div")
						row.setAttribute("role", "listitem")
						row.textContent = `Row ${index}`
						row.style.height = "40px"
						document.getElementsByTagName("main")[0]?.append(row)
						const delay = index < 12 ? index * 22 : 242
						row.animate([{ opacity: 0 }, { opacity: 1 }], {
							duration: 220,
							delay,
							fill: "both",
						})
					}
				}, count),
			)
			expect(samples).toHaveLength(count)
			expect(() => expectVisibleRowCascade(samples, count)).toThrow(
				/beyond twelve|visible item order/,
			)
		})

		await test.step(`cascade assertion: accepts a bounded compressed stagger with ${count} items`, async () => {
			await page.setViewportSize({ width: 1920, height: 1440 })
			await page.setContent("<main></main>")
			const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
				page.evaluate(count => {
					for (let index = 0; index < count; index++) {
						const row = document.createElement("div")
						row.setAttribute("role", "listitem")
						row.textContent = `Row ${index}`
						row.style.height = "40px"
						document.getElementsByTagName("main")[0]?.append(row)
						const delay = (450 * index) / (index + 15)
						row.animate([{ opacity: 0 }, { opacity: 1 }], {
							duration: 220,
							delay,
							fill: "both",
						})
					}
				}, count),
			)
			expect(samples).toHaveLength(count)
			expectVisibleRowCascade(samples, count)
		})

		await test.step(`cascade assertion: accepts a frame-tied fallback with ${count} items`, async () => {
			await page.setViewportSize({ width: 1920, height: 1440 })
			await page.setContent("<main></main>")
			const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
				page.evaluate(count => {
					const main = document.getElementsByTagName("main")[0]
					if (!main) throw new Error("Probe surface missing")
					const rows: HTMLDivElement[] = []
					for (let index = 0; index < count; index++) {
						const row = document.createElement("div")
						row.setAttribute("role", "listitem")
						row.textContent = `Row ${index}`
						row.style.height = "40px"
						row.style.opacity = "0"
						main.append(row)
						rows.push(row)
					}
					const start = performance.now()
					const tick = (now: number) => {
						rows.forEach((row, index) => {
							const delay = 60 + (450 * index) / (index + 15)
							row.style.opacity = String(
								Math.max(0, Math.min(1, (now - start - delay) / 220)),
							)
						})
						if (now - start < 800) requestAnimationFrame(tick)
					}
					requestAnimationFrame(tick)
				}, count),
			)
			expect(samples).toHaveLength(count)
			expectVisibleRowCascade(samples, count)
		})
	}

	for (const count of [13, 15] as const) {
		await test.step(`cascade assertion: fallback rejects a simultaneous ${count}-item tail`, async () => {
			await page.setContent("<main></main>")
			await page.setViewportSize({ width: 1920, height: 1440 })
			const samples = await sampleVisibleRowAnimations(page, '[role="listitem"]', () =>
				page.evaluate(count => {
					const rows = Array.from({ length: count }, (_, index) => {
						const row = document.createElement("div")
						row.setAttribute("role", "listitem")
						row.textContent = `Row ${index}`
						row.style.cssText = "height:40px;opacity:0"
						document.getElementsByTagName("main")[0]?.append(row)
						return row
					})
					const start = performance.now()
					const tick = (now: number) => {
						rows.forEach((row, index) => {
							const scheduledIndex = Math.min(index, 11)
							const delay = 60 + (450 * scheduledIndex) / (scheduledIndex + 15)
							row.style.opacity = String(
								Math.max(0, Math.min(1, (now - start - delay) / 220)),
							)
						})
						if (now - start < 800) requestAnimationFrame(tick)
					}
					requestAnimationFrame(tick)
				}, count),
			)
			expect(samples).toHaveLength(count)
			expect(() => expectVisibleRowCascade(samples, count)).toThrow(
				/separate rendered progress/,
			)
		})
	}
})

test("modal exit assertion: missing popup or backdrop motion fails even when both disappear", {
	tag: "@motion",
}, async ({ page }) => {
	for (const broken of ["none", "popup", "backdrop", "flash", "remount"] as const) {
		await test.step(`modal exit assertion: ${broken} missing animation`, async () => {
			await page.setContent(
				'<div data-slot="dialog-overlay"></div><div data-slot="dialog-content" role="dialog" aria-label="Modal">Modal</div><button>Close</button>',
			)
			await page.evaluate(broken => {
				document.getElementsByTagName("button")[0]?.addEventListener("click", () => {
					for (const [name, slot] of [
						["popup", "dialog-content"],
						["backdrop", "dialog-overlay"],
					]) {
						// The probe page holds the backdrop first and the popup second.
						const element = document.body.children[slot === "dialog-overlay" ? 0 : 1]
						if (!element) throw new Error("Missing modal probe")
						if (broken === name) element.remove()
						else
							element
								.animate(
									broken === "flash" && name === "popup"
										? [{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }]
										: [{ opacity: 1 }, { opacity: 0 }],
									{
										duration: 180,
										fill: "forwards",
									},
								)
								.finished.then(() => {
									element.remove()
									if (broken === "remount" && name === "popup") {
										setTimeout(() => {
											const replacement = element.cloneNode(
												true,
											) as HTMLElement
											document.body.append(replacement)
											setTimeout(() => replacement.remove(), 80)
										}, 80)
									}
								})
					}
				})
			}, broken)
			const result = expectModalExit(page, '[role="dialog"]', () =>
				page.getByRole("button", { name: "Close" }).click(),
			)
			if (broken === "none") await result
			else
				await expect(result).rejects.toThrow(
					broken === "popup"
						? /Popup must animate/
						: broken === "backdrop"
							? /Backdrop must fade/
							: /must not reappear|must never flash back/,
				)
		})
	}
})
