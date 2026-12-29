import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { importStatements } from "../support/import-statements"
import { cases, recordCase } from "../support/importer-baseline"
import recorded from "./importer.base.json"

const base = recorded as Record<string, unknown[]>

test("Importer baseline: every import answers and stores what it did at f52fb93f", {
	timeout: 60_000,
}, async () => {
	const current = cases()
	expect(Object.keys(base)).toEqual(Object.keys(current))
	for (const [name, value] of Object.entries(current))
		expect({ name, answers: await recordCase(value, db, importStatements) }).toEqual({
			name,
			answers: base[name],
		})
})
