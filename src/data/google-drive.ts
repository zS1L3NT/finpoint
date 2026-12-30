// Owns: Google Drive persistence in the user's own Drive: sign-in, tokens and the file calls.
// Invariants: nothing financial reaches our servers; a one-time sign-in code (popup, or a redirect
// in installed PWAs) goes to the /api/auth/* broker, and the lasting grant sits sealed in an
// httpOnly cookie, never in JS. Needs NEXT_PUBLIC_GOOGLE_CLIENT_ID.

import { CHANGE_FILE_PREFIX, changeFileName } from "@/core/change-files"
import { pathDataSettings } from "@/routes"

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
const DRIVE_FILENAME = "finpoint-backup.json"
const REDIRECT_STATE_KEY = "finpoint_drive_oauth"
const REDIRECT_STATE_TTL_MS = 10 * 60_000
const OAUTH_QUERY_KEYS = [
	"code",
	"state",
	"scope",
	"error",
	"error_description",
	"authuser",
	"prompt",
] as const

export type DriveAction = "sync" | "push" | "pull"

type PendingDriveRedirect = {
	action: DriveAction
	code?: string
	error?: string
}

type CodeResponse = {
	code?: string
	scope?: string
	error?: string
}

declare global {
	interface Window {
		google?: {
			accounts: {
				oauth2: {
					initCodeClient: (config: {
						client_id: string
						scope: string
						ux_mode: "popup"
						callback: (response: CodeResponse) => void
						error_callback?: (error: { type: string }) => void
					}) => { requestCode: () => void }
				}
			}
		}
	}
}

function googleClientId(): string {
	return process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? ""
}

export function isDriveConfigured(): boolean {
	return googleClientId().length > 0
}

let gsiPromise: Promise<void> | null = null
let cachedToken: { token: string; expiresAt: number } | null = null

export class AuthNeededError extends Error {
	constructor() {
		super("Google Drive needs reconnecting.")
		this.name = "AuthNeededError"
	}
}

export class AuthRedirectError extends Error {
	constructor() {
		super("Redirecting to Google sign-in.")
		this.name = "AuthRedirectError"
	}
}

class PopupBlockedError extends Error {
	constructor() {
		super("Google sign-in popup was blocked.")
		this.name = "PopupBlockedError"
	}
}

export function hasFreshDriveToken(): boolean {
	return !!cachedToken && Date.now() < cachedToken.expiresAt - 60_000
}

let vaultProven: boolean | null = null

/** Whether the last manual connect proved the vault round-trips. Null when
 * untested (offline) — only an explicit false means "didn't stick". */
export function wasVaultProven(): boolean | null {
	return vaultProven
}

function cacheToken(accessToken: string, expiresIn: number): string {
	cachedToken = { token: accessToken, expiresAt: Date.now() + expiresIn * 1000 }
	return accessToken
}

function isStandaloneApp(): boolean {
	if (typeof window === "undefined") return false
	return (
		(navigator as Navigator & { standalone?: boolean }).standalone === true ||
		window.matchMedia?.("(display-mode: standalone)").matches === true
	)
}

function startDriveRedirect(action: DriveAction): never {
	const clientId = googleClientId()
	if (!clientId) throw new Error("Google Drive is not set up yet (missing client ID).")
	const state = crypto.randomUUID()
	try {
		window.localStorage.setItem(
			REDIRECT_STATE_KEY,
			JSON.stringify({ state, action, startedAt: Date.now() }),
		)
	} catch {
		throw new Error("Could not start Google sign-in. Allow site storage and try again.")
	}
	const params = new URLSearchParams({
		client_id: clientId,
		redirect_uri: `${window.location.origin}${pathDataSettings()}`,
		response_type: "code",
		scope: DRIVE_SCOPE,
		access_type: "offline",
		prompt: "consent",
		include_granted_scopes: "true",
		state,
	})
	window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
	throw new AuthRedirectError()
}

