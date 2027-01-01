// Owns: reading a small JSON document from an address a stranger chose.
// Invariants: only https on its usual port, to a named host whose every address is public; the connection
// goes to the addresses that were checked, so a second DNS answer cannot move it; redirects are not
// followed; the size and the whole time are limited; any failure is null, so nothing about our network is told.

import { lookup } from "node:dns/promises"
import { request } from "node:https"
import { BlockList, isIP, type LookupFunction } from "node:net"

const MAX_BYTES = 10 * 1024
const TIMEOUT_MS = 4000

const reserved = new BlockList()
// https://www.iana.org/assignments/iana-ipv4-special-registry
for (const [net, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
] as const)
	reserved.addSubnet(net, prefix, "ipv4")
// https://www.iana.org/assignments/iana-ipv6-special-registry, inside the public 2000::/3
for (const [net, prefix] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
] as const)
	reserved.addSubnet(net, prefix, "ipv6")

const publicV6 = new BlockList()
publicV6.addSubnet("2000::", 3, "ipv6")

export const isPublicAddress = (address: string) =>
	isIP(address) === 4
		? !reserved.check(address, "ipv4")
		: isIP(address) === 6 && publicV6.check(address, "ipv6") && !reserved.check(address, "ipv6")

/** Whether an address may be read at all, before its host is looked up. */
export const isPublicUrl = (url: URL) =>
	url.protocol === "https:" &&
	url.port === "" &&
	url.username === "" &&
	url.password === "" &&
	url.hostname.includes(".") &&
	isIP(url.hostname) === 0

type Network = { lookup: typeof lookup; request: typeof request }

export async function fetchPublicJson(
	url: URL,
	network: Network = { lookup, request },
): Promise<unknown> {
	if (!isPublicUrl(url)) return null
	const signal = AbortSignal.timeout(TIMEOUT_MS)
	const ended = new Promise<never>((_, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason), { once: true })
	})
	const read = async () => {
		const addresses = await network.lookup(url.hostname, { all: true })
		if (!addresses.length || !addresses.every(({ address }) => isPublicAddress(address)))
			return null
		const checked: LookupFunction = (_host, options, done) => {
			const [first] = addresses
			if (options.all) done(null, addresses)
			else done(null, first?.address ?? "", first?.family)
		}
		return new Promise<unknown>((resolve, reject) => {
			const sent = network.request(
				url,
				{
					agent: false,
					headers: { accept: "application/json", "user-agent": "Finpoint" },
					lookup: checked,
					signal,
				},
				response => {
					const chunks: Buffer[] = []
					let size = 0
					const refuse = () => {
						response.destroy()
						resolve(null)
					}
					if (response.statusCode !== 200) return refuse()
					response.on("data", (chunk: Buffer) => {
						size += chunk.length
						if (size > MAX_BYTES) refuse()
						else chunks.push(chunk)
					})
					response.on("error", reject)
					response.on("end", () => {
						try {
							resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))
						} catch (cause) {
							reject(cause)
						}
					})
				},
			)
			sent.on("error", reject)
			sent.end()
		})
	}
	return Promise.race([read(), ended]).catch(() => null)
}
