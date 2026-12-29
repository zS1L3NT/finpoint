import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { parseArgs, stripVTControlCharacters } from "node:util"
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
} from "./base"
import { CASES } from "./cases"

// `bun run equivalence -- --base <ref> [--allow <file>] [--workers <n>] [--no-build] [--grep <re>]
// [--timeout <ms>] [--wait <minutes>]`
// Builds the base ref (cached per commit outside the checkout) and this checkout for
// production, serves both, captures every case in tests/equivalence/cases.ts in both apps and
// compares them. Exit 0: every selected case ran and every difference is allowed. Exit 1:
// a difference no allowlist entry explains. Exit 2: a case or the run itself failed, which no
// allowlist can excuse.

const { values: args } = parseArgs({
	args: process.argv.slice(2).filter(arg => arg !== "--"),
	options: {
		base: { type: "string", default: "main" },
		wait: { type: "string", default: "60" },
		allow: { type: "string" },
		workers: { type: "string", default: "6" },
		"no-build": { type: "boolean", default: false },
		grep: { type: "string" },
		timeout: { type: "string" },
	},
})
const KINDS = ["ARIA", "pixels", "full-page"] as const
type Kind = (typeof KINDS)[number]
const started = Date.now()
guardProcess()

const waitMs = waitBudget(args.wait)
// Imported only now, so a refused port block (servers.ts checks it on import) is a failed run.
const { CHECKOUT, checkPortBase, PORT_BASE, portAdvice, portBase, productionPort } = await import(
	"../support/servers"
).catch((error: Error) => fail(error.message))
const OUT = join(CHECKOUT, "test-results/equivalence")
const allow = readAllowlist(args.allow)
const sha = git(CHECKOUT, "rev-parse", "--verify", `${args.base}^{commit}`)
const head = git(CHECKOUT, "rev-parse", "HEAD")
const dirty = git(CHECKOUT, "status", "--porcelain") !== ""

// Ports first, before anything is built: both blocks must be usable and must differ.
const baseCheckout = baseDir(sha)
const ports = {
	base: productionPort(checkPortBase(portBase(baseCheckout), `The base worktree's port base`)),
	head: productionPort(PORT_BASE),
}
if (ports.base === ports.head)
	fail(
		`The base worktree and this checkout derive the same port ${ports.head}; set FINPOINT_TEST_PORT.`,
	)

// One run per checkout: a second would rebuild .next and empty the report under the first.
mkdirSync(join(CHECKOUT, "test-results"), { recursive: true })
const RUN_LOCK = join(CHECKOUT, "test-results/.equivalence-run.lock")
if (!lock(RUN_LOCK))
	fail(
		leftOver(RUN_LOCK) ??
			"Another equivalence or bench run is using this checkout; wait for it to finish.",
	)
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

await waitLock(join(CACHE, `${sha}.serve.lock`), waitMs)
await prepareBase(CHECKOUT, args.base, sha, waitMs)
if (!args["no-build"]) run(CHECKOUT, "bun", "run", "build")

let status = 2
try {
	const [baseUrl, headUrl] = await Promise.all([
		serve(
			"base",
			baseCheckout,
			ports.base,
			join(OUT, "base-server.log"),
			portAdvice(ports.base),
		),
		serve("head", CHECKOUT, ports.head, join(OUT, "head-server.log"), portAdvice(ports.head)),
	])
	const playwright = (...extra: string[]) =>
		spawnSync(
			join(CHECKOUT, "node_modules/.bin/playwright"),
			[
				"test",
				"--config",
				"tests/equivalence/playwright.config.ts",
				...(args.grep ? ["--grep", args.grep] : []),
				...(args.timeout ? [`--timeout=${args.timeout}`] : []),
				...extra,
			],
			{
				cwd: CHECKOUT,
				encoding: "utf8",
				stdio: extra.includes("--list") ? "pipe" : "inherit",
				env: {
					...process.env,
					EQUIVALENCE_BASE_URL: baseUrl,
					EQUIVALENCE_HEAD_URL: headUrl,
				},
				maxBuffer: 64 * 1024 * 1024,
			},
		)
	const listed = playwright("--list", "--reporter=json")
	if (listed.status !== 0) fail(`Playwright could not list the cases:\n${listingErrors(listed)}`)
	const selected = specs(JSON.parse(listed.stdout) as Suite).map(spec => spec.title)
	if (!selected.length) fail("No case matches --grep.")
	const ran = playwright(`--workers=${args.workers}`)
	status = report(selected, ran.status)
} finally {
	stop()
}
process.exit(status)

