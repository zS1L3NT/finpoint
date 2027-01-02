// Charts: what the Spending forecast and the Budget chart paint, and how their intros grow. A
// series is read from painted pixels by its legend colour, never from the chart's SVG.
import type { Page } from "@playwright/test"
import { IDS } from "../fixtures"
import { expect, test } from "../support/browser"
import {
	type GrowthFrame,
	paintedCoverage,
	paintedExtents,
	paintedGrowth,
} from "../support/painted"
import {
	backdrop,
	legendColour,
	paintedPixels,
	seriesTints,
	strokeLines,
	strokeRuns,
} from "../support/painted-series"

const forecast = (page: Page) =>
	page.getByRole("application", { name: "Cumulative spending by day", exact: true })

const budgetChart = (page: Page) =>
	page.getByRole("application", { name: "Cumulative Budget spending by day", exact: true })

test("Spending forecast: a Monthly Budget's spending is a solid line and its pace a dashed one, both over a backdrop that fades towards $0, beside last month's dotted comparison, which Total's forecast dots too", async ({
	page,
}) => {
	// Daily's own forecast: its spending up to 15 October, its pace to the 31st, and September.
	await page.goto(`/?month=October&year=2026&scope=${IDS.monthlyBudgets.daily}&view=summary`)
	const chart = forecast(page)
	await expect(chart).toBeVisible()
	const colour = await legendColour(
		page
			.getByLabel("Cumulative income, spending, and surplus", { exact: true })
			.getByText("Daily", { exact: true }),
	)
	const columns = seriesTints(await paintedPixels(chart), colour)

	// Full-strength ink: one long solid run, then many short dashes.
	const [spending, ...pace] = strokeRuns(columns, 1)
	if (!spending) throw new Error("Daily paints no line")
	expect(spending.end - spending.start, "the spending line is solid").toBeGreaterThan(
		columns.length * 0.3,
	)
	expect(pace.length, "the pace runs on as dashes").toBeGreaterThanOrEqual(10)
	for (const dash of pace.slice(0, -1))
		expect(dash.end - dash.start, "each dash is short").toBeLessThan(20)

	// Last month's comparison is painted at partial strength, in many short dots.
	expect(strokeRuns(columns, 0.6).length, "the comparison is dotted").toBeGreaterThanOrEqual(20)

	const last = pace.at(-1)
	for (const [part, from, to] of [
		["spending", spending.start, spending.end],
		["pace", pace[0]?.start ?? 0, last?.end ?? 0],
	] as const) {
		const shade = backdrop(columns, from, to)
		expect(shade.upper, `${part}: its colour shades the area under it`).toBeGreaterThan(0.03)
		expect(shade.upper, `${part}: the shade fades towards $0`).toBeGreaterThan(
			shade.lower * 1.3,
		)
	}

	// Total, in the default scope, paints in the foreground colour beside greys of nearly the
	// same tint, so its comparison is told apart by its shape: one line across most of the chart,
	// painted at partial strength in many short dots.
	await page.goto("/?month=October&year=2026&view=summary")
	await expect(chart).toBeVisible()
	const total = seriesTints(
		await paintedPixels(chart),
		await legendColour(
			page
				.getByLabel("Cumulative income, spending, and surplus", { exact: true })
				.getByText("Total", { exact: true }),
		),
	)
	const lines = strokeLines(total, 0.6)
	const dotted = lines.filter(
		line =>
			line.end - line.start > total.length / 2 &&
			line.runs.length >= 15 &&
			line.runs.every(run => run <= 6),
	)
	// The longest lines read, so a failure shows what was painted instead.
	const read = lines
		.sort((a, b) => b.end - b.start - (a.end - a.start))
		.slice(0, 3)
		.map(line => `${line.start}-${line.end} of ${total.length}, runs ${line.runs.join(",")}`)
	expect(
		dotted.length,
		`Total's comparison is dotted; read: ${read.join(" | ")}`,
	).toBeGreaterThanOrEqual(1)
})

