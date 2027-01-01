// Owns: what a failed call tells the assistant, and what it leaves in the server's log.
// Invariants: a log line is one of the kinds here and a status code, never an input, an answer, a row, a
// token or another error's text; an error that was not written for the assistant reaches it as one plain
// sentence.

/** Its message is written for the assistant. */
export class ToolError extends Error {}

/** Google's answer to a request; status 0 when none came. */
export class DriveError extends ToolError {
	constructor(readonly status: number) {
		super(
			status === 401
				? "Google no longer accepts Finpoint's sign-in. Ask the user to connect this assistant to Finpoint again."
				: "Google Drive did not answer the request. Try again in a minute.",
		)
	}
}

type LoggedFailure =
	| "drive"
	| "google"
	| "backup unreadable"
	| "protocol"
	| "unexpected"
	| "off, because MCP_TOKEN_KEY is not 32 bytes as hex"

export function logFailure(kind: LoggedFailure, status?: number) {
	console.error(`mcp: ${kind}${status === undefined ? "" : ` (${status})`}`)
}

/** The sentence an assistant reads for any error, logging those that are not its own mistake. */
export function explain(cause: unknown) {
	if (cause instanceof DriveError) logFailure("drive", cause.status)
	if (cause instanceof ToolError) return cause.message
	logFailure("unexpected")
	return "Finpoint could not do this because of an error on its server. Nothing was changed."
}
