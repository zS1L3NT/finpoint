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

function vercelClone(source: string, branch?: string) {
	const dir = folder()
	git(
		dir,
		"",
		"clone",
		"-q",
		"--depth=10",
		...(branch ? ["--single-branch", "--branch", branch] : []),
		`file://${source}`,
		".",
	)
	return dir
}

const production = { VERCEL_ENV: "production" }
const preview = { VERCEL_ENV: "preview" }
const at = (count: number, day = "2026-12-22") =>
	Array.from({ length: count }, (_, i) => `${day}T${String(i + 1).padStart(2, "0")}:00:00Z`)

test("release: counts the changes that landed that day in Singapore, not UTC", () => {
	const dir = repository(["2026-12-21T15:59:00Z", "2026-12-21T16:01:00Z", "2026-12-22T15:59:00Z"])
	expect(releaseName(dir, production)).toBe("221226.2")
	expect(releaseName(dir, preview)).toBe("221226.2.0")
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

test("release: a preview counts commits on the branch past its base on main", () => {
	const dir = repository(["2026-12-21T01:00:00Z", "2026-12-22T01:00:00Z", "2026-12-22T02:00:00Z"])
	git(dir, "", "switch", "-q", "-c", "feature")
	for (const date of ["2026-12-22T03:00:00Z", "2026-12-22T04:00:00Z", "2026-12-22T05:00:00Z"])
		git(dir, date, "commit", "-q", "--allow-empty", "-m", "work")
	expect(releaseName(dir, preview)).toBe("221226.2.3")

	// A later change on main does not shift an un-rebased preview's base version.
	git(dir, "", "switch", "-q", "main")
	git(dir, "2026-12-22T06:00:00Z", "commit", "-q", "--allow-empty", "-m", "later")
	git(dir, "", "switch", "-q", "feature")
	expect(releaseName(dir, preview)).toBe("221226.2.3")

	// Merging main advances the base version and counts the merge as one branch commit.
	git(dir, "2026-12-22T07:00:00Z", "merge", "-q", "--no-ff", "-m", "sync", "main")
	expect(releaseName(dir, preview)).toBe("221226.3.4")
})

test("release: a preview branched from an earlier day keeps that day's version on main", () => {
	const dir = repository(["2026-12-20T01:00:00Z", "2026-12-21T01:00:00Z"])
	git(dir, "", "switch", "-q", "-c", "feature")
	git(dir, "2026-12-22T01:00:00Z", "commit", "-q", "--allow-empty", "-m", "one")
	git(dir, "2026-12-22T02:00:00Z", "commit", "-q", "--allow-empty", "-m", "two")
	expect(releaseName(dir, preview)).toBe("211226.1.2")
})

test("release: a tenth and later change is counted past Vercel's ten-commit clone", () => {
	const source = repository(["2026-12-21T01:00:00Z", ...at(12)])
	expect(releaseName(vercelClone(source), production, `file://${source}`)).toBe("221226.12")
})

test("release: a preview in Vercel's ten-commit single-branch clone fetches main and deepens past ten commits", () => {
	const source = repository(["2026-12-21T01:00:00Z", ...at(12)])
	git(source, "", "switch", "-q", "-c", "feature")
	for (const date of at(11, "2026-12-23"))
		git(source, date, "commit", "-q", "--allow-empty", "-m", "branch")
	expect(releaseName(vercelClone(source, "feature"), preview, `file://${source}`)).toBe(
		"221226.12.11",
	)
})

test("release: shows the date alone when the rest of the day cannot be fetched", () => {
	const source = repository(at(12))
	const missing = `file://${join(source, "missing")}`
	expect(releaseName(vercelClone(source), production, missing)).toBe("221226")
})

test("release: has no name outside a git checkout", () => {
	expect(releaseName(folder(), production)).toBeNull()
})
