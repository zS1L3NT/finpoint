// Overlapping writes for tests/logic (writer slice T18). `writeRace` runs `first` until its first
// write (opening a transaction of any mode, or a write outside one) and holds it there. It then
// runs `second` to the end and only then lets `first` continue. Anything `first` read or checked
// before that point can have gone stale. Code that checks inside its own transaction is
// unaffected, because that transaction opens (and locks) only once `first` is released.
//
// `first` holds no lock while held, so `second` never waits on it. `second` must not wait on
// `first` in any other way either, or the test times out.
//
// Both outcomes are captured as soon as each call starts, so a rejection is never unhandled. On
// every path, including a throw from either call, the held write is released and both calls
// settle before the patched methods are restored. The outcomes are returned for the test to check.
import { db } from "@/data/db"

const HELD = ["add", "put", "update", "delete", "bulkAdd", "bulkPut", "bulkDelete"]

export type RaceOutcome = PromiseSettledResult<unknown>

/** Starts `run` and captures how it ends, including a synchronous throw. */
function capture(run: () => Promise<unknown>): Promise<RaceOutcome> {
	let started: Promise<unknown>
	try {
		started = Promise.resolve(run())
	} catch (error) {
		started = Promise.reject(error)
	}
	return started.then(
		value => ({ status: "fulfilled", value }),
		(reason: unknown) => ({ status: "rejected", reason }),
	)
}

export async function writeRace(
	first: () => Promise<unknown>,
	second: () => Promise<unknown>,
): Promise<[RaceOutcome, RaceOutcome]> {
	let release: () => void = () => undefined
	let reached: () => void = () => undefined
	const gate = new Promise<void>(resolve => (release = resolve))
	const held = new Promise<void>(resolve => (reached = resolve))
	let armed = true
	const restore: (() => void)[] = []
	const hold = (target: Record<string, unknown>, key: string) => {
		const original = target[key] as (...args: unknown[]) => unknown
		target[key] = function (this: unknown, ...args: unknown[]) {
			if (!armed) return original.apply(this, args)
			armed = false
			reached()
			return gate.then(() => original.apply(this, args))
		}
		restore.push(() => {
			target[key] = original
		})
	}
	const notStarted: RaceOutcome = { status: "rejected", reason: new Error("Not started.") }
	let writing: Promise<RaceOutcome> | undefined
	let other: Promise<RaceOutcome> | undefined
	let outcomes: [RaceOutcome, RaceOutcome] = [notStarted, notStarted]
	try {
		const tableProto = Object.getPrototypeOf(db.accounts)
		for (const key of HELD) hold(tableProto, key)
		hold(db as never, "transaction")
		writing = capture(first)
		// `first` is now held at its first write, or finished without writing.
		await Promise.race([held, writing])
		// Only `first` is ever held, even when it finished without writing.
		armed = false
		// `first` holds no lock, so `second` runs to its end before `first` continues.
		other = capture(second)
		await other
	} finally {
		armed = false
		release()
		outcomes = await Promise.all([writing ?? notStarted, other ?? notStarted])
		for (const undo of restore) undo()
	}
	return outcomes
}
