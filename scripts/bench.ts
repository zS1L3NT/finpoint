import { cpus } from "node:os"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type Browser, chromium, type Page } from "@playwright/test"
import {
	baseDir,
	CACHE,
	fail,
	git,
	guardProcess,
	leftOver,
	lock,
	prepareBase,
	run,
	serve,
	stop,
	waitBudget,
	waitLock,
} from "../tests/equivalence/base"
import type { Fixture } from "../tests/fixtures"
import { NOW, seed } from "../tests/support/browser"
import { setDateOnly } from "../tests/support/date-only"
import { type Interaction, INTERACTIONS, type Route, ROUTES } from "./bench-scenarios"
import { denseWorkspace, withBankCopies } from "./bench-seed"
import { instrument } from "./bench-probe"
import { report, type Sample } from "./bench-report"

// `bun run bench -- [--base <ref>] [--scale <copies>] [--cpu <rate>] [--repeat <n>]
// [--bank-copies <n>] [--only <regex>] [--no-build] [--out <dir>] [--wait <minutes>]`
// Builds the base ref (cached per commit, shared with `bun run equivalence`) and this checkout for
// production, serves both, seeds each with the dense scenario repeated `--scale` times, and drives
// every route and interaction in bench-scenarios.ts one at a time, base and head alternating
// first. It prints a markdown table of per-route load and per-interaction responsiveness
// (medians over `--repeat` runs, base against head) and writes it, with every sample, to the
// output folder. Exit 0: the report was written. Exit 2: the run failed, or a row could not be
// driven (the report still names it).

const { values: args } = parseArgs({
	args: process.argv.slice(2).filter(arg => arg !== "--"),
	options: {
		base: { type: "string", default: "main" },
		wait: { type: "string", default: "60" },
		scale: { type: "string", default: "80" },
		"bank-copies": { type: "string", default: "0" },
		cpu: { type: "string", default: "1" },
		repeat: { type: "string", default: "1" },
		only: { type: "string" },
		"no-build": { type: "boolean", default: false },
		out: { type: "string" },
	},
})
const SCALE = Number(args.scale)
const CPU = Number(args.cpu)
const REPEAT = Number(args.repeat)
const BANK_COPIES = Number(args["bank-copies"])
if (!Number.isInteger(BANK_COPIES) || BANK_COPIES < 0) fail("--bank-copies must be a whole number.")
for (const [flag, value] of [
	["--scale", SCALE],
	["--cpu", CPU],
	["--repeat", REPEAT],
] as const)
	if (!Number.isInteger(value) || value < 1) fail(`${flag} must be a whole number of at least 1.`)

const QUIET = 1_500
const CAP = 300_000
const VIEWPORT = { width: 1280, height: 800 }
guardProcess()

const waitMs = waitBudget(args.wait)
// Imported only now, so a refused port block (servers.ts checks it on import) is a failed run.
const { CHECKOUT, checkPortBase, PORT_BASE, portAdvice, portBase, productionPort } = await import(
	"../tests/support/servers"
).catch((error: Error) => fail(error.message))
const OUT = args.out ?? join(CHECKOUT, "test-results/bench")
const only = args.only ? new RegExp(args.only, "i") : undefined
const routes = ROUTES.filter(r => !only || only.test(r.name))
const interactions = INTERACTIONS.filter(
	i => (!i.bankCopies || BANK_COPIES) && (!only || only.test(i.name)),
)
if (!routes.length && !interactions.length) fail("--only matches no route or interaction.")

const sha = git(CHECKOUT, "rev-parse", "--verify", `${args.base}^{commit}`)
const head = git(CHECKOUT, "rev-parse", "HEAD")
const dirty = git(CHECKOUT, "status", "--porcelain") !== ""
const baseCheckout = baseDir(sha)
const ports = {
	base: productionPort(checkPortBase(portBase(baseCheckout), `The base worktree's port base`)),
	head: productionPort(PORT_BASE),
}
if (ports.base === ports.head)
	fail(
		`The base worktree and this checkout derive the same port ${ports.head}; set FINPOINT_TEST_PORT.`,
	)

// One run per checkout: a second would rebuild .next under the first, and a measurement is only
// as steady as the machine it has to itself.
mkdirSync(join(CHECKOUT, "test-results"), { recursive: true })
const RUN_LOCK = join(CHECKOUT, "test-results/.equivalence-run.lock")
if (!lock(RUN_LOCK))
	fail(
		leftOver(RUN_LOCK) ?? "Another equivalence or bench run is using this checkout; wait for it.",
	)
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

await waitLock(join(CACHE, `${sha}.serve.lock`), waitMs)
await prepareBase(CHECKOUT, args.base, sha, waitMs)
if (!args["no-build"]) run(CHECKOUT, "bun", "run", "build")

