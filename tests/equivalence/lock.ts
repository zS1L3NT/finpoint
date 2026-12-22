import { randomUUID } from "node:crypto"
import { linkSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { setTimeout as sleep } from "node:timers/promises"

// A lock file that a process takes in one atomic step. The owner record ("<pid> <token> <checkout>") is
// written in full to a private temporary file, which is then hard-linked to the lock path:
// link fails if anything is already there, so no other process ever sees a lock without its
// owner. A lock is held for as long as its file exists, even after its holder has died: taking
// over a dead holder's lock automatically lets two contenders that both judged it dead proceed
// together, so the caller reports a left-over lock (see `abandoned`) and a person deletes it.
// Only the holder of the matching token releases.

export type Lock = { path: string; token: string }

/**
 * Takes the lock at `path`, or returns undefined while anything is there.
 * `beforePublish` runs after the owner record is written and before it is linked into place
 * (tests use it to pause there).
 */
export function acquire(path: string, beforePublish?: () => void): Lock | undefined {
	const token = `${process.pid} ${randomUUID()} ${process.cwd()}`
	const temporary = `${path}.${randomUUID()}.tmp`
	writeFileSync(temporary, token, { flag: "wx" })
	try {
		beforePublish?.()
		linkSync(temporary, path)
		return { path, token }
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
		return undefined
	} finally {
		rmSync(temporary, { force: true })
	}
}

/** Releases the lock only if it is still this holder's; returns whether it did. */
export function release({ path, token }: Lock) {
	if (owner(path) !== token) return false
	rmSync(path, { force: true })
	return true
}

/** The owner record at `path`, or undefined when there is none to read. */
export function owner(path: string) {
	try {
		return readFileSync(path, "utf8")
	} catch {
		return undefined
	}
}

/** The PID recorded at `path` when that process has exited, so its lock was left behind. */
export function abandoned(path: string) {
	const pid = Number(owner(path)?.split(" ")[0])
	return Number.isInteger(pid) && pid > 0 && !alive(pid) ? pid : undefined
}

function alive(pid: number) {
	try {
		process.kill(pid, 0)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM"
	}
}

/** Waits for a live holder; abandoned locks retain the manual-clear safety contract above. */
export async function acquireWaiting(path: string, waitMs: number): Promise<Lock> {
	const deadline = Date.now() + waitMs
	let nextMessage = 0
	while (true) {
		const held = acquire(path)
		if (held) return held
		const pid = abandoned(path)
		if (pid)
			throw new Error(
				`${path} was left by a run (PID ${pid}) that has exited. If no equivalence or bench run is active, delete it and rerun.`,
			)
		if (Date.now() >= deadline)
			throw new Error(`Timed out waiting for ${path} (holder: ${owner(path) ?? "unknown"}).`)
		if (Date.now() >= nextMessage) {
			const [pid, , ...checkout] = (owner(path) ?? "unknown").split(" ")
			console.log(
				`Waiting for ${checkout.join(" ") || "another checkout"} (PID ${pid}) to release ${path}…`,
			)
			nextMessage = Date.now() + 60_000
		}
		await sleep(Math.min(1_000, Math.max(0, deadline - Date.now())))
	}
}
