// The Playwright `test` for a site with AI assistants on offer: each worker serves the bundle built with the
// key, and the browser's own Drive requests go to the same fake Google as the MCP server's.
import type { BrowserContext } from "@playwright/test"
import { type Fixture, fixture } from "../fixtures"
import { assistantsBuild } from "./assistants-build"
import { test as base, expect } from "./browser"
import { driveServer, driveUser } from "./drive-server"
import { mcpSite } from "./mcp-site"

export { expect }

type Google = Awaited<ReturnType<typeof driveServer>>

export type AssistantsSite = { origin: string; url: string; output: string[]; google: Google }

/** This browser's own account: its folder in Drive, and its sign-in at Finpoint. */
export type Account = ReturnType<typeof driveUser> & {
	isSignedIn: boolean
	/** Whether the browser asked to be signed out, and what of the switch was left by then. */
	signedOutWith: { connection: string | null } | null
}

export const ACCOUNT = "token"

/** Sends the browser's requests for Google and the sign-in broker to the fakes. */
export async function routeGoogle(context: BrowserContext, google: Google, account: Account) {
	await context.addInitScript(() => {
		;(globalThis as unknown as { process: unknown }).process = {
			env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "finpoint-test-client" },
		}
	})
	await context.route("**/api/auth/token", route =>
		account.isSignedIn
			? route.fulfill({ json: { access_token: ACCOUNT, expires_in: 3600 } })
			: route.fulfill({ status: 401, json: { error: "unauthorized" } }),
	)
	await context.route("**/api/auth/logout", route => {
		account.signedOutWith = { connection: account.connection }
		account.isSignedIn = false
		return route.fulfill({ json: { ok: true } })
	})
	await context.route(/^https:\/\/[^/]*(google|gstatic|googleapis)[^/]*\//, async route => {
		const request = route.request()
		const { hostname, pathname, search } = new URL(request.url())
		if (hostname !== "www.googleapis.com") return route.abort()
		const answer = await fetch(`${google.origin}${pathname}${search}`, {
			method: request.method(),
			headers: { authorization: request.headers().authorization ?? "" },
			body: request.postData() ?? undefined,
		}).catch(() => null)
		if (!answer) return route.abort()
		await route
			.fulfill({
				status: answer.status,
				headers: {
					"access-control-allow-origin": "*",
					"access-control-expose-headers": "date",
					date: answer.headers.get("date") ?? "",
				},
				body: await answer.text(),
			})
			.catch(() => undefined)
	})
}

/** The populated workspace, last synced to Drive an hour before now. */
export const synced = (): Fixture =>
	fixture("populated", {
		meta: [
			...(fixture("populated").stores.meta ?? []),
			{ key: "drive_file_id", value: "backup" },
			{ key: "drive_last_sync_at", value: "2026-10-15T03:00:00.000Z" },
			{ key: "drive_remote_time", value: "2026-10-15T02:00:00.000Z" },
		],
	})

export const test = base.extend<{ account: Account }, { site: AssistantsSite }>({
	site: [
		// biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's needs from this pattern.
		async ({}, use) => {
			const google = await driveServer(new Map())
			const { origin, url, output, stop } = await mcpSite(
				google.origin,
				{},
				await assistantsBuild(),
			)
			await use({ origin, url, output, google })
			await stop()
			await google.close()
		},
		{ scope: "worker", timeout: 240_000 },
	],
	baseURL: ({ site }, use) => use(site.origin),
	account: [
		async ({ context, site }, use) => {
			const account = Object.assign(driveUser("{}"), {
				connection: null,
				isSignedIn: true,
				signedOutWith: null,
			})
			site.google.reset()
			site.google.users.set(ACCOUNT, account)
			await routeGoogle(context, site.google, account)
			await use(account)
		},
		{ auto: true },
	],
})