const workspace = denseWorkspace(SCALE)
if (BANK_COPIES) withBankCopies(workspace, BANK_COPIES)
// Rows that share a seed share a browser context.
const visits = [...new Set([undefined, ...interactions.map(i => i.workspace)])].flatMap(own => {
	const rows = {
		routes: own ? [] : routes,
		interactions: interactions.filter(i => i.workspace === own),
	}
	return rows.routes.length || rows.interactions.length
		? [[own ? own(SCALE) : workspace, rows] as const]
		: []
})
const urls = {
	base: await serve("base", baseCheckout, ports.base, join(OUT, "base-server.log"), portAdvice(ports.base)),
	head: await serve("head", CHECKOUT, ports.head, join(OUT, "head-server.log"), portAdvice(ports.head)),
}
const browser = await chromium.launch({
	args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
})

const samples: Sample[] = []
try {
	for (let round = 0; round < REPEAT; round++)
		for (const side of round % 2 ? (["head", "base"] as const) : (["base", "head"] as const)) {
			console.log(`Round ${round + 1} of ${REPEAT}: ${side}`)
			for (const [data, rows] of visits) samples.push(...(await visit(browser, side, urls[side], data, rows)))
		}
} finally {
	await browser.close()
	stop()
}

const markdown = report({
	samples,
	meta: {
		base: `${args.base} (${sha.slice(0, 8)})`,
		head: `${head.slice(0, 8)}${dirty ? " plus uncommitted changes" : ""}`,
		scale: SCALE,
		records: workspace.stores.records?.length ?? 0,
		statements: workspace.stores.statements?.length ?? 0,
		cpu: CPU,
		repeat: REPEAT,
		machine: `${cpus()[0]?.model ?? "unknown CPU"}, ${cpus().length} cores`,
	},
})
writeFileSync(join(OUT, "report.md"), markdown)
writeFileSync(join(OUT, "samples.json"), JSON.stringify(samples, null, "\t"))
console.log(`\n${markdown}\nReport: ${join(OUT, "report.md")}`)
process.exit(samples.some(s => s.error) ? 2 : 0)

/** One browser context holding this side's seeded workspace; every row is measured in it. */
async function visit(
	browser: Browser,
	side: Sample["side"],
	baseURL: string,
	data: Fixture,
	{ routes, interactions }: { routes: Route[]; interactions: Interaction[] },
) {
	const context = await browser.newContext({
		baseURL,
		viewport: VIEWPORT,
		locale: "en-GB",
		timezoneId: "Asia/Singapore",
	})
	context.setDefaultTimeout(60_000)
	// Next prefetches sidebar routes in the background, which adds load-time noise the user would
	// not feel as lag, so both sides go without it.
	await context.route("**/*", route =>
		route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback(),
	)
	await context.addInitScript(instrument)
	const rows: Sample[] = []
	try {
		const seeding = await context.newPage()
		await setDateOnly(seeding, NOW)
		await seed(seeding, data)
		await seeding.close()

		const measure = async (row: string, kind: Sample["kind"], take: (page: Page) => Promise<Sample["measure"]>) => {
			const page = await context.newPage()
			try {
				await setDateOnly(page, NOW)
				if (CPU > 1)
					await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", {
						rate: CPU,
					})
				rows.push({ side, row, kind, measure: await take(page) })
			} catch (error) {
				rows.push({ side, row, kind, error: (error as Error).message.split("\n")[0] ?? "" })
				console.error(`  ${side} ${row}: ${(error as Error).message.split("\n")[0]}`)
			} finally {
				await page.close()
			}
		}
		for (const route of routes) await measure(route.name, "route", page => load(page, route.path))
		for (const interaction of interactions)
			await measure(interaction.name, "interaction", page => interact(page, interaction))
	} finally {
		await context.close()
	}
	return rows
}

/** Opens `path` and measures from navigation start until the page stops changing. */
async function load(page: Page, path: string) {
	await page.goto(path)
	return finish(page)
}

/** Measures `act` from the input until the page stops changing, after `prepare` has settled. */
async function interact(page: Page, { path, prepare, act }: Interaction) {
	await page.goto(path)
	await settled(page)
	if (prepare) {
		await prepare(page)
		await settled(page)
	}
	await page.evaluate(() => window.__bench.begin())
	await act(page)
	return finish(page)
}

async function finish(page: Page) {
	const quiet = await settled(page)
	return { ...(await page.evaluate(() => window.__bench.end())), ...(quiet ? {} : { busy: true }) }
}

async function settled(page: Page) {
	return page.evaluate(([quiet, cap]) => window.__bench.idle(quiet, cap), [QUIET, CAP] as const)
}
