// Proves that tests can fail: runs them green, breaks the app, and passes only when every one
// of them turns red on an assertion.
//
//   bun run prove-red -- --patch <file.diff | commit> [--expect <text>] -- <test selector>
//
// --patch file.diff   applies the diff (a sabotage patch, or `git diff HEAD <old> -- <file>`
//                     to bring back the code from a commit where the behaviour was broken)
// --patch <commit>    reverts that commit's app changes (a fix commit; its test changes stay)
// --expect <text>     the red run's output must also contain this text
// <test selector>     what follows the second `--`: Playwright arguments for .e2e.ts files
//                     (`tests/features/lists.e2e.ts --grep "(D-001)" --project=desktop`), or
//                     `bun test` arguments for .test.ts files (`tests/logic/statements.test.ts
//                     -t "(D-064)"`)
//
// It reads per-test results (Bun's JUnit report, Playwright's JSON report), not counts:
//   - each run must report every test under its own identity: two tests with the same file,
//     describe path and title (and project) are rejected, so no result can hide another;
//   - the green run must pass a non-empty set of tests with no errors outside them;
//   - the red run must report exactly the same tests, and every one must fail on an
//     `expect(...)` assertion: a crash, an import or collection error, a timeout, a skip, an
//     interruption or a missing test proves nothing.
//
// Everything happens in a throwaway git worktree holding this checkout's current files,
// uncommitted ones included. Browser runs use that worktree's own servers on its own derived
// ports: with PLAYWRIGHT_SERVER=production (the default for writers) it builds the bundles
// before each run and Playwright serves them; otherwise it starts dev servers once and stops
// them at the end. The worktree is removed afterwards, whatever happens: on SIGINT or SIGTERM
// it first stops every process it started, with all their descendants, and waits for them to
// exit. This checkout is never touched. The patch may not touch tests/: a proof breaks the app, never the test.
// A patch to package.json, bun.lock or patches/ reinstalls dependencies before the red run.
// Self-tests: tests/tools/prove-red.test.ts.
import { type Subprocess, spawn, spawnSync } from "bun"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export type Status = "passed" | "failed" | "timedOut" | "skipped" | "interrupted"
export type Outcome = { id: string; status: Status; assertion: boolean; reason: string }
export type Run = { exitCode: number; tests: Outcome[]; errors: string[]; output: string }

const decode = (text: string) =>
	text
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&quot;", '"')
		.replaceAll("&apos;", "'")
		.replaceAll("&amp;", "&")
const attribute = (tag: string, name: string) => {
	const value = tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
	return value === undefined ? undefined : decode(value)
}

