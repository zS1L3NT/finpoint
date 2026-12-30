// Owns: the service worker's lifecycle as the page sees it: registration, whether Finpoint is
// saved for offline use, whether an update is installing or waiting, and applying it.
// Invariants: production only (a dev server's chunks change on every edit, so a worker there would
// pin stale code; dev unregisters any worker a production run left on the origin). An update
// waits for the user: `applyUpdate` activates it and reloads, and closing every Finpoint tab
// applies it on the next launch. A tab whose worker was replaced from another tab keeps
// `updateReady` until it reloads, because the chunks it was built with are gone.

export type AppUpdateSnapshot = {
	/** Registration has finished, so `supported` is final. */
	settled: boolean
	/** False where service workers are unavailable (dev, unsupported or private browsers). */
	supported: boolean
	/** The installed worker has cached the app, so it opens with no connection. */
	offlineReady: boolean
	/** A newer version is downloading and installing in the background. */
	installing: boolean
	/** A newer version is installed and waiting to take over. */
	updateReady: boolean
	checking: boolean
	/** The running build's hash, once the worker reports it. */
	version: string | null
	/** The running version as people see it, such as `221226.1` or `221226.1.3` on previews. */
	release: string | null
}

const CHECK_INTERVAL = 60 * 60 * 1000

let snapshot: AppUpdateSnapshot = {
	settled: false,
	supported: false,
	offlineReady: false,
	installing: false,
	updateReady: false,
	checking: false,
	version: null,
	release: null,
}
const listeners = new Set<() => void>()
let registration: ServiceWorkerRegistration | null = null
let offlinePages: string[] = []
let started = false
let reloading = false
let replaced = false

function set(patch: Partial<AppUpdateSnapshot>) {
	snapshot = { ...snapshot, ...patch }
	for (const listener of listeners) listener()
}

// A first install also waits for a moment, but it has no older worker to replace.
const updateIsWaiting = () => registration?.waiting != null && registration.active != null

export function subscribeAppUpdate(listener: () => void) {
	listeners.add(listener)
	return () => listeners.delete(listener)
}

export const getAppUpdateSnapshot = () => snapshot

function watchInstalling(worker: ServiceWorker | null) {
	if (!worker) return
	const syncState = () => {
		if (worker.state === "installing") {
			if (navigator.serviceWorker.controller) set({ installing: true })
			return
		}
		if (worker.state === "installed" && navigator.serviceWorker.controller) {
			set({ installing: false, updateReady: true })
			postOfflinePages()
			return
		}
		set({ installing: false, updateReady: replaced || updateIsWaiting() })
	}
	if (worker.state === "installing") worker.addEventListener("statechange", syncState)
	syncState()
}

export async function registerAppWorker() {
	if (started) return
	started = true
	if (!("serviceWorker" in navigator)) return set({ settled: true })
	if (process.env.NODE_ENV !== "production") {
		for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
		return set({ settled: true })
	}

	navigator.serviceWorker.addEventListener("message", event => {
		if (event.data?.type === "VERSION")
			set({ version: event.data.version, release: event.data.release })
	})
	// The first worker can already control the page while its own `controllerchange` is still to
	// come, so an update is a different worker, not a second event.
	let controller = navigator.serviceWorker.controller
	navigator.serviceWorker.addEventListener("controllerchange", () => {
		const next = navigator.serviceWorker.controller
		if (reloading) window.location.reload()
		else if (controller && controller !== next) {
			replaced = true
			set({ installing: false, updateReady: true })
		} else if (next) {
			next.postMessage({ type: "VERSION" })
			set({ offlineReady: true })
		}
		controller = next
	})

	// When a worker already controls the page, surface its offline status and version immediately
	// instead of hiding the status while `/sw.js` checks the network for a newer build.
	if (controller) {
		set({ settled: true, supported: true, offlineReady: true })
		controller.postMessage({ type: "VERSION" })
	}

	registration = await navigator.serviceWorker
		.register("/sw.js", { updateViaCache: "none" })
		.catch(() => null)
	if (!registration) {
		if (!controller) set({ settled: true })
		return
	}
	set({
		settled: true,
		supported: true,
		offlineReady: navigator.serviceWorker.controller !== null,
		installing: registration.installing !== null && navigator.serviceWorker.controller !== null,
		updateReady: replaced || updateIsWaiting(),
	})

	watchInstalling(registration.installing)
	registration.addEventListener("updatefound", () =>
		watchInstalling(registration?.installing ?? null),
	)
	window.addEventListener("online", postOfflinePages)

	const { active } = await navigator.serviceWorker.ready
	active?.postMessage({ type: "VERSION" })
	postOfflinePages()
	set({ offlineReady: true })
	const checkQuietly = () => void checkForUpdate().catch(() => undefined)
	setInterval(checkQuietly, CHECK_INTERVAL)
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") checkQuietly()
	})
}

/** Sets the detail pages the worker keeps for offline use, saving any it does not have yet. */
export function saveOfflinePages(urls: string[]) {
	offlinePages = urls
	postOfflinePages()
}

function postOfflinePages() {
	for (const worker of [registration?.active, registration?.waiting])
		worker?.postMessage({ type: "WARM", urls: offlinePages })
}

/** Asks the server for a newer worker; resolves true when one is waiting, rejects if the check or its download fails. */
export async function checkForUpdate() {
	if (!registration || !navigator.onLine || snapshot.checking) return snapshot.updateReady
	set({ checking: true })
	try {
		await registration.update()
		const installing = registration.installing
		if (installing) {
			watchInstalling(installing)
			if (installing.state === "redundant") throw new Error("The update did not download.")
			if (installing.state === "installing")
				await new Promise<void>((resolve, reject) => {
					installing.addEventListener("statechange", () => {
						if (installing.state === "redundant")
							reject(new Error("The update did not download."))
						else resolve()
					})
				})
		}
	} finally {
		set({
			checking: false,
			installing:
				registration.installing !== null && navigator.serviceWorker.controller !== null,
			updateReady: replaced || updateIsWaiting(),
		})
	}
	return snapshot.updateReady
}

export function applyUpdate() {
	const waiting = registration?.waiting
	if (!waiting) return window.location.reload()
	reloading = true
	waiting.postMessage({ type: "SKIP_WAITING" })
}
