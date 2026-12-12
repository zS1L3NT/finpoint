// Self-test of the test port scheme in tests/support/servers.ts: no derived or overridden block
// of four ports may include a reserved port (review-T12 finding 7).
import { expect, test } from "bun:test"
import { checkPortBase, portBase, RESERVED_PORTS } from "../support/servers"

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