export function takeDriveRedirectCallback(): PendingDriveRedirect | null {
	if (typeof window === "undefined") return null
	const url = new URL(window.location.href)
	if (!url.searchParams.has("code") && !url.searchParams.has("error")) return null

	const code = url.searchParams.get("code")
	const error = url.searchParams.get("error")
	const state = url.searchParams.get("state")

	for (const key of OAUTH_QUERY_KEYS) url.searchParams.delete(key)
	window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`)

	let stored: { state?: unknown; action?: unknown; startedAt?: unknown } | null = null
	try {
		const raw = window.localStorage.getItem(REDIRECT_STATE_KEY)
		window.localStorage.removeItem(REDIRECT_STATE_KEY)
		stored = raw
			? (JSON.parse(raw) as { state?: unknown; action?: unknown; startedAt?: unknown })
			: null
	} catch {
		stored = null
	}

	const action: DriveAction =
		stored?.action === "push" || stored?.action === "pull" ? stored.action : "sync"
	const validState =
		typeof stored?.state === "string" &&
		stored.state === state &&
		typeof stored.startedAt === "number" &&
		Date.now() - stored.startedAt < REDIRECT_STATE_TTL_MS

	if (error) {
		return {
			action,
			error:
				error === "access_denied"
					? "Google Drive connection was cancelled."
					: "Could not connect Google Drive.",
		}
	}
	if (!code || !validState) {
		return {
			action: "sync",
			error: "Google sign-in expired or opened in a different browser. Try connecting again.",
		}
	}
	return { action, code }
}

function loadGsi(): Promise<void> {
	if (typeof window === "undefined")
		return Promise.reject(new Error("Drive sync needs a browser."))
	if (window.google?.accounts?.oauth2) return Promise.resolve()
	if (!gsiPromise) {
		gsiPromise = new Promise((resolve, reject) => {
			const script = document.createElement("script")
			script.src = "https://accounts.google.com/gsi/client"
			script.async = true
			script.defer = true
			script.onload = () => resolve()
			script.onerror = () => {
				gsiPromise = null
				reject(
					new Error(
						"Could not load Google sign-in. Check your connection and try again.",
					),
				)
			}
			document.head.appendChild(script)
		})
	}
	return gsiPromise
}

let codeFlow: Promise<string> | null = null

async function requestDriveCode(): Promise<string> {
	const clientId = googleClientId()
	if (!clientId) throw new Error("Google Drive is not set up yet (missing client ID).")

	await loadGsi()
	const oauth2 = window.google?.accounts?.oauth2
	if (!oauth2) throw new Error("Could not load Google sign-in.")

	if (codeFlow) return codeFlow
	codeFlow = new Promise<string>((resolve, reject) => {
		const timer = window.setTimeout(
			() => reject(new Error("Google Drive connection timed out.")),
			120_000,
		)
		const done = (fn: () => void) => {
			window.clearTimeout(timer)
			fn()
		}
		const client = oauth2.initCodeClient({
			client_id: clientId,
			scope: DRIVE_SCOPE,
			ux_mode: "popup",
			callback: response => {
				if (!response.code) {
					done(() => reject(new Error("Google Drive connection was cancelled.")))
					return
				}
				done(() => resolve(response.code as string))
			},
			error_callback: error => {
				if (error.type === "popup_failed_to_open") {
					done(() => reject(new PopupBlockedError()))
					return
				}
				done(() => reject(new Error("Google Drive connection was cancelled.")))
			},
		})
		client.requestCode()
	})
	try {
		return await codeFlow
	} finally {
		codeFlow = null
	}
}

async function exchangeDriveCode(code: string, mode: "popup" | "redirect"): Promise<string> {
	const response = await fetch("/api/auth/exchange", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ code, mode }),
	})
	const parsed = (await response.json().catch(() => null)) as {
		access_token?: string
		expires_in?: number
		message?: string
		error?: string
	} | null
	if (!response.ok || !parsed?.access_token) {
		throw new Error(parsed?.message ?? parsed?.error ?? "Could not connect Google Drive.")
	}
	const token = cacheToken(parsed.access_token, parsed.expires_in ?? 3600)
	if (typeof navigator !== "undefined" && navigator.onLine) {
		const probe = await fetch("/api/auth/token", { method: "POST" }).catch(() => null)
		vaultProven = !!probe?.ok
	}
	return token
}

export async function completeDriveRedirect(code: string): Promise<string> {
	vaultProven = null
	if (typeof navigator !== "undefined" && !navigator.onLine) {
		throw new Error("You're offline - reconnect to sync with Google Drive.")
	}
	return exchangeDriveCode(code, "redirect")
}

export async function ensureDriveToken(action: DriveAction = "sync"): Promise<string> {
	if (hasFreshDriveToken() && cachedToken) return cachedToken.token
	vaultProven = null

	if (typeof navigator !== "undefined" && !navigator.onLine) {
		throw new Error("You're offline - reconnect to sync with Google Drive.")
	}
	try {
		return await ensureDriveTokenSilent()
	} catch (cause) {
		if (!(cause instanceof AuthNeededError)) throw cause
	}

	// Installed PWAs (especially iOS/iPadOS Home Screen apps) block popups or drop
	// window.opener across the standalone boundary; redirect in the same window instead.
	if (isStandaloneApp()) startDriveRedirect(action)

	let code: string
	try {
		code = await requestDriveCode()
	} catch (cause) {
		if (cause instanceof PopupBlockedError) startDriveRedirect(action)
		throw cause
	}
	return exchangeDriveCode(code, "popup")
}

export async function ensureDriveTokenSilent(): Promise<string> {
	if (hasFreshDriveToken() && cachedToken) return cachedToken.token

	const response = await fetch("/api/auth/token", { method: "POST" }).catch(() => null)
	const parsed = (await response?.json().catch(() => null)) as {
		access_token?: string
		expires_in?: number
	} | null
	if (!response?.ok || !parsed?.access_token) throw new AuthNeededError()
	return cacheToken(parsed.access_token, parsed.expires_in ?? 3600)
}

/** Ends the sign-in cookie. Throws when it may survive, so callers keep the connection. */
export async function disconnectDrive(): Promise<void> {
	const response = await fetch("/api/auth/logout", { method: "POST" })
	if (!response.ok) throw new Error("Could not sign out of Google.")
	cachedToken = null
}

export type DriveFileMeta = { id: string; modifiedTime: string; size?: string }

let clockSkewMs = 0

/** Device clock minus true time, learned from Google's Date header. */
export function getClockSkewMs(): number {
	return clockSkewMs
}

/** The time now by Google's clock, as an ISO timestamp. */
export const driveTime = () => new Date(Date.now() - clockSkewMs).toISOString()

async function driveResponse(path: string, token: string, init?: RequestInit) {
	const response = await fetch(`https://www.googleapis.com${path}`, {
		...init,
		headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
	})
	const serverDate = response.headers.get("date")
	if (serverDate) {
		const skew = Date.now() - Date.parse(serverDate)
		clockSkewMs = Number.isFinite(skew) && Math.abs(skew) > 30_000 ? skew : 0
	}
	if (response.status === 401) refuseToken()
	return response
}

