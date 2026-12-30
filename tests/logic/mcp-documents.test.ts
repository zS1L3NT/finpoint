// Reading the document an AI app describes itself with, from an address a stranger chose.
import { expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import type { LookupFunction } from "node:net"
import { fetchPublicJson, isPublicAddress } from "@/mcp/public-fetch"

type Network = NonNullable<Parameters<typeof fetchPublicJson>[1]>

const PUBLIC = "93.184.215.14"
const url = new URL("https://assistant.example/client.json")

/** A network where every name has these addresses, and every server gives this answer. */
function network(
	addresses: string[],
	answer: {
		status?: number
		chunks?: string[]
		end?: boolean
		breaks?: "before" | "during"
	} = {},
) {
	const { status = 200, chunks = ['{"a":1}'], end = true, breaks } = answer
	const seen = { lookups: 0, options: [] as Record<string, unknown>[], isDestroyed: false }
	const fake = {
		lookup: async () => {
			seen.lookups++
			return addresses.map(address => ({ address, family: address.includes(":") ? 6 : 4 }))
		},
		request: (_: URL, options: Record<string, unknown>, done: (response: unknown) => void) => {
			seen.options.push(options)
			const sent = Object.assign(new EventEmitter(), {
				end: () => {
					const response = Object.assign(new EventEmitter(), {
						statusCode: status,
						destroy: () => {
							seen.isDestroyed = true
						},
					})
					if (breaks === "before") {
						setTimeout(() => sent.emit("error", new Error("reset")))
						return
					}
					done(response)
					for (const chunk of chunks) response.emit("data", Buffer.from(chunk))
					if (breaks === "during")
						setTimeout(() => response.emit("error", new Error("reset")))
					else if (end) response.emit("end")
				},
			})
			return sent
		},
	}
	return { fake: fake as unknown as Network, seen }
}

test("MCP documents: a private, local or reserved address is never public, in any spelling", () => {
	const own = [
		"0.0.0.0 10.1.2.3 100.64.0.1 127.0.0.1 127.9.9.9 169.254.169.254 172.16.0.1 172.31.255.255",
		"192.0.0.1 192.0.2.1 192.88.99.1 192.168.1.1 198.18.0.1 198.19.255.255 198.51.100.1",
		"203.0.113.1 224.0.0.1 239.255.255.255 240.0.0.1 255.255.255.255",
		":: ::1 ::ffff:127.0.0.1 ::ffff:10.0.0.1 ::ffff:7f00:1 ::ffff:93.184.215.14 64:ff9b::7f00:1",
		"100::1 2001::1 2001:db8::1 2002:7f00:1::1 3fff::1 fc00::1 fd12::1 fe80::1 ff02::1",
		"localhost 127.1 0x7f000001 2130706433",
	].flatMap(line => line.split(" "))
	expect(own.filter(isPublicAddress)).toEqual([])
	const open = ["1.1.1.1", PUBLIC, "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450::1"]
	expect(open.filter(address => !isPublicAddress(address))).toEqual([])
})

test("MCP documents: a name with any private address is not connected to", async () => {
	for (const addresses of [["127.0.0.1"], [PUBLIC, "10.0.0.1"], ["::1", PUBLIC], []]) {
		const { fake, seen } = network(addresses)
		expect([addresses, await fetchPublicJson(url, fake)]).toEqual([addresses, null])
		expect(seen.options).toEqual([])
	}
})

test("MCP documents: only https to a named host on its usual port is looked up", async () => {
	const { fake, seen } = network([PUBLIC])
	for (const address of [
		"http://assistant.example/a",
		"ftp://assistant.example/a",
		"https://assistant.example:8443/a",
		"https://user@assistant.example/a",
		"https://:pass@assistant.example/a",
		"https://intranet/a",
		"https://127.0.0.1/a",
		"https://2130706433/a",
		"https://[2606:4700::1111]/a",
	])
		expect([address, await fetchPublicJson(new URL(address), fake)]).toEqual([address, null])
	expect(seen.lookups).toBe(0)
})

test("MCP documents: the connection goes to the addresses that were checked, whatever DNS says later", async () => {
	const { fake, seen } = network([PUBLIC, "2606:4700::1111"])
	expect(await fetchPublicJson(url, fake)).toEqual({ a: 1 })
	expect(seen.lookups).toBe(1)
	const options = seen.options[0]
	expect(options).toMatchObject({ agent: false, headers: { "user-agent": "Finpoint" } })
	expect(options?.lookup).toBeFunction()
	const lookup = options?.lookup as LookupFunction
	const answers: unknown[] = []
	const keep = (...answer: unknown[]) => void answers.push(answer)
	lookup("rebound.example", { all: true }, keep)
	lookup("rebound.example", {}, keep)
	expect(answers).toEqual([
		[
			null,
			[
				{ address: PUBLIC, family: 4 },
				{ address: "2606:4700::1111", family: 6 },
			],
		],
		[null, PUBLIC, 4],
	])
})

test("MCP documents: a redirect, an error, a large body or one that is not JSON is no document", async () => {
	const read = async (answer: Parameters<typeof network>[1]) => {
		const { fake, seen } = network([PUBLIC], answer)
		return [await fetchPublicJson(url, fake), seen.isDestroyed, seen.options.length]
	}
	for (const status of [201, 301, 302, 307, 308, 404, 500])
		expect(await read({ status })).toEqual([null, true, 1])
	const half = "x".repeat(5 * 1024)
	expect(await read({ chunks: [`"${half}`, half, '"'], end: false })).toEqual([null, true, 1])
	expect(await read({ chunks: [`"${half}`, '"'] })).toEqual([half, false, 1])
	for (const breaks of ["before", "during"] as const)
		expect(await read({ breaks })).toEqual([null, false, 1])
	expect(await read({ chunks: ["<html>"] })).toEqual([null, false, 1])
})

test("MCP documents: a server or a DNS answer that never comes is given up after four seconds", async () => {
	const started = performance.now()
	const silent = network([PUBLIC], { chunks: [], end: false })
	const lost = network([PUBLIC])
	const never = { ...lost.fake, lookup: () => new Promise(() => undefined) } as unknown as Network
	expect(
		await Promise.all([fetchPublicJson(url, silent.fake), fetchPublicJson(url, never)]),
	).toEqual([null, null])
	expect(performance.now() - started).toBeWithin(3900, 4800)
	expect((silent.seen.options[0]?.signal as AbortSignal).aborted).toBe(true)
})
