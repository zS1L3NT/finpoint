// AI assistants on a site that offers them: the Settings card in each state, the switch it writes to the user's
// Drive, Disconnect on the Data page, the hint on /connect, and what the privacy page and Terms then say. These
// tests serve the bundle built with the key; the site as it ships shows none of this (last test).
import type { Page } from "@playwright/test"
import { NOTICE_VERSION, readSwitch, turnedOn } from "@/core/assistants"
import { changeFileName, EMPTY_LOG } from "@/core/change-files"
import { IDS } from "../fixtures"
import { type Account, expect, routeGoogle, synced, test } from "../support/assistants-page"
import { NOW, seed } from "../support/browser"
import { signedInClient } from "../support/mcp-client"
import { SITE_KEY } from "../support/mcp-site"
import { expectModalMotion } from "../support/modal-motion"
import { storedRows } from "../support/record-editing"
import { APP_URL } from "../support/servers"
import { APP, DOCUMENT, linkOf, newVerifier } from "../support/sign-in"

const ADDRESS = "https://finpoint.zectan.com/api/mcp"
const FIRST = "3f0c0a52-6a3e-4b0c-9d55-0c5a7a4f8e11"
const newSwitch = (changes: object = {}) =>
	JSON.stringify({
		...turnedOn(FIRST, "2026-10-01T00:00:00.000Z", "Asia/Singapore"),
		...changes,
	})
