// Signing an AI app in to the MCP server: what gets it tokens, and everything that must not.
import { afterEach, expect, setSystemTime, test } from "bun:test"
import { createHash, hkdfSync } from "node:crypto"
import { EncryptJWT } from "jose"
import { openSite } from "@/mcp/access"
import { type DriveUser, driveUser } from "../support/drive-server"
import { KEY, mcpEndpoint } from "../support/mcp"
import { MUST_SIGN_IN, mcpClient } from "../support/mcp-client"
import {
	APP,
	askForTokens,
	browser,
	codeFor,
	codeForm,
	linkOf,
	newVerifier,
	refreshForm,
	type Tokens,
} from "../support/sign-in"

const mcp = mcpEndpoint()
afterEach(() => {
	setSystemTime()
})

const google = () => mcp.drive().google
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const later = (ms: number) => setSystemTime(new Date(Date.now() + ms))

function addUser(account = "token") {
	const user = driveUser('{"app":"finpoint"}')
	mcp.users.set(account, user)
	return user
}
/** An app whose document is `changes` over a good one. */
function addApp(changes: object = {}) {
	google().documents.set(APP.id, {
		client_id: APP.id,
		client_name: APP.name,
		redirect_uris: [APP.redirect],
		...changes,
	})
}
/** What the token endpoint says: its status and error, or "tokens". */
async function said(fields: Record<string, string | undefined>) {
	const response = await askForTokens(mcp.origin(), fields)
	const body = await response.json()
	return [response.status, response.ok ? "tokens" : body.error]
}
const newCode = (account = "token") => codeFor(mcp.origin(), google(), account)
const swap = ({ code, verifier }: { code: string; verifier: string }) =>
	codeForm(mcp.origin(), code, verifier)
const refresh = ({ refresh_token }: Pick<Tokens, "refresh_token">) =>
	refreshForm(mcp.origin(), refresh_token)
const refreshed = async (tokens: Tokens): Promise<Tokens> =>
	(await askForTokens(mcp.origin(), refresh(tokens))).json()
/** What a request to the MCP endpoint answers with this access token. */
const statusWith = async (access: string, headers: Record<string, string> = {}) =>
	(
		await fetch(mcp.url(), {
			method: "POST",
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				authorization: `Bearer ${access}`,
				...headers,
			},
		})
	).status

test("MCP discovery: a 401 leads to both documents, which name one server and one way to sign in", async () => {
	const { headers } = await fetch(mcp.url(), { method: "POST" })
	const challenge = headers.get("www-authenticate") ?? ""
	const origin = mcp.origin()
	const address = `${origin}/.well-known/oauth-protected-resource/api/mcp`
	expect(challenge).toBe(`Bearer resource_metadata="${address}", scope="finpoint"`)
	expect(await (await fetch(address)).json()).toEqual({
		resource: `${origin}/api/mcp`,
		authorization_servers: [origin],
		scopes_supported: ["finpoint"],
		resource_name: "Finpoint",
	})
	const server = await fetch(`${origin}/.well-known/oauth-authorization-server`)
	expect(await server.json()).toEqual({
		issuer: origin,
		authorization_endpoint: `${origin}/connect`,
		token_endpoint: `${origin}/api/mcp/token`,
		response_types_supported: ["code"],
		grant_types_supported: ["authorization_code", "refresh_token"],
		code_challenge_methods_supported: ["S256"],
		token_endpoint_auth_methods_supported: ["none"],
		client_id_metadata_document_supported: true,
		authorization_response_iss_parameter_supported: true,
		scopes_supported: ["finpoint"],
	})
})

test("MCP discovery: on the site itself the address is Finpoint's own, whatever host a request names", async () => {
	for (const value of [
		"",
		"https://127.0.0.1:1",
		"http://127.0.0.1.example.com:80",
		"http://127.0.0.1:80.example.com",
		"xhttp://127.0.0.1:80",
	]) {
		process.env.FINPOINT_MCP_TEST_GOOGLE = value
		expect(openSite(new Request(mcp.url()))).toMatchObject({
			origin: "https://finpoint.zectan.com",
			google: {
				signIn: "https://accounts.google.com/o/oauth2/v2/auth",
				token: "https://oauth2.googleapis.com/token",
				drive: "https://www.googleapis.com",
			},
			testDocuments: null,
		})
		const response = await fetch(`${mcp.origin()}/.well-known/oauth-authorization-server`)
		expect((await response.json()).issuer).toBe("https://finpoint.zectan.com")
	}
	process.env.FINPOINT_MCP_TEST_GOOGLE = mcp.drive().origin
	const foreign = await fetch(`${mcp.origin()}/.well-known/oauth-authorization-server`, {
		headers: { host: "attacker.example" },
	})
	expect((await foreign.json()).issuer).toBe("https://finpoint.zectan.com")
})

