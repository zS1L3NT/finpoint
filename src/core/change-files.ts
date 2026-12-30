// Owns: changes made outside the app: the change file, the log of handled changes a backup carries, and
// replaying waiting changes over a backup's rows.
// Invariants: the app and a server get the same rows from the same changes: a change's new ids come from
// its id and its time is its own, and changes run in the order of their time, then their id; a file's
// content is not trusted, and no change leaves rows a backup could not be restored with; a change is
// handled once, whether applied or refused; one from a newer version waits, for 30 days at most, and a
// change refused meanwhile waits with it, since it may depend on it; the log holds the 20 latest refusals
// of the last 30 days. A file is claimed on Drive before its change is applied, so when an app version
// without a log saved the backup, a change nobody claimed was never applied, and a claimed one is refused
// unless the rows show that it was made.

import { checkWorkspace } from "@/core/backup"
import { applyWrite, type Write } from "@/core/changes"
import { type Currency, DEFAULT_BASE_CURRENCY, isCurrency } from "@/core/currencies"
import {
	type OperationInputs,
	type OperationName,
	operationOf,
	type Workspace,
} from "@/core/operations"
import { ConflictError } from "@/core/records"
import { TABLES } from "@/core/rows"
import { ValidationError } from "@/core/validate"

export const CHANGE_FORMAT = 1

/** What may wait in Drive at once; whoever writes a change file refuses to go past it. */
export const WAITING_LIMITS = { files: 100, bytes: 1024 * 1024, fileBytes: 100 * 1024 }

const DAY_MS = 24 * 60 * 60_000
const WAIT_MS = 30 * DAY_MS
const KEPT_REFUSALS = 20
const REFUSAL_TEXT = 300

export type Change = {
	format: number
	/** A lowercase UUID. */
	id: string
	/** An ISO timestamp. */
	time: string
	/** The base currency its amounts were written in. */
	base: Currency
	operation: string
	input: unknown
	/** What the operation's `basis` answered when the change was made. */
	based_on?: unknown
}

export type Refusal = {
	id: string
	time: string
	operation: string
	message: string
	refused_at: string
}

export type ChangeLog = {
	/** Changes applied or refused whose file may still exist. */
	handled: { id: string; at: string }[]
	refused: Refusal[]
	/** When the user last cleared or restored the workspace, which ends every earlier change. */
	replaced_at: string | null
}

export const EMPTY_LOG: ChangeLog = { handled: [], refused: [], replaced_at: null }

export const CHANGE_FILE_PREFIX = "finpoint-change-"
const CHANGE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export const changeFileName = (id: string) => `${CHANGE_FILE_PREFIX}${id}.json`

/** The id of the change a file is named after, or null when its name holds none. */
export function changeIdOf(name: string) {
	const id = name.slice(CHANGE_FILE_PREFIX.length, -".json".length)
	return CHANGE_ID.test(id) && name === changeFileName(id) ? id : null
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value)

const isTime = (value: unknown): value is string => {
	if (typeof value !== "string") return false
	const time = new Date(value)
	return !Number.isNaN(time.getTime()) && time.toISOString() === value
}

export const textBytes = (text: string) => new TextEncoder().encode(text).length

/** The change in a file named after `id` and saved at `savedAt`, or null when it cannot be one. */
export function readChange(text: string, id: string, savedAt: string): Change | null {
	if (textBytes(text) > WAITING_LIMITS.fileBytes) return null
	let value: unknown
	try {
		value = JSON.parse(text)
	} catch {
		return null
	}
	if (!isObject(value) || value.id !== id || !Number.isInteger(value.format)) return null
	const { format, time, base, operation, input, based_on } = value
	if (Number(format) > CHANGE_FORMAT)
		return {
			format: Number(format),
			id,
			time: new Date(savedAt).toISOString(),
			base: DEFAULT_BASE_CURRENCY,
			operation: "",
			input: null,
		}
	if (
		format !== CHANGE_FORMAT ||
		!isTime(time) ||
		Date.parse(time) > Date.parse(savedAt) + DAY_MS ||
		!isCurrency(base) ||
		typeof operation !== "string" ||
		!isObject(input)
	)
		return null
	return { format: CHANGE_FORMAT, id, time, base, operation, input, based_on }
}