const connectionOf = ({ connection }: Account) => {
	const state = readSwitch(connection)
	return state.kind === "on" ? state.settings.connection_id : state.kind
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const agreement = (page: Page) => page.getByRole("alertdialog", { name: "Turn on AI assistants?" })
const turningOff = (page: Page) =>
	page.getByRole("alertdialog", { name: "Turn off AI assistants?" })
const disconnecting = (page: Page) =>
	page.getByRole("alertdialog", { name: "Disconnect Google Drive?" })
const address = (page: Page) => page.getByLabel("MCP server address", { exact: true })
const isOff = async (page: Page) => {
	await expect(page.getByText("Off", { exact: true })).toBeVisible()
	await expect(button(page, "Turn on")).toBeVisible()
}
const isOn = (page: Page) => expect(address(page)).toHaveValue(ADDRESS)
/** Neither answer shows, and neither can be acted on. */
async function saysNeither(page: Page) {
	for (const name of ["Turn on", "Turn off"]) await expect(button(page, name)).toHaveCount(0)
	await expect(address(page)).toHaveCount(0)
	for (const badge of ["On", "Off"])
		await expect(page.getByText(badge, { exact: true })).toHaveCount(0)
}

async function openSettings(page: Page) {
	await seed(page, synced())
	await page.goto("/settings")
}

test("AI assistants card: turning on shows the notice, writes the switch only on Agree, and turning off deletes it", async ({
	page,
	account,
}) => {
	await openSettings(page)
	await isOff(page)
	await button(page, "Turn on").click()
	await expect(agreement(page).getByRole("listitem")).toHaveText([
		"Finpoint's server reads your Drive backup to answer and never keeps it.",
		"What the assistant reads goes to the company that runs it.",
		"Assistants can add, change and delete your data.",
	])
	await agreement(page).getByRole("button", { name: "Cancel" }).click()
	await expect(agreement(page)).toHaveCount(0)
	await expect(button(page, "Turn on")).toBeFocused()
	expect(account.connection).toBeNull()

	await button(page, "Turn on").click()
	await agreement(page).getByRole("button", { name: "Agree" }).click()
	await expect(page.getByText("AI assistants turned on.", { exact: true })).toBeVisible()
	await isOn(page)
	await expect(page.getByText(/AI change/)).toHaveCount(0)
	const first = connectionOf(account)
	const state = readSwitch(account.connection)
	expect(state.kind === "on" && state.settings.time_zone).toBe("Asia/Singapore")

	await button(page, "Turn off").click()
	await expect(turningOff(page)).toContainText("Every connected AI app is disconnected")
	await turningOff(page).getByRole("button", { name: "Cancel" }).click()
	// Until it has closed, the dialog's own Turn off is the one a click finds.
	await expect(turningOff(page)).toHaveCount(0)
	await expect(button(page, "Turn off")).toBeFocused()
	expect(connectionOf(account)).toBe(first)
	await button(page, "Turn off").click()
	await turningOff(page).getByRole("button", { name: "Turn off" }).click()
	await expect(page.getByText("AI assistants turned off.", { exact: true })).toBeVisible()
	await isOff(page)
	expect(account.connection).toBeNull()

	await button(page, "Turn on").click()
	await agreement(page).getByRole("button", { name: "Agree" }).click()
	await isOn(page)
	expect(connectionOf(account)).not.toBe(first)
})

test("AI assistants card: it works with the keyboard alone, and copies the address", async ({
	page,
	context,
	account,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"])
	await openSettings(page)
	await button(page, "Turn on").focus()
	await page.keyboard.press("Enter")
	const cancel = agreement(page).getByRole("button", { name: "Cancel" })
	await expect(cancel).toBeFocused()
	await page.keyboard.press("Escape")
	await expect(button(page, "Turn on")).toBeFocused()
	await page.keyboard.press("Enter")
	await expect(cancel).toBeFocused()
	await page.keyboard.press("Tab")
	await page.keyboard.press("Enter")
	await isOn(page)
	// The dialog keeps focus until it has closed.
	await expect(agreement(page)).toHaveCount(0)
	expect(connectionOf(account)).toMatch(/-/)
	await address(page).focus()
	await page.keyboard.press("Tab")
	await expect(button(page, "Copy")).toBeFocused()
	await page.keyboard.press("Enter")
	await expect(page.getByText("Address copied.", { exact: true })).toBeVisible()
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ADDRESS)
})

test("AI assistants card: without Drive sync it only leads to Data", async ({ page, account }) => {
	account.connection = newSwitch()
	await page.goto("/settings")
	await expect(page.getByText("Connect Google Drive in Data first.")).toBeVisible()
	await saysNeither(page)
	await page.getByRole("main").getByRole("link", { name: "Data", exact: true }).click()
	await expect(page).toHaveURL("/sync")
})

test("AI assistants card: signed out, offline or with Drive failing it says so, and never On or Off", async ({
	page,
	context,
	site,
	account,
}) => {
	account.connection = newSwitch()
	account.isSignedIn = false
	await openSettings(page)
	await expect(
		page.getByText("Google sign-in expired. Reconnect in Data to check status."),
	).toBeVisible()
	await saysNeither(page)

	account.isSignedIn = true
	site.google.set({ fault: ({ path }) => (path.includes("finpoint-mcp") ? 500 : undefined) })
	await page.reload()
	await expect(
		page.getByText("Status could not be checked. Google Drive request failed."),
	).toBeVisible()
	await saysNeither(page)
	site.google.set({ fault: () => undefined })
	await button(page, "Try again").click()
	await isOn(page)

	await context.setOffline(true)
	await expect(page.getByText("Status cannot be checked while you're offline.")).toBeVisible()
	await saysNeither(page)
	await context.setOffline(false)
	await isOn(page)
})

test("AI assistants card: a failed Agree or Turn off says so and shows what Drive holds", async ({
	page,
	site,
	account,
}) => {
	await openSettings(page)
	const failing = (method: string) =>
		site.google.set({ fault: seen => (seen.method === method ? 500 : undefined) })
	failing("POST")
	await button(page, "Turn on").click()
	await agreement(page).getByRole("button", { name: "Agree" }).click()
	await expect(page.getByText("Google Drive request failed.", { exact: true })).toBeVisible()
	await isOff(page)
	expect(account.connection).toBeNull()

	account.connection = newSwitch()
	failing("DELETE")
	await page.reload()
	await button(page, "Turn off").click()
	await turningOff(page).getByRole("button", { name: "Turn off" }).click()
	await expect(page.getByText("Google Drive request failed.", { exact: true })).toBeVisible()
	await isOn(page)
})

test("AI assistants card: an earlier notice or an unreadable switch asks again, and agreeing makes a new connection", async ({
	page,
	account,
}) => {
	const cases = [
		{
			connection: newSwitch({ notice_version: NOTICE_VERSION - 1 }),
			name: "Review and turn on",
		},
		{ connection: "{", name: "Turn on again" },
	]
	for (const { connection, name } of cases) {
		account.connection = connection
		await openSettings(page)
		await expect(page.getByText("so assistants stopped.")).toBeVisible()
		await saysNeither(page)
		await button(page, name).click()
		await agreement(page).getByRole("button", { name: "Agree" }).click()
		await isOn(page)
		expect([FIRST, "outdated", "unreadable"]).not.toContain(connectionOf(account))
	}
})

test("AI assistants card: another tab's change shows on returning, and a stale Turn on keeps the connection", async ({
	page,
	context,
	account,
}) => {
	await openSettings(page)
	await isOff(page)
	const other = await context.newPage()
	await other.goto("/settings")
	await button(other, "Turn on").click()
	await agreement(other).getByRole("button", { name: "Agree" }).click()
	await isOn(other)
	const connection = connectionOf(account)

	await isOff(page)
	await button(page, "Turn on").click()
	await agreement(page).getByRole("button", { name: "Agree" }).click()
	await isOn(page)
	expect(connectionOf(account)).toBe(connection)

	await button(page, "Turn off").click()
	await turningOff(page).getByRole("button", { name: "Turn off" }).click()
	await isOff(page)
	await other.evaluate(() => window.dispatchEvent(new Event("focus")))
	await isOff(other)
})

const at = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

test("AI assistants card: it counts the changes waiting and lists the latest that were refused, in both themes", async ({
	page,
	account,
}) => {
	account.connection = newSwitch()
	const ids = [0, 1].map(i => `00000000-0000-4000-8000-00000000000${i}`)
	for (const id of ids)
		account.changes.push({ id, name: changeFileName(id), createdTime: at(1), text: "{}" })
	const data = synced()
	data.stores.meta?.push(
		// Paused, so the changes stay where they are.
		{ key: "drive_sync_paused", value: "1" },
		{
			key: "change_log",
			value: JSON.stringify({
				...EMPTY_LOG,
				refused: [
					{
						id: FIRST,
						time: at(90),
						operation: "record.update",
						message: `This Record was changed in Finpoint first, so Finpoint's version was kept. ${"W".repeat(200)}`,
						// Google's clock, which the fake takes from this machine, decides what is too old to list.
						refused_at: new Date().toISOString(),
					},
				],
				state: "synced",
				unsent: [],
			}),
		},
	)
	await seed(page, data)
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme })
		await page.goto("/settings")
		await expect(page.getByText("2 AI changes apply on the next sync.")).toBeVisible()
		const refused = page.getByRole("region", { name: "Changes not applied" })
		await expect(refused.getByRole("listitem")).toHaveText([
			/^Edit Record.*This Record was changed in Finpoint first/,
		])
		const spare = await page.evaluate(
			() => document.documentElement.clientWidth - document.documentElement.scrollWidth,
		)
		expect(spare).toBeGreaterThanOrEqual(0)
	}
	await button(page, "Turn off").click()
	await expect(turningOff(page)).toContainText("The 2 AI changes waiting will still be applied.")
})