test("MCP sign-in: the user agrees, Google signs them in, and the app gets tokens that work and refresh", async () => {
	addUser()
	const { code, verifier, back } = await newCode()
	expect(back.origin + back.pathname).toBe(APP.redirect)
	expect(back.searchParams.get("state")).toBe("state-of-the-app")
	expect(back.searchParams.get("iss")).toBe(mcp.origin())
	expect(google().asked.map(({ kind }) => kind)).toEqual(["sign in"])
	expect(google().asked[0]?.fields).toMatchObject({
		client_id: "finpoint-client",
		redirect_uri: `${mcp.origin()}/api/mcp/callback`,
		response_type: "code",
		scope: "https://www.googleapis.com/auth/drive.appdata",
		access_type: "offline",
		prompt: "select_account consent",
	})

	const response = await askForTokens(mcp.origin(), swap({ code, verifier }))
	expect(response.headers.get("cache-control")).toBe("no-store")
	const tokens = await response.json()
	expect(tokens).toMatchObject({ token_type: "Bearer", scope: "finpoint" })
	expect(tokens.expires_in).toBeWithin(3530, 3540)
	expect(await statusWith(tokens.access_token)).toBe(200)
	expect(google().asked[1]?.fields).toMatchObject({
		client_id: "finpoint-client",
		client_secret: "finpoint-secret",
		redirect_uri: `${mcp.origin()}/api/mcp/callback`,
		grant_type: "authorization_code",
	})

	later(59 * MINUTE)
	expect(await statusWith(tokens.access_token)).toBe(401)
	const next = await refreshed(tokens)
	expect(next.refresh_token).not.toBe(tokens.refresh_token)
	expect(await statusWith(next.access_token)).toBe(200)
	expect(mcp.logged).toEqual([])
})

test("MCP sign-in: a link that is not one the app's document allows goes nowhere but a message", async () => {
	const elsewhere = "https://chatgpt.com/redirect?to=https://attacker.example"
	addApp({
		redirect_uris: [
			APP.redirect,
			"http://127.0.0.1/callback",
			"myapp://callback",
			"https://user@assistant.example/callback",
			"http://assistant.example/callback",
			"https://assistant.example:8443/callback",
			elsewhere,
		],
	})
	const { challenge } = await newVerifier()
	const show = async (changes: Record<string, string | undefined>) => {
		const response = await browser(mcp.origin()).ask({
			link: linkOf(mcp.origin(), challenge, changes),
		})
		expect(response.headers.get("location")).toBeNull()
		const { ticket, error } = await response.json()
		return [response.status, Boolean(ticket), Boolean(error)]
	}
	const shown = [200, true, false]
	const refused = [400, false, true]
	expect(await show({})).toEqual(shown)
	expect(await show({ state: undefined, resource: undefined })).toEqual(shown)
	expect(await show({ redirect_uri: "http://127.0.0.1:49152/callback" })).toEqual(shown)
	for (const changes of [
		{ response_type: "token" },
		{ response_type: undefined },
		{ code_challenge_method: "plain" },
		{ code_challenge_method: undefined },
		{ code_challenge: undefined },
		{ code_challenge: "short" },
		{ code_challenge: `${challenge}a` },
		{ resource: "https://other.example/api/mcp" },
		{ resource: `${mcp.origin()}/api/mcp/token` },
		{ state: "x".repeat(1025) },
		{ redirect_uri: undefined },
		{ redirect_uri: `${APP.redirect}/` },
		{ redirect_uri: `${APP.redirect}?next=https://attacker.example` },
		{ redirect_uri: `${APP.redirect}#` },
		{ redirect_uri: "https://assistant.example.attacker.example/callback" },
		{ redirect_uri: "https://assistant.example:8443/callback" },
		{ redirect_uri: elsewhere },
		{ redirect_uri: "https://user@assistant.example/callback" },
		{ redirect_uri: "http://assistant.example/callback" },
		{ redirect_uri: "http://127.0.0.1:49152/other" },
		{ redirect_uri: "http://127.0.0.1:49152/a/../callback" },
		{ redirect_uri: "http://127.0.0.1:49152/callback?a=1" },
		{ redirect_uri: "http://127.0.0.1@attacker.example/callback" },
		{ redirect_uri: "http://localhost:49152/callback" },
		{ redirect_uri: "https://127.0.0.1/callback" },
		{ redirect_uri: "myapp://callback" },
		{ redirect_uri: "javascript:alert(1)" },
		{ client_id: undefined },
		{ client_id: "https://unknown.example/client.json" },
	])
		expect([changes, await show(changes)]).toEqual([changes, refused])

	const twice = `${linkOf(mcp.origin(), challenge)}&redirect_uri=https://attacker.example`
	expect((await browser(mcp.origin()).ask({ link: twice })).status).toBe(400)
	const long = `http://127.0.0.1/callback${"a".repeat(500)}`
	addApp({ redirect_uris: [long] })
	expect(await show({ redirect_uri: long })).toEqual(refused)
	expect(google().asked).toEqual([])
})

