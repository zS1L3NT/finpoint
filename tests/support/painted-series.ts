// Chart series read from painted pixels, the way a person sees them: where a series' ink sits,
// whether its line is solid or dashed, and whether a gradient backdrop shades the area under it.
// Nothing here reads the chart's SVG: a series is its colour, taken from the painted legend.
import type { Locator, Page } from "@playwright/test"

export type Rgb = [number, number, number]

/** Decodes a PNG into rows of [r, g, b], one per `width` × `height` CSS pixel. */
export function decodePng(page: Page, png: Buffer, width: number, height: number) {
	return page.evaluate(
		async ({ base64, width, height }) => {
			const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
			const context = canvas.getContext("2d")
			if (!context) throw new Error("No 2D canvas")
			context.drawImage(bitmap, 0, 0)
			// Device pixels may outnumber CSS pixels; read one per CSS pixel.
			const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
			const sx = bitmap.width / width
			const sy = bitmap.height / height
			const rows: [number, number, number][][] = []
			for (let y = 0; y < height; y++) {
				const row: [number, number, number][] = []
				for (let x = 0; x < width; x++) {
					const i = (Math.floor(y * sy) * bitmap.width + Math.floor(x * sx)) * 4
					row.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0])
				}
				rows.push(row)
			}
			return rows
		},
		{ base64: png.toString("base64"), width, height },
	)
}

/**
 * The painted pixels of what `region` names once they stop changing: it is shot again until two
 * shots in a row are identical, so a chart is read after its intro has drawn it.
 */
export async function paintedPixels(region: Locator) {
	let previous: Buffer | undefined
	for (let attempt = 0; attempt < 30; attempt++) {
		const png = await region.screenshot({ animations: "disabled" })
		if (previous?.equals(png)) {
			const box = await region.boundingBox()
			if (!box) throw new Error("The region is not laid out")
			return decodePng(region.page(), png, Math.round(box.width), Math.round(box.height))
		}
		previous = png
		await region.page().waitForTimeout(100)
	}
	throw new Error("The region kept changing; it never painted the same twice")
}

const saturation = ([r, g, b]: Rgb) => Math.max(r, g, b) - Math.min(r, g, b)

/**
 * The colour a legend entry paints for its series, read from its swatch: a filled dot, whose
 * colour fills whole 3×3 patches. Text is too thin to, and its anti-aliasing only tints single
 * pixels (Linux paints coloured subpixel fringes), so neither counts. Of those patches, the most
 * saturated is the swatch; a swatch with no colour of its own (a foreground series such as
 * Total) is the patch furthest from the entry's background, brighter than its muted text.
 */
export async function legendColour(entry: Locator): Promise<Rgb> {
	const rows = await paintedPixels(entry)
	const ground = background(rows)
	const distance = (a: Rgb, b: Rgb) => Math.hypot(...a.map((value, i) => value - (b[i] ?? 0)))
	const solid = rows.flatMap((row, y) =>
		row.filter(
			(pixel, x) =>
				distance(pixel, ground) > 40 &&
				[-1, 0, 1].every(dy =>
					[-1, 0, 1].every(dx => {
						const near = rows[y + dy]?.[x + dx]
						return near !== undefined && distance(near, pixel) <= 12
					}),
				),
		),
	)
	const [first] = solid
	if (!first) throw new Error("The legend entry paints no swatch")
	const vivid = solid.reduce((best, pixel) =>
		saturation(pixel) > saturation(best) ? pixel : best,
	)
	if (saturation(vivid) > 40) return vivid
	return solid.reduce((best, pixel) =>
		distance(pixel, ground) > distance(best, ground) ? pixel : best,
	)
}

/** The commonest painted colour: the background a chart is drawn on. */
export function background(rows: Rgb[][]): Rgb {
	const counts = new Map<string, number>()
	for (const pixel of rows.flat()) {
		const key = pixel.join()
		counts.set(key, (counts.get(key) ?? 0) + 1)
	}
	const [key = "0,0,0"] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0])
	return key.split(",").map(Number) as Rgb
}

/**
 * How strongly a pixel is painted in `colour` over `ground`: 0 for the background, 1 for the
 * colour itself, between for the colour at partial opacity. NaN when the pixel is not a mix of
 * the two (another colour, text, a grid line).
 */
export function tint(pixel: Rgb, colour: Rgb, ground: Rgb) {
	const axis = colour.map((value, index) => value - (ground[index] ?? 0))
	const offset = pixel.map((value, index) => value - (ground[index] ?? 0))
	const length = axis.reduce((sum, value) => sum + value * value, 0)
	const t = offset.reduce((sum, value, index) => sum + value * (axis[index] ?? 0), 0) / length
	const off = Math.hypot(...offset.map((value, index) => value - t * (axis[index] ?? 0)))
	return off <= 24 ? t : Number.NaN
}

/** One series' paint in a chart: for every column, the tint of each pixel top to bottom. */
export function seriesTints(rows: Rgb[][], colour: Rgb) {
	const ground = background(rows)
	const width = rows[0]?.length ?? 0
	return Array.from({ length: width }, (_, x) =>
		rows.map(row => tint(row[x] ?? ground, colour, ground)),
	)
}

