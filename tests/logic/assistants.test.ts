// The switch that lets AI assistants in, and the questions the consent page asks Finpoint's server.
import { afterEach, expect, spyOn, test } from "bun:test"
import { NOTICE_VERSION, readSwitch, turnedOn } from "@/core/assistants"
import { answerAppRequest, readAppRequest } from "@/logic/connect"
import { publicAddress } from "@/mcp/key"

const ID = "3f0c0a52-6a3e-4b0c-9d55-0c5a7a4f8e11"
const on = turnedOn(ID, "2026-12-31T04:00:00.000Z", "Asia/Singapore")

test("Assistant switch: what the app writes on agreeing is read back as on", () => {
	expect(on).toEqual({
		notice_version: NOTICE_VERSION,
		agreed_at: "2026-12-31T04:00:00.000Z",
		time_zone: "Asia/Singapore",
		connection_id: ID,
	})
	const later = JSON.stringify({ ...on, added_later: true })
	expect(readSwitch(later)).toEqual({ kind: "on", settings: on })
})

test("Assistant switch: no file is off, another notice is outdated, and anything else is unreadable", () => {
	const kind = (changes: object) => readSwitch(JSON.stringify({ ...on, ...changes })).kind
	expect(readSwitch(null).kind).toBe("off")
	expect(kind({ notice_version: NOTICE_VERSION - 1 })).toBe("outdated")
	expect(kind({ notice_version: NOTICE_VERSION + 1 })).toBe("outdated")
	for (const text of ["", "{", "null", "[]", "1", '"on"'])
		expect([text, readSwitch(text).kind]).toEqual([text, "unreadable"])
	for (const changes of [
		{ notice_version: `${NOTICE_VERSION}` },
		{ notice_version: undefined },
		{ notice_version: 1.5 },
		{ agreed_at: undefined },
		{ agreed_at: "yesterday" },
		{ time_zone: undefined },
		{ time_zone: "Mars/Base" },
		{ connection_id: undefined },
		{ connection_id: "" },
		{ connection_id: `${ID}0` },
		{ connection_id: `0${ID}` },
	])
		expect([changes, kind(changes)]).toEqual([changes, "unreadable"])
})

test("Assistant switch: a site offers assistants, by their address alone, only when it has a good key", () => {
	const before = process.env.MCP_TOKEN_KEY
	const address = (key: string) => {
		process.env.MCP_TOKEN_KEY = key
		return publicAddress()
	}
	expect(address("5A".repeat(32))).toBe("https://finpoint.zectan.com/api/mcp")
	for (const key of ["", "5a".repeat(31), "5a".repeat(33), "zz".repeat(32)])
		expect([key, address(key)]).toEqual([key, null])
	delete process.env.MCP_TOKEN_KEY
	expect(publicAddress()).toBeNull()
	if (before !== undefined) process.env.MCP_TOKEN_KEY = before
})

const fetches = spyOn(globalThis, "fetch")
afterEach(() => {
	fetches.mockReset()
})
const reply = (body: unknown, status = 200) =>
	fetches.mockResolvedValueOnce(Response.json(body, { status }))

test("Consent page: it asks who a link is from, and sends the answer for that request", async () => {
	const app = { name: "Assistant", ticket: "ticket" }
	reply(app)
	expect(await readAppRequest("client_id=a")).toEqual(app as never)
	reply({ url: "https://accounts.google.com" })
	expect(await answerAppRequest("ticket", true)).toBe("https://accounts.google.com")
	const sent = fetches.mock.calls.map(([address, init]) => [address, init?.method, init?.body])
	expect(sent).toEqual([
		["/api/mcp/connect", "POST", '{"link":"client_id=a"}'],
		["/api/mcp/connect", "POST", '{"ticket":"ticket","agrees":true}'],
	])
	expect(fetches.mock.calls[0]?.[1]?.headers).toEqual({ "Content-Type": "application/json" })
})

test("Consent page: a refusal gives the server's reason, and no answer says to check the connection", async () => {
	reply({ error: "This sign-in has expired." }, 400)
	await expect(readAppRequest("")).rejects.toThrow("This sign-in has expired.")
	fetches.mockRejectedValueOnce(new TypeError("offline"))
	await expect(readAppRequest("")).rejects.toThrow("Finpoint could not be reached.")
	fetches.mockResolvedValueOnce(new Response("<html>", { status: 502 }))
	await expect(answerAppRequest("", false)).rejects.toThrow("Finpoint could not be reached.")
})
