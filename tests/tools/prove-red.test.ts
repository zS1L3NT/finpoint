// Self-tests of scripts/prove-red.ts. The end-to-end cases build a tiny git repository with two
// passing bun tests, break its source with a patch, and run the real script on it; only a patch
// that makes every selected test fail on an assertion may count as PROVEN RED. The spoofs come
// from the T13 review: each one was certified by the first, count-based version.
// Set PROVE_RED_SCRIPT to run the end-to-end cases against another version of the script.
import { afterAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { changesInstall, judge, parsePlaywright, type Run } from "../../scripts/prove-red"

const ROOT = join(import.meta.dir, "../..")
const SCRIPT = process.env.PROVE_RED_SCRIPT ?? join(ROOT, "scripts/prove-red.ts")
const made: string[] = []
const leftovers: number[] = []
afterAll(() => {
	// A process prove-red failed to stop must not outlive the self-tests.
	for (const pid of leftovers.filter(alive)) process.kill(pid, "SIGKILL")
	for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const SOURCE = `export const value = (): number => 1
export const settle = async () => value()
`
function git(cwd: string, ...args: string[]) {
	const run = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
	if (run.exitCode) throw new Error(`git ${args.join(" ")}: ${run.stderr}`)
	return run.stdout.toString()
}

const TESTS = `import { expect, test } from "bun:test"
import { settle, value } from "../../src/value"
test("value: is one", () => { expect(value()).toBe(1) })
test("value: is positive", () => { expect(value()).toBeGreaterThan(0) })
test("value: settles to one", async () => { expect(await settle()).toBe(1) }, 300)
`

/**
 * A fixture repository holding `tests` and any `files` that replace its defaults, and the patch
 * that turns `target` into `broken`.
 */
function fixture(
	broken: string,
	tests: string,
	files: Record<string, string> = {},
	target = "src/value.ts",
) {
	const work = mkdtempSync(join(tmpdir(), "prove-red-self-"))
	made.push(work)
	const dir = join(work, "repo")
	for (const [path, text] of Object.entries({
		"package.json": '{ "name": "fixture", "private": true }\n',
		".gitignore": "node_modules\n",
		"scripts/prove-red.ts": readFileSync(SCRIPT, "utf8"),
		"src/value.ts": SOURCE,
		"tests/logic/value.test.ts": tests,
		...files,
	})) {
		mkdirSync(dirname(join(dir, path)), { recursive: true })
		writeFileSync(join(dir, path), text)
	}
	git(dir, "init", "-q")
	git(dir, "add", ".")
	// A throwaway fixture commit; CI runners have no signing key.
	git(
		dir,
		"-c",
		"commit.gpgsign=false",
		"-c",
		"user.name=fixture",
		"-c",
		"user.email=fixture@example.invalid",
		"commit",
		"-qm",
		"fixture",
	)
	writeFileSync(join(dir, target), broken)
	writeFileSync(join(work, "break.diff"), git(dir, "diff"))
	git(dir, "checkout", "--", target)
	const command = [
		"bun",
		"scripts/prove-red.ts",
		"--patch",
		join(work, "break.diff"),
		"--",
		"tests/logic/value.test.ts",
	]
	return { work, dir, command }
}

/** Proves `selector` red with the patch that turns src/value.ts into `broken`. */
function prove(broken: string, ...selector: string[]) {
	return proveTests(TESTS, broken, ...selector)
}
function proveTests(tests: string, broken: string, ...selector: string[]) {
	const { dir, command } = fixture(broken, tests)
	const run = Bun.spawnSync([...command, ...selector], {
		cwd: dir,
		stdout: "pipe",
		stderr: "pipe",
	})
	return { code: run.exitCode, output: `${run.stdout}\n${run.stderr}` }
}
const alive = (pid: number) => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

describe("end to end", () => {
	test("prove-red: assertion failures in every selected test are proven red", () => {
		const result = prove(SOURCE.replace("=> 1", "=> -1"))
		expect(result.output).toContain("PROVEN RED: 3 of 3")
		expect(result.code).toBe(0)
	}, 60_000)
	test("prove-red: an import error that stops the tests from running proves nothing", () => {
		const result = prove(`throw new Error("broken import")\n${SOURCE}`)
		expect(result.output).toContain("NOT PROVEN")
		expect(result.output).toMatch(/did not run|unhandled error/)
		expect(result.code).toBe(1)
	}, 60_000)
	test("prove-red: tests that crash instead of failing an assertion prove nothing", () => {
		const result = prove(SOURCE.replace("=> 1", '=> { throw new Error("boom") }'))
		expect(result.output).toContain("not on an expect(...) assertion")
		expect(result.code).toBe(1)
	}, 60_000)
	test("prove-red: a test that times out proves nothing", () => {
		const result = prove(
			SOURCE.replace("async () => value()", "() => new Promise<number>(() => {})"),
			"-t",
			"settles",
		)
		expect(result.output).toContain("timedOut")
		expect(result.code).toBe(1)
	}, 60_000)
	test("prove-red: a selected test that still passes proves nothing", () => {
		const result = prove(SOURCE.replace("=> 1", "=> 2"))
		expect(result.output).toContain("value: is positive passed")
		expect(result.code).toBe(1)
	}, 60_000)
	test("prove-red: two tests sharing one identity cannot hide a test that still passes", () => {
		// The T13 round-2 fixture: after the patch one of them passes and one fails.
		const result = proveTests(
			`import { expect, test } from "bun:test"
import { value } from "../../src/value"
test("value: is one", () => { expect(Math.abs(value())).toBe(1) })
test("value: is one", () => { expect(value()).toBe(1) })
`,
			SOURCE.replace("=> 1", "=> -1"),
		)
		expect(result.output).toContain("2 tests share the identity")
		expect(result.output).not.toContain("PROVEN RED")
		expect(result.code).toBe(1)
	}, 60_000)
	// POSIX only: on Windows, process.kill(pid, "SIGINT") terminates the process outright (exit 1),
	// so no handler runs and there is no signal to test.
	test.skipIf(process.platform === "win32")(
		"prove-red: SIGINT to prove-red alone stops the test runner before the worktree goes",
		async () => {
			const { work, dir, command } = fixture(
				SOURCE.replace("=> 1", "=> -1"),
				`import { expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { value } from "../../src/value"
test("value: is one", async () => {
	writeFileSync(process.env.PROVE_RED_MARKER as string, String(process.pid))
	await new Promise(resolve => setTimeout(resolve, 120_000))
	expect(value()).toBe(1)
}, 180_000)
`,
			)
			const marker = join(work, "runner.pid")
			const proof = Bun.spawn(command, {
				cwd: dir,
				stdout: "pipe",
				stderr: "pipe",
				env: { ...process.env, PROVE_RED_MARKER: marker },
			})
			leftovers.push(proof.pid)
			const deadline = Date.now() + 60_000
			while (!existsSync(marker) || !readFileSync(marker, "utf8")) {
				if (Date.now() > deadline) throw new Error("the green run never started")
				await Bun.sleep(100)
			}
			const runner = Number(readFileSync(marker, "utf8"))
			leftovers.push(runner)
			expect(alive(runner)).toBe(true)
			// Only the parent: a terminal's process-group signal would kill the runner by itself.
			process.kill(proof.pid, "SIGINT")
			expect(await proof.exited).toBe(130)
			const output = await new Response(proof.stdout).text()
			const tree = output.match(/Copying this checkout into (\S+)/)?.[1] as string
			expect(tree).toBeTruthy()
			expect(alive(runner)).toBe(false)
			expect(existsSync(tree)).toBe(false)
			expect(git(dir, "worktree", "list", "--porcelain")).not.toContain(tree)
		},
		120_000,
	)
	test("prove-red: a selector that matches no test proves nothing", () => {
		const result = prove(SOURCE.replace("=> 1", "=> -1"), "-t", "no such test")
		expect(result.output).toMatch(/no tests were selected|exited/)
		expect(result.code).toBe(1)
	}, 60_000)
})

// Playwright's JSON report, reduced to what the reader uses.
const report = (status: string, message?: string, extra: Record<string, unknown> = {}) => ({
	suites: [
		{
			title: "features/lists.e2e.ts",
			file: "features/lists.e2e.ts",
			specs: [],
			suites: [
				{
					title: "lists",
					file: "features/lists.e2e.ts",
					specs: [
						{
							title: "list rows: open (D-001)",
							file: "features/lists.e2e.ts",
							tests: [
								{
									projectName: "desktop",
									expectedStatus: "passed",
									results: [{ status, errors: message ? [{ message }] : [] }],
									...extra,
								},
							],
						},
					],
				},
			],
		},
	],
	errors: [],
})
const green = parsePlaywright(report("passed") as never, "", 0)
const red = (
	status: string,
	message?: string,
	extra?: Record<string, unknown>,
	exitCode = 1,
): Run => parsePlaywright(report(status, message, extra) as never, "", exitCode)

describe("Playwright reports", () => {
	test("prove-red Playwright: a test id carries its file, describe path and project", () => {
		expect(green.tests.map(t => t.id)).toEqual([
			"features/lists.e2e.ts › lists › list rows: open (D-001) [desktop]",
		])
	})
	test("prove-red Playwright: an expect failure is proven red", () => {
		expect(
			judge(green, red("failed", "Error: expect(locator).toContainText(expected) failed")),
		).toEqual([])
	})
	test("prove-red Playwright: an expect failure in a coloured report message is proven red", () => {
		const message =
			"Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoContainText\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m failed"
		expect(judge(green, red("failed", message))).toEqual([])
	})
	test("prove-red Playwright: a navigation error is not an assertion", () => {
		expect(
			judge(green, red("failed", "Error: page.goto: net::ERR_CONNECTION_REFUSED")).join(),
		).toContain("not on an expect")
	})
	test("prove-red Playwright: timeouts, skips, interruptions and expected failures prove nothing", () => {
		expect(judge(green, red("timedOut", "Test timeout of 45000ms exceeded.")).join()).toContain(
			"timedOut",
		)
		expect(judge(green, red("skipped")).join()).toContain("skipped")
		expect(judge(green, red("interrupted")).join()).toContain("interrupted")
		expect(
			judge(
				green,
				red("failed", "Error: expect(x).toBe(y)", { expectedStatus: "failed" }),
			).join(),
		).toContain("skipped")
	})
	test("prove-red Playwright: an error outside the tests or a missing test proves nothing", () => {
		const collection = parsePlaywright(
			{ suites: [], errors: [{ message: "SyntaxError: Unexpected token" }] },
			"",
			1,
		)
		const problems = judge(green, collection).join("\n")
		expect(problems).toContain("SyntaxError")
		expect(problems).toContain("did not run")
	})
	test("prove-red Playwright: a green run with failures or no tests is refused", () => {
		expect(
			judge(
				red("failed", "Error: expect(x).toBe(y)"),
				red("failed", "Error: expect(x).toBe(y)"),
			).join(),
		).toContain("green run")
		expect(judge(parsePlaywright({ suites: [], errors: [] }, "", 0), green).join()).toContain(
			"no tests were selected",
		)
	})
})

describe("installs", () => {
	test("prove-red: a patch to package.json, bun.lock or patches/ reinstalls dependencies, and no other patch does", () => {
		expect(changesInstall(["package.json"])).toBe(true)
		expect(changesInstall(["src/a.ts", "bun.lock"])).toBe(true)
		expect(changesInstall(["patches/framer-motion@12.38.0.patch"])).toBe(true)
		expect(changesInstall(["src/package.json", "app/patches/x.ts"])).toBe(false)
	})
	test("prove-red: the red run sees what a reinstall after a package.json patch produces", () => {
		// Bun patches only registry packages, so install output here comes from the root postinstall:
		// the value reaches the tests only once the patched package.json is installed again.
		const manifest = (n: number) =>
			`{ "name": "fixture", "private": true, "scripts": { "postinstall": "echo 'export const value = (): number => ${n}' > src/generated.ts" } }\n`
		const { dir, command } = fixture(
			manifest(-1),
			TESTS,
			{
				"package.json": manifest(1),
				".gitignore": "node_modules\nsrc/generated.ts\n",
				"src/value.ts":
					'import { value } from "./generated"\nexport { value }\nexport const settle = async () => value()\n',
			},
			"package.json",
		)
		const run = Bun.spawnSync(command, { cwd: dir, stdout: "pipe", stderr: "pipe" })
		expect(`${run.stdout}\n${run.stderr}`).toContain("PROVEN RED: 3 of 3")
		expect(run.exitCode).toBe(0)
	}, 60_000)
})
