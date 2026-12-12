import { expect, test } from "bun:test"
import { listRecords } from "@/logic/records"
import { IDS } from "../fixtures"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"

workspace("populated")

test("Records list: a row shows a Location's first two or last two levels, never the middle pair (D-070)", async () => {
	const at = (title: string, location: string) =>
		createRecord({
			title,
			amount: -10,
			datetime: "2026-10-14T12:00",
			categoryId: IDS.categories.dining,
			location,
		})
	await at("Climbing", "Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	await at("Beach day", "Phuket, Thailand")

	const subtitles = new Map((await listRecords()).map(r => [r.title, r.subtitle]))
	expect(subtitles.get("Climbing")).toBe("@ Camp5, Paradigm Mall")
	expect(subtitles.get("Beach day")).toBe("@ Phuket, Thailand")
})