test("Google Drive card: Disconnect warns that assistants stop only while they are on, and turns them off first", async ({
	page,
	account,
}) => {
	account.connection = newSwitch()
	await seed(page, synced())
	await page.goto("/sync")
	await button(page, "Disconnect").click()
	await expect(disconnecting(page)).toContainText("This turns off AI assistants too.")
	await disconnecting(page).getByRole("button", { name: "Cancel" }).click()
	await expect(button(page, "Disconnect")).toBeFocused()
	expect([connectionOf(account), account.signedOutWith]).toEqual([FIRST, null])
	await button(page, "Disconnect").click()
	await disconnecting(page).getByRole("button", { name: "Disconnect" }).click()
	await expect(page.getByText("Google Drive disconnected on this device.")).toBeVisible()
	expect(account.signedOutWith).toEqual({ connection: null })

	Object.assign(account, { isSignedIn: true, signedOutWith: null })
	await seed(page, synced())
	await page.goto("/sync")
	await button(page, "Disconnect").click()
	await expect(page.getByText("Google Drive disconnected on this device.")).toBeVisible()
	await expect(disconnecting(page)).toHaveCount(0)
	expect(account.signedOutWith).toEqual({ connection: null })
})

test("Connect page: it warns before Google when this browser's account has assistants off, and only then", async ({
	page,
	site,
	account,
}) => {
	site.google.google.documents.set(APP.id, DOCUMENT)
	const { challenge } = await newVerifier()
	const warning = page.getByText(
		"AI assistants are off for this browser's account. Turn them on in Settings.",
	)
	const usual = page.getByText("AI assistants must be on in Settings.")
	const open = async () => {
		await page.goto(`/connect?${linkOf(site.origin, challenge)}`)
		await expect(button(page, "Agree and continue")).toBeEnabled()
	}
	await open()
	await expect(warning).toBeVisible()
	account.connection = newSwitch()
	const checked = page.waitForResponse(response => response.url().includes("alt=media"))
	await open()
	await checked
	await expect(usual).toBeVisible()
	await expect(warning).toHaveCount(0)
	account.connection = null
	account.isSignedIn = false
	const refused = page.waitForResponse("**/api/auth/token")
	await open()
	await refused
	await expect(usual).toBeVisible()
	await expect(warning).toHaveCount(0)
})

test("Privacy Policy and Terms: a site with assistants says what they receive, and that its server sees data only for them", async ({
	page,
}) => {
	await page.goto("/privacy")
	const main = page.getByRole("main")
	await expect(main.getByRole("heading", { name: "AI assistants (optional)" })).toBeVisible()
	await expect(main).toContainText("It passes through Finpoint's server only if you turn on")
	await expect(main).toContainText("__Host-finpoint_connect_state")
	await expect(main).not.toContainText("It is never sent to Finpoint's server")
	await expect(main).not.toContainText("never passes through our server at all")
	await page.goto("/terms")
	await expect(main.getByRole("heading", { name: "AI assistants", exact: true })).toBeVisible()
})

