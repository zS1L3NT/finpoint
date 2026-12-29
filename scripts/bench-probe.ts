// The measuring code that runs inside the page. `instrument` goes to Playwright's addInitScript,
// so it is serialised and must hold everything it uses; the rest is types.
export type Measure = {
	/** Input to the next paint: the worst Event Timing duration, else the worst rAF-after-input. */
	inp: number
	/** Time from the window's start to the last commit, DOM change, request or long task. */
	settle: number
	longTasks: number
	longest: number
	/** Blocking time: each long task's time beyond 50 ms. */
	tbt: number
	/** Frames missed: for each rAF gap over 1.5 frames, the whole frames it lasted beyond one. */
	dropped: number
	commits: number
	/** Components that did work in those commits. */
	fibers: number
}

export type Probe = {
	/**
	 * Starts a window at `from` on the page's own clock (a page load starts at 0). Without `from`,
	 * the window starts at the next input, so Playwright finding its target is not measured.
	 */
	begin(from?: number): void
	/** Resolves once nothing has happened for `quiet` ms (false: still busy at `cap` ms). */
	idle(quiet: number, cap: number): Promise<boolean>
	end(): Measure
}

declare global {
	interface Window {
		__bench: Probe
	}
}

export function instrument() {
	type Fiber = { flags: number; subtreeFlags: number; child: Fiber | null; sibling: Fiber | null }
	type Timing = { start: number; duration: number; interactionId?: number }
	const FRAME = 1000 / 60
	// React's PerformedWork flag: set on a component that ran in the commit.
	const PERFORMED_WORK = 1
	const state = {
		from: 0,
		armed: false,
		activity: 0,
		commits: 0,
		fibers: 0,
		frames: [] as number[],
		frame: 0,
		longTasks: [] as Timing[],
		events: [] as Timing[],
		echoes: [] as Timing[],
	}

	const hook = {
		supportsFiber: true,
		isDisabled: false,
		renderers: new Map<number, unknown>(),
		inject(renderer: unknown) {
			hook.renderers.set(hook.renderers.size + 1, renderer)
			return hook.renderers.size
		},
		checkDCE() {},
		onScheduleFiberRoot() {},
		onPostCommitFiberRoot() {},
		onCommitFiberUnmount() {},
		onCommitFiberRoot(_id: number, root: { current: Fiber }) {
			state.commits++
			state.activity = performance.now()
			const walk = (first: Fiber | null) => {
				for (let fiber = first; fiber; fiber = fiber.sibling) {
					if (fiber.flags & PERFORMED_WORK) state.fibers++
					if (fiber.subtreeFlags & PERFORMED_WORK) walk(fiber.child)
				}
			}
			walk(root.current)
		},
	}
	Object.defineProperty(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__", { value: hook })

	const timing = (e: PerformanceEntry) => ({
		start: e.startTime,
		duration: e.duration,
		interactionId: (e as PerformanceEntry & { interactionId?: number }).interactionId,
	})
	const watch = (type: string, into: Timing[], options: { durationThreshold?: number } = {}) => {
		const observer = new PerformanceObserver(list => into.push(...list.getEntries().map(timing)))
		observer.observe({ type, buffered: true, ...options })
		return () => into.push(...observer.takeRecords().map(timing))
	}
	const drains = [
		watch("longtask", state.longTasks),
		// Event Timing reports nothing under 16 ms.
		watch("event", state.events, { durationThreshold: 16 }),
	]
	const drain = () => {
		for (const d of drains) d()
	}
	const busyUntil = () =>
		state.longTasks.reduce((end, t) => Math.max(end, t.start + t.duration), state.activity)

	// A resource or DOM change that follows an input counts as the page still working on it.
	const touch = () => {
		state.activity = performance.now()
	}
	new PerformanceObserver(touch).observe({ type: "resource" })
	new MutationObserver(touch).observe(document, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
	})

	// Event Timing skips inputs under its floor and never times a wheel, so the next frame after
	// each input is timed too. The first input after an armed `begin` starts the window.
	for (const type of ["keydown", "pointerdown", "pointerup", "click", "wheel"])
		addEventListener(
			type,
			event => {
				const start = event.timeStamp
				if (state.armed) {
					state.armed = false
					state.from = start
				}
				requestAnimationFrame(() => {
					const channel = new MessageChannel()
					channel.port1.onmessage = () =>
						state.echoes.push({ start, duration: performance.now() - start })
					channel.port2.postMessage(0)
				})
			},
			{ capture: true, passive: true },
		)

	const probe: Probe = {
		begin(from) {
			cancelAnimationFrame(state.frame)
			drain()
			state.armed = from === undefined
			state.from = from ?? performance.now()
			state.commits = 0
			state.fibers = 0
			state.frames = []
			const tick = (time: number) => {
				state.frames.push(time)
				state.frame = requestAnimationFrame(tick)
			}
			state.frame = requestAnimationFrame(tick)
		},
		async idle(quiet, cap) {
			const start = performance.now()
			for (;;) {
				await new Promise(resolve => setTimeout(resolve, 50))
				drain()
				const now = performance.now()
				if (now - Math.max(busyUntil(), start) >= quiet) return true
				if (now - start > cap) return false
			}
		},
		end() {
			cancelAnimationFrame(state.frame)
			drain()
			const tasks = state.longTasks.filter(t => t.start >= state.from)
			const events = state.events.filter(e => e.start >= state.from && e.interactionId)
			const echoes = state.echoes.filter(e => e.start >= state.from)
			const frames = state.frames.filter(time => time >= state.from)
			const gaps = frames.slice(1).map((time, i) => time - (frames[i] ?? time))
			return {
				inp: Math.max(0, ...(events.length ? events : echoes).map(e => e.duration)),
				settle: Math.max(0, busyUntil() - state.from),
				longTasks: tasks.length,
				longest: Math.max(0, ...tasks.map(t => t.duration)),
				tbt: tasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
				dropped: gaps.reduce(
					(sum, gap) => (gap > 1.5 * FRAME ? sum + Math.round(gap / FRAME) - 1 : sum),
					0,
				),
				commits: state.commits,
				fibers: state.fibers,
			}
		},
	}
	Object.defineProperty(globalThis, "__bench", { value: probe })
	probe.begin(0)
}