test("MCP sign-in: the consent page is told the app's claims cleaned, and the host that counts", async () => {
	const { challenge } = await newVerifier()
	const shown = (redirect = APP.redirect) =>
		browser(mcp.origin()).show(linkOf(mcp.origin(), challenge, { redirect_uri: redirect }))
	const { ticket, ...app } = await (addApp(), shown())
	expect(app).toEqual({
		name: "Assistant",
		host: "assistant.example",
		described_by: "assistant.example",
		is_on_device: false,
	})
	expect(ticket).not.toContain("assistant")
	const sneaky = "  Claude\u202e\n\u200b by   Anthropic\u0000 "
	addApp({ client_name: sneaky, redirect_uris: ["http://localhost/callback"] })
	expect(await shown("http://localhost:3118/callback")).toMatchObject({
		name: "Claude by Anthropic",
		host: "localhost",
		described_by: "assistant.example",
		is_on_device: true,
	})
	addApp({ client_name: "x".repeat(500) })
	expect((await shown()).name).toBe("x".repeat(60))
})

test("MCP sign-in: an app whose document does not hold together is not connected", async () => {
	const { challenge } = await newVerifier()
	const status = async (id: string, document: unknown) => {
		google().documents.set(id, document)
		const link = linkOf(mcp.origin(), challenge, { client_id: id })
		return (await browser(mcp.origin()).ask({ link })).status
	}
	const good = { client_id: APP.id, client_name: "A", redirect_uris: [APP.redirect] }
	expect(await status(APP.id, good)).toBe(200)
	for (const methods of [["none"], ["private_key_jwt", "none"]])
		expect(
			await status(APP.id, {
				...good,
				token_endpoint_auth_method: "private_key_jwt",
				token_endpoint_auth_methods_supported: methods,
			}),
		).toBe(200)
	for (const document of [
		null,
		[],
		{ ...good, client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata" },
		{ ...good, client_name: undefined },
		{ ...good, client_name: " \u200b " },
		{ ...good, redirect_uris: [] },
		{ ...good, redirect_uris: APP.redirect },
		{ ...good, redirect_uris: Array(51).fill(APP.redirect) },
		{ ...good, token_endpoint_auth_method: "client_secret_basic" },
		{ ...good, token_endpoint_auth_methods_supported: ["private_key_jwt"] },
	])
		expect([document, await status(APP.id, document)]).toEqual([document, 400])
	for (const id of [
		"assistant",
		"http://assistant.example/client.json",
		"https://assistant.example",
		"https://assistant.example/",
		"https://assistant.example/a/../client.json",
		"https://assistant.example/client.json#a",
		"https://ASSISTANT.example/client.json",
		"https://user:pass@assistant.example/client.json",
		"https://assistant.example:8443/client.json",
		"https://localhost/client.json",
		"https://127.0.0.1/client.json",
		"https://0x7f.1/client.json",
		"https://[::1]/client.json",
		`https://assistant.example/${"a".repeat(500)}`,
	])
		expect([id, await status(id, { ...good, client_id: id })]).toEqual([id, 400])
})

test("MCP sign-in: only Finpoint's own page can agree, in the browser that saw the request, for ten minutes", async () => {
	addApp()
	const { challenge } = await newVerifier()
	const link = linkOf(mcp.origin(), challenge)
	const user = browser(mcp.origin())
	const { ticket } = await user.show(link)
	const agree = { ticket, agrees: true }
	const [name = "", secret = ""] = [...user.cookies][0] ?? []
	expect(name).toBe("__Host-finpoint_connect")

	const forged = async (question: object, headers: Record<string, string>) => {
		const response = await user.ask(question, headers)
		return [response.status, response.headers.getSetCookie()]
	}
	for (const origin of ["https://attacker.example", "null", `${mcp.origin()}.example`])
		for (const question of [agree, { link }])
			expect(await forged(question, { origin })).toEqual([403, []])
	const { status } = await fetch(`${mcp.origin()}/api/mcp/connect`, {
		method: "POST",
		body: JSON.stringify(agree),
		headers: { cookie: `${name}=${secret}` },
	})
	expect(status).toBe(403)
	expect((await browser(mcp.origin()).ask(agree)).status).toBe(400)
	const other = browser(mcp.origin())
	await other.show(link)
	expect((await other.ask(agree)).status).toBe(400)
	for (const question of [{}, null, { ticket }, { ticket: "x", agrees: true }, { link: 1 }])
		expect((await user.ask(question)).status).toBe(400)
	expect(user.cookies.size).toBe(1)

	const agreed = await user.ask(agree)
	expect(agreed.headers.getSetCookie()[0]).toMatch(
		/^__Host-finpoint_connect_state=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/,
	)
	const shownAgain = await user.ask({ link })
	expect(shownAgain.headers.getSetCookie()[0]).toMatch(
		/^__Host-finpoint_connect=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=600$/,
	)
	later(9 * MINUTE)
	expect((await user.ask(agree)).status).toBe(200)
	later(2 * MINUTE)
	expect((await user.ask(agree)).status).toBe(400)
})

test("MCP sign-in: Cancel and a refusal at Google go back to the app with no code", async () => {
	addApp()
	const { challenge } = await newVerifier()
	const user = browser(mcp.origin())
	const { ticket } = await user.show(linkOf(mcp.origin(), challenge))
	const denied = `${APP.redirect}?${new URLSearchParams({
		error: "access_denied",
		state: "state-of-the-app",
		iss: mcp.origin(),
	})}`
	expect(await user.answer(ticket, false)).toBe(denied)
	expect(google().asked).toEqual([])
	expect(user.cookies.has("__Host-finpoint_connect_state")).toBe(false)

	const signInPage = await user.answer(ticket)
	google().isDeclined = true
	expect((await user.throughGoogle(signInPage)).href).toBe(denied)
	expect(user.cookies.has("__Host-finpoint_connect_state")).toBe(false)

	const state = new URL(await user.answer(ticket)).searchParams.get("state") ?? ""
	const back = await user.go(`${mcp.url()}/callback?${new URLSearchParams({ state })}`)
	expect(back.headers.get("location")).toContain("error=server_error")
})

test("MCP sign-in: a return from Google is refused without this browser's own state, and stays here", async () => {
	addApp()
	const { challenge } = await newVerifier()
	const start = async () => {
		const user = browser(mcp.origin())
		const { ticket } = await user.show(linkOf(mcp.origin(), challenge))
		const url = new URL(await user.answer(ticket))
		return { user, ticket, state: url.searchParams.get("state") ?? "" }
	}
	const [mine, theirs] = [await start(), await start()]
	const goesTo = async (user: typeof mine.user, params: Record<string, string>) => {
		const response = await user.go(`${mcp.url()}/callback?${new URLSearchParams(params)}`)
		expect(response.headers.get("cache-control")).toBe("no-store")
		return response.headers.get("location")
	}
	const here = `${mcp.origin()}/connect`
	const code = "google-code"
	expect(await goesTo(mine.user, { code })).toBe(here)
	expect(await goesTo(mine.user, { code, state: "x" })).toBe(here)
	expect(await goesTo(mine.user, { code, state: mine.ticket })).toBe(here)
	expect(await goesTo(mine.user, { code, state: theirs.state })).toBe(here)
	expect(await goesTo(browser(mcp.origin()), { code, state: mine.state })).toBe(here)
	expect(await goesTo(mine.user, { error: "access_denied", state: theirs.state })).toBe(here)
	expect(await goesTo(mine.user, { code, state: mine.state })).toStartWith(APP.redirect)
	// Its cookie went with the first return.
	expect(await goesTo(mine.user, { code, state: mine.state })).toBe(here)
	later(11 * MINUTE)
	expect(await goesTo(theirs.user, { code, state: theirs.state })).toBe(here)
})

test("MCP sign-in: a Google code taken from someone else's sign-in gives an attacker nothing", async () => {
	addUser("victim")
	addApp()
	const { challenge, verifier } = await newVerifier()
	const start = async () => {
		const user = browser(mcp.origin())
		const { ticket } = await user.show(linkOf(mcp.origin(), challenge))
		return { user, url: await user.answer(ticket) }
	}
	const [victim, attacker] = [await start(), await start()]
	google().account = "victim"
	const theirs = new URL((await victim.user.go(victim.url)).headers.get("location") ?? "")
	const back = new URL(`${mcp.url()}/callback`)
	back.searchParams.set("code", theirs.searchParams.get("code") ?? "")
	back.searchParams.set("state", new URL(attacker.url).searchParams.get("state") ?? "")
	const given = new URL((await attacker.user.go(back.href)).headers.get("location") ?? "")
	const code = given.searchParams.get("code") ?? ""
	expect(await said(swap({ code, verifier }))).toEqual([400, "invalid_grant"])
})

test("MCP tokens: a code needs its verifier, app and address, works once and for five minutes", async () => {
	addUser()
	const made = await newCode()
	const form = swap(made)
	const { verifier: another } = await newVerifier()
	const invalid = [400, "invalid_grant"]
	for (const changes of [
		{ code_verifier: another },
		{ code_verifier: undefined },
		{ code_verifier: (await newVerifier()).challenge },
		{ client_id: "https://attacker.example/client.json" },
		{ client_id: undefined },
		{ redirect_uri: "https://attacker.example/callback" },
		{ redirect_uri: undefined },
		{ code: "google-code" },
		{ code: `${made.code}a` },
		{ code: undefined },
	])
		expect([changes, await said({ ...form, ...changes })]).toEqual([changes, invalid])
	expect(await said({ ...form, resource: "https://other.example/mcp" })).toEqual([
		400,
		"invalid_target",
	])
	expect(await said({ ...form, grant_type: "client_credentials" })).toEqual([
		400,
		"unsupported_grant_type",
	])
	// None of these reached Google, so the code is still good.
	expect(google().asked.map(({ kind }) => kind)).toEqual(["sign in"])
	expect(await said(form)).toEqual([200, "tokens"])
	expect(await said(form)).toEqual(invalid)

	const late = swap(await newCode())
	later(5 * MINUTE)
	expect(await said(late)).toEqual(invalid)
	expect(google().asked.filter(({ kind }) => kind === "code").length).toBe(2)
})

test("MCP tokens: a verifier too short or long to be one is refused, even when it matches", async () => {
	addUser()
	addApp()
	for (const verifier of ["a".repeat(42), "a".repeat(129), `${"a".repeat(42)} `]) {
		const challenge = createHash("sha256").update(verifier).digest("base64url")
		const user = browser(mcp.origin())
		const { ticket } = await user.show(linkOf(mcp.origin(), challenge))
		const back = await user.throughGoogle(await user.answer(ticket))
		const code = back.searchParams.get("code") ?? ""
		expect(await said(swap({ code, verifier }))).toEqual([400, "invalid_grant"])
	}
	expect(google().asked.some(({ kind }) => kind === "code")).toBe(false)
})

test("MCP tokens: a request that is not one short form is refused", async () => {
	const post = async (body: string, type = "application/x-www-form-urlencoded") => {
		const response = await fetch(`${mcp.url()}/token`, {
			method: "POST",
			body,
			headers: { "content-type": type },
		})
		return [response.status, (await response.json()).error]
	}
	const refused = [400, "invalid_request"]
	expect(await post("{}", "application/json")).toEqual(refused)
	expect(await post("grant_type=refresh_token&grant_type=refresh_token")).toEqual(refused)
	expect(await post(`grant_type=${"x".repeat(40_000)}`)).toEqual(refused)
	const read = await fetch(`${mcp.url()}/token`)
	expect([read.status, read.headers.get("allow")]).toEqual([405, "POST"])
	expect((await fetch(`${mcp.url()}/connect`)).status).toBe(405)
	expect((await fetch(`${mcp.url()}/callback`, { method: "POST" })).status).toBe(405)
})

test("MCP tokens: each kind works only as its kind, for this server, under this key, and only from here", async () => {
	addUser()
	addApp()
	const { challenge, verifier } = await newVerifier()
	const user = browser(mcp.origin())
	const { ticket } = await user.show(linkOf(mcp.origin(), challenge))
	const url = await user.answer(ticket)
	const state = new URL(url).searchParams.get("state") ?? ""
	const { code } = await newCode()
	const { access_token, refresh_token } = await mcp.signIn()

	for (const [kind, token] of Object.entries({ ticket, state, code, access_token }))
		expect([kind, await said(refresh({ refresh_token: token }))]).toEqual([
			kind,
			[400, "invalid_grant"],
		])
	for (const [kind, token] of Object.entries({ ticket, state, access_token, refresh_token }))
		expect([kind, await said(swap({ code: token, verifier }))]).toEqual([
			kind,
			[400, "invalid_grant"],
		])
	// "token" is Google's own access token for this user.
	for (const token of [ticket, state, code, refresh_token, "token", "", `${access_token}a`])
		expect([token, await statusWith(token)]).toEqual([token, 401])
	// None was even tried on Drive.
	expect(mcp.drive().requests).toEqual([])
	expect(await statusWith(access_token)).toBe(200)

	/** A token as this server would seal it, but for one thing. */
	const sealed = (changes: {
		key?: string
		kind?: string
		audience?: string
		typ?: string
		end?: string | null
	}) => {
		const { key = KEY, kind = "access", audience = mcp.url(), typ = kind } = changes
		const { end = "5m" } = changes
		const name = `finpoint-mcp-${kind}`
		const token = new EncryptJWT({
			google: "token",
			client: APP.id,
			connection: JSON.parse(mcp.users.get("token")?.connection ?? "").connection_id,
		})
			.setProtectedHeader({ alg: "dir", enc: "A256GCM", typ: `finpoint-mcp-${typ}` })
			.setAudience(audience)
		if (end) token.setExpirationTime(end)
		return token.encrypt(
			new Uint8Array(hkdfSync("sha256", Buffer.from(key, "hex"), "", name, 32)),
		)
	}
	expect(await statusWith(await sealed({}))).toBe(200)
	expect(await statusWith(await sealed({ key: "6b".repeat(32) }))).toBe(401)
	expect(await statusWith(await sealed({ audience: "https://other.example/api/mcp" }))).toBe(401)
	expect(await statusWith(await sealed({ kind: "refresh" }))).toBe(401)
	expect(await statusWith(await sealed({ end: null }))).toBe(401)
	expect(await statusWith(await sealed({ end: "-1s" }))).toBe(401)
	expect(await statusWith(await sealed({ typ: "refresh" }))).toBe(401)
})

test("MCP tokens: a changed key ends every connection", async () => {
	addUser()
	const tokens = await mcp.signIn()
	mcp.setKey("6b".repeat(32))
	expect(await statusWith(tokens.access_token)).toBe(401)
	expect(await said(refresh(tokens))).toEqual([400, "invalid_grant"])
})

test("MCP tokens: an access token ends a minute before Google's, whatever Google gives", async () => {
	addUser()
	google().answer = tokens => [200, { ...tokens, expires_in: 600 }]
	const { access_token, expires_in } = await mcp.signIn()
	expect(expires_in).toBeWithin(530, 541)
	later(8.5 * MINUTE)
	expect(await statusWith(access_token)).toBe(200)
	later(MINUTE)
	expect(await statusWith(access_token)).toBe(401)
	google().answer = tokens => [200, { ...tokens, expires_in: 60 }]
	expect(await said(swap(await newCode()))).toEqual([400, "invalid_grant"])
})

test("MCP tokens: a connection ends 30 days after the user agreed, however often it was refreshed", async () => {
	addUser()
	let tokens = await mcp.signIn()
	for (const days of [10, 10, 9.99]) {
		later(days * DAY)
		tokens = await refreshed(tokens)
		expect(await statusWith(tokens.access_token)).toBe(200)
	}
	// The last access token ends with the connection, sooner than Google's would.
	expect(tokens.expires_in).toBeWithin(800, 870)
	later(0.02 * DAY)
	expect(await statusWith(tokens.access_token)).toBe(401)
	expect(await said(refresh(tokens))).toEqual([400, "invalid_grant"])
})

test("MCP tokens: a refresh works only for the app it was made for", async () => {
	addUser()
	const tokens = await mcp.signIn()
	const form = refresh(tokens)
	for (const client_id of ["https://attacker.example/client.json", undefined])
		expect(await said({ ...form, client_id })).toEqual([400, "invalid_grant"])
	expect(await said({ ...form, resource: "https://other.example/mcp" })).toEqual([
		400,
		"invalid_target",
	])
	expect(await said({ ...form, resource: undefined })).toEqual([200, "tokens"])
})

test("MCP tokens: Google giving less than asked, or nothing, gives the app no tokens", async () => {
	addUser()
	const drop = (name: string) => {
		google().answer = tokens => [200, { ...tokens, [name]: undefined }]
	}
	for (const name of ["refresh_token", "scope", "access_token", "expires_in"]) {
		drop(name)
		expect([name, await said(swap(await newCode()))]).toEqual([name, [400, "access_denied"]])
	}
	google().answer = tokens => [200, { ...tokens, scope: "openid drive.appdata" }]
	expect(await said(swap(await newCode()))).toEqual([400, "access_denied"])
	expect(mcp.logged).toEqual([])
	expect(mcp.drive().requests).toEqual([])

	google().answer = tokens => [200, tokens]
	const tokens = await mcp.signIn()
	for (const [status, body, answer] of [
		[500, {}, [503, "temporarily_unavailable"]],
		[401, { error: "invalid_client" }, [503, "temporarily_unavailable"]],
		[400, { error: "invalid_grant" }, [400, "invalid_grant"]],
	] as const) {
		google().answer = () => [status, body]
		expect(await said(refresh(tokens))).toEqual([...answer])
		expect(await said(swap(await newCode()))).toEqual([...answer])
	}
	google().answer = () => "hang up"
	expect(await said(refresh(tokens))).toEqual([503, "temporarily_unavailable"])
	expect(await said(swap(await newCode()))).toEqual([503, "temporarily_unavailable"])
	google().answer = () => [502, "<html>"]
	expect(await said(refresh(tokens))).toEqual([503, "temporarily_unavailable"])
	expect(mcp.logged.pop()).toBe("mcp: google (502)")
	const lines = ["mcp: google (500)", "mcp: google (401)", "mcp: google (0)"]
	expect(mcp.logged).toEqual(lines.flatMap(line => [line, line]))

	// Google sends the scope and refresh token again only when they change.
	google().answer = answer => [200, { ...answer, scope: undefined, refresh_token: "newer" }]
	const next = await refreshed(tokens)
	await askForTokens(mcp.origin(), refresh(next))
	expect(google().asked.at(-1)?.fields.refresh_token).toBe("newer")
	google().answer = answer => [200, { ...answer, scope: "openid" }]
	expect(await said(refresh(tokens))).toEqual([400, "invalid_grant"])
})

test("MCP switch: off, changed or under an old notice, it ends requests and refreshes, and the backup is not read", async () => {
	const user = addUser()
	const { connection } = user
	const file = JSON.parse(connection ?? "")
	const asked = () => mcp.drive().requests.map(({ path }) => decodeURIComponent(path))
	const cases: [string, DriveUser["connection"], string][] = [
		["off", null, "AI assistants are turned off in Finpoint."],
		["changed", driveUser("").connection, MUST_SIGN_IN],
		[
			"old notice",
			JSON.stringify({ ...file, notice_version: 0 }),
			"Finpoint's notice about AI assistants has changed.",
		],
	]
	for (const [label, next, message] of cases) {
		user.connection = connection
		const tokens = await mcp.signIn()
		const code = swap(await newCode())
		const client = await mcpClient(mcp.url(), tokens.access_token)
		user.connection = next
		mcp.drive().requests.length = 0
		const { isError, text } = await client.call("workspace_info")
		expect([label, isError, text.startsWith(message)]).toEqual([label, true, true])
		expect([label, await said(refresh(tokens))]).toEqual([label, [400, "invalid_grant"]])
		// A new sign-in is bound to the switch as it is now.
		const signedIn = label === "changed" ? [200, "tokens"] : [400, "access_denied"]
		expect([label, await said(code)]).toEqual([label, signedIn])
		expect(asked().length).toBeGreaterThan(2)
		expect(asked().filter(path => !/finpoint-mcp\.json|\/connection\?/.test(path))).toEqual([])
		await client.close()
	}
	const response = await askForTokens(mcp.origin(), swap(await newCode()))
	expect((await response.json()).error_description).toContain("Finpoint's Settings")
	mcp.drive().set({ fault: () => 500 })
	expect(await said(swap(await newCode()))).toEqual([503, "temporarily_unavailable"])
})

test("MCP sign-in: when Google ends the access, the app hears 401 and must connect again", async () => {
	addUser()
	const tokens = await mcp.signIn()
	google().ended.add("token")
	expect(await statusWith(tokens.access_token)).toBe(401)
	// A refresh gives Google access that works.
	expect(await statusWith((await refreshed(tokens)).access_token)).toBe(200)
	mcp.users.clear()
	expect(await said(refresh(tokens))).toEqual([400, "invalid_grant"])
	expect(google().asked.every(({ kind }) => ["sign in", "code", "refresh"].includes(kind))).toBe(
		true,
	)
})

test("MCP route: an Origin is accepted when it is Finpoint's or the app's own", async () => {
	addUser()
	const { access_token } = await mcp.signIn()
	const from = (origin: string) => statusWith(access_token, { origin })
	expect(await from(mcp.origin())).toBe(200)
	expect(await from("https://assistant.example")).toBe(200)
	expect(await from("https://attacker.example")).toBe(403)
	expect(await from("null")).toBe(403)
})

test("MCP limits: one connection or browser that asks too often waits a minute, and no other does", async () => {
	addUser()
	addUser("other")
	const [mine, theirs] = [await mcp.signIn(), await mcp.signIn("other")]
	const statuses = await Promise.all(
		Array.from({ length: 21 }, () => askForTokens(mcp.origin(), refresh(mine))),
	)
	expect(statuses.filter(({ status }) => status === 200).length).toBe(20)
	const refused = statuses.find(({ status }) => status === 429)
	expect(refused?.headers.get("retry-after")).toBe("60")
	expect(await said(refresh(theirs))).toEqual([200, "tokens"])
	for (let i = 0; i < 240; i++) await statusWith(mine.access_token, { accept: "none" })
	expect(await statusWith(mine.access_token)).toBe(429)
	expect(await statusWith(theirs.access_token)).toBe(200)

	const { challenge } = await newVerifier()
	const [busy, calm] = [browser(mcp.origin()), browser(mcp.origin())]
	const ask = async (user: typeof busy) =>
		(await user.ask({ link: linkOf(mcp.origin(), challenge) })).status
	for (let i = 0; i < 20; i++) expect(await ask(busy)).toBe(200)
	expect(await ask(busy)).toBe(429)
	expect(await ask(calm)).toBe(200)
	later(MINUTE)
	expect(await ask(busy)).toBe(200)
	expect(await said(refresh(mine))).toEqual([200, "tokens"])
	expect(await statusWith((await refreshed(mine)).access_token)).toBe(200)
})

test("MCP privacy: signing in leaves no token, code, key or address in a log line, an error or another's page", async () => {
	addUser("ya29.planted-secret")
	const secrets = new Set([KEY, "finpoint-secret", "planted", "google-code", "refresh-of"])
	const heard: string[] = []
	const listen = async (response: Response) => {
		heard.push(await response.clone().text(), [...response.headers].join("\n"))
		return response
	}
	const { code, verifier, back } = await newCode("ya29.planted-secret")
	heard.push(back.href)
	const form = swap({ code, verifier })
	await listen(await askForTokens(mcp.origin(), { ...form, code_verifier: "x" }))
	const tokens = await (await listen(await askForTokens(mcp.origin(), form))).json()
	await listen(await askForTokens(mcp.origin(), form))
	for (const [status, body] of [
		[500, { error: "planted" }],
		[400, { error: "invalid_grant", error_description: "planted" }],
		[200, "planted, not JSON"],
	] as const) {
		google().answer = () => [status, body]
		await listen(await askForTokens(mcp.origin(), refresh(tokens)))
	}
	google().answer = answer => [200, answer]
	mcp.drive().set({ fault: () => 500 })
	await listen(await askForTokens(mcp.origin(), refresh(tokens)))
	expect(mcp.logged).toEqual(["mcp: google (500)", "mcp: drive (500)"])
	for (const secret of secrets)
		expect([secret, [...heard, ...mcp.logged].filter(text => text.includes(secret))]).toEqual([
			secret,
			[],
		])
	for (const secret of [code, tokens.access_token, tokens.refresh_token, verifier])
		expect(mcp.logged.join("\n")).not.toContain(secret)
})
