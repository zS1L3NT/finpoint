// Owns: whether the user still lets the assistant behind a token in, read from the switch file in their Drive.
// Invariants: it is read again for every request and every refresh, and before anything else of theirs; the
// server never writes it, so an assistant cannot turn itself on.

import { type AssistantSwitch, readSwitch } from "@/core/assistants"
import type { Drive } from "@/mcp/drive"
import { ToolError } from "@/mcp/failures"

/** The assistant was connected before the user last turned assistants on, so it must connect again. */
export class OldConnectionError extends ToolError {
	constructor() {
		super(
			"This connection to Finpoint has ended. Ask the user to connect this assistant again.",
		)
	}
}

const REFUSALS = {
	off: "AI assistants are turned off in Finpoint. Ask the user to turn them on in Finpoint's Settings.",
	outdated:
		"Finpoint's notice about AI assistants has changed. Ask the user to read and agree to it in Finpoint's Settings.",
	unreadable:
		"Finpoint's AI assistant setting could not be read. Ask the user to turn it off and on again in Finpoint's Settings.",
}

/** The switch while it is on, for the connection `id`, or for a new one without it. */
export async function readConnection(drive: Drive, id?: string): Promise<AssistantSwitch> {
	const state = readSwitch(await drive.connection())
	if (state.kind !== "on") throw new ToolError(REFUSALS[state.kind])
	if (id !== undefined && state.settings.connection_id !== id) throw new OldConnectionError()
	return state.settings
}
