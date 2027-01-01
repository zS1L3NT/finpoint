// AI assistants from the app's side: turning them on and off in the user's Drive, and what the card reads.
import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test"
import { readSwitch, turnedOn } from "@/core/assistants"
import { changeFileName } from "@/core/change-files"
import { OPERATION_NAMES } from "@/core/operations"
import { db } from "@/data/db"
import {
	assistantsWork,
	changeLabel,
	disconnectWithAssistants,
	readAssistants,
	turnOffAssistants,
	turnOnAssistants,
} from "@/logic/assistants"
import { driveStatus, pushDrive } from "@/logic/drive-sync"
import { NOW } from "../support/database"
import { fakeDrive } from "../support/fake-drive"

const drive = fakeDrive()
beforeEach(async () => {
	setSystemTime(NOW)
	await drive.install()
})
afterEach(() => {
	drive.restore()
	setSystemTime()
})

const ID = "3f0c0a52-6a3e-4b0c-9d55-0c5a7a4f8e11"
const addSwitch = (changes: object = {}, name = "a") =>
	drive.switches.push({
		id: `switch-${name}`,
		createdTime: NOW.toISOString(),
		text: JSON.stringify({
			...turnedOn(ID, NOW.toISOString(), "Asia/Singapore"),
			...changes,
		}),
	})
const idOf = (text = "") => {
	const state = readSwitch(text)
	return state.kind === "on" ? state.settings.connection_id : state.kind
}
/** Every request until now, and none from before. */
function watched() {
	const seen: string[] = []
	drive.onRequest = (path, method) => void seen.push(`${method} ${path.split("?")[0]}`)
	return seen
}

