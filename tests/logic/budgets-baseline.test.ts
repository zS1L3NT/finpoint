import { expect, test } from "bun:test"
import { db } from "@/data/db"
import { getBudget, listBudgets } from "@/logic/budgets"
import { getMonthlyRecords } from "@/logic/monthly"
import { getRecord, listRecords } from "@/logic/records"
import { type Baseline, recordWorkspace, workspaces } from "../support/budgets-baseline"
import { workspace } from "../support/database"
import recorded from "./budgets.base.json"

const base = recorded as Baseline
const reads = { listBudgets, getBudget, listRecords, getRecord, getMonthlyRecords }

workspace("empty")

test("Budgets baseline: current Budget and date-filtered Record answers equal main at dfc4e416", async () => {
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

test("Budgets baseline: the recording covers refunds, people order, missing Categories and date ranges", () => {
	const result = (space: string, name: string) => {
		const row = base.workspaces[space].find(row => row.name === name)
		if (!row) throw new Error(`Missing baseline case ${space}/${name}`)
		return base.outputs[row.output]
	}
	const list = result("adversarial", "budgets/all") as Awaited<ReturnType<typeof listBudgets>>
	expect(list.map(b => b.id)).toEqual(["b-empty", "b-refund", "b-oct", "b-sep"])
	expect(list.find(b => b.id === "b-refund")?.used_amount).toBe(-49.9)
	const oct = result("adversarial", "budget/b-oct") as Awaited<ReturnType<typeof getBudget>>
	expect(list.find(b => b.id === "b-oct")?.used_amount).toBe(oct.used_amount)
	expect(oct.records.find(r => r.id === "r-oct-start")?.people).toEqual(["Zoe", "Alice"])
	expect(oct.records.find(r => r.id === "r-oct-missing-cat")?.category.name).toBe("cat-gone")
	expect(result("adversarial", "budget/missing")).toEqual({
		error: "Budget not found.",
		name: "Error",
	})
	expect(result("adversarial", "record/missing")).toEqual({
		error: "Record not found.",
		name: "Error",
	})
	expect(result("adversarial", "records/oct-range")).not.toEqual(
		result("adversarial", "records/oct-half"),
	)
})