/**
 * The column runs where a line of the series is painted at `strength` (its opacity, within
 * 0.15), left to right: a solid line is one long run, a dashed line many short ones. Pixels
 * that only edge a stronger line (its anti-aliasing) do not count.
 */
export function strokeRuns(columns: number[][], strength: number) {
	const stronger = (x: number, y: number) =>
		[-2, -1, 0, 1, 2].some(dx =>
			[-2, -1, 0, 1, 2].some(dy => (columns[x + dx]?.[y + dy] ?? 0) > strength + 0.2),
		)
	const inked = columns.map((column, x) =>
		column.some(
			(value, y) =>
				Math.abs(value - strength) <= 0.15 && (strength >= 0.85 || !stronger(x, y)),
		),
	)
	const runs: { start: number; end: number }[] = []
	for (const [x, ink] of inked.entries()) {
		const last = runs.at(-1)
		if (!ink) continue
		if (last && last.end === x - 1) last.end = x
		else runs.push({ start: x, end: x })
	}
	return runs
}

/**
 * The lines a series paints at `strength` (its opacity, within 0.15), each followed across the
 * columns it crosses, however it slopes: in each column the middle of every stretch of such
 * pixels joins the line that ended within 8 columns and 3 pixels of it. For each line, the
 * columns it spans and the lengths of its painted runs: a solid line is one run, a dashed line
 * runs of 7 to 10 pixels, a dotted one runs of about 4. Pixels that only edge a stronger line
 * (its anti-aliasing) do not count.
 */
export function strokeLines(columns: number[][], strength: number) {
	const stronger = (x: number, y: number) =>
		[-2, -1, 0, 1, 2].some(dx =>
			[-2, -1, 0, 1, 2].some(dy => (columns[x + dx]?.[y + dy] ?? 0) > strength + 0.2),
		)
	const lines: { y: number; xs: number[] }[] = []
	for (const [x, column] of columns.entries()) {
		let from = -1
		for (let y = 0; y <= column.length; y++) {
			const value = column[y] ?? Number.NaN
			const on = Math.abs(value - strength) <= 0.15 && !stronger(x, y)
			if (on && from < 0) from = y
			if (on || from < 0) continue
			const middle = (from + y - 1) / 2
			from = -1
			const line = lines
				.filter(line => (line.xs.at(-1) ?? x) < x && x - (line.xs.at(-1) ?? 0) <= 8)
				.filter(line => Math.abs(line.y - middle) <= 3)
				.sort((a, b) => Math.abs(a.y - middle) - Math.abs(b.y - middle))[0]
			if (line) {
				line.y = middle
				line.xs.push(x)
			} else lines.push({ y: middle, xs: [x] })
		}
	}
	return lines.map(({ xs }) => {
		const runs: number[] = []
		for (const [index, x] of xs.entries())
			if (index && x === (xs[index - 1] ?? 0) + 1)
				runs[runs.length - 1] = (runs.at(-1) ?? 0) + 1
			else runs.push(1)
		return { start: xs[0] ?? 0, end: xs.at(-1) ?? 0, runs }
	})
}

/**
 * The backdrop under a series' line in the columns `from`..`to`: the mean tint just under the
 * line (its upper half) and near the chart's floor (its lower half). A gradient backdrop is
 * shaded under the line and fades towards the floor; without one both are about 0.
 */
export function backdrop(columns: number[][], from: number, to: number) {
	const upper: number[] = []
	const lower: number[] = []
	for (let x = from; x <= to; x++) {
		const column = columns[x] ?? []
		const line = column.findIndex(value => value > 0.85)
		if (line < 0) continue
		// The last pixel the series paints below its line: the floor of its shading.
		let floor = line
		for (let y = line + 1; y < column.length; y++) if ((column[y] ?? 0) > 0.015) floor = y
		const below = column.slice(line + 4, floor + 1).filter(value => !Number.isNaN(value))
		const half = Math.floor(below.length / 2)
		upper.push(...below.slice(0, half))
		lower.push(...below.slice(half))
	}
	const mean = (values: number[]) =>
		values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0
	return { upper: mean(upper), lower: mean(lower) }
}

/**
 * Where the paint under `point` ends going down: the first row, at most `depth` pixels below,
 * whose pixel differs from the one at `point`, read from a one-pixel column of the page once it
 * stops changing. Started inside a card's fill, it is where the card's border is painted.
 */
export async function paintedEdgeBelow(page: Page, point: { x: number; y: number }, depth = 400) {
	const clip = { x: Math.round(point.x), y: Math.round(point.y), width: 1, height: depth }
	let previous: Buffer | undefined
	for (let attempt = 0; attempt < 30; attempt++) {
		const png = await page.screenshot({ clip })
		if (previous?.equals(png)) {
			const column = (await decodePng(page, png, 1, depth)).map(row => row[0] ?? [0, 0, 0])
			const [start = [0, 0, 0]] = column
			const edge = column.findIndex(
				pixel =>
					pixel.reduce((sum, value, i) => sum + Math.abs(value - (start[i] ?? 0)), 0) >
					12,
			)
			return edge < 0 ? Number.NaN : clip.y + edge
		}
		previous = png
		await page.waitForTimeout(100)
	}
	throw new Error("The page kept changing under the point")
}