function refuseToken(): never {
	cachedToken = null
	throw new Error("Google Drive needs reconnecting - connect again and retry.")
}

async function driveFetch(path: string, token: string, init?: RequestInit) {
	const response = await driveResponse(path, token, init)
	if (response.status === 403) refuseToken()
	if (!response.ok) throw new Error("Google Drive request failed.")
	return response
}

export async function findBackupFile(token: string): Promise<DriveFileMeta | null> {
	const query = encodeURIComponent(
		`name = '${DRIVE_FILENAME}' and 'appDataFolder' in parents and trashed = false`,
	)
	const response = await driveFetch(
		`/drive/v3/files?q=${query}&spaces=appDataFolder&fields=files(id,modifiedTime,size)&pageSize=1`,
		token,
	)
	const parsed = (await response.json()) as { files?: DriveFileMeta[] }
	return parsed.files?.[0] ?? null
}

export async function downloadBackupFile(token: string, id: string): Promise<string> {
	const response = await driveFetch(`/drive/v3/files/${id}?alt=media`, token)
	return response.text()
}

function multipartUpload(metadata: { name: string; parents: string[] }, text: string): RequestInit {
	const boundary = `finpoint-${crypto.randomUUID()}`
	return {
		method: "POST",
		headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
		body:
			`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
			`--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`,
	}
}

const SAVED_FIELDS = "id,modifiedTime,size"

export async function uploadBackupFile(
	token: string,
	text: string,
	existingId?: string | null,
): Promise<DriveFileMeta> {
	if (existingId) {
		const response = await driveFetch(
			`/upload/drive/v3/files/${existingId}?uploadType=media&fields=${SAVED_FIELDS}`,
			token,
			{ method: "PATCH", headers: { "Content-Type": "application/json" }, body: text },
		)
		return (await response.json()) as DriveFileMeta
	}
	const response = await driveFetch(
		`/upload/drive/v3/files?uploadType=multipart&fields=${SAVED_FIELDS}`,
		token,
		multipartUpload({ name: DRIVE_FILENAME, parents: ["appDataFolder"] }, text),
	)
	return (await response.json()) as DriveFileMeta
}

export async function getFileMeta(token: string, id: string): Promise<DriveFileMeta> {
	const response = await driveFetch(`/drive/v3/files/${id}?fields=${SAVED_FIELDS}`, token)
	return (await response.json()) as DriveFileMeta
}

export type ChangeFile = {
	/** Drive's id of the file, not the change's. */
	id: string
	name: string
	savedAt: string
	bytes: number
	/** When a device was first about to apply it. */
	claimedAt: string | null
}

/** A change file's response, or null once the file is gone. */
async function changeFetch(path: string, token: string, init?: RequestInit) {
	const response = await driveResponse(path, token, init)
	if (response.status === 404) return null
	if (!response.ok) throw new Error("Google Drive request failed.")
	return response
}

type ListedFile = {
	id: string
	name?: string
	createdTime?: string
	size?: string
	appProperties?: { claimed_at?: string }
}

/** Every change file, oldest first. */
export async function listChangeFiles(token: string): Promise<ChangeFile[]> {
	const query = encodeURIComponent(
		`name contains '${CHANGE_FILE_PREFIX}' and 'appDataFolder' in parents and trashed = false`,
	)
	const fields = "nextPageToken,files(id,name,createdTime,size,appProperties)"
	const listed: ListedFile[] = []
	let page = ""
	do {
		const response = await changeFetch(
			`/drive/v3/files?q=${query}&spaces=appDataFolder&orderBy=createdTime&fields=${fields}&pageSize=1000${page}`,
			token,
		)
		if (!response) throw new Error("Google Drive request failed.")
		const body = (await response.json()) as { files?: ListedFile[]; nextPageToken?: string }
		listed.push(...(body.files ?? []))
		page = body.nextPageToken ? `&pageToken=${encodeURIComponent(body.nextPageToken)}` : ""
	} while (page)
	return listed.flatMap(({ id, name, createdTime, size, appProperties }) =>
		name && createdTime && name.startsWith(CHANGE_FILE_PREFIX)
			? [
					{
						id,
						name,
						savedAt: createdTime,
						bytes: Number(size ?? 0),
						claimedAt: appProperties?.claimed_at ?? null,
					},
				]
			: [],
	)
}

/** Adds a change file beside the backup. */
export async function createChangeFile(token: string, changeId: string, text: string) {
	await changeFetch(
		"/upload/drive/v3/files?uploadType=multipart",
		token,
		multipartUpload({ name: changeFileName(changeId), parents: ["appDataFolder"] }, text),
	)
}

/** A change file's text, or null once the file is gone. */
export async function readChangeFile(token: string, id: string): Promise<string | null> {
	return (await changeFetch(`/drive/v3/files/${id}?alt=media`, token))?.text() ?? null
}

/** Marks a change file as about to be applied. False once the file is gone. */
export async function claimChangeFile(token: string, id: string) {
	const appProperties = { claimed_at: driveTime() }
	const response = await changeFetch(`/drive/v3/files/${id}?fields=id`, token, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ appProperties }),
	})
	return response !== null
}

/** Deletes a change file for good: Drive's app folder has no trash. */
export async function deleteChangeFile(token: string, id: string): Promise<void> {
	await changeFetch(`/drive/v3/files/${id}`, token, { method: "DELETE" })
}
