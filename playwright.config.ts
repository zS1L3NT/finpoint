import { defineConfig } from "@playwright/test"
import { APP_URL, PRODUCTION, SERVERS } from "./tests/support/servers"

// Desktop and mobile run every case; tall-desktop, light and reduced-motion run only
// cases tagged for them. PLAYWRIGHT_FULL_MATRIX=1 drops those tag filters to run every case on every project.
const full = process.env.PLAYWRIGHT_FULL_MATRIX === "1"
// Animation tests are collected only with PLAYWRIGHT_ANIMATIONS=1, so ad-hoc runs stay core-only.
const animations = process.env.PLAYWRIGHT_ANIMATIONS === "1"
// Helper self-tests and the behaviour ledger run only in desktop.
const desktopOnly = ["**/helpers.e2e.ts", "**/ledger.e2e.ts"]
// Project testIgnore replaces the top-level value instead of merging, so the
// animations exclusion must be repeated in every project's own ignores.
const animationIgnores = animations ? [] : ["**/animations/**"]
// PLAYWRIGHT_WORKERS is text: a count ("8") becomes a number, a percentage ("50%") stays text.
const parseWorkers = (value = "1") => (value.endsWith("%") ? value : Number(value) || 1)
const piggyback = (tag: RegExp, invert: RegExp[] = [/@mobile-only/, /@tall-only/]) => ({
	testIgnore: [...animationIgnores, ...desktopOnly],
	grepInvert: invert,
	...(full ? {} : { grep: tag }),
})

export default defineConfig({
	testDir: "./tests",
	testMatch: "{core,animations}/**/*.e2e.ts",
	testIgnore: animations ? undefined : "**/animations/**",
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
	},
	projects: [
		{
			name: "desktop",
			testIgnore: animationIgnores,
			grepInvert: [/@mobile-only/, /@tall-only/],
		},
		{
			name: "mobile",
			testIgnore: [...animationIgnores, ...desktopOnly],
			grepInvert: [/@desktop-only/, /@tall-only/],
			use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
		},
		{
			name: "tall-desktop",
			...piggyback(/@tall\b/, [/@mobile-only/]),
			use: { viewport: { width: 1920, height: 1440 } },
		},
		{ name: "light", ...piggyback(/@light\b/), use: { colorScheme: "light" } },
		{
			name: "reduced-motion",
			...piggyback(/@reduced-motion\b/),
			use: { reducedMotion: "reduce" },
		},
		...(process.env.PLAYWRIGHT_BROWSERS === "all"
			? [
					{
						name: "firefox",
						testIgnore: [...animationIgnores, ...desktopOnly],
						grepInvert: [/@mobile-only/, /@tall-only/],
						use: { browserName: "firefox" as const },
					},
					{
						name: "webkit",
						testIgnore: [...animationIgnores, ...desktopOnly],
						grepInvert: [/@mobile-only/, /@tall-only/],
						use: { browserName: "webkit" as const },
					},
				]
			: []),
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
