// The version people see is counted from git at build time (app/sw.js/release.ts). Each test builds
// a small repository and clones it as shallowly as Vercel does.
import { afterAll, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { releaseName } from "../../app/sw.js/release"

const made: string[] = []
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

function folder() {
	const dir = mkdtempSync(join(tmpdir(), "finpoint-release-"))
	made.push(dir)
	return dir
}

function git(cwd: string, date: string, ...args: string[]) {
	const config = ["user.name=t", "user.email=t@example.com", "commit.gpgsign=false"]
	execFileSync("git", [...config.flatMap(c => ["-c", c]), ...args], {
		cwd,
		stdio: "pipe",
		env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
	})
}

/** A repository whose `main` gained one commit at each of `dates`. */
function repository(dates: string[]) {
	const dir = folder()
	git(dir, "", "init", "-q", "-b", "main")
	for (const date of dates) git(dir, date, "commit", "-q", "--allow-empty", "-m", "change")
	return dir
}

function vercelClone(source: string) {
	const dir = folder()
	git(dir, "", "clone", "-q", "--depth=10", `file://${source}`, ".")
	return dir
}

const production = { VERCEL_ENV: "production" }
const at = (count: number) =>
	Array.from({ length: count }, (_, i) => `2026-12-22T${String(i + 1).padStart(2, "0")}:00:00Z`)

test("release: counts the changes that landed that day in Singapore, not UTC", () => {
	const dir = repository(["2026-12-21T15:59:00Z", "2026-12-21T16:01:00Z", "2026-12-22T15:59:00Z"])
	expect(releaseName(dir, production)).toBe("221226.2")
	expect(releaseName(dir, { VERCEL_ENV: "preview" })).toBe("221226.2-preview")
	expect(releaseName(dir, {})).toBe("dev")
})

test("release: a merged pull request counts once, however many commits it holds", () => {
	const dir = repository(["2026-12-21T01:00:00Z"])
	const [a, b, merged] = at(3)
	git(dir, "", "switch", "-q", "-c", "feature")
	git(dir, a, "commit", "-q", "--allow-empty", "-m", "one")
	git(dir, b, "commit", "-q", "--allow-empty", "-m", "two")
	git(dir, "", "switch", "-q", "main")
	git(dir, merged, "merge", "-q", "--no-ff", "-m", "merge", "feature")
	expect(releaseName(dir, production)).toBe("221226.1")
})

test("release: a tenth and later change is counted past Vercel's ten-commit clone", () => {
	const source = repository(["2026-12-21T01:00:00Z", ...at(12)])
	expect(releaseName(vercelClone(source), production, `file://${source}`)).toBe("221226.12")
})

test("release: shows the date alone when the rest of the day cannot be fetched", () => {
	const source = repository(at(12))
	const missing = `file://${join(source, "missing")}`
	expect(releaseName(vercelClone(source), production, missing)).toBe("221226")
})

test("release: has no name outside a git checkout", () => {
	expect(releaseName(folder(), production)).toBeNull()
})
