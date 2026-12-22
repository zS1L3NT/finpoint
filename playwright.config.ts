import { defineConfig } from "@playwright/test"
import { APP_URL, PRODUCTION, SERVERS } from "./tests/support/servers"

// Tests that sample animation frames fail under parallel load, so they carry @motion. A plain run
// skips them and runs the rest in parallel on desktop and mobile; PLAYWRIGHT_ANIMATIONS=1 runs
// only them, one at a time, in the desktop-motion and mobile-motion projects. A test that needs
// light, reduced motion or a tall viewport sets it itself (tests/README.md).
const animations = process.env.PLAYWRIGHT_ANIMATIONS === "1"
const motion = /@motion\b/
const mobileUse = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
// PLAYWRIGHT_WORKERS is text: a count ("8") becomes a number, a percentage ("50%") stays text.
const parseWorkers = (value = "1") => (value.endsWith("%") ? value : Number(value) || 1)

export default defineConfig({
	testDir: "./tests",
	testMatch: "features/**/*.e2e.ts",
	fullyParallel: true,
	forbidOnly: true,
	workers: parseWorkers(process.env.PLAYWRIGHT_WORKERS),
	retries: 0,
	timeout: 45_000,
	expect: { timeout: 10_000 },
	// Playwright empties its output and report folders on start, so local runs keep to
	// their own subfolders. CI replaces these reporters with list and blob.
	outputDir: "test-results/adhoc",
	reporter: [
		["list"],
		[
			"html",
			{
				open: "never",
				outputFolder: process.env.PLAYWRIGHT_HTML_REPORT ?? "playwright-report/adhoc",
			},
		],
	],
	use: {
		baseURL: APP_URL,
		browserName: "chromium",
		viewport: { width: 1440, height: 900 },
		colorScheme: "dark",
		reducedMotion: "no-preference",
		locale: "en-GB",
		timezoneId: "Asia/Singapore",
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
		// Production bundles register a service worker that serves the app from its cache, which
		// would hide requests from page.route and carry one test's cache into the next.
		// tests/features/offline.e2e.ts turns it back on.
		serviceWorkers: "block",
	},
	projects: animations
		? [
				{ name: "desktop-motion", grep: motion, workers: 1 },
				{ name: "mobile-motion", grep: motion, workers: 1, use: mobileUse },
			]
		: [
				{ name: "desktop", grepInvert: motion },
				{ name: "mobile", grepInvert: motion, use: mobileUse },
			],
	// Dev servers are reused across runs and confirmed as this checkout's in global setup;
	// production bundles always start fresh. A server that cannot bind its port says why.
	globalSetup: "./tests/support/global-setup.ts",
	webServer: SERVERS.map(({ name, url }) => ({
		command: `bun scripts/test-servers.ts ${name}`,
		url,
		reuseExistingServer: !PRODUCTION,
		timeout: PRODUCTION ? 300_000 : 120_000,
	})),
})
