// Owns: cooperative time slices for long loops on the main thread.
// Invariants: a loop that awaits its `turn` after each small step never holds the thread longer
// than SLICE_MS plus one step (or until pending user input); a turn that runs out of time or sees
// pending input hands the thread back to the browser (input, paint) before the loop resumes, and a
// loop nobody waits for resumes only in idle time, for no longer than IDLE_MS of an idle period.

export const SLICE_MS = 5
export const IDLE_MS = 20

type Scheduler = { yield?: () => Promise<void> }
type InputScheduling = {
	isInputPending?: (options?: { includeContinuous?: boolean }) => boolean
}

function inputPending(includeContinuous: boolean): boolean {
	return (
		(
			globalThis.navigator as { scheduling?: InputScheduling } | undefined
		)?.scheduling?.isInputPending?.(
			includeContinuous ? { includeContinuous: true } : undefined,
		) ?? false
	)
}

function nextTask(): Promise<void> {
	const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
	if (scheduler?.yield) return scheduler.yield()
	return new Promise(resolve => {
		const { port1, port2 } = new MessageChannel()
		port1.onmessage = () => resolve(port1.close())
		port2.postMessage(null)
	})
}

/** Resolves with how long the idle period lasts, at most IDLE_MS. */
function idlePeriod(): Promise<number> {
	if (typeof requestIdleCallback !== "function") return nextTask().then(() => SLICE_MS)
	return new Promise(resolve =>
		requestIdleCallback(idle => resolve(Math.min(IDLE_MS, idle.timeRemaining())), {
			timeout: 2000,
		}),
	)
}

export type Turn = () => Promise<void>

/**
 * `afterYield` runs each time the thread comes back, and may throw to stop the loop. While
 * nobody waits for the loop, `untilWanted` returns a promise that resolves when somebody does,
 * and the loop resumes in an idle period, or in the next task once it is wanted.
 */
export function timeSlices(
	afterYield?: () => void,
	untilWanted: () => Promise<void> | undefined = () => undefined,
): Turn {
	let started = performance.now()
	let budget = SLICE_MS
	return async () => {
		const wanted = untilWanted()
		if (performance.now() - started < budget && !inputPending(!!wanted)) return
		if (wanted)
			budget = await Promise.race([idlePeriod(), wanted.then(nextTask).then(() => SLICE_MS)])
		else {
			await nextTask()
			budget = SLICE_MS
		}
		afterYield?.()
		started = performance.now()
	}
}

/** For callers that need no yielding: a loop given this never leaves its task. */
export const noSlices: Turn = () => Promise.resolve()
