// Self-test of the bench's seed and report (scripts/bench-*.ts): the scaled workspace must stay a
// valid copy of the dense scenario, and the table must read base against head honestly.
import { expect, test } from "bun:test"
import { change, median, report, type Sample } from "../../scripts/bench-report"
import { denseWorkspace, recordFormWorkspace } from "../../scripts/bench-seed"
import { fixture } from "../fixtures"

const ids = (rows: Record<string, unknown>[] = [], field = "id") => rows.map(row => row[field])

test("bench seed: one copy is the dense scenario unchanged", () => {
	expect(denseWorkspace(1)).toEqual(fixture("dense"))
})

test("bench seed: each copy adds its own Records and Statements with the links between them", () => {
	const dense = fixture("dense").stores
	const { stores } = denseWorkspace(3)
	expect(stores.records).toHaveLength(3 * (dense.records?.length ?? 0))
	expect(stores.statements).toHaveLength(3 * (dense.statements?.length ?? 0))
	expect(stores.allocations).toHaveLength(3 * (dense.allocations?.length ?? 0))
	for (const store of ["records", "statements"])
		expect(new Set(ids(stores[store])).size).toBe(stores[store]?.length)

	const records = new Set(ids(stores.records))
	const statements = new Set(ids(stores.statements))
	for (const row of stores.allocations ?? []) {
		expect(records.has(row.record_id)).toBe(true)
		expect(statements.has(row.statement_id)).toBe(true)
	}
	for (const row of stores.budget_records ?? []) expect(records.has(row.record_id)).toBe(true)
})

test("bench seed: stores no copy touches stay as the dense scenario has them", () => {
	const dense = fixture("dense").stores
	const { stores } = denseWorkspace(5)
	for (const store of [
		"accounts",
		"categories",
		"budgets",
		"monthly_budgets",
		"settings",
		"meta",
	])
		expect(stores[store]).toEqual(dense[store])
})

test("bench seed: the Record form workspace gives every Record its own Title and its shared bills Allocations that tally", () => {
	const { stores } = recordFormWorkspace(2)
	const titles = (stores.records ?? []).map(row => row.title)
	expect(new Set(titles).size).toBe(titles.length)
	for (const id of ["t1-form-sgd-25", "t1-form-krw-250"]) {
		const bill = stores.records?.find(row => row.id === id)
		const shares = (stores.allocations ?? []).filter(row => row.record_id === id)
		expect(shares).toHaveLength(Number(id.split("-").at(-1)))
		const total = (field: string) =>
			shares.reduce((sum, row) => sum + Number(row[field] ?? 0), 0)
		expect(total("amount")).toBeCloseTo(Number(bill?.amount), 2)
		expect(total("native_amount")).toBe(Number(bill?.native_amount ?? 0))
	}
})

test("bench report: the median of an odd and an even count", () => {
	expect(median([9, 1, 5])).toBe(5)
	expect(median([4, 1, 3, 10])).toBe(3.5)
})

test("bench report: a change reads as a percentage, or as the count when nothing came before", () => {
	expect(change(100, 150)).toBe("+50%")
	expect(change(200, 100)).toBe("-50%")
	expect(change(0, 40)).toBe("+40")
	expect(change(12.2, 11.8)).toBe("0")
	expect(change(0.3, 10)).toBe("+10")
})

const measure = (settle: number, tbt: number) => ({
	inp: 0,
	settle,
	longTasks: 1,
	longest: tbt + 50,
	tbt,
	dropped: 0,
	commits: 2,
	fibers: 30,
})
const meta = {
	base: "main (abcd1234)",
	head: "ef567890",
	scale: 80,
	records: 4800,
	statements: 5040,
	cpu: 1,
	repeat: 3,
	machine: "test machine",
}

test("bench report: a table cell reads the medians of base and head, and the runs' range follows", () => {
	const samples: Sample[] = [
		...[100, 300, 200].map(settle => ({
			side: "base" as const,
			row: "Records",
			kind: "route" as const,
			measure: measure(settle, 0),
		})),
		...[400, 500, 600].map(settle => ({
			side: "head" as const,
			row: "Records",
			kind: "route" as const,
			measure: measure(settle, 0),
		})),
	]
	const text = report({ samples, meta })
	expect(text).toContain("| Records | 200 → 500 (+150%) |")
	expect(text).toContain("| Records | 100-300 / 400-600 |")
})

test("bench report: a row that could not be driven is listed and reads n/a", () => {
	const samples: Sample[] = [
		{ side: "base", row: "Workflows", kind: "interaction", error: "locator not found" },
		{ side: "head", row: "Workflows", kind: "interaction", error: "locator not found" },
	]
	const text = report({ samples, meta: { ...meta, repeat: 1 } })
	expect(text).toContain("| Workflows | n/a |")
	expect(text).toContain("- base Workflows: locator not found")
})

test("bench report: a row that failed on one side is left out of the largest gaps", () => {
	const samples: Sample[] = [
		{ side: "base", row: "Workflows", kind: "route", error: "locator not found" },
		{ side: "head", row: "Workflows", kind: "route", measure: measure(500, 0) },
	]
	const text = report({ samples, meta: { ...meta, repeat: 1 } })
	expect(text).not.toContain("- Workflows, settle")
})
