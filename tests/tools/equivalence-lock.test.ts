import { describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { abandoned, acquire, acquireWaiting, owner, release } from "../equivalence/lock"

const LOCK = join(import.meta.dir, "../equivalence/lock.ts")

function scratch() {
	const dir = mkdtempSync(join(tmpdir(), "finpoint-lock-"))
	return {
		path: join(dir, "guard.lock"),
		done: () => rmSync(dir, { recursive: true, force: true }),
	}
}

// A separate Bun process that tries the lock, optionally pausing after writing its owner
// record and before publishing it, and prints "ready" at the pause and its result at once.
// It stays alive for `holdMs` afterwards, as a real holder does while it holds the lock.
function contender(path: string, pauseMs: number, holdMs = 0) {
	const code = `
		const { acquire } = await import(${JSON.stringify(LOCK)})
		const held = acquire(${JSON.stringify(path)}, () => {
			if (${pauseMs} === 0) return
			console.log("ready")
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${pauseMs})
		})
		console.log(JSON.stringify({ acquired: !!held, token: held?.token ?? null }))
		await Bun.sleep(${holdMs})
	`
	const child = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "inherit"] })
	let out = ""
	const ready = new Promise<void>(resolve =>
		child.stdout.on("data", chunk => {
			out += chunk
			if (out.includes("ready")) resolve()
		}),
	)
	const result = new Promise<{ acquired: boolean; token: string | null }>(resolve =>
		child.on("exit", () => resolve(JSON.parse(out.trim().split("\n").at(-1) ?? "{}"))),
	)
	return { ready, result }
}

describe("equivalence lock", () => {
	test("a contender arriving while the first is between writing and publishing leaves one owner", async () => {
		const { path, done } = scratch()
		try {
			const first = contender(path, 1500)
			await first.ready
			const second = contender(path, 0, 4000)
			const [a, b] = await Promise.all([first.result, second.result])
			expect([a.acquired, b.acquired].filter(Boolean)).toHaveLength(1)
			expect(b.acquired).toBe(true)
			expect(owner(path)).toBe(b.token ?? "")
		} finally {
			done()
		}
	}, 20_000)

	test("a lock with an empty or missing-pid owner record counts as held", () => {
		const { path, done } = scratch()
		try {
			writeFileSync(path, "")
			expect(acquire(path)).toBeUndefined()
			writeFileSync(path, "not a record")
			expect(acquire(path)).toBeUndefined()
		} finally {
			done()
		}
	})

	test("a lock stays held after its holder dies, and names the dead holder for a person to clear", () => {
		const { path, done } = scratch()
		try {
			writeFileSync(path, `${process.pid} live`)
			expect(acquire(path)).toBeUndefined()
			expect(abandoned(path)).toBeUndefined()
			writeFileSync(path, "999999 dead")
			expect(acquire(path)).toBeUndefined()
			expect(owner(path)).toBe("999999 dead")
			expect(abandoned(path)).toBe(999999)
		} finally {
			done()
		}
	})

	test("release removes only the lock whose token matches", () => {
		const { path, done } = scratch()
		try {
			const held = acquire(path)
			if (!held) throw new Error("not acquired")
			expect(release({ path, token: `${process.pid} someone-else` })).toBe(false)
			expect(owner(path)).toBe(held.token)
			expect(release(held)).toBe(true)
			expect(owner(path)).toBeUndefined()
		} finally {
			done()
		}
	})
})

describe("equivalence lock waiting", () => {
	test("waits until the live holder releases and takes ownership", async () => {
		const { path, done } = scratch()
		try {
			const first = acquire(path)
			if (!first) throw new Error("not acquired")
			const waiting = acquireWaiting(path, 2_000)
			expect(owner(path)).toBe(first.token)
			release(first)
			const second = await waiting
			expect(second.token).not.toBe(first.token)
			expect(owner(path)).toBe(second.token)
			expect(release(second)).toBe(true)
		} finally {
			done()
		}
	})

	for (const waitMs of [0, 20])
		test(`refuses after ${waitMs} ms without removing the live holder`, async () => {
			const { path, done } = scratch()
			try {
				const held = acquire(path)
				const started = Date.now()
				await expect(acquireWaiting(path, waitMs)).rejects.toThrow("Timed out waiting")
				expect(Date.now() - started).toBeGreaterThanOrEqual(waitMs)
				expect(owner(path)).toBe(held?.token)
			} finally {
				done()
			}
		})

	test("reports a stale holder immediately and preserves its lock", async () => {
		const { path, done } = scratch()
		try {
			writeFileSync(path, "999999 dead")
			await expect(acquireWaiting(path, 60_000)).rejects.toThrow(
				"was left by a run (PID 999999)",
			)
			expect(owner(path)).toBe("999999 dead")
		} finally {
			done()
		}
	})
})