/** Bun's JUnit report gives each test's suite path and status; its console output gives the reason. */
export function parseBun(xml: string, output: string, exitCode: number): Run {
	const tests: Outcome[] = []
	const errors: string[] = []
	const suites: string[] = []
	let depth = 0
	let current: Outcome | undefined
	// Console blocks: everything printed before a test's "(fail) name" line belongs to it.
	const blocks = new Map<string, string[]>()
	let block: string[] = []
	for (const line of output.split("\n")) {
		const marker = line.match(/^\((pass|fail|skip|todo)\) (.*?)(?: \[[\d.]+m?s\])?$/)
		if (!marker) {
			block.push(line)
			continue
		}
		const name = marker[2] as string
		blocks.set(name, [...(blocks.get(name) ?? []), block.join("\n")])
		block = []
	}
	for (const tag of xml.match(/<\/?testsuite\b[^>]*>|<\/?testcase\b[^>]*>|<failure\b[^>]*>|<skipped\b[^>]*>/g) ?? []) {
		if (tag.startsWith("<testsuite")) {
			// The outermost suite of each file is the file itself.
			if (depth > 0) suites.push(attribute(tag, "name") ?? "")
			depth += tag.endsWith("/>") ? 0 : 1
		} else if (tag.startsWith("</testsuite")) {
			depth -= 1
			if (depth > 0) suites.pop()
		} else if (tag.startsWith("<testcase")) {
			const name = [...suites, attribute(tag, "name") ?? ""].join(" > ")
			current = { id: `${attribute(tag, "file")} › ${name}`, status: "passed", assertion: false, reason: "" }
			tests.push(current)
			const blockList = blocks.get(name) ?? []
			current.reason = blockList.shift() ?? ""
			blocks.set(name, blockList)
			if (tag.endsWith("/>")) current = undefined
		} else if (tag.startsWith("</testcase")) {
			current = undefined
		} else if (current && tag.startsWith("<failure")) {
			current.status = attribute(tag, "type") === "TimeoutError" ? "timedOut" : "failed"
			// The last error printed for the test decides: an expect(...) matcher, or something else.
			const last = [...current.reason.matchAll(/^error: (.*)$/gm)].at(-1)?.[1] ?? ""
			current.assertion = current.status === "failed" && last.startsWith("expect(")
		} else if (current && tag.startsWith("<skipped")) {
			current.status = "skipped"
		}
	}
	if (/^# Unhandled error/m.test(output)) errors.push("an unhandled error outside any test (an import or collection error)")
	const errorCount = Number(output.match(/^\s*(\d+) errors?$/m)?.[1] ?? 0)
	if (errorCount) errors.push(`bun reported ${errorCount} error(s) outside the tests`)
	if (!xml) errors.push("bun wrote no JUnit report")
	return { exitCode, tests, errors, output }
}

type PlaywrightSuite = {
	title: string
	file?: string
	suites?: PlaywrightSuite[]
	specs?: {
		title: string
		file: string
		tests: {
			projectName: string
			expectedStatus: string
			results: { status: Status; errors?: { message?: string }[]; error?: { message?: string } }[]
		}[]
	}[]
}
/** Playwright's JSON report: every test per project, with its result and errors. */
export function parsePlaywright(
	report: { suites?: PlaywrightSuite[]; errors?: { message?: string }[] } | undefined,
	output: string,
	exitCode: number,
): Run {
	const tests: Outcome[] = []
	const errors = (report?.errors ?? []).map(e => (e.message ?? "an error outside the tests").split("\n")[0] as string)
	if (!report) errors.push("Playwright wrote no JSON report")
	// The outermost suites are files; the ones inside them are describes.
	const visit = (suite: PlaywrightSuite, path: string[] | undefined) => {
		const here = path === undefined ? [] : [...path, suite.title]
		for (const spec of suite.specs ?? [])
			for (const test of spec.tests) {
				const result = test.results.at(-1)
				// Playwright keeps terminal colours in report messages; drop them before reading.
				const messages = [...(result?.errors ?? []), ...(result?.error ? [result.error] : [])].map(e =>
					(e.message ?? "").replace(/\x1b\[[0-9;]*m/g, ""),
				)
				const status: Status =
					test.expectedStatus !== "passed" ? "skipped" : (result?.status ?? "skipped")
				tests.push({
					id: `${spec.file} › ${[...here, spec.title].join(" › ")} [${test.projectName}]`,
					status,
					assertion: status === "failed" && messages.length > 0 && messages.every(m => /\bexpect\(/.test(m)),
					reason: messages.join("\n"),
				})
			}
		for (const child of suite.suites ?? []) visit(child, here)
	}
	for (const suite of report?.suites ?? []) visit(suite, undefined)
	return { exitCode, tests, errors, output }
}

/** Whether a patch changes what `bun install` puts in node_modules. */
export const changesInstall = (paths: string[]) =>
	paths.some(path => path === "package.json" || path === "bun.lock" || path.startsWith("patches/"))

/** The tests a run actually ran; a test filtered out or skipped is not selected. */
const ran = (run: Run) => run.tests.filter(t => t.status !== "skipped")

/** Identities reported more than once; a duplicate would let one result stand in for another. */
function duplicates(run: Run, name: string): string[] {
	const counts = new Map<string, number>()
	for (const t of run.tests) counts.set(t.id, (counts.get(t.id) ?? 0) + 1)
	return [...counts]
		.filter(([, count]) => count > 1)
		.map(([id, count]) => `${name}: ${count} tests share the identity ${id}; give each test a unique title`)
}

/** Why the green run is not a clean pass of a non-empty set of tests; empty when it is. */
export function judgeGreen(green: Run): string[] {
	const problems = [...duplicates(green, "green run"), ...green.errors.map(error => `green run: ${error}`)]
	if (ran(green).length === 0) problems.push("green run: no tests were selected (or every selected test is skipped)")
	for (const t of ran(green))
		if (t.status !== "passed") problems.push(`green run: ${t.id} ${t.status}; it must pass before the patch`)
	if (green.exitCode !== 0) problems.push(`green run: the runner exited ${green.exitCode}`)
	return problems
}

/** Why the two runs do not prove the tests red; empty when they do. */
export function judge(green: Run, red: Run, expectText?: string): string[] {
	const problems = judgeGreen(green)
	if (problems.length) return problems
	problems.push(...duplicates(red, "red run"))
	for (const error of red.errors) problems.push(`red run: ${error}`)
	const selected = new Set(ran(green).map(t => t.id))
	// Every red result is judged; with duplicates rejected above, none can be dropped.
	const redById = new Map<string, Outcome[]>()
	for (const t of red.tests) redById.set(t.id, [...(redById.get(t.id) ?? []), t])
	for (const id of selected) {
		const results = redById.get(id) ?? []
		if (results.length === 0) problems.push(`red run: ${id} did not run`)
		for (const t of results)
			if (t.status !== "failed") problems.push(`red run: ${id} ${t.status}; it must fail on an assertion`)
			else if (!t.assertion)
			problems.push(
				`red run: ${id} failed, but not on an expect(...) assertion: ${t.reason.trim().split("\n").filter(l => /error/i.test(l)).at(-1) ?? "no assertion error"}`,
			)
	}
	for (const t of ran(red))
		if (!selected.has(t.id)) problems.push(`red run: ${t.id} ran but was not in the green run`)
	if (red.exitCode === 0) problems.push("red run: the runner exited 0")
	if (expectText && !red.output.includes(expectText)) problems.push(`red run: "${expectText}" is not in the output`)
	return problems
}

/** Every descendant of `pid`, deepest first, read while the tree is still intact. */
function descendants(pid: number): number[] {
	const children = spawnSync(["pgrep", "-P", String(pid)], { stdout: "pipe", stderr: "ignore" })
		.stdout.toString()
		.split("\n")
		.filter(Boolean)
		.map(Number)
	return children.flatMap(child => [...descendants(child), child])
}
const alive = (pid: number) => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

/** Stops `child` and every process under it, and waits until all of them have exited. */
export async function killTree(child: Subprocess) {
	if (process.platform === "win32") {
		spawnSync(["taskkill", "/T", "/F", "/PID", String(child.pid)], { stdout: "ignore", stderr: "ignore" })
		await child.exited
		return
	}
	// Collect the tree first: once a parent dies, its children move to init and cannot be found.
	const tree = [...descendants(child.pid), child.pid]
	const signal = (name: NodeJS.Signals) => {
		for (const pid of tree)
			try {
				process.kill(pid, name)
			} catch {}
	}
	signal("SIGTERM")
	const deadline = Date.now() + 5000
	while (tree.some(alive) && Date.now() < deadline) await Bun.sleep(50)
	signal("SIGKILL")
	while (tree.some(alive)) await Bun.sleep(50)
	await child.exited
}

if (import.meta.main) await main()

async function main() {
	const ROOT = join(import.meta.dir, "..")
	const argv = process.argv.slice(2)
	const split = argv.indexOf("--", argv[0] === "--" ? 1 : 0)
	const own = (argv[0] === "--" ? argv.slice(1, split) : argv.slice(0, split)) as string[]
	const selector = split === -1 ? [] : argv.slice(split + 1)
	const option = (name: string) => {
		const i = own.indexOf(name)
		return i === -1 ? undefined : own[i + 1]
	}
	const patch = option("--patch")
	const expectText = option("--expect")
	if (!patch || selector.length === 0) {
		console.error("Usage: bun run prove-red -- --patch <file.diff | commit> [--expect <text>] -- <test selector>")
		process.exit(2)
	}
	const runner: "playwright" | "bun" = selector.some(arg => arg.endsWith(".test.ts")) ? "bun" : "playwright"

	const git = (cwd: string, ...args: string[]) => {
		const result = spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
		if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`)
		return result.stdout.toString()
	}
	const step = (message: string) => console.log(`\n▶ ${message}`)

	const work = mkdtempSync(join(tmpdir(), "finpoint-prove-red-"))
	const tree = join(work, "checkout")
	let status = 1
	// Every process this run starts stays here until it exits, so cleanup can stop it.
	const active = new Set<Subprocess>()
	let cancelled = false
	const start = (command: string[], options: Parameters<typeof spawn>[1]) => {
		if (cancelled) throw new Error("cancelled")
		const child = spawn(command, options)
		active.add(child)
		child.exited.then(() => active.delete(child))
		return child
	}
	/** Runs a command to the end, failing with its error output when it exits non-zero. */
	const runStep = async (command: string[], failure: string) => {
		const child = start(command, { cwd: tree, stdout: "ignore", stderr: "pipe" })
		const err = await new Response(child.stderr as ReadableStream).text()
		if (await child.exited) throw new Error(`${failure}\n${err.slice(-2000)}`)
	}
	let cleaning: Promise<void> | undefined
	const cleanUp = () =>
		(cleaning ??= (async () => {
			// The runner and servers die with their whole trees before their worktree goes away.
			await Promise.all([...active].map(killTree))
			try {
				git(ROOT, "worktree", "remove", "--force", tree)
			} catch {}
			rmSync(work, { recursive: true, force: true })
		})())
	for (const signal of ["SIGINT", "SIGTERM"] as const)
		process.on(signal, async () => {
			cancelled = true
			await cleanUp()
			process.exit(130)
		})

	const runTests = async (): Promise<Run> => {
		const report = join(work, runner === "bun" ? "report.xml" : "report.json")
		rmSync(report, { force: true })
		const command =
			runner === "bun"
				? ["bun", "test", ...selector, "--reporter=junit", `--reporter-outfile=${report}`]
				: // A generous timeout absorbs a cold dev compile; assertions keep their own limit.
					["bunx", "playwright", "test", ...selector, "--reporter=list,json", "--retries=0", "--timeout=180000"]
		const child = start(command, {
			cwd: tree,
			stdout: "pipe",
			stderr: "pipe",
			env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: report, FORCE_COLOR: "0", NO_COLOR: "1" },
		})
		const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
		const exitCode = await child.exited
		const output = `${out}\n${err}`
		process.stdout.write(output.split("\n").slice(-40).join("\n"))
		if (runner === "bun") return parseBun(existsSync(report) ? await Bun.file(report).text() : "", output, exitCode)
		return parsePlaywright(existsSync(report) ? await Bun.file(report).json() : undefined, output, exitCode)
	}

	try {
		// The diff to apply, checked before anything is built.
		const diffFile = join(work, "break.diff")
		if (existsSync(resolve(patch))) {
			writeFileSync(diffFile, await Bun.file(resolve(patch)).text())
		} else {
			const sha = git(ROOT, "rev-parse", "--verify", `${patch}^{commit}`).trim()
			// The reverse of the fix, minus its tests: the app as it was before the fix.
			const unfix = git(ROOT, "diff", "--binary", sha, `${sha}^`, "--", ".", ":(exclude)tests")
			if (!unfix.trim()) throw new Error(`${patch} changes nothing outside tests/.`)
			writeFileSync(diffFile, unfix)
		}
		const touched = (await Bun.file(diffFile).text())
			.split("\n")
			.filter(line => line.startsWith("+++ b/") || line.startsWith("--- a/"))
			.map(line => line.slice(6))
		if (touched.some(path => path.startsWith("tests/")))
			throw new Error("The patch touches tests/. A proof breaks the app, never the test.")

		step(`Copying this checkout into ${tree}`)
		git(ROOT, "worktree", "add", "--detach", tree, "HEAD")
		const changes = git(ROOT, "diff", "--binary", "HEAD")
		if (changes.trim()) {
			writeFileSync(join(work, "changes.diff"), changes)
			git(tree, "apply", "--binary", join(work, "changes.diff"))
		}
		for (const file of git(ROOT, "ls-files", "--others", "--exclude-standard", "-z").split("\0")) {
			if (file) await Bun.write(join(tree, file), Bun.file(join(ROOT, file)))
		}
		await runStep(["bun", "install", "--frozen-lockfile"], "bun install failed in the throwaway worktree.")

		const production = process.env.PLAYWRIGHT_SERVER === "production"
		// Production runs start their own servers on the built bundles, so each run needs a build
		// of the code it tests: one before the green run, one after the patch.
		const build = async () => {
			for (const command of [
				["bun", "run", "build"],
				["bunx", "vite", "build", "--config", "tests/harness/vite.config.ts"],
			])
				await runStep(command, `${command.join(" ")} failed in the throwaway worktree:`)
		}
		if (runner === "playwright" && production) {
			step("Building production bundles")
			await build()
		} else if (runner === "playwright") {
			// Warm dev servers for both runs, so a cold compile cannot fail the green run or fake a red one.
			const url = spawnSync(["bun", "-e", 'console.log((await import("./tests/support/servers.ts")).APP_URL)'], {
				cwd: tree,
			})
				.stdout.toString()
				.trim()
			step(`Starting the throwaway worktree's servers (${url})`)
			start(["bun", "scripts/test-servers.ts"], { cwd: tree, stdout: "ignore", stderr: "ignore" })
			const deadline = Date.now() + 600_000
			while (!(await fetch(url).then(r => r.ok, () => false))) {
				if (Date.now() > deadline) throw new Error(`The server at ${url} never answered.`)
				await Bun.sleep(1000)
			}
		}

		step("Green run: the tests must pass before the patch")
		const green = await runTests()
		const greenProblems = judgeGreen(green)
		if (greenProblems.length) throw new Error(greenProblems.join("\n"))

		step(`Applying ${patch}`)
		git(tree, "apply", "--binary", diffFile)
		// Bun keeps an installed package when only its patch goes, so reinstall from scratch.
		if (changesInstall(touched))
			await runStep(
				["bun", "install", "--frozen-lockfile", "--force"],
				"bun install failed in the throwaway worktree after the patch.",
			)
		if (runner === "playwright" && production) {
			step("Rebuilding production bundles with the patch")
			await build()
		}

		step("Red run: every selected test must now fail on an assertion")
		const red = await runTests()
		const problems = judge(green, red, expectText)
		const selected = ran(green)
		console.log(`\nGreen: ${selected.length} passed. Red: ${red.tests.filter(t => t.assertion).length} failed on an assertion.`)
		if (problems.length) {
			for (const problem of problems) console.log(`  ${problem}`)
			console.log("NOT PROVEN: the patch did not turn every selected test red on an assertion.")
		} else {
			for (const t of selected) console.log(`  red: ${t.id}`)
			console.log(`PROVEN RED: ${selected.length} of ${selected.length} selected tests fail on an assertion with ${patch}.`)
			status = 0
		}
	} catch (error) {
		if (!cancelled) console.error(`\nprove-red: ${(error as Error).message}`)
	} finally {
		if (!cancelled) step("Removing the throwaway worktree")
		await cleanUp()
	}
	process.exit(cancelled ? 130 : status)
}
