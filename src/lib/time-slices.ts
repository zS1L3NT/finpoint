// Owns: cooperative time slices for long loops on the main thread.
// Invariants: a loop that awaits its `turn` after each small step never holds the thread longer
// than SLICE_MS plus one step; a turn that runs out of time hands the thread back to the browser
// (input, paint) before the loop resumes, and a loop nobody waits for resumes only when the
// browser has nothing else to run.

export const SLICE_MS = 8

type Scheduler = {
	yield?: () => Promise<void>
	postTask?: (task: () => void, options: { priority: "background" }) => Promise<void>
}

function handBack(background: boolean): Promise<void> {
	const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
	if (background && scheduler?.postTask)
		return scheduler.postTask(() => undefined, { priority: "background" })
	if (scheduler?.yield) return scheduler.yield()
	return new Promise(resolve => {
		const { port1, port2 } = new MessageChannel()
		port1.onmessage = () => resolve(port1.close())
		port2.postMessage(null)
	})
}

export type Turn = () => Promise<void>

/**
 * `afterYield` runs each time the thread comes back, and may throw to stop the loop. While
 * `background()` holds, the loop waits for an idle browser instead of the next task.
 */
export function timeSlices(afterYield?: () => void, background: () => boolean = () => false): Turn {
	let started = performance.now()
	return async () => {
		if (performance.now() - started < SLICE_MS) return
		await handBack(background())
		afterYield?.()
		started = performance.now()
	}
}

/** For callers that need no yielding: a loop given this never leaves its task. */
export const noSlices: Turn = () => Promise.resolve()