/** A change for this input, as made on these rows. */
export const makeChange = <Name extends OperationName>(
	rows: Workspace,
	operation: Name,
	input: OperationInputs[Name],
	{ id, time }: Pick<Change, "id" | "time">,
): Change => ({
	format: CHANGE_FORMAT,
	id,
	time,
	base: rows.settings.base_currency,
	operation,
	input,
	based_on: operationOf(operation)?.basis?.(rows, input),
})

type Moment = Pick<Change, "id" | "time">

/** Sorts changes into the order they apply in. */
export const compareChanges = (a: Moment, b: Moment) =>
	a.time !== b.time ? (a.time < b.time ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/** JSON whose fields are in one order, so rows compare by value. */
const canonical = (value: unknown) =>
	JSON.stringify(value ?? null, (_key, field) =>
		isObject(field)
			? Object.fromEntries(Object.entries(field).sort(([a], [b]) => (a < b ? -1 : 1)))
			: field,
	)

const NOTHING: Write = { put: {}, remove: {} }

export type Outcome =
	| { kind: "applied"; write: Write }
	/** `errors` names the fields at fault when the input was. */
	| { kind: "refused"; message: string; errors?: ValidationError["errors"] }
	| { kind: "waiting" }
	/** Handled before; its file only has to be deleted. */
	| { kind: "handled" }

const madeBy = (rows: Workspace, id: string) =>
	TABLES.some(table =>
		rows[table].some(row => "id" in row && String(row.id).startsWith(`${id}-`)),
	)

const UNUSABLE = "This change holds something Finpoint cannot use."

const KEPT = "was changed in Finpoint first, so Finpoint's version was kept."

const GONE: Record<string, string> = {
	account_id: "Its Account is no longer in Finpoint.",
	category_id: "Its Category is no longer in Finpoint.",
	monthly_budget_id: "Its Monthly Budget is archived or no longer in Finpoint.",
	default_monthly_budget_id: "Its Monthly Budget is archived or no longer in Finpoint.",
}

/** Why a change was refused, for the user and the assistant alike: neither was filling in a form. */
function refusalOf(cause: unknown) {
	if (cause instanceof ConflictError) return `This Record ${KEPT}`
	if (cause instanceof ValidationError)
		return (
			Object.keys(cause.errors).flatMap(field => GONE[field] ?? [])[0] ??
			`This does not fit what Finpoint holds now: ${cause.message}`
		)
	return cause instanceof Error && cause.name === "Error" ? cause.message : UNUSABLE
}

function isRestorable(rows: Workspace) {
	try {
		checkWorkspace(rows)
		return true
	} catch {
		return false
	}
}

export type Circumstances = {
	now: string
	/** An earlier change is still waiting, for a newer version or to be read. */
	isBehind: boolean
	/** A device claimed it, and the log that would say whether it applied it is lost. */
	isUnsure: boolean
}

/** What becomes of a change on these rows. */
export function changeOutcome(
	rows: Workspace,
	log: ChangeLog,
	change: Change,
	{ now, isBehind, isUnsure }: Circumstances,
): Outcome {
	const { id, time, input, based_on } = change
	if (log.handled.some(entry => entry.id === id)) return { kind: "handled" }
	if (log.replaced_at && time < log.replaced_at)
		return {
			kind: "refused",
			message: "The workspace was cleared or restored after this change was made.",
		}
	const isOld = Date.parse(now) - Date.parse(time) > WAIT_MS
	const operation = operationOf(change.operation)
	if (!operation)
		return isOld
			? { kind: "refused", message: "This change needs a newer version of Finpoint." }
			: { kind: "waiting" }
	const refused = (message: string, errors?: ValidationError["errors"]): Outcome =>
		isBehind && !isOld
			? { kind: "waiting" }
			: { kind: "refused", message, ...(errors && { errors }) }
	try {
		// An older app version saves a backup without its log, so the rows also tell what was applied.
		if (madeBy(rows, id) || operation.gone?.(rows, input))
			return { kind: "applied", write: NOTHING }
		if (isUnsure)
			return {
				kind: "refused",
				message:
					"An older version of Finpoint synced meanwhile, so this change may already have been made. Check before making it again.",
			}
		if (change.base !== rows.settings.base_currency)
			return refused("The base currency changed after the change was made.")
		if (operation.basis && canonical(operation.basis(rows, input)) !== canonical(based_on))
			return refused(`What this change was based on ${KEPT}`)
		let made = 0
		const { put, remove } = operation.run(rows, input, {
			base: rows.settings.base_currency,
			now: time,
			newId: () => `${id}-${++made}`,
		})
		const write = { put, remove }
		return isRestorable(applyWrite(rows, write))
			? { kind: "applied", write }
			: refused(UNUSABLE)
	} catch (cause) {
		return refused(
			refusalOf(cause),
			cause instanceof ValidationError ? cause.errors : undefined,
		)
	}
}

/** The log without refusals too old to keep. */
export const trimLog = (log: ChangeLog, now: string): ChangeLog => ({
	...log,
	refused: keptRefusals(log.refused, now),
})

const keptRefusals = (refused: Refusal[], now: string) =>
	refused
		.filter(({ refused_at }) => Date.parse(now) - Date.parse(refused_at) <= WAIT_MS)
		.slice(-KEPT_REFUSALS)

/** The log with a change handled, and refused when there is a message. */
export function logHandled(
	log: ChangeLog,
	{ id, time, operation }: Pick<Change, "id" | "time" | "operation">,
	now: string,
	message?: string,
): ChangeLog {
	return {
		...log,
		handled: [...log.handled.filter(entry => entry.id !== id), { id, at: now }],
		refused: keptRefusals(
			message === undefined
				? log.refused
				: [
						...log.refused,
						{
							id,
							time,
							operation: operationOf(operation) ? operation : "",
							message: message.slice(0, REFUSAL_TEXT),
							refused_at: now,
						},
					],
			now,
		),
	}
}

/** The log in a backup, or null when an app version without one saved it. Entries it cannot read are left out. */
export function readChangeLog(value: unknown): ChangeLog | null {
	if (!isObject(value) || !Array.isArray(value.handled)) return null
	const { handled, refused, replaced_at } = value
	const list = (entries: unknown) => (Array.isArray(entries) ? entries.filter(isObject) : [])
	const isText = (field: unknown) => typeof field === "string"
	return {
		handled: list(handled).flatMap(({ id, at }) =>
			typeof id === "string" && isTime(at) ? [{ id, at }] : [],
		),
		refused: list(refused)
			.filter(
				({ id, time, operation, message, refused_at }) =>
					[id, time, operation, message].every(isText) && isTime(refused_at),
			)
			.map(entry => entry as Refusal)
			.slice(-KEPT_REFUSALS),
		replaced_at: isTime(replaced_at) ? replaced_at : null,
	}
}

/**
 * Runs waiting changes over a backup's rows: the rows and log they leave, and what became of each.
 * `unsure` holds the claimed ids when the backup has no log.
 */
export function replayChanges(
	rows: Workspace,
	log: ChangeLog,
	changes: Change[],
	now: string,
	unsure = new Set<string>(),
) {
	const outcomes: { change: Change; outcome: Outcome }[] = []
	let isBehind = false
	for (const change of [...changes].sort(compareChanges)) {
		const outcome = changeOutcome(rows, log, change, {
			now,
			isBehind,
			isUnsure: unsure.has(change.id),
		})
		outcomes.push({ change, outcome })
		if (outcome.kind === "waiting") isBehind = true
		if (outcome.kind === "applied") rows = applyWrite(rows, outcome.write)
		if (outcome.kind === "applied" || outcome.kind === "refused")
			log = logHandled(
				log,
				change,
				now,
				outcome.kind === "refused" ? outcome.message : undefined,
			)
	}
	return { rows, log, outcomes }
}
