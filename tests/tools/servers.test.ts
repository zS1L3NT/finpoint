// Self-test of the test port scheme in tests/support/servers.ts: no derived or overridden block
// of four ports may include a reserved port (review-T12 finding 7).
import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkPortBase, portBase, RESERVED_PORTS, staleBuildInput } from "../support/servers"

test("servers: an override whose block holds a reserved port is refused", () => {
	for (const base of [5170, 5171, 5172, 5173, 5174, 5270, 5271, 5272, 5273, 5274])
		expect(() => checkPortBase(base)).toThrow(/reserved port/)
})

test("servers: an override that is not a usable block is refused", () => {
	for (const base of [Number.NaN, 0, 80, 1023, 5000.5, 65533, 70000])
		expect(() => checkPortBase(base)).toThrow(/whole number/)
})

test("servers: blocks next to the reserved ports are allowed", () => {
	for (const base of [1024, 5169, 5175, 5269, 5275, 65532]) expect(checkPortBase(base)).toBe(base)
})

test("servers: a derived block never holds a reserved port", () => {
	for (let i = 0; i < 20_000; i++) {
		const base = portBase(`/checkouts/finpoint-${i}`)
		expect(RESERVED_PORTS.some(port => port >= base && port <= base + 3)).toBe(false)
		expect(base).toBeGreaterThanOrEqual(20000)
		expect(base + 3).toBeLessThan(49152)
	}
})

test("servers: FINPOINT_TEST_PORT with a reserved port stops every runner on import", async () => {
	const run = Bun.spawnSync(["bun", "-e", 'await import("./tests/support/servers.ts")'], {
		cwd: `${import.meta.dir}/../..`,
		env: { ...process.env, FINPOINT_TEST_PORT: "5171" },
	})
	expect(run.exitCode).not.toBe(0)
	expect(run.stderr.toString()).toContain(
		"FINPOINT_TEST_PORT (5171) would use reserved port 5173",
	)
})

// A checkout whose bundle was built at 2000s, from inputs last changed at 1000s.
function builtCheckout() {
	const checkout = mkdtempSync(join(tmpdir(), "finpoint-stale-"))
	made.push(checkout)
	mkdirSync(join(checkout, ".next"))
	mkdirSync(join(checkout, "src", "hooks"), { recursive: true })
	writeFileSync(join(checkout, "package.json"), "{}")
	writeFileSync(join(checkout, "src", "hooks", "dim.ts"), "")
	writeFileSync(join(checkout, "src", "hooks", "old.ts"), "")
	writeFileSync(join(checkout, ".next", "BUILD_ID"), "x")
	for (const path of ["package.json", "src/hooks/dim.ts", "src/hooks/old.ts", "src/hooks", "src"])
		at(checkout, path, 1000)
	at(checkout, ".next/BUILD_ID", 2000)
	return checkout
}
const at = (checkout: string, path: string, seconds: number) =>
	utimesSync(join(checkout, path), seconds, seconds)
const made: string[] = []
afterEach(() => {
	for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test("servers: a production bundle built after every input is current", () => {
	expect(staleBuildInput(builtCheckout())).toBeUndefined()
})

test("servers: an input changed after the build makes the bundle stale, and names it", () => {
	const checkout = builtCheckout()
	at(checkout, "src/hooks/dim.ts", 3000)
	expect(staleBuildInput(checkout)).toBe(`${join("src", "hooks", "dim.ts")} changed`)
	at(checkout, "src/hooks/dim.ts", 1000)
	at(checkout, "package.json", 3000)
	expect(staleBuildInput(checkout)).toBe("package.json changed")
})

test("servers: an input removed after the build makes the bundle stale", () => {
	const checkout = builtCheckout()
	rmSync(join(checkout, "src", "hooks", "old.ts"))
	at(checkout, "src/hooks", 3000)
	expect(staleBuildInput(checkout)).toBe(
		`a file in ${join("src", "hooks")} was removed or renamed`,
	)
})

test("servers: a metadata file the system writes after the build leaves the bundle current", () => {
	const checkout = builtCheckout()
	writeFileSync(join(checkout, "src", "hooks", ".DS_Store"), "")
	at(checkout, "src/hooks/.DS_Store", 3000)
	at(checkout, "src/hooks", 3000)
	expect(staleBuildInput(checkout)).toBeUndefined()
})

test("servers: a checkout with no production bundle is not reported stale", () => {
	const checkout = builtCheckout()
	rmSync(join(checkout, ".next"), { recursive: true })
	expect(staleBuildInput(checkout)).toBeUndefined()
})