test("chart intros: the Spending forecast and the Budget chart grow in once, and neither hover nor resize replays it", {
	tag: "@motion",
}, async ({ page }) => {
	// Tall enough that each chart is on screen below the page's header, on a phone too.
	await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: 2400 })
	const next = page.getByRole("button", { name: "Next month", exact: true })
	const charts = [
		{
			name: "Spending forecast",
			from: "/?month=September&year=2026&view=summary",
			chart: forecast(page),
			// A new month is a new intro; the chart itself stays mounted. Pressed from the keyboard,
			// so the page does not scroll the chart away to reach the button.
			reveal: async () => {
				await next.evaluate(button =>
					(button as HTMLElement).focus({ preventScroll: true }),
				)
				await page.keyboard.press("Enter")
			},
		},
		{
			name: "Budget chart",
			from: "/budgets",
			chart: budgetChart(page),
			reveal: () => page.getByRole("link", { name: "October Buffer", exact: true }).click(),
		},
	]
	for (const { name, from, chart, reveal } of charts) {
		// Under load Chromium can paint too few frames, or stall between them, in the 900ms after
		// the click to see a 450ms intro at all. That is a failed measurement, not a verdict,
		// whatever the frames show, so the recording is taken again, up to four times. Only the
		// frames' times decide it, except that a recording which did catch the chart partly drawn
		// has proved the growth whatever its gaps: the intro runs on the clock, so frames 100ms
		// apart can step over the stretch where it is partly drawn.
		let frames: GrowthFrame[] = []
		const median = (values: number[]) =>
			values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
		const gaps = (window: GrowthFrame[]) =>
			Math.max(
				0,
				...window.map((frame, i, all) => frame.time - (all[i - 1]?.time ?? frame.time)),
			)
		// Where the chart comes to rest: the median of its last frames.
		const rest = () => median(frames.slice(-5).map(frame => frame.extent))
		// The intro starts at the first frame whose ink falls back from where it had reached: the
		// chart it replaces is drawn to its rest (or still growing in from the page's own load),
		// and the new one opens with its clip closed. A new chart may open with ink already past
		// half its width, so it is not judged against its rest.
		const start = () => {
			let peak = 0
			return frames.findIndex(frame => {
				if (frame.extent < peak - 0.05) return true
				peak = Math.max(peak, frame.extent)
				return false
			})
		}
		// After it, ink is read against the chart's painted opacity, so a page fading around the
		// chart is not taken for the chart drawing in. A frame painted at under a third of full
		// opacity shows too little to read.
		const intro = () =>
			start() < 0
				? []
				: frames
						.slice(start())
						.filter(frame => frame.extent > 0 && frame.opacity >= 1 / 3)
						.map(frame => frame.extent)
		// Growing in, the ink stops well short of where it rests in some frame; a chart that only
		// fades in reaches nearly its full width at once.
		const partial = () => intro().some(extent => extent <= rest() * 0.85)
		const early = () => {
			const first = frames[0]?.time ?? 0
			return frames.filter(frame => frame.time < first + 900)
		}
		// The intro itself, from the frame before its first frame (the clip may have started any
		// time after it) through 450ms after that first frame. The frames before the click can
		// fill the first 900ms, so a stall inside the intro is read here.
		const during = () => {
			const from = start()
			const at = frames[from]?.time ?? 0
			return from < 0
				? []
				: frames.filter((frame, i) => i >= from - 1 && frame.time <= at + 450)
		}
		const density = () => early().length
		const stall = () => Math.max(gaps(early()), gaps(during()))
		// The clip crosses the stretch where the ink shows and is under 0.85 of its rest in about
		// 60ms (450ms, ease-out), so frames at most 50ms apart cannot step over it.
		const adequate = () =>
			density() >= 12 && stall() <= 120 && (partial() || gaps(during()) <= 50)
		for (let attempt = 0; attempt < 4 && (attempt === 0 || !adequate()); attempt++) {
			await page.goto(from)
			await expect(
				page.getByRole("main").getByRole("heading", { level: 2 }).first(),
			).toBeVisible()
			if (await chart.count()) await chart.scrollIntoViewIfNeeded()
			frames = (await paintedGrowth(page, chart, reveal)).filter(
				frame => !Number.isNaN(frame.extent),
			)
		}
		expect(
			density(),
			`${name}: enough painted frames to read its intro`,
		).toBeGreaterThanOrEqual(12)
		expect(stall(), `${name}: no long stall between painted frames`).toBeLessThanOrEqual(120)
		expect(rest(), `${name}: ends drawn`).toBeGreaterThan(0.5)
		expect(
			partial(),
			`${name}: grows in through partial frames (${frames.map(frame => frame.extent.toFixed(2)).join(" ")})`,
		).toBe(true)
		// A new month's content fades in around the chart; once it has, nothing dims it again.
		const dimmed = frames.findIndex(frame => frame.opacity < 0.95)
		const faded = frames.findIndex((frame, i) => i > dimmed && frame.opacity >= 0.95)
		if (dimmed >= 0 && faded >= 0)
			expect(
				Math.min(...frames.slice(faded).map(frame => frame.opacity)),
				`${name}: once faded in, it is not dimmed again (${frames.map(frame => `${frame.extent.toFixed(2)}@${frame.opacity.toFixed(2)}`).join(" ")})`,
			).toBeGreaterThanOrEqual(0.9)
		// From there it only grows, within a few pixels.
		let reached = -1
		for (const extent of intro()) {
			expect(
				extent,
				`${name}: grows without shrinking back (${frames.map(f => `${f.extent.toFixed(2)}@${f.opacity.toFixed(2)}`).join(" ")})`,
			).toBeGreaterThanOrEqual(reached - 0.05)
			reached = Math.max(reached, extent)
		}

		const box = await chart.boundingBox()
		if (!box) throw new Error(`${name} is not laid out`)
		// Sweep the pointer across both halves of the chart, then hold it still on each. The whole
		// time, the series ink drawn before the hover must stay drawn, except where the readout
		// covers it: the chart's live region next to it, and the marker at the pointer, which may
		// still be drawn where the pointer was until it settles. Once it has, only the pointer's own
		// column is excused, so ink missing anywhere the pointer passed fails the hold.
		let pointer = 0
		let previous = 0
		let moved = 0
		const at = (fraction: number) => {
			previous = pointer || box.x + box.width * fraction
			pointer = box.x + box.width * fraction
			moved = Date.now()
			return page.mouse.move(pointer, box.y + box.height / 2)
		}
		const readout = async () => [
			Date.now() - moved < 400
				? { x: Math.min(pointer, previous) - 12, width: Math.abs(pointer - previous) + 24 }
				: { x: pointer - 12, width: 24 },
			...(await chart.evaluate(element =>
				[
					...(element.parentElement?.querySelector('[aria-live="polite"]')?.children ??
						[]),
				].map(child => {
					const rect = child.getBoundingClientRect()
					return { x: rect.x, width: rect.width }
				}),
			)),
		]
		const hover = await paintedCoverage(
			page,
			chart,
			async () => {
				for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) {
					await at(fraction)
					await page.waitForTimeout(150)
				}
				for (const fraction of [0.25, 0.75]) {
					await at(fraction)
					await page.waitForTimeout(700)
				}
			},
			{ cover: readout },
		)
		// A shot where the readout covers every column of ink has nothing to read.
		const read = hover.filter(share => !Number.isNaN(share))
		expect(read.length, `${name}: read while hovering`).toBeGreaterThan(10)
		for (const share of read)
			expect(share, `${name}: hovering leaves its series drawn`).toBeGreaterThan(0.9)
		await page.mouse.move(box.x + box.width / 2, Math.max(0, box.y - 40))
		const size = page.viewportSize()
		if (!size) throw new Error("No viewport")
		const narrow = await paintedExtents(page, chart, () =>
			page.setViewportSize({ width: Math.round(size.width * 0.85), height: size.height }),
		)
		const wide = await paintedExtents(page, chart, () => page.setViewportSize(size))
		for (const [event, extents] of [
			["narrowing the window", narrow],
			["widening it again", wide],
		] as const) {
			// A narrower chart ends its ink at another fraction of its width, and moves a little
			// while it lays out again; a replay starts again from no ink.
			const settled = extents.at(-1) ?? -1
			expect(extents.length, `${name}: read while ${event}`).toBeGreaterThanOrEqual(2)
			expect(settled, `${name}: drawn after ${event}`).toBeGreaterThan(0.5)
			for (const extent of extents)
				expect(extent, `${name}: ${event} leaves it drawn`).toBeGreaterThan(settled * 0.6)
		}
	}
})
