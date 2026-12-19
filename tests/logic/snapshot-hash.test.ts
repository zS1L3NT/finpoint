import { expect, test } from "bun:test"
import { hashLegacySnapshot, hashSnapshot } from "@/data/snapshot-hash"

const base = { default_filter_start_date: null, default_filter_end_date_today: false }
const tables = { accounts: [{ id: "a", name: "DBS", balance: 0, bank: "DBS" }], records: [] }
const park = { id: "l", name: "Park", type: "place", parent_id: null }

/** Digests of the snapshots as sync hashed them before Locations and later Settings existed. */
const HASHES = {
	plain: [
		"ab625b06dcfc8d8c8a84bb9f0e323fd5530abcdc9d21456c8b7d3cfaa753923e",
		"dfc83cfce433f7b0613fccc1884635899e2167385c2121b7ef37a6fd2d91ec29",
	],
	locations: [
		"57dd6cf5a2ddadf90095a100f10a53e772447ce0dac31444cd067af035092f7b",
		"db5537118b5bbcebad7c234f30a8f20a15d26cfc61aea5f1168b372f9195d603",
	],
	filterStart: [
		"e1c85c098675abab7f552c0db66abee741d485de80260b2424a5368f5df808bf",
		"e96ccac8823879a522ca4959a381c5d76329a145e43c55f1ff53e67a2d16a12d",
	],
	pageSize: [
		"b0960ec860be31fb0ef93bf23e3a043fa7784e93ad3f3ff1bec3e79886cf6a2d",
		"707689d2c6e25b508161caf918cb64b3431b2187fd3eec0cdf39c45ba9715d0a",
	],
	country: [
		"4a8fbb1ebdfe9d1affbde5048d47fcc700ba8fb75806c090fe30805943a6eb4c",
		"e69be83f159fe07cdcc24687bf9f564f1aed583b28bc6389494d1c01ce678a91",
	],
}
const digests = async (snapshot: Parameters<typeof hashSnapshot>[0]) => [
	await hashSnapshot(snapshot),
	await hashLegacySnapshot(snapshot),
]

test("Snapshot hash: default Settings and an empty Locations table leave the digest unchanged", async () => {
	expect(await digests({ settings: base, tables })).toEqual(HASHES.plain)
	expect(
		await digests({
			settings: {
				...base,
				default_page_size: 25,
				default_location_country: "Singapore",
				default_location_city: "Singapore",
			},
			tables,
		}),
	).toEqual(HASHES.plain)
	expect(await digests({ settings: base, tables: { ...tables, locations: [] } })).toEqual(
		HASHES.plain,
	)
	expect(
		await digests({
			settings: { ...base, default_filter_start_date: "2026-01-01", default_page_size: 25 },
			tables,
		}),
	).toEqual(HASHES.filterStart)
})

test("Snapshot hash: a Location, a changed page size or a changed default Location joins the digest", async () => {
	expect(await digests({ settings: base, tables: { ...tables, locations: [park] } })).toEqual(
		HASHES.locations,
	)
	expect(await digests({ settings: { ...base, default_page_size: 50 }, tables })).toEqual(
		HASHES.pageSize,
	)
	expect(
		await digests({
			settings: { ...base, default_location_country: "Japan", default_location_city: null },
			tables,
		}),
	).toEqual(HASHES.country)
	expect(
		await digests({ settings: { ...base, default_filter_start_date: "2026-01-01" }, tables }),
	).toEqual(HASHES.filterStart)
})

test("Snapshot hash: rows and keys are put in order, so the digest ignores the order a table was read in", async () => {
	const unsorted = {
		statements: [
			{ id: "s2", description: "B", amount: -2, datetime: "2026-01-02 10:00" },
			{ id: "s1", description: "A", amount: -1, datetime: "2026-01-01 10:00" },
			{ amount: -3, id: "s3", datetime: "2026-01-03 10:00", description: "C" },
		],
		accounts: [
			{ name: "UOB", id: "b", bank: "UOB", balance: 5 },
			{ id: "a", name: "DBS", balance: 0, bank: "DBS" },
		],
	}

	expect(await digests({ settings: base, tables: unsorted })).toEqual([
		"d5b10ded6582946e19fd46c477b1a5b1d4f0eaa281513877e53686318aaa7032",
		"b3df9e2874f7f62776e5ea0a58417f7006bc1adfab0c5868f1494b94efe4eb3a",
	])
})
