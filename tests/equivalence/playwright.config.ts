import { defineConfig } from "@playwright/test"

// Run only through `bun run equivalence`, which builds and serves both apps and passes their
// URLs in EQUIVALENCE_BASE_URL and EQUIVALENCE_HEAD_URL. Each case writes the base capture as
// the snapshot and compares the head capture against it, so Playwright's diff images and HTML
// report show base as "expected" and head as "actual". Nothing here is ever committed.
const out = "../../test-results/equivalence"

export default defineConfig({
	testDir: ".",
	testMatch: "capture.e2e.ts",
	fullyParallel: true,
	forbidOnly: true,
	retries: 0,
	timeout: 180_000,
	expect: { timeout: 10_000 },
	outputDir: `${out}/cases`,
	snapshotPathTemplate: `${out}/base/{testName}/{arg}{ext}`,
	reporter: [
		["list"],
		["json", { outputFile: `${out}/results.json` }],
		["html", { open: "never", outputFolder: `${out}/html` }],
	],
	use: {
		browserName: "chromium",
		// Partial raster repaints only the invalidated part of a tile, and a rounded corner
		// repainted that way can differ by one unit from one painted whole. Which tiles get
		// partly repainted depends on when data arrived, so the same screen could differ from
		// load to load; a full repaint is the same every time, so pixels can compare exactly.
		launchOptions: { args: ["--disable-partial-raster"] },
	},
})