// Playwright's JSON reporter writes its errors (a bad --grep, a broken test file) to stdout.
function listingErrors(listed: { stdout: string; stderr: string }) {
	try {
		const errors = (JSON.parse(listed.stdout) as Suite).errors ?? []
		const messages = errors.map(error => stripVTControlCharacters(error.message ?? ""))
		return [...messages, listed.stderr].filter(Boolean).join("\n") || listed.stdout
	} catch {
		return `${listed.stderr}\n${listed.stdout}`
	}
}

type Result = {
	status: string
	errors: { message?: string }[]
	attachments: { name: string; path?: string }[]
}
type Spec = { title: string; tests: { results: Result[] }[] }
type Suite = { specs?: Spec[]; suites?: Suite[]; errors?: { message?: string }[] }

function specs(suite: Suite): Spec[] {
	return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)]
}

/**
 * Writes report.md from Playwright's JSON results and returns the exit status. A case that
 * failed only in comparisons is a difference; anything else (a timeout, a capture or seed
 * error, a skip, a missing or extra result, a runner error) fails the run outright.
 */
function report(selected: string[], exit: number | null) {
	const path = join(OUT, "results.json")
	const json = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Suite) : undefined
	const results = new Map(specs(json ?? {}).map(spec => [spec.title, spec.tests]))
	const failures: { id: string; why: string }[] = []
	const differences: {
		id: string
		kinds: Kind[]
		reasons: string[]
		images: string[]
	}[] = []
	if (!json) failures.push({ id: "(run)", why: `Playwright wrote no results (exit ${exit}).` })
	for (const error of json?.errors ?? [])
		failures.push({ id: "(run)", why: firstLine(error.message ?? "") })
	if (exit !== 0 && exit !== 1)
		failures.push({ id: "(run)", why: `Playwright exited with ${exit}.` })
	for (const id of results.keys())
		if (!selected.includes(id)) failures.push({ id, why: "ran but was not selected" })
	for (const id of selected) {
		const tests = results.get(id)
		const result = tests?.length === 1 ? tests[0]?.results : undefined
		if (!result || result.length !== 1) {
			failures.push({ id, why: `has ${result?.length ?? 0} results, not 1` })
			continue
		}
		const { status, errors, attachments } = result[0] as Result
		if (status === "passed") continue
		const labels = errors.map(e => firstLine(e.message ?? "").replace(/^Error: /, ""))
		if (status !== "failed" || !labels.length || labels.some(l => !isKind(l))) {
			failures.push({ id, why: `${status}: ${labels.find(l => !isKind(l)) ?? "no error"}` })
			continue
		}
		const kinds = KINDS.filter(kind => labels.includes(kind))
		differences.push({
			id,
			kinds,
			reasons: kinds.flatMap(kind => allowed(id, kind) ?? []),
			images: attachments
				.filter(a => a.path?.endsWith(".png"))
				.map(a => `[${a.name}](${relative(OUT, a.path ?? "")})`),
		})
	}
	const explained = (d: (typeof differences)[number]) => d.reasons.length === d.kinds.length
	const unexplained = differences.filter(d => !explained(d))
	const used = new Set(
		differences.flatMap(d => d.kinds.map(kind => allow.find(e => matches(e, d.id, kind)))),
	)
	const unused = allow.filter(entry => !used.has(entry))

	const chosen = CASES.filter(c => selected.includes(c.id))
	const count = (kind: string) => chosen.filter(c => c.kind === kind).length
	const names = new Set(chosen.filter(c => c.kind !== "route").map(c => c.name)).size
	const minutes = ((Date.now() - started) / 60_000).toFixed(1)
	const row = (d: (typeof differences)[number]) =>
		`| ${d.id} | ${d.kinds.join(" + ")} | ${d.reasons.join("; ")} | ${d.images.join(" ")} |`
	const verdict = failures.length
		? `FAILED: ${failures.length} cases or run errors could not be compared.`
		: unexplained.length
			? `DIFFERENT: ${unexplained.length} cases differ without an allowlist entry.`
			: "EQUIVALENT: every selected case ran and every difference is allowed."
	const lines = [
		"# Equivalence report",
		"",
		`Base \`${args.base}\` (${sha.slice(0, 8)}) against head ${head.slice(0, 8)}${dirty ? " plus uncommitted changes" : ""}.`,
		`${selected.length} cases (${count("route")} route, ${count("click")} click, ${count("toast")} notification; ${names} distinct click and notification names), ${differences.length} differ, ${unexplained.length} unexplained, ${failures.length} failed; ${args.workers} workers, ${minutes} min.`,
		verdict,
		"Diffs: base is `expected` / `pixels-base`, head is `actual` / `pixels-head`. Full report: `html/index.html`.",
		"",
		...(failures.length
			? [
					"## Failed (never allowed)",
					"",
					"| Case | Why |",
					"| --- | --- |",
					...failures.map(f => `| ${f.id} | ${f.why.replaceAll("|", "\\|")} |`),
					"",
				]
			: []),
		...(differences.length
			? [
					"## Differences",
					"",
					"| Case | Differs in | Allowed because | Images |",
					"| --- | --- | --- | --- |",
					...unexplained.map(row),
					...differences.filter(explained).map(row),
					"",
				]
			: ["No differences.", ""]),
		...(unused.length
			? [
					"Allowlist entries that matched no difference:",
					...unused.map(e => `- ${e.case} (${e.kind})`),
					"",
				]
			: []),
	]
	writeFileSync(join(OUT, "report.md"), lines.join("\n"))
	console.log(`\n${lines.slice(2, 5).join("\n")}\nReport: ${join(OUT, "report.md")}`)
	for (const f of failures) console.log(`  failed: ${f.id}: ${f.why}`)
	for (const d of unexplained) console.log(`  differs: ${d.id} (${d.kinds.join(" + ")})`)
	return failures.length ? 2 : unexplained.length ? 1 : 0
}

