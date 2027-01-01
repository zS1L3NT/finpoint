// The page where a user lets an AI app in: who is asking, where access goes, and what they agree to. It is
// off on the site as it ships, so these tests serve the production bundle with a key and a fake Google.
import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import type { Page } from "@playwright/test"
import { expect, type Site, test } from "../support/mcp-page"
import { entrances, paintedTexts, restsThroughout } from "../support/painted"
import { PRODUCTION } from "../support/servers"
import { APP, askForTokens, codeForm, DOCUMENT, linkOf, newVerifier } from "../support/sign-in"

test.skip(!PRODUCTION, "What ships is the production bundle.")
test.beforeEach(({ site }) => {
	Object.assign(site.google, { isDeclined: false, documents: new Map([[APP.id, DOCUMENT]]) })
})

/** Opens the page as an AI app would, in a browser that has its own address. */
async function open(page: Page, site: Site, changes: Record<string, string | undefined> = {}) {
	await page.setExtraHTTPHeaders({ "x-forwarded-for": crypto.randomUUID() })
	const { verifier, challenge } = await newVerifier()
	await page.goto(`${site.origin}/connect?${linkOf(site.origin, challenge, changes)}`)
	return verifier
}
const question = (page: Page) => page.getByRole("heading", { name: "Connect an AI app?", level: 1 })
const refusal = (page: Page) =>
	page.getByRole("heading", { name: "Nothing was connected", level: 1 })
/** The address the app is sent to. Nothing answers there: only the request matters. */
const returned = async (page: Page, act: () => Promise<unknown>) => {
	const request = page.waitForRequest(sent => sent.url().startsWith(`${APP.redirect}?`))
	await act()
	return new URL((await request).url())
}
const agree = (page: Page) => page.getByRole("button", { name: "Agree and continue", exact: true })
const cancel = (page: Page) => page.getByRole("button", { name: "Cancel", exact: true })

test("Connect page: it names the address that gets access, the app's claim and the notice, and Agree gives the app a code", async ({
	page,
	site,
}) => {
	const verifier = await open(page, site)
	await expect(question(page)).toBeVisible()
	await expect(page.getByText("Continue only if you started this.")).toBeVisible()
	await expect(page).toHaveTitle("Connect an AI app · Finpoint")
	const details = page.getByRole("definition")
	await expect(details).toHaveText(["assistant.example", "“Assistant”"])
	await expect(
		page.getByText("An app can choose any name. Check the address above."),
	).toBeVisible()
	const notice = page.getByRole("region", { name: "What you agree to" })
	await expect(notice.getByRole("listitem")).toHaveText([
		"Finpoint's server reads your Drive backup to answer and never keeps it.",
		"What the assistant reads goes to the company that runs it.",
		"Assistants can add, change and delete your data.",
	])
	await expect(notice.getByText("AI assistants must be on in Settings.")).toBeVisible()
	await expect(notice.getByRole("link", { name: "Settings" })).toHaveAttribute(
		"href",
		"/settings",
	)

	const back = await returned(page, () => agree(page).click())
	expect(back.searchParams.get("state")).toBe("state-of-the-app")
	const code = back.searchParams.get("code") ?? ""
	const response = await askForTokens(site.origin, codeForm(site.origin, code, verifier))
	expect(response.status).toBe(200)
})

test("Connect page: Cancel, or declining at Google, goes back to the app with no code", async ({
	page,
	site,
}) => {
	const denied = { error: "access_denied", state: "state-of-the-app", iss: site.origin }
	await open(page, site)
	const cancelled = await returned(page, () => cancel(page).click())
	expect(Object.fromEntries(cancelled.searchParams)).toEqual(denied)
	site.google.isDeclined = true
	await open(page, site)
	const declined = await returned(page, () => agree(page).click())
	expect(Object.fromEntries(declined.searchParams)).toEqual(denied)
})

test("Connect page: an app on this device is said to be one that cannot be checked", async ({
	page,
	site,
}) => {
	site.google.documents.set(APP.id, { ...DOCUMENT, redirect_uris: ["http://localhost/callback"] })
	await open(page, site, { redirect_uri: "http://localhost:49152/callback" })
	await expect(page.getByRole("definition")).toHaveText([
		"localhost (this device)",
		"“Assistant”",
		"assistant.example",
	])
	await expect(
		page.getByText("Any program on this device can use this name. Finpoint cannot verify it."),
	).toBeVisible()
})

test("Connect page: a link that is not good shows a message, offers no Agree and goes nowhere", async ({
	page,
	site,
}) => {
	const attacker = "https://attacker.example/callback"
	for (const changes of [
		{ redirect_uri: attacker },
		{ client_id: "https://unknown.example/client.json" },
		{ code_challenge_method: "plain" },
	]) {
		await open(page, site, changes)
		await expect(refusal(page)).toBeVisible()
		await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toHaveCount(1)
		await expect(agree(page)).toHaveCount(0)
		expect(new URL(page.url()).origin).toBe(site.origin)
	}
	// Where a return from Google that is not this browser's ends up.
	await page.goto(`${site.origin}/api/mcp/callback?code=a&state=b`)
	await expect(page).toHaveURL(`${site.origin}/connect`)
	await expect(page.getByText("Start again from your AI app.")).toBeVisible()
})

