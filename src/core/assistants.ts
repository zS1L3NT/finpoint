// Owns: the switch that lets AI assistants in: what the app writes to the user's Drive when they agree to
// the notice, and what the server accepts as turned on.
// Invariants: a file is on only when every field is good and it was agreed to under the current notice;
// each time it is turned on gets a new connection id, so what was connected before stays out.

import { IANAZone } from "luxon"

/** Raise it when the notice changes what the user agrees to: every user is then asked again. */
export const NOTICE_VERSION = 1

export type AssistantSwitch = {
	notice_version: number
	agreed_at: string
	/** An IANA name: assistants use it for the user's "today". */
	time_zone: string
	connection_id: string
}

export type SwitchState =
	| { kind: "on"; settings: AssistantSwitch }
	| { kind: "off" | "outdated" | "unreadable" }

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/

/** The switch file's content for a user who has just agreed to the current notice. */
export const turnedOn = (connectionId: string, now: string, timeZone: string): AssistantSwitch => ({
	notice_version: NOTICE_VERSION,
	agreed_at: now,
	time_zone: timeZone,
	connection_id: connectionId,
})

/** What the switch file says, given its text, or null when there is no file. */
export function readSwitch(text: string | null): SwitchState {
	if (text === null) return { kind: "off" }
	let file: Partial<Record<keyof AssistantSwitch, unknown>> | null
	try {
		file = JSON.parse(text)
	} catch {
		return { kind: "unreadable" }
	}
	const { notice_version, agreed_at, time_zone, connection_id } = file ?? {}
	if (!Number.isInteger(notice_version)) return { kind: "unreadable" }
	if (notice_version !== NOTICE_VERSION) return { kind: "outdated" }
	if (
		typeof agreed_at !== "string" ||
		Number.isNaN(Date.parse(agreed_at)) ||
		typeof time_zone !== "string" ||
		!IANAZone.isValidZone(time_zone) ||
		typeof connection_id !== "string" ||
		!UUID.test(connection_id)
	)
		return { kind: "unreadable" }
	return { kind: "on", settings: { notice_version, agreed_at, time_zone, connection_id } }
}