function isKind(label: string): label is Kind {
	return (KINDS as readonly string[]).includes(label)
}

type Entry = { case: string; kind: Kind; reason: string }

/**
 * The allowlist: a JSON array of `{ "case": "<case id>", "kind": "ARIA" | "pixels", "reason":
 * "..." }`, where `*` in a case id matches any run of characters. An entry excuses only that
 * kind of difference in the cases it matches, and never a failed case.
 */
function readAllowlist(path?: string): Entry[] {
	if (!path) return []
	const entries = JSON.parse(readFileSync(path, "utf8")) as unknown
	if (!Array.isArray(entries)) fail("The allowlist must be a JSON array of entries.")
	for (const e of entries as Partial<Entry>[])
		if (
			typeof e?.case !== "string" ||
			!isKind(e.kind ?? "") ||
			typeof e.reason !== "string" ||
			!e.reason.trim()
		)
			fail(
				`Allowlist entry ${JSON.stringify(e)} needs a "case", a "kind" of ARIA or pixels, and a "reason".`,
			)
	return entries as Entry[]
}

function matches(entry: Entry, id: string, kind: Kind) {
	const glob = entry.case
		.split("*")
		.map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
		.join(".*")
	return entry.kind === kind && new RegExp(`^${glob}$`).test(id)
}

function allowed(id: string, kind: Kind) {
	return allow.find(entry => matches(entry, id, kind))?.reason
}

function firstLine(text: string) {
	return stripVTControlCharacters(text).trim().split("\n")[0]?.slice(0, 200) ?? ""
}
