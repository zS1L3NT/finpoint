// Owns: the one tool that deletes a Statement, a Budget or a Category.
// Invariants: what is already gone is said to be, and nothing is written; a Record is deleted by its own
// tool, since that takes its revision.

import { z } from "zod"
import { editableStatement } from "@/mcp/account-tools"
import { change, OVERWRITES, WAITS } from "@/mcp/changes"
import { type Call, categoryId, defineTool, idInput, missing } from "@/mcp/tool"

const DELETES = {
	statement(call: Call, id: string) {
		editableStatement(call, id)
		return change(call, "statement.delete", { id }, ({ write }) => ({
			deleted_statement_id: id,
			unallocated_record_ids: (write.remove.allocations ?? []).map(key => key[1]),
		}))
	},
	budget(call: Call, id: string) {
		if (!call.view.rows.budgets.some(budget => budget.id === id)) throw missing("Budget")
		return change(call, "budget.delete", { id }, () => ({ deleted_budget_id: id }))
	},
	category(call: Call, shownId: string) {
		const id = categoryId(call, shownId)
		if (!call.view.rows.categories.some(category => category.id === id))
			throw missing("Category")
		return change(call, "category.delete", { id }, () => ({ deleted_category_id: shownId }))
	},
}

export const deleteItem = defineTool({
	name: "delete_item",
	title: "Delete Statement, Budget or Category",
	description: `Deletes one for good. A Statement takes its Allocations with it; confirmed ones from the bank are read-only. A Budget's Records stay. A Category must have no Records, Subcategories or Statement Rules. For a Record, use delete_record. Confirm with the user first. ${WAITS}`,
	input: z.strictObject({
		type: z.enum(["statement", "budget", "category"]).describe("What the id is of."),
		id: idInput.describe("The id of what to delete."),
	}),
	annotations: OVERWRITES,
	run: ({ type, id }, call) => DELETES[type](call, id),
})
