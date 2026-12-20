import { afterEach, beforeEach, expect, test } from "bun:test"
import { NextRequest } from "next/server"
import {
	AuthRedirectError,
	completeDriveRedirect,
	disconnectDrive,
	ensureDriveToken,
	takeDriveRedirectCallback,
	wasVaultProven,
} from "@/data/google-drive"
import { POST as exchange } from "../../app/api/auth/exchange/route"

// A browser tab at the Finpoint sync page, with Google Identity Services and the broker faked
// at their boundaries.
type Popup = (config: {
	callback: (r: { code?: string }) => void
	error_callback?: (e: { type: string }) => void
}) => void

const saved = {
	fetch: globalThis.fetch,
	window: Object.getOwnPropertyDescriptor(globalThis, "window"),
	navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
	env: { ...process.env },
}
let page: {
	href: string
	assigned: string | null
	standalone: boolean
	storage: Map<string, string>
	popup: Popup | null
	popupOpened: boolean
}

function install() {
	page = {
		href: "https://finpoint.zectan.com/sync",
		assigned: null,
		standalone: false,
		storage: new Map(),
		popup: null,
		popupOpened: false,
	}
	const window = {
		location: {
			get href() {
				return page.href
			},
			origin: "https://finpoint.zectan.com",
			assign: (url: string) => {
				page.assigned = url
			},
		},
		history: {
			state: null,
			replaceState: (_state: unknown, _title: string, url: string) => {
				page.href = new URL(url, "https://finpoint.zectan.com").href
			},
		},
		localStorage: {
			getItem: (key: string) => page.storage.get(key) ?? null,
			setItem: (key: string, value: string) => page.storage.set(key, value),
			removeItem: (key: string) => page.storage.delete(key),
		},
		matchMedia: (query: string) => ({
			matches: query === "(display-mode: standalone)" && page.standalone,
		}),
		setTimeout: () => 0,
		clearTimeout: () => undefined,
		google: {
			accounts: {
				oauth2: {
					initCodeClient: (config: Parameters<Popup>[0]) => ({
						requestCode: () => {
							page.popupOpened = true
							page.popup?.(config)
						},
					}),
				},
			},
		},
	}
	Object.defineProperty(globalThis, "window", {
		value: window,
		writable: true,
		configurable: true,
	})
	Object.defineProperty(globalThis, "navigator", {
		value: { onLine: true },
		writable: true,
		configurable: true,
	})
}

/** The broker: no lasting grant (401) until an exchange; every exchange body is kept. */
let exchanges: unknown[] = []
beforeEach(async () => {
	Object.assign(process.env, {
		NEXT_PUBLIC_GOOGLE_CLIENT_ID: "test-client-id",
		GOOGLE_CLIENT_ID: "test-client-id",
		GOOGLE_CLIENT_SECRET: "test-client-secret",
		AUTH_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
	})
	install()
	exchanges = []
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input)
		if (url === "/api/auth/logout") return new Response(null, { status: 200 })
		if (url === "/api/auth/exchange") {
			exchanges.push(JSON.parse(String(init?.body)))
			return Response.json({ access_token: "fresh-token", expires_in: 3600 })
		}
		if (url === "/api/auth/token")
			return exchanges.length
				? Response.json({ access_token: "fresh-token", expires_in: 3600 })
				: new Response(null, { status: 401 })
		return new Response(null, { status: 404 })
	}) as typeof fetch
	await disconnectDrive()
})
afterEach(() => {
	globalThis.fetch = saved.fetch
	for (const key of ["window", "navigator"] as const) {
		const descriptor = saved[key]
		if (descriptor) Object.defineProperty(globalThis, key, descriptor)
		else Reflect.deleteProperty(globalThis, key)
	}
	for (const key of [
		"NEXT_PUBLIC_GOOGLE_CLIENT_ID",
		"GOOGLE_CLIENT_ID",
		"GOOGLE_CLIENT_SECRET",
		"AUTH_ENCRYPTION_KEY",
	]) {
		if (saved.env[key] === undefined) delete process.env[key]
		else process.env[key] = saved.env[key]
	}
})

/** Signs in by redirect (an installed app, unless the test blocked the popup) and returns the URL Google was sent. */
async function redirectToGoogle(action: "sync" | "push" | "pull") {
	if (!page.popup) page.standalone = true
	await expect(ensureDriveToken(action)).rejects.toBeInstanceOf(AuthRedirectError)
	expect(page.assigned).not.toBeNull()
	return new URL(page.assigned ?? "")
}

