import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { getDashboardView } from "@/logic/dashboard"
import { type Baseline, recordWorkspace, workspaces } from "../support/dashboard-baseline"
import { workspace } from "../support/database"
import recorded from "./dashboard.base.json"

const base = recorded as Baseline
const reads = { getDashboardView }

workspace("empty")

test("Dashboard baseline: current read answers equal main at dfc4e416", async () => {
	expect(Object.keys(base.workspaces)).toEqual(Object.keys(workspaces()))
	for (const [name, data] of Object.entries(workspaces())) {
		const actual = await recordWorkspace(name, data, db, reads)
		expect({ workspace: name, rows: actual }).toEqual({
			workspace: name,
			rows: base.workspaces[name].map(({ output, ...call }) => ({
				...call,
				result: base.outputs[output],
			})),
		})
	}
})

test("Dashboard baseline: the recording covers scheduled forecasts, refunds, comparisons and edge months", () => {
	const result = (space: string, name: string) => {
		const row = base.workspaces[space].find(row => row.name === name)
		if (!row) throw new Error(`Missing baseline case ${space}/${name}`)
		return base.outputs[row.output]
	}
	const oct = result("adversarial", "oct/all") as Awaited<ReturnType<typeof getDashboardView>>
	expect(oct.dashboard.summary.spending).toBeGreaterThan(0)
	expect(oct.dashboard.summary.refunds).toBe(20)
	expect(oct.dashboard.future_records_count).toBe(3)
	expect(oct.dashboard.review).toEqual({
		incomplete_records: 14,
		pending_statements: 1,
		unallocated_statements: 2,
	})
	expect(oct.pace.forecast.map(line => line.id)).toEqual([
		"total",
		"mb-daily",
		"mb-zero",
		"mb-sched",
		"mb-arch",
		"unbudgeted",
	])
	expect(oct.dashboard.comparison.count).toBe(2)
	expect(oct.dashboard.comparison_history).toHaveLength(5)
	expect(result("adversarial", "oct/invalid")).toEqual({
		error: "Invalid month.",
		name: "Error",
	})
	expect(result("adversarial", "oct/all")).not.toEqual(result("adversarial", "sep/all"))
	expect(result("adversarial", "edge-month/mar-2026")).not.toEqual(
		result("adversarial", "edge-month/feb-2026"),
	)
})