test("Assistants: turning on writes one file with the time, the time zone and a new connection each time", async () => {
	const ids = new Set<string>()
	for (let i = 0; i < 2; i++) {
		await turnOnAssistants()
		expect(drive.switches).toHaveLength(1)
		const state = readSwitch(drive.switches[0]?.text ?? null)
		if (state.kind !== "on") throw new Error(state.kind)
		expect(state.settings.agreed_at).toBe(NOW.toISOString())
		expect(state.settings.time_zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
		ids.add(state.settings.connection_id)
		expect(await readAssistants()).toEqual({ kind: "on", waiting: 0, refused: [] })
		await turnOffAssistants()
		expect(drive.switches).toEqual([])
		expect(await readAssistants()).toEqual({ kind: "off" })
	}
	expect(ids.size).toBe(2)
	expect([drive.file, drive.uploads]).toEqual([null, 0])
})

test("Assistants: turning on what is already on keeps its connection, and an old or unreadable switch is replaced", async () => {
	addSwitch()
	addSwitch({ connection_id: crypto.randomUUID() }, "b")
	await turnOnAssistants()
	expect(drive.switches.map(file => idOf(file.text))).toEqual([ID])
	for (const changes of [{ notice_version: 0 }, { time_zone: "Mars/Base" }]) {
		drive.switches = []
		addSwitch(changes)
		addSwitch({}, "b")
		await turnOnAssistants()
		expect(drive.switches).toHaveLength(1)
		const id = idOf(drive.switches[0]?.text)
		expect(["off", "outdated", "unreadable", ID]).not.toContain(id)
	}
})

test("Assistants: two browsers turning them on at once leave one file, the first, and turning off leaves none", async () => {
	const other = turnedOn(crypto.randomUUID(), NOW.toISOString(), "Asia/Tokyo")
	drive.onRequest = (path, method) => {
		if (method !== "POST" || !path.startsWith("/upload/")) return
		drive.onRequest = () => undefined
		addSwitch(other)
	}
	await turnOnAssistants()
	expect(drive.switches.map(file => idOf(file.text))).toEqual([other.connection_id])
	addSwitch({}, "b")
	addSwitch({}, "c")
	await turnOffAssistants()
	expect(drive.switches).toEqual([])
})

test("Assistants: an old notice and an unreadable file are told apart from off", async () => {
	addSwitch({ notice_version: 0 })
	expect(await readAssistants()).toEqual({ kind: "outdated" })
	drive.switches = []
	addSwitch({ connection_id: "" })
	expect(await readAssistants()).toEqual({ kind: "unreadable" })
})

test("Assistants: signed out, offline or with any request failing, it never says on or off", async () => {
	addSwitch()
	drive.signedIn = false
	expect(await readAssistants()).toEqual({ kind: "signed-out" })
	expect(await assistantsWork()).toBeNull()
	Object.assign(navigator, { onLine: false })
	await expect(readAssistants()).rejects.toThrow()
	Object.assign(navigator, { onLine: true })
	drive.signedIn = true

	const requests = watched()
	await readAssistants()
	expect(requests).toEqual([
		"GET /drive/v3/files",
		"GET /drive/v3/files/switch-a",
		"GET /drive/v3/files",
	])
	for (let failing = 0; failing < requests.length; failing++) {
		let turn = 0
		drive.onRequest = () => {
			if (turn++ === failing) throw new TypeError("Failed to fetch")
		}
		await expect(readAssistants()).rejects.toThrow("Failed to fetch")
	}
})

test("Assistants: turning on or off with any request failing never leaves two files, and a retry succeeds", async () => {
	const failAt = (failing: number) => {
		let turn = 0
		drive.onRequest = () => {
			if (turn++ === failing) throw new TypeError("Failed to fetch")
		}
	}
	for (let failing = 0; failing < 4; failing++) {
		drive.switches = []
		addSwitch({ notice_version: 0 })
		failAt(failing)
		await expect(turnOnAssistants()).rejects.toThrow("Failed to fetch")
		expect(drive.switches.length).toBeLessThanOrEqual(1)
		expect(drive.switches.map(file => idOf(file.text))).not.toContain(ID)
		drive.onRequest = () => undefined
		await turnOnAssistants()
		expect((await readAssistants()).kind).toBe("on")
		expect(drive.switches).toHaveLength(1)
	}
	// Once the file is made they are on, so a failed look for a second one is no failure.
	drive.switches = []
	failAt(2)
	await turnOnAssistants()
	expect((await readAssistants()).kind).toBe("on")

	addSwitch({}, "b")
	for (const failing of [0, 1, 1]) {
		failAt(failing)
		await expect(turnOffAssistants()).rejects.toThrow("Failed to fetch")
	}
	drive.onRequest = () => undefined
	await turnOffAssistants()
	expect(drive.switches).toEqual([])
})

const CHANGES = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`)

test("Assistants: the card counts the changes still waiting, and has the three latest refusals, newest first", async () => {
	addSwitch()
	const at = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()
	for (const id of [...CHANGES, "not-a-change"])
		drive.changes.push({ id, name: changeFileName(id), createdTime: at(9), text: "{}" })
	expect(await readAssistants()).toEqual({ kind: "on", waiting: 6, refused: [] })

	const refusal = (id: string, refused_at: string) => ({
		id,
		time: at(9),
		operation: "record.update",
		message: `Refused ${id}`,
		refused_at,
	})
	const [a = "", b = "", c = "", d = "", e = ""] = CHANGES
	await db.meta.put({
		key: "change_log",
		value: JSON.stringify({
			handled: [a, b].map(id => ({ id, at: at(5) })),
			refused: [
				refusal(e, "2026-08-01T00:00:00.000Z"),
				refusal(a, at(8)),
				refusal(b, at(7)),
				refusal(c, at(6)),
				refusal(d, at(5)),
			],
			replaced_at: null,
			state: "synced",
			unsent: [],
		}),
	})
	const state = await readAssistants()
	if (state.kind !== "on") throw new Error(state.kind)
	expect(state.waiting).toBe(4)
	expect(state.refused.map(({ id }) => id)).toEqual([d, c, b])
	expect(changeLabel("record.update")).toBe("Edit Record")
	expect(changeLabel("")).toBe("Unknown change")
})

test("Assistants: disconnecting Drive deletes the switch before the sign-in ends, and goes on when it cannot", async () => {
	await pushDrive()
	addSwitch()
	let left: number | undefined
	const answered = globalThis.fetch
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		if (String(input) === "/api/auth/logout") left = drive.switches.length
		return answered(input, init)
	}) as typeof fetch
	await disconnectWithAssistants()
	expect(left).toBe(0)
	expect((await driveStatus()).lastSyncAt).toBeNull()
	expect(drive.file).not.toBeNull()

	await pushDrive()
	addSwitch()
	drive.onRequest = () => {
		throw new TypeError("Failed to fetch")
	}
	await disconnectWithAssistants()
	expect(left).toBe(1)
	expect((await driveStatus()).lastSyncAt).toBeNull()
})

test("Assistants: whether they work is known only when Drive says so", async () => {
	expect(await assistantsWork()).toBe(false)
	addSwitch()
	expect(await assistantsWork()).toBe(true)
	drive.switches = []
	addSwitch({ notice_version: 0 })
	expect(await assistantsWork()).toBe(false)
	drive.onRequest = () => {
		throw new TypeError("Failed to fetch")
	}
	expect(await assistantsWork()).toBeNull()
	drive.onRequest = () => undefined
	const requests = watched()
	process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID = ""
	expect(await assistantsWork()).toBeNull()
	expect(requests).toEqual([])
})

test("Assistants: a refused change is named by what it does to what", () => {
	const verbs: Record<string, RegExp> = {
		create: /^Create /,
		create_matching: /^Create /,
		create_manual: /^Create /,
		update: /^Edit /,
		delete: /^Delete /,
		attach: /^Attach Records to /,
		detach: /^Detach Records from /,
		save: /^Save /,
	}
	expect(OPERATION_NAMES.length).toBe(19)
	for (const operation of OPERATION_NAMES) {
		const [subject = "", verb = ""] = operation.split(".")
		const noun = subject.replace(
			/(^|_)([a-z])/g,
			(_, gap, letter) => `${gap && " "}${letter.toUpperCase()}`,
		)
		const label = changeLabel(operation)
		expect([operation, label]).toEqual([operation, expect.stringMatching(verbs[verb] ?? /^$/)])
		expect([operation, label.replace(verbs[verb] ?? "", "")]).toEqual([operation, noun])
	}
})

test("Assistants: a browser that names no usable time zone turns them on in UTC", async () => {
	const zone = spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
		...Intl.DateTimeFormat().resolvedOptions(),
		timeZone: "Etc/Unknown",
	})
	try {
		await turnOnAssistants()
	} finally {
		zone.mockRestore()
	}
	const state = readSwitch(drive.switches[0]?.text ?? null)
	expect(state.kind === "on" && state.settings.time_zone).toBe("UTC")
})