test("Drive sign-in: an installed app skips the popup and sends the window to Google's consent page", async () => {
	page.standalone = true

	const google = await redirectToGoogle("push")

	expect(page.popupOpened).toBe(false)
	expect(`${google.origin}${google.pathname}`).toBe(
		"https://accounts.google.com/o/oauth2/v2/auth",
	)
	expect(Object.fromEntries(google.searchParams)).toMatchObject({
		client_id: "test-client-id",
		redirect_uri: "https://finpoint.zectan.com/sync",
		response_type: "code",
		access_type: "offline",
		prompt: "consent",
		scope: "https://www.googleapis.com/auth/drive.appdata",
	})
	expect(google.searchParams.get("state")).toBeTruthy()
})

test("Drive sign-in: a blocked popup in a browser tab falls back to the redirect", async () => {
	page.popup = config => config.error_callback?.({ type: "popup_failed_to_open" })

	const google = await redirectToGoogle("sync")

	expect(page.popupOpened).toBe(true)
	expect(google.searchParams.get("client_id")).toBe("test-client-id")
})

test("Drive sign-in: closing the popup cancels without leaving the page", async () => {
	page.popup = config => config.error_callback?.({ type: "popup_closed" })

	await expect(ensureDriveToken("sync")).rejects.toThrow("Google Drive connection was cancelled.")
	expect(page.assigned).toBeNull()
})

test("Drive sign-in: the return from Google resumes the chosen action, strips the sign-in parameters and keeps the rest", async () => {
	const google = await redirectToGoogle("pull")
	page.href = `https://finpoint.zectan.com/sync?code=oauth-code&state=${google.searchParams.get("state")}&scope=drive&keep=1#section`

	expect(takeDriveRedirectCallback()).toEqual({ action: "pull", code: "oauth-code" })
	expect(page.href).toBe("https://finpoint.zectan.com/sync?keep=1#section")
	// The same return cannot be used twice.
	page.href = `https://finpoint.zectan.com/sync?code=oauth-code&state=${google.searchParams.get("state")}`
	expect(takeDriveRedirectCallback()?.code).toBeUndefined()
})

test("Drive sign-in: a return whose state does not match is refused as expired", async () => {
	await redirectToGoogle("pull")
	page.href = "https://finpoint.zectan.com/sync?code=oauth-code&state=wrong-state"

	const callback = takeDriveRedirectCallback()
	expect(callback?.code).toBeUndefined()
	expect(callback?.action).toBe("sync")
	expect(callback?.error).toContain("expired")
	expect(page.href).toBe("https://finpoint.zectan.com/sync")
})

test("Drive sign-in: a page without a sign-in return has nothing to resume", () => {
	page.href = "https://finpoint.zectan.com/sync?keep=1"

	expect(takeDriveRedirectCallback()).toBeNull()
	expect(page.href).toBe("https://finpoint.zectan.com/sync?keep=1")
})

test("Drive sign-in: declining on Google's page becomes a cancellation message", () => {
	page.href = "https://finpoint.zectan.com/sync?error=access_denied"

	expect(takeDriveRedirectCallback()).toEqual({
		action: "sync",
		error: "Google Drive connection was cancelled.",
	})
	expect(page.href).toBe("https://finpoint.zectan.com/sync")
})

test("Drive sign-in: completing a redirect exchanges the code in redirect mode and proves the sign-in lasts", async () => {
	expect(await completeDriveRedirect("returned-code")).toBe("fresh-token")

	expect(exchanges).toEqual([{ code: "returned-code", mode: "redirect" }])
	expect(wasVaultProven()).toBe(true)
})

test("Auth broker: exchanges a code for the /sync page in redirect mode, for the popup otherwise, and refuses an unknown mode", async () => {
	const sentToGoogle: string[] = []
	globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
		sentToGoogle.push(new URLSearchParams(String(init?.body)).get("redirect_uri") ?? "")
		return Response.json({ access_token: "tok", refresh_token: "ref", expires_in: 3600 })
	}) as typeof fetch
	const post = (body: object) =>
		exchange(
			new NextRequest("https://finpoint.zectan.com/api/auth/exchange", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: "https://finpoint.zectan.com",
					host: "finpoint.zectan.com",
				},
				body: JSON.stringify(body),
			}),
		)

	expect((await post({ code: "abc", mode: "redirect" })).status).toBe(200)
	expect((await post({ code: "def" })).status).toBe(200)
	expect((await post({ code: "ghi", mode: "evil" })).status).toBe(400)
	expect(sentToGoogle).toEqual(["https://finpoint.zectan.com/sync", "postmessage"])
})
