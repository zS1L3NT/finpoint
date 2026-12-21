// biome-ignore-all lint/correctness/noUndeclaredVariables: route.ts declares MANIFEST above this file.
// The service worker body. `route.ts` prepends `const MANIFEST = {...}` at build time:
// version (changes when any shipped file changes), assets (every chunk, style, font and public
// file), pages (static routes) and dynamic (route patterns such as /accounts/[id]).
//
// One cache per version keeps a page's HTML and the chunks it names together, so the app runs
// exactly the version this worker installed until the user applies an update. RSC requests are
// left to the network: when one fails offline, Next falls back to a full navigation, which the
// navigation handler below serves from the cache.

const CACHE = `finpoint-${MANIFEST.version}`
const DYNAMIC = MANIFEST.dynamic.map(
	route => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`),
)

self.addEventListener("install", event => {
	event.waitUntil(precache())
})

self.addEventListener("activate", event => {
	event.waitUntil(
		caches
			.keys()
			.then(keys =>
				Promise.all(
					keys
						.filter(key => key.startsWith("finpoint-") && key !== CACHE)
						.map(key => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	)
})

self.addEventListener("message", event => {
	if (event.data?.type === "SKIP_WAITING") self.skipWaiting()
	if (event.data?.type === "WARM") event.waitUntil(warm(event.data.urls))
	if (event.data?.type === "VERSION")
		event.source?.postMessage({ type: "VERSION", version: MANIFEST.version })
})

self.addEventListener("fetch", event => {
	const { request } = event
	const url = new URL(request.url)
	if (request.method !== "GET" || url.origin !== self.location.origin) return
	if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return
	if (url.searchParams.has("_rsc") || request.headers.get("RSC") === "1") return

	if (request.mode === "navigate") {
		if (MANIFEST.pages.includes(url.pathname)) event.respondWith(cached(url.pathname, request))
		else if (DYNAMIC.some(route => route.test(url.pathname)))
			event.respondWith(networkFirst(url.pathname, request))
		return
	}
	if (url.pathname.startsWith("/_next/static/") || MANIFEST.assets.includes(url.pathname))
		event.respondWith(cached(url.pathname, request))
})

// Every file, or the install fails and the browser retries it later: a half-saved app would break
// offline. Chunk and font names are content hashes, so an update copies the ones it shares with
// the previous version from that version's cache and downloads only what changed.
async function precache() {
	const cache = await caches.open(CACHE)
	const previous = (await caches.keys()).filter(
		key => key.startsWith("finpoint-") && key !== CACHE,
	)
	const queue = [...MANIFEST.assets, ...MANIFEST.pages]
	const next = async () => {
		for (let url = queue.shift(); url; url = queue.shift()) {
			const hashed = /^\/_next\/static\/(chunks|media)\//.test(url)
			let response
			for (const key of hashed ? previous : [])
				response ??= await caches.match(url, { cacheName: key })
			response ??= await fetch(url, { cache: "no-cache" })
			if (!response.ok) throw new Error(`${url} answered ${response.status}`)
			await cache.put(url, response)
		}
	}
	await Promise.all(Array.from({ length: 12 }, next))
}

async function cached(key, request) {
	const cache = await caches.open(CACHE)
	const hit = await cache.match(key)
	if (hit) return hit
	const response = await fetch(request)
	if (response.ok) await cache.put(key, response.clone())
	return response
}

async function networkFirst(key, request) {
	const cache = await caches.open(CACHE)
	try {
		const response = await fetch(request)
		if (response.ok) await cache.put(key, response.clone())
		return response
	} catch {
		return (await cache.match(key)) ?? offlinePage()
	}
}

async function warm(urls) {
	const cache = await caches.open(CACHE)
	const queue = [...new Set(urls)]
	const next = async () => {
		for (let url = queue.shift(); url; url = queue.shift()) {
			if (await cache.match(url)) continue
			try {
				const response = await fetch(url, { cache: "no-cache" })
				if (response.ok) await cache.put(url, response)
			} catch {
				return
			}
		}
	}
	await Promise.all(Array.from({ length: 6 }, next))
}

function offlinePage() {
	// biome-ignore lint/plugin: `color` here is a CSS property, not visible copy.
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finpoint</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px system-ui,sans-serif;background:#18181b;color:#fafafa}main{max-width:22rem;padding:1.5rem;text-align:center}p{color:#a1a1aa;line-height:1.5}a{color:#fafafa}</style></head><body><main><h1 style="font-size:1rem">This page isn't saved for offline use yet</h1><p>Finpoint saves each page the first time it opens online. Your data is still on this device.</p><a href="/">Back to Finpoint</a></main></body></html>`
	return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } })
}
