// Owns: the shape of a tool, what each is given, and the kinds of input several share.
// Invariants: a tool gets one user's workspace, opened for this call, and answers with what it sends.

import type { ToolAnnotations } from "@modelcontextprotocol/server"
import { z } from "zod"
import type { Drive } from "@/mcp/drive"
import { ToolError } from "@/mcp/failures"
import type { Privacy } from "@/mcp/privacy"
import type { View } from "@/mcp/workspace"

export type Call = { drive: Drive; view: View; privacy: Privacy }

export type Tool<Input extends z.ZodObject = z.ZodObject> = {
	name: string
	title: string
	description: string
	input: Input
	annotations: ToolAnnotations
	run: (input: z.output<Input>, call: Call) => object | Promise<object>
}

/** Checks a tool's `run` against its input, which a list of tools cannot. */
export const defineTool = <Input extends z.ZodObject>(tool: Tool<Input>) => tool as unknown as Tool

/** The most Records or Statements one call may name. */
export const MOST_ROWS = 50

export const idInput = z.string().min(1).max(200)
export const dayInput = z.iso.date()
export const monthInput = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use yyyy-MM.")
export const moneyInput = z.number().min(-1e12).max(1e12)

export const missing = (what: string) =>
	new ToolError(`No ${what} has this id. It may have been deleted.`)

/** The stored id of the Category shown under `id`, or `id` itself when none is. */
export function categoryId({ view, privacy }: Call, id: string) {
	const [found, another] = view.rows.categories.filter(row => privacy.text(row.id) === id)
	if (another)
		throw new ToolError(
			`More than one Category shows the id ${id}, because their names hold account numbers. Ask the user to rename one in Finpoint.`,
		)
	return found?.id ?? id
}