test("AI assistants: turned on in Settings, a real client's new Record waits, syncs into Records, and turning off refuses its next call", async ({
	page,
	site,
	account,
}) => {
	test.setTimeout(120_000)
	account.file = null
	site.google.google.documents.set(APP.id, DOCUMENT)
	await expect(signedInClient(site.url, "token")).rejects.toThrow("turned off in Finpoint")

	await page.goto("/sync")
	await button(page, "Connect Google Drive").click()
	await expect(page.getByText("Saved data to your Drive.")).toBeVisible()
	await page.goto("/settings")
	await button(page, "Turn on").click()
	await agreement(page).getByRole("button", { name: "Agree" }).click()
	await isOn(page)

	// Paused, so that the change is seen waiting.
	await page.goto("/sync")
	await button(page, "Pause").click()
	const app = await signedInClient(site.url, "token")
	const made = await app.call("create_record", {
		title: "Made by an assistant",
		amount: -12.5,
		datetime: "2026-10-14T09:00",
		category_id: IDS.categories.dining,
	})
	expect(made.isError).toBe(false)
	await page.goto("/settings")
	await expect(page.getByText("1 AI change applies on the next sync.")).toBeVisible()
	expect((await storedRows(page, "records")).length).toBe(15)

	await page.goto("/sync")
	await button(page, "Resume").click()
	await expect.poll(async () => (await storedRows(page, "records")).length).toBe(16)
	await page.goto("/records?search=Made+by+an+assistant")
	await expect(
		page.getByRole("link", { name: "Open Made by an assistant" }).filter({ visible: true }),
	).toBeVisible()
	await page.goto("/settings")
	await expect(page.getByText(/AI change/)).toHaveCount(0)

	await button(page, "Turn off").click()
	await turningOff(page).getByRole("button", { name: "Turn off" }).click()
	await isOff(page)
	expect((await app.call("workspace_info")).text).toContain("turned off in Finpoint")
	await app.close()
	expect(account.connection).toBeNull()
	expect(site.output.join("")).not.toMatch(/mcp:|Made by an assistant/)
})

test("AI assistants: the key is in nothing the browser is sent, and a site without it shows no card and the old wording", async ({
	page,
	site,
	context,
	account,
	request,
}) => {
	const sent: Promise<string>[] = []
	page.on("response", response => {
		if (response.url().startsWith(site.origin)) sent.push(response.text().catch(() => ""))
	})
	for (const path of ["/settings", "/sync", "/privacy", "/connect"]) {
		await page.goto(path)
		await page.waitForLoadState("networkidle")
		sent.push((await request.get(path)).text())
	}
	const texts = await Promise.all(sent)
	expect(texts.some(text => text.includes(ADDRESS))).toBe(true)
	expect(texts.filter(text => text.toLowerCase().includes(SITE_KEY))).toEqual([])

	account.connection = newSwitch()
	await routeGoogle(context, site.google, account)
	await page.goto(`${APP_URL}/settings`)
	await expect(page.getByText("Suggestion accuracy", { exact: true })).toBeVisible()
	await expect(page.getByText(/AI assistants/)).toHaveCount(0)
	await page.goto(`${APP_URL}/privacy`)
	await expect(page.getByRole("main")).toContainText("It is never sent to Finpoint's server.")
	await expect(page.getByText(/AI assistants|AI apps?/)).toHaveCount(0)
	await page.goto(`${APP_URL}/terms`)
	await expect(page.getByRole("main")).toContainText("Google (Drive sync and sign-in) and the")
	await expect(page.getByText(/AI assistants|AI apps?/)).toHaveCount(0)
})

test("AI assistants agreement: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/assistants-agreement.tsx" },
}, async ({ page }) => {
	await openSettings(page)
	await expectModalMotion(page, agreement(page), {
		open: () => button(page, "Turn on").click(),
		close: () => agreement(page).getByRole("button", { name: "Cancel" }).click(),
	})
})

test("Turn off AI assistants: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/assistants-off-confirmation.tsx",
	},
}, async ({ page, account }) => {
	account.connection = newSwitch()
	await openSettings(page)
	await expectModalMotion(page, turningOff(page), {
		open: () => button(page, "Turn off").click(),
		close: () => turningOff(page).getByRole("button", { name: "Cancel" }).click(),
	})
})

test("Drive disconnect confirmation: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/drive-disconnect-confirmation.tsx",
	},
}, async ({ page, account }) => {
	account.connection = newSwitch()
	await seed(page, synced())
	await page.goto("/sync")
	await expectModalMotion(page, disconnecting(page), {
		open: () => button(page, "Disconnect").click(),
		close: () => disconnecting(page).getByRole("button", { name: "Cancel" }).click(),
	})
})
