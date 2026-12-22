import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import {
	existsSync,
	mkdirSync,
	openSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { abandoned, acquire, acquireWaiting, type Lock, release } from "./lock"

// What `bun run equivalence` and `bun run bench` share: the base ref's production build (a
// detached worktree cached per commit outside the checkout), the servers for built checkouts and
// the locks that keep two runs from rebuilding the same folder. `fail` ends a run with exit 2.
const servers: ChildProcess[] = []
const locks: Lock[] = []

export const CACHE = join(homedir(), ".cache/finpoint-equivalence")

/** Stops what this process started when it exits, crashes or is interrupted. */
export function guardProcess() {
	process.on("exit", stop)
	// A crash in the runner is a failed run (2), never a difference (1).
	for (const event of ["uncaughtException", "unhandledRejection"] as const)
		process.on(event, error => fail(`The runner crashed: ${(error as Error)?.stack ?? error}`))
	for (const signal of ["SIGINT", "SIGTERM"] as const)
		process.on(signal, () => {
			stop()
			process.exit(130)
		})
}

/** Where the base commit's worktree lives, whether or not it exists yet. */
export function baseDir(sha: string) {
	mkdirSync(CACHE, { recursive: true })
	return join(realpathSync(CACHE), sha)
}

/** Takes the lock at `path` for this run (see lock.ts), or returns false while it is held. */
export function lock(path: string) {
	const held = acquire(path)
	if (held) locks.push(held)
	return !!held
}

/** Takes a shared lock for this run, bounded by the CLI wait budget. */
export async function waitLock(path: string, waitMs: number) {
	try {
		locks.push(await acquireWaiting(path, waitMs))
	} catch (error) {
		fail((error as Error).message)
	}
}

export function waitBudget(minutes: string) {
	const value = Number(minutes)
	if (!minutes.trim() || !Number.isFinite(value) || value < 0 || !Number.isFinite(value * 60_000))
		fail("--wait must be a finite number of minutes of at least 0.")
	return value * 60_000
}

// A lock is never taken over automatically (see lock.ts); one whose holder has exited stops
// the run with the file to delete.
export function leftOver(path: string) {
	const pid = abandoned(path)
	return pid
		? `${path} was left by a run (PID ${pid}) that has exited. If no equivalence or bench run is active, delete it and rerun.`
		: undefined
}

function unlock(path: string) {
	for (const held of locks.filter(held => held.path === path)) {
		locks.splice(locks.indexOf(held), 1)
		release(held)
	}
}

export function git(cwd: string, ...command: string[]) {
	const result = spawnSync("git", command, { cwd, encoding: "utf8" })
	if (result.status !== 0) fail(`git ${command.join(" ")}: ${result.stderr.trim()}`)
	return result.stdout.trim()
}

export function run(cwd: string, ...command: string[]) {
	const [bin = "", ...rest] = command
	if (spawnSync(bin, rest, { cwd, stdio: "inherit" }).status !== 0)
		fail(`\`${command.join(" ")}\` failed in ${cwd}.`)
}

/**
 * A detached worktree of the base commit with its own install and production build. Only the
 * holder of the commit's lock prepares or deletes it, and `.equivalence-ready` appears (by
 * rename) only once the build succeeded, so a run never serves or removes a half-made base.
 */
export async function prepareBase(checkout: string, ref: string, sha: string, waitMs = 3_600_000) {
	const dir = baseDir(sha)
	const ready = join(dir, ".equivalence-ready")
	const guard = join(CACHE, `${sha}.prepare.lock`)
	if (!existsSync(ready)) {
		await waitLock(guard, waitMs)
		try {
			if (existsSync(ready)) return
			console.log(`Preparing the base ${ref} (${sha.slice(0, 8)}) in ${dir}`)
			if (existsSync(dir)) {
				spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: checkout })
				rmSync(dir, { recursive: true, force: true })
			}
			spawnSync("git", ["worktree", "prune"], { cwd: checkout })
			run(checkout, "git", "worktree", "add", "--detach", dir, sha)
			run(dir, "bun", "install", "--frozen-lockfile")
			run(dir, "bun", "run", "build")
			writeFileSync(`${ready}.tmp`, `${new Date().toISOString()}\n`)
			renameSync(`${ready}.tmp`, ready)
		} finally {
			unlock(guard)
		}
	}
}

/** Starts `next start` for a built checkout on 127.0.0.1 and resolves once it answers. */
export async function serve(
	side: string,
	cwd: string,
	port: number,
	logPath: string,
	busy: string,
) {
	const url = `http://127.0.0.1:${port}`
	if (await answers(url)) fail(busy)
	const log = openSync(logPath, "w")
	const server = spawn(
		join(cwd, "node_modules/.bin/next"),
		["start", "--hostname", "127.0.0.1", "--port", String(port)],
		{ cwd, detached: true, stdio: ["ignore", log, log] },
	)
	servers.push(server)
	for (let i = 0; i < 120; i++) {
		if (server.exitCode !== null) fail(`The ${side} server exited; see ${logPath}.`)
		if (await answers(url)) return url
		await sleep(500)
	}
	fail(`The ${side} server did not answer on ${url} within 60 s.`)
}

async function answers(url: string) {
	return fetch(url).then(
		() => true,
		() => false,
	)
}

// Each server runs in its own process group, so this also stops anything it spawned.
export function stop() {
	for (const server of servers.splice(0))
		if (server.pid && server.exitCode === null) {
			if (process.platform === "win32")
				spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" })
			else process.kill(-server.pid, "SIGTERM")
		}
	for (const held of locks.splice(0)) release(held)
}

export function fail(message: string): never {
	stop()
	console.error(message)
	process.exit(2)
}