test("Connect page: it works with the keyboard alone, and Cancel comes before Agree", async ({
	page,
	site,
}) => {
	await open(page, site)
	await expect(question(page)).toBeVisible()
	await page.keyboard.press("Tab")
	await expect(page.getByRole("link", { name: "Settings" })).toBeFocused()
	await page.keyboard.press("Tab")
	await expect(cancel(page)).toBeFocused()
	await page.keyboard.press("Tab")
	await expect(agree(page)).toBeFocused()
	const back = await returned(page, () => page.keyboard.press("Enter"))
	expect(back.searchParams.get("code")).not.toBeNull()
})

test("Connect page: another site cannot show it in a frame or agree for the user", async ({
	page,
	site,
}) => {
	const { challenge } = await newVerifier()
	const address = `${site.origin}/connect?${linkOf(site.origin, challenge)}`
	await open(page, site)
	await expect(question(page)).toBeVisible()
	// A page of another origin on this machine, since browsers keep public pages from framing one here.
	const attacker = createServer((_, response) => {
		response.writeHead(200, { "content-type": "text/html" })
		response.end(
			`<iframe src="${site.origin}/privacy"></iframe><iframe src="${address.replaceAll("&", "&amp;")}"></iframe>`,
		)
	}).listen(0, "127.0.0.1")
	await once(attacker, "listening")
	await page.goto(`http://127.0.0.1:${(attacker.address() as AddressInfo).port}/`)
	const framed = () =>
		page
			.frames()
			.slice(1)
			.map(frame => frame.url())
	await expect.poll(framed).toEqual([`${site.origin}/privacy`, "chrome-error://chromewebdata/"])

	const asked = site.google.asked.length
	const answer = await page.evaluate(
		url =>
			fetch(url, { method: "POST", credentials: "include", body: '{"link":"a"}' }).then(
				response => response.status,
				() => "blocked",
			),
		`${site.origin}/api/mcp/connect`,
	)
	expect(answer).toBe("blocked")
	expect(site.google.asked.length).toBe(asked)
	attacker.close()
})

test("Connect page: the sign-in address is not kept in the browser or sent to anyone else", async ({
	page,
	site,
}) => {
	const holding: string[] = []
	page.on("request", request => {
		const sent = `${request.url()} ${request.postData() ?? ""} ${request.headers().referer ?? ""}`
		if (sent.includes("state-of-the-app")) holding.push(new URL(request.url()).pathname)
	})
	await open(page, site)
	await expect(question(page)).toBeVisible()
	const kept = await page.evaluate(() =>
		JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
	)
	expect(kept).not.toContain("connect")
	const agreement = page.getByRole("region", { name: "What you agree to" })
	await agreement.getByRole("link", { name: "Settings" }).click()
	await expect(page.getByRole("heading", { name: "Settings", level: 2 })).toBeVisible()
	await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0)
	expect([...new Set(holding)].sort()).toEqual(["/api/mcp/connect", "/connect"])
})

test("Connect page: long names and addresses stay on the page, in both themes", async ({
	page,
	site,
}) => {
	const host = `${"sub-domain.".repeat(12)}assistant.example`
	const redirect = `https://${host}/callback`
	const id = `https://${host}/client.json`
	site.google.documents.set(id, {
		...DOCUMENT,
		client_id: id,
		client_name: "W".repeat(200),
		redirect_uris: [redirect],
	})
	for (const colorScheme of ["light", "dark"] as const) {
		await page.emulateMedia({ colorScheme })
		await open(page, site, { client_id: id, redirect_uri: redirect })
		await expect(page.getByText(host, { exact: true })).toBeVisible()
		const spare = await page.evaluate(
			() => document.documentElement.clientWidth - document.documentElement.scrollWidth,
		)
		expect(spare).toBeGreaterThanOrEqual(0)
	}
})

test("Connect page: the question comes in once, when its details arrive, and moves only without reduced motion", {
	tag: "@motion",
}, async ({ page, site }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		let release = () => undefined as void
		const held = new Promise<void>(resolve => {
			release = resolve
		})
		await page.route(`${site.origin}/api/mcp/connect`, async route => {
			await held
			await route.continue()
		})
		await open(page, site)
		await expect(page.getByText("Finpoint", { exact: true })).toBeVisible()
		await page.waitForTimeout(500)
		await expect(question(page)).toHaveCount(0)
		const samples = await paintedTexts(
			page,
			page,
			["Connect an AI app?", "Agree and continue"],
			async () => release(),
		)
		for (const sample of samples) {
			expect([sample.text, entrances(sample)]).toEqual([sample.text, 1])
			expect(sample.frames[0]?.opacity).toBeLessThan(0.5)
			expect(sample.frames.at(-1)?.opacity).toBe(1)
			expect(restsThroughout(sample)).toBe(reducedMotion === "reduce")
		}
		await page.unrouteAll()
	}
})
