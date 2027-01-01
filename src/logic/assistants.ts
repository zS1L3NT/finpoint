// Owns: the user's switch for AI assistants as the app reads and sets it: the switch file in their Drive,
// what waits there from assistants, and ending both with the Drive connection.
// Invariants: Drive alone says whether assistants are on, so a read that fails throws and is never taken for
// an answer; turning on writes a new connection id, but leaves a switch that is already on alone, since
// apps are connected to it; turning off leaves no switch file, and after either there is at most one.

import { IANAZone } from "luxon"
import { readSwitch, turnedOn } from "@/core/assistants"
import type { Refusal } from "@/core/change-files"
import type { OperationName } from "@/core/operations"
import {
	AuthNeededError,
	createSwitchFile,
	deleteSmallFile,
	driveTime,
	ensureDriveTokenSilent,
	isDriveConfigured,
	listSwitchFiles,
	readSmallFile,
} from "@/data/google-drive"
import { changesOutside } from "@/logic/change-pickup"
import { disconnectDriveSync } from "@/logic/drive-sync"

const SHOWN_REFUSALS = 3

export type AssistantsState =
	| { kind: "on"; waiting: number; refused: Refusal[] }
	/** `outdated`: the user agreed to an earlier notice. `signed-out`: Google needs reconnecting first. */
	| { kind: "off" | "outdated" | "unreadable" | "signed-out" }

async function openSwitch(token: string) {
	const files = await listSwitchFiles(token)
	const [counting] = files
	return { files, state: readSwitch(counting ? await readSmallFile(token, counting.id) : null) }
}

async function deleteFiles(token: string, files: { id: string }[]) {
	for (const { id } of files) await deleteSmallFile(token, id)
}

export async function readAssistants(): Promise<AssistantsState> {
	try {
		const token = await ensureDriveTokenSilent()
		const { state } = await openSwitch(token)
		if (state.kind !== "on") return { kind: state.kind }
		const { waiting, refused } = await changesOutside(token)
		return { kind: "on", waiting, refused: refused.slice(0, SHOWN_REFUSALS) }
	} catch (cause) {
		if (cause instanceof AuthNeededError && navigator.onLine) return { kind: "signed-out" }
		throw cause
	}
}

const timeZone = () => {
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
	return IANAZone.isValidZone(zone) ? zone : "UTC"
}

/** Turns assistants on for a user who has just agreed to the notice. */
export async function turnOnAssistants(): Promise<void> {
	const token = await ensureDriveTokenSilent()
	const { files, state } = await openSwitch(token)
	if (state.kind === "on") return deleteFiles(token, files.slice(1))
	await deleteFiles(token, files)
	await createSwitchFile(
		token,
		JSON.stringify(turnedOn(crypto.randomUUID(), driveTime(), timeZone())),
	)
	// It is on by now, whatever becomes of a second file another browser made meanwhile.
	await listSwitchFiles(token)
		.then(made => deleteFiles(token, made.slice(1)))
		.catch(() => undefined)
}

export async function turnOffAssistants(): Promise<void> {
	const token = await ensureDriveTokenSilent()
	await deleteFiles(token, await listSwitchFiles(token))
}

/** Disconnects Drive in this browser, which ends assistants too: Google's revoke covers both. */
export async function disconnectWithAssistants(): Promise<void> {
	await turnOffAssistants().catch(() => undefined)
	await disconnectDriveSync()
}

/** Whether assistants work in the Google account this browser syncs with, or null when it cannot tell. */
export async function assistantsWork(): Promise<boolean | null> {
	if (!isDriveConfigured()) return null
	try {
		return (await openSwitch(await ensureDriveTokenSilent())).state.kind === "on"
	} catch {
		return null
	}
}

const OPERATION_LABELS: Record<OperationName, string> = {
	"record.create": "Create Record",
	"record.create_matching": "Create Record",
	"record.create_manual": "Create Record",
	"record.update": "Edit Record",
	"record.delete": "Delete Record",
	"statement.create": "Create Statement",
	"statement.update": "Edit Statement",
	"statement.delete": "Delete Statement",
	"account.create": "Create Account",
	"account.update": "Edit Account",
	"budget.create": "Create Budget",
	"budget.update": "Edit Budget",
	"budget.delete": "Delete Budget",
	"budget.attach": "Attach Records to Budget",
	"budget.detach": "Detach Records from Budget",
	"monthly_budget.save": "Save Monthly Budget",
	"category.create": "Create Category",
	"category.update": "Edit Category",
	"category.delete": "Delete Category",
}

/** What a change was to do, for the user. One this version does not know has no name here. */
export const changeLabel = (operation: string) =>
	OPERATION_LABELS[operation as OperationName] ?? "Unknown change"
