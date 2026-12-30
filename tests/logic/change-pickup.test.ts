// The app's side of changes made outside it: a sync cycle finds their files on Drive, applies each once,
// uploads the backup and deletes the files, whatever fails on the way.
import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test"
import { type Change, readChangeLog, WAITING_LIMITS } from "@/core/change-files"
import type { Workspace } from "@/core/operations"
import { db } from "@/data/db"
import { exportData, hashExport } from "@/data/export-import"
import { createChangeFile } from "@/data/google-drive"
import {
	getSyncSnapshot,
	resetSyncDisplay,
	setSyncPaused,
	subscribeSyncEvents,
} from "@/logic/auto-sync"
import { deleteBudget } from "@/logic/budgets"
import { disconnectDriveSync, pullDrive, pushDrive } from "@/logic/drive-sync"
import { deleteRecord, getRecord } from "@/logic/records"
import { clearWorkspace, exportWorkspace, importWorkspace } from "@/logic/workspace"
import { IDS } from "../fixtures"
import { changeId, changeMaker, EVERY_OPERATION, purchase, waiting } from "../support/changes"
import { backupRows } from "../support/core-parity"
import { NOW, workspace } from "../support/database"
import { fakeDrive } from "../support/fake-drive"
import { createRecord, updateRecord } from "../support/record-writes"

workspace("populated")
const drive = fakeDrive()
let clock = 0
beforeEach(async () => {
	clock = NOW.getTime()
	await drive.install()
	await pushDrive()
	await sync()
	// The log settles in the first check, so this backup is the first to carry it.
	await pushDrive()
	expect(getSyncSnapshot().kind).toBe("up-to-date")
	drive.uploads = 0
})
afterEach(() => {
	drive.restore()
})

/** One background check, as the app makes when it opens. */
const sync = () => {
	pass(1)
	return setSyncPaused(false)
}
/** Lets the clock run on. */
const pass = (minutes: number) => {
	clock += minutes * 60_000
	setSystemTime(new Date(clock))
	return new Date(clock).toISOString()
}
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString()

const titles = async () => (await db.records.toArray()).map(r => r.title)
const countOf = async (title: string) => (await titles()).filter(t => t === title).length
const remote = () => JSON.parse(drive.file?.text ?? "{}")
const remoteLog = () => readChangeLog(remote().changes)
const refusals = async () => readChangeLog((await exportData()).changes)?.refused ?? []
const remoteTitles = () => remote().tables.records.map((r: { title: string }) => r.title)
const wait = (...changes: Change[]) => {
	drive.changes.push(...changes.map(change => waiting(change)))
}
const kopi = async (title = "Kopi", from = 0, start = NOW.toISOString()) =>
	changeMaker(await backupRows(), start, from).make("record.create", { draft: purchase(title) })

/** Everything one device stores, so a test can have several on one Drive. */
async function dump() {
	const stores: Record<string, unknown[]> = {}
	for (const table of db.tables) stores[table.name] = await table.toArray()
	return stores
}
async function load(stores: Record<string, unknown[]>) {
	await db.transaction("rw", db.tables, async () => {
		for (const table of db.tables) {
			await table.clear()
			await table.bulkAdd(stores[table.name] ?? [])
		}
	})
	await resetSyncDisplay()
}
/** An app version from before change files saves its workspace: it keeps the rows and drops the log. */
function savedByOlderApp(edit: (rows: Workspace) => void) {
	const { changes: _changes, ...backup } = remote()
	edit(backup.tables)
	drive.file = { id: "backup", modifiedTime: pass(1), text: JSON.stringify(backup) }
}

test("Pick up: a waiting change is applied and uploaded, and the next check deletes its file", async () => {
	wait(await kopi())
	await sync()
	expect(await countOf("Kopi")).toBe(1)
	expect(remoteTitles()).toContain("Kopi")
	expect(remoteLog()?.handled.map(h => h.id)).toEqual([changeId(1)])
	expect(getSyncSnapshot()).toMatchObject({ kind: "up-to-date", localDirty: false })

	await sync()
	expect(drive.changes).toEqual([])
	expect(drive.uploads).toBe(1)
	expect(await countOf("Kopi")).toBe(1)
})

test("Pick up: with nothing waiting, a check makes one request more and uploads nothing", async () => {
	const requests: string[] = []
	drive.onRequest = (path, method) => {
		requests.push(`${method} ${path.split("?")[0]}`)
	}
	await sync()
	expect(requests).toEqual(["GET /drive/v3/files/backup", "GET /drive/v3/files"])
	expect(drive.uploads).toBe(0)
})

test("Pick up: the app's workspace equals replay on the exported JSON, for every operation", async () => {
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	for (const { name, input } of EVERY_OPERATION) {
		maker.make(name, input(maker.view()) as never)
		wait(...maker.changes.slice(-1))
		await sync()
		expect([name, await backupRows()]).toEqual([name, JSON.parse(JSON.stringify(maker.view()))])
	}
	expect(await refusals()).toEqual([])
	await sync()
	expect(drive.changes).toEqual([])
})

/** A create, an edit that follows from it and a delete, which only their order and doing each once gives. */
async function threeChanges() {
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const { id } = maker.make("record.create", { draft: purchase("Kopi") })
	maker.make("record.update", { id: `${id}-1`, revision: 1, draft: purchase("Teh", 15) })
	maker.make("budget.delete", { id: IDS.budgets.manual })
	return maker
}

test("Pick up: wherever a check dies, the next ones finish it: nothing lost, repeated or in conflict", {
	timeout: 60_000,
}, async () => {
	const start = await dump()
	const file = drive.file
	const maker = await threeChanges()
	const expected = JSON.parse(JSON.stringify(maker.view()))
	let steps = 0
	for (const when of ["before Drive acts", "after Drive acted"] as const) {
		for (let at = 0; ; at++) {
			await load(start)
			drive.file = file && { ...file }
			drive.changes = maker.changes.map(change => waiting(change))
			let seen = 0
			let died = false
			const step = () => {
				if (seen++ < at) return
				died = true
				throw new TypeError("Failed to fetch")
			}
			if (when === "before Drive acts") drive.onRequest = step
			else drive.onAnswer = step
			await sync()
			await sync()
			drive.onRequest = () => undefined
			drive.onAnswer = () => undefined
			const kinds: string[] = []
			for (let i = 0; i < 4; i++) {
				await sync()
				kinds.push(getSyncSnapshot().kind)
			}
			const label = `${when}, request ${at}`
			expect([label, kinds]).toEqual([label, Array(4).fill("up-to-date")])
			expect([label, await backupRows()]).toEqual([label, expected])
			expect([label, drive.changes]).toEqual([label, []])
			expect([label, remoteTitles()]).toEqual([label, await titles()])
			expect([label, await refusals()]).toEqual([label, []])
			if (!died) break
			steps++
		}
	}
	expect(steps).toBeGreaterThan(20)
})

test("Pick up: a failure that passes on the next request loses nothing, whichever request it was", {
	timeout: 60_000,
}, async () => {
	const start = await dump()
	const file = drive.file
	const maker = await threeChanges()
	const expected = JSON.parse(JSON.stringify(maker.view()))
	for (let at = 0; ; at++) {
		await load(start)
		drive.file = file && { ...file }
		drive.changes = maker.changes.map(change => waiting(change))
		let seen = 0
		drive.onRequest = () => {
			if (seen++ === at) throw new TypeError("Failed to fetch")
		}
		for (let i = 0; i < 5; i++) await sync()
		expect([at, await backupRows()]).toEqual([at, expected])
		expect([at, drive.changes]).toEqual([at, []])
		expect([at, await refusals()]).toEqual([at, []])
		if (seen <= at) break
	}
})

test("Pick up: two devices that apply the same file agree, with one copy and no conflict", async () => {
	const start = await dump()
	wait(await kopi())
	let phone = start
	let isFirst = true
	// The phone runs a whole check of its own while this device is about to upload.
	drive.onRequest = async (path, method) => {
		if (!path.startsWith("/upload/") || method !== "PATCH" || !isFirst) return
		isFirst = false
		phone = await dump()
	}
	await sync()
	const laptop = await dump()
	await load(phone)
	await sync()
	expect(getSyncSnapshot().kind).toBe("up-to-date")
	expect(await countOf("Kopi")).toBe(1)
	await load(laptop)
	for (let i = 0; i < 2; i++) await sync()
	expect(getSyncSnapshot().kind).toBe("up-to-date")
	expect(await countOf("Kopi")).toBe(1)
	expect(drive.changes).toEqual([])
	expect(remoteTitles().filter((t: string) => t === "Kopi")).toHaveLength(1)
})

test("Pick up: a backup another device saves before the upload is kept, and the change is made on it", async () => {
	wait(await kopi())
	drive.onRequest = path => {
		if (!path.startsWith("/drive/v3/files/change-") || !path.includes("alt=media")) return
		const backup = remote()
		backup.tables.records[0].title = "Edited on the phone"
		drive.file = { id: "backup", modifiedTime: pass(1), text: JSON.stringify(backup) }
		drive.onRequest = () => undefined
	}
	for (let i = 0; i < 3; i++) await sync()
	expect(getSyncSnapshot().kind).toBe("up-to-date")
	expect(await titles()).toContain("Edited on the phone")
	expect(await countOf("Kopi")).toBe(1)
	expect(remoteTitles()).toEqual(await titles())
	expect(drive.changes).toEqual([])
})

test("Pick up: a backup saved over the upload, without the change, gets the change again", async () => {
	const before = remote()
	wait(await kopi())
	await sync()
	// Another device's upload had already begun, and lands just before this one is noted as synced, so the
	// time of the backup alone does not show it as newer.
	drive.file = {
		id: "backup",
		modifiedTime: new Date(clock - 1).toISOString(),
		text: JSON.stringify(before),
	}
	for (let i = 0; i < 3; i++) await sync()
	expect(await countOf("Kopi")).toBe(1)
	expect(remoteTitles()).toContain("Kopi")
	expect(drive.changes).toEqual([])
})

test("Pick up: an edit made here while changes apply is kept and uploaded", async () => {
	const record = (await db.records.toArray())[0]
	wait(await kopi(), await kopi("Teh", 1))
	let edits = 0
	drive.onRequest = async (path, method) => {
		if (method !== "PATCH" || path.startsWith("/upload/")) return
		await db.records.update(record?.id ?? "", { title: `Edit ${++edits}` })
	}
	for (let i = 0; i < 2; i++) await sync()
	expect(edits).toBe(2)
	expect(await titles()).toEqual(expect.arrayContaining(["Edit 2", "Kopi", "Teh"]))
	expect(remoteTitles()).toEqual(await titles())
	expect(drive.changes).toEqual([])
})

test("Pick up: an edit made here before a failed upload is still a conflict once Drive changes too", async () => {
	wait(await kopi())
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) throw new TypeError("Failed to fetch")
	}
	await sync()
	expect(getSyncSnapshot().kind).toBe("error")
	drive.onRequest = () => undefined
	const mine = await createRecord({
		title: "Mine",
		amount: 1,
		datetime: "2026-10-15T10:00",
		categoryId: IDS.categories.dining,
	})
	savedByOlderApp(() => undefined)
	await sync()
	expect(getSyncSnapshot().kind).toBe("conflict")
	expect((await getRecord(mine)).title).toBe("Mine")
	const uploads = drive.uploads
	await sync()
	expect([drive.uploads, drive.changes.length]).toEqual([uploads, 1])
})

test("Pick up: a file whose delete fails is not applied again, even over an edit made after it", async () => {
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const { id } = maker.make("record.create", { draft: purchase("Kopi") })
	const budget = { name: "Set", amount: 5, start_date: "2026-10-01", end_date: "2026-10-31" }
	maker.make("budget.update", { id: IDS.budgets.manual, budget })
	const before = await db.budgets.get(IDS.budgets.manual)
	wait(...maker.changes)
	drive.onRequest = (_path, method) => {
		if (method === "DELETE") throw new TypeError("Failed to fetch")
	}
	await sync()
	// Both edits put the workspace back to what the changes were based on.
	await deleteRecord(`${id}-1`)
	await db.budgets.put(before as NonNullable<typeof before>)
	for (let i = 0; i < 3; i++) await sync()
	expect(drive.changes).toHaveLength(2)
	expect(await countOf("Kopi")).toBe(0)
	expect(await db.budgets.get(IDS.budgets.manual)).toEqual(before)
	expect(remoteLog()?.handled).toHaveLength(2)

	drive.onRequest = () => undefined
	await sync()
	expect(drive.changes).toEqual([])
	expect(await countOf("Kopi")).toBe(0)
})

test("Pick up: a backup an older app version saved over a handled change does not bring the change back", async () => {
	const start = await dump()
	const maker = changeMaker(await backupRows(), NOW.toISOString())
	const { id } = maker.make("record.create", { draft: purchase("Kopi") })
	const budget = { name: "Set", amount: 5, start_date: "2026-10-01", end_date: "2026-10-31" }
	maker.make("budget.update", { id: IDS.budgets.manual, budget })
	const before = await db.budgets.get(IDS.budgets.manual)
	wait(...maker.changes)
	await sync()
	// The older app's user undoes both, so nothing in the rows shows they were made.
	const undone = () =>
		savedByOlderApp(tables => {
			tables.records = tables.records.filter(r => r.id !== `${id}-1`)
			tables.budget_records = tables.budget_records.filter(l => l.record_id !== `${id}-1`)
			tables.budgets = tables.budgets.map(b =>
				b.id === IDS.budgets.manual ? (before as typeof b) : b,
			)
		})
	undone()
	const files = drive.changes.map(file => ({ ...file }))

	// This device remembers both, and deletes the files.
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Kopi")).toBe(0)
	expect(await db.budgets.get(IDS.budgets.manual)).toEqual(before)
	expect(drive.changes).toEqual([])

	// Another device has only the claims to go by. It waits for one still being applied, then refuses.
	await load(start)
	undone()
	drive.changes = files.map(file => ({ ...file }))
	const { uploads } = drive
	await sync()
	expect(drive.changes).toHaveLength(2)
	expect(drive.uploads).toBe(uploads)
	for (const file of drive.changes)
		file.appProperties = { claimed_at: new Date(clock - 11 * 60_000).toISOString() }
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Kopi")).toBe(0)
	expect(await db.budgets.get(IDS.budgets.manual)).toEqual(before)
	expect(drive.changes).toEqual([])
	expect(remoteLog()?.refused.map(r => r.message)).toEqual(
		Array(2).fill(expect.stringContaining("may already have been made")),
	)
})

test("Pick up: a change nobody claimed applies on a backup an older app version saved", async () => {
	savedByOlderApp(tables => {
		if (tables.records[0]) tables.records[0].title = "Edited in an older app"
	})
	wait(await kopi())
	for (let i = 0; i < 2; i++) await sync()
	expect(await titles()).toEqual(expect.arrayContaining(["Edited in an older app", "Kopi"]))
	expect(remoteLog()?.handled).toHaveLength(1)
	expect(drive.changes).toEqual([])
})

test("Pick up: no file is claimed before the backup on Drive carries a log", async () => {
	savedByOlderApp(() => undefined)
	const seen: unknown[] = []
	drive.onRequest = (path, method) => {
		if (method === "PATCH" && path.includes("change-")) seen.push(remoteLog())
	}
	wait(await kopi())
	await sync()
	expect(seen).toEqual([{ handled: [], refused: [], replaced_at: null }])
})

test("Pick up: a stale edit keeps this device's Record, and the refusal is uploaded before its file goes", async () => {
	const record = await createRecord({
		title: "Lunch",
		amount: 10,
		datetime: "2026-10-15T10:00",
		categoryId: IDS.categories.dining,
	})
	await sync()
	const change = changeMaker(await backupRows(), NOW.toISOString()).make("record.update", {
		id: record,
		revision: 1,
		draft: purchase("From the assistant"),
	})
	await updateRecord(record, {
		title: "Edited here",
		amount: 11,
		datetime: "2026-10-15T10:00",
		categoryId: IDS.categories.dining,
	})
	wait(change)
	await sync()
	expect(await getRecord(record)).toMatchObject({ title: "Edited here", amount: 11 })
	expect(remoteLog()?.refused).toMatchObject([
		{
			id: change.id,
			operation: "record.update",
			message: "This Record was changed in Finpoint first, so Finpoint's version was kept.",
		},
	])
	await sync()
	expect(drive.changes).toEqual([])
	expect(remoteLog()?.refused).toHaveLength(1)
})

test("Pick up: files that cannot be read are refused and deleted, and the others still apply", async () => {
	const good = await kopi()
	const file = (n: number, text: string) => ({
		...waiting({ ...good, id: changeId(n) }),
		text,
	})
	const loads: string[] = []
	drive.onRequest = (path, method) => {
		if (method === "GET" && path.includes("change-") && path.includes("alt=media"))
			loads.push(path)
	}
	drive.changes = [
		file(50, "not JSON"),
		file(51, JSON.stringify(good)),
		file(52, "x".repeat(WAITING_LIMITS.fileBytes + 1)),
		{
			...file(53, JSON.stringify(good)),
			id: "change-odd-name",
			name: "finpoint-change-odd.json",
		},
		waiting({ ...good, id: changeId(54), input: { draft: { people: 5 } } }),
	]
	wait(good)
	await sync()
	expect(await countOf("Kopi")).toBe(1)
	expect(loads.filter(path => path.includes(changeId(52)) || path.includes("odd-name"))).toEqual(
		[],
	)
	const messages = (await refusals()).map(r => [r.id, r.message])
	expect(Object.fromEntries(messages)).toEqual({
		[changeId(50)]: "This change could not be read.",
		[changeId(51)]: "This change could not be read.",
		[changeId(52)]: "This change could not be read.",
		"change-odd-name": "This change could not be read.",
		[changeId(54)]: "This change holds something Finpoint cannot use.",
	})
	await sync()
	expect(drive.changes).toEqual([])
})

test("Pick up: an operation this version lacks waits 30 days without another download, then is refused", async () => {
	const change = {
		...(await kopi("Later", 0, minutes(-29 * 24 * 60))),
		operation: "record.split",
	}
	const old = { ...change, id: changeId(2), time: minutes(-31 * 24 * 60) }
	let loads = 0
	drive.onRequest = path => {
		if (path.includes("change-") && path.includes("alt=media")) loads++
	}
	wait(change, old)
	for (let i = 0; i < 3; i++) await sync()
	expect(drive.changes.map(file => file.name)).toEqual([`finpoint-change-${change.id}.json`])
	expect(loads).toBe(2)
	expect(remoteLog()?.refused).toMatchObject([
		{ id: old.id, message: "This change needs a newer version of Finpoint." },
	])
	expect(getSyncSnapshot().kind).toBe("up-to-date")
})

test("Pick up: a change that depends on one that would not load waits for it", async () => {
	const maker = await threeChanges()
	wait(...maker.changes)
	drive.onRequest = path => {
		if (path.includes(`change-${changeId(1)}`) && path.includes("alt=media"))
			throw new TypeError("Failed to fetch")
	}
	await sync()
	expect(await titles()).not.toContain("Teh")
	expect(await db.budgets.get(IDS.budgets.manual)).toBeUndefined()
	expect(await refusals()).toEqual([])
	drive.onRequest = () => undefined
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Teh")).toBe(1)
	expect(drive.changes).toEqual([])
})

test("Pick up: a change that will not save stops neither the others nor the sync", async () => {
	wait(await kopi("Stuck"), await kopi("Kopi", 1))
	const full = (_key: unknown, row: { title: string }) => {
		if (row.title === "Stuck") throw new Error("Disk full")
	}
	db.records.hook("creating", full)
	try {
		await sync()
		expect(getSyncSnapshot().kind).toBe("up-to-date")
		expect(remoteTitles()).toContain("Kopi")
		expect(await titles()).not.toContain("Stuck")
	} finally {
		db.records.hook("creating").unsubscribe(full)
	}
	for (let i = 0; i < 2; i++) await sync()
	expect(await titles()).toEqual(expect.arrayContaining(["Stuck", "Kopi"]))
	expect(drive.changes).toEqual([])
})

test("Pick up: a change that depends on one that would not save waits, then both apply", async () => {
	const maker = await threeChanges()
	wait(...maker.changes)
	const full = () => {
		throw new Error("Disk full")
	}
	db.records.hook("creating", full)
	try {
		await sync()
	} finally {
		db.records.hook("creating").unsubscribe(full)
	}
	expect(await refusals()).toEqual([])
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Teh")).toBe(1)
	expect(await refusals()).toEqual([])
	expect(drive.changes).toEqual([])
})

test("Pick up: a change is not applied while its file cannot be claimed, and those that depend on it wait", async () => {
	const maker = await threeChanges()
	wait(...maker.changes)
	drive.onRequest = (path, method) => {
		if (method === "PATCH" && path.includes(`change-${changeId(1)}`))
			throw new TypeError("Failed to fetch")
	}
	await sync()
	expect(await titles()).not.toContain("Kopi")
	expect(await refusals()).toEqual([])
	drive.onRequest = () => undefined
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Teh")).toBe(1)
	expect(drive.changes).toEqual([])
})

test("Pick up: a file that cannot be loaded or saved is given up after 30 days, and deleted", async () => {
	const days = (n: number) => minutes(-n * 24 * 60)
	const stuck = await kopi("Unsaved", 0, days(31))
	const unloaded = await kopi("Unloaded", 1, days(31))
	const recent = await kopi("Recent", 2, days(29))
	wait(stuck, unloaded, recent)
	drive.onRequest = path => {
		if (path.includes("alt=media") && (path.includes(unloaded.id) || path.includes(recent.id)))
			throw new TypeError("Failed to fetch")
	}
	const full = () => {
		throw new Error("Disk full")
	}
	db.records.hook("creating", full)
	try {
		for (let i = 0; i < 2; i++) await sync()
	} finally {
		db.records.hook("creating").unsubscribe(full)
	}
	expect((await refusals()).map(r => r.id).sort()).toEqual([stuck.id, unloaded.id].sort())
	expect(drive.changes.map(file => file.name)).toEqual([`finpoint-change-${recent.id}.json`])
})

test("Pick up: nothing is touched while paused, offline, signed out or in conflict", async () => {
	wait(await kopi())
	const untouched = async () => {
		expect(await titles()).not.toContain("Kopi")
		expect(drive.changes).toHaveLength(1)
		expect(drive.changes[0]?.appProperties).toBeUndefined()
	}
	await setSyncPaused(true)
	await untouched()

	Object.assign(navigator, { onLine: false })
	await sync()
	await untouched()
	Object.assign(navigator, { onLine: true })

	// Pausing while the files are being read stops before the first claim.
	drive.onRequest = async path => {
		if (path.includes("change-") && path.includes("alt=media")) await setSyncPaused(true)
	}
	await sync()
	await untouched()
	drive.onRequest = () => undefined

	await deleteBudget(IDS.budgets.manual)
	savedByOlderApp(() => undefined)
	await sync()
	expect(getSyncSnapshot().kind).toBe("conflict")
	await untouched()

	drive.signedIn = false
	await disconnectDriveSync()
	await sync()
	await untouched()
})

test("Pick up: a restore from Drive that is followed by changes is still announced as a restore", async () => {
	wait(await kopi())
	savedByOlderApp(tables => {
		if (tables.records[0]) tables.records[0].title = "From the phone"
	})
	const heard: string[] = []
	const stop = subscribeSyncEvents(event => heard.push(event.title))
	try {
		for (let i = 0; i < 3; i++) await sync()
	} finally {
		stop()
	}
	expect(heard).toEqual(["Restored from Drive."])
	expect(await titles()).toEqual(expect.arrayContaining(["From the phone", "Kopi"]))
})

test("Pick up: clearing or restoring here ends the changes made before it, and later ones apply", async () => {
	const backup = JSON.stringify(await exportData())
	for (const [n, replace] of [clearWorkspace, () => importWorkspace(backup)].entries()) {
		const early = changeMaker(await backupRows(), new Date(clock).toISOString(), n * 10)
		wait(early.make("account.create", { account: { name: "Early", balance: 1 } }))
		pass(1)
		await replace()
		pass(1)
		const late = changeMaker(await backupRows(), new Date(clock).toISOString(), n * 10 + 1)
		wait(late.make("account.create", { account: { name: `Late ${n}`, balance: 1 } }))
		for (let i = 0; i < 2; i++) await sync()
		const names = (await db.accounts.toArray()).map(a => a.name)
		expect(names).toContain(`Late ${n}`)
		expect(names).not.toContain("Early")
		expect(remoteLog()?.refused.at(-1)?.message).toBe(
			"The workspace was cleared or restored after this change was made.",
		)
		expect(drive.changes).toEqual([])
	}
})

test("Pick up: restoring an old file does not bring back a change whose file still exists", async () => {
	const old = JSON.stringify(await exportData())
	wait(await kopi())
	drive.onRequest = (_path, method) => {
		if (method === "DELETE") throw new TypeError("Failed to fetch")
	}
	for (let i = 0; i < 2; i++) await sync()
	await importWorkspace(old)
	await sync()
	expect(await countOf("Kopi")).toBe(0)
	drive.onRequest = () => undefined
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Kopi")).toBe(0)
	expect(drive.changes).toEqual([])
	expect(getSyncSnapshot().kind).toBe("up-to-date")
})

test("Pick up: choosing Drive's copy in a conflict applies the change to that copy", async () => {
	wait(await kopi())
	drive.onRequest = path => {
		if (path.startsWith("/upload/")) throw new TypeError("Failed to fetch")
	}
	await sync()
	expect(await countOf("Kopi")).toBe(1)
	drive.onRequest = () => undefined
	await pullDrive()
	expect(await countOf("Kopi")).toBe(0)
	for (let i = 0; i < 2; i++) await sync()
	expect(await countOf("Kopi")).toBe(1)
	expect(drive.changes).toEqual([])
})

test("Pick up: a downloaded backup and the snapshot hash say nothing of changes", async () => {
	const before = await exportData()
	expect(Object.keys(before)).toContain("changes")
	const { changes: _changes, ...plain } = before
	expect(await hashExport(before)).toBe(await hashExport(plain))

	let saved = ""
	const realDocument = Object.getOwnPropertyDescriptor(globalThis, "document")
	const url = spyOn(URL, "createObjectURL").mockImplementation(((blob: Blob) => {
		void blob.text().then(text => {
			saved = text
		})
		return "blob:backup"
	}) as never)
	Object.defineProperty(globalThis, "document", {
		value: {
			createElement: () => ({ click: () => undefined, remove: () => undefined }),
			body: { appendChild: () => undefined },
		},
		configurable: true,
	})
	try {
		await exportWorkspace()
		await new Promise(resolve => setTimeout(resolve, 10))
	} finally {
		url.mockRestore()
		if (realDocument) Object.defineProperty(globalThis, "document", realDocument)
		else Reflect.deleteProperty(globalThis, "document")
	}
	expect(Object.keys(JSON.parse(saved)).sort()).toEqual([
		"app",
		"exported_at",
		"settings",
		"tables",
		"version",
	])
})

test("Drive: a change file is created beside the backup under its change's id", async () => {
	const bodies: string[] = []
	const real = globalThis.fetch
	globalThis.fetch = (async (input: string, init?: RequestInit) => {
		bodies.push(`${init?.method} ${input}\n${init?.body}`)
		return new Response("{}")
	}) as never
	try {
		await createChangeFile("token", changeId(1), '{"format":1}')
	} finally {
		globalThis.fetch = real
	}
	expect(bodies[0]).toContain("POST https://www.googleapis.com/upload/drive/v3/files")
	expect(bodies[0]).toContain(`"name":"finpoint-change-${changeId(1)}.json"`)
	expect(bodies[0]).toContain('"parents":["appDataFolder"]')
	expect(bodies[0]).toContain('{"format":1}')
})

/** The same sequence of numbers from 0 to 1 every run. */
function dice(seed: number) {
	let state = seed
	return () => {
		state = (state * 1103515245 + 12345) % 2147483648
		return state / 2147483648
	}
}

test("Storage: 500 changes over many checks, with random failures and refusals, leave only the backup", {
	timeout: 120_000,
}, async () => {
	const roll = dice(7)
	const maker = changeMaker(await backupRows(), minutes(-600))
	const expected = new Set<string>()
	const made: Change[] = []
	for (let n = 0; n < 500; n++) {
		const change = maker.make("record.create", { draft: purchase(`Purchase ${n}`, 1) })
		const kind = roll()
		if (kind < 0.7) expected.add(`Purchase ${n}`)
		made.push(
			kind < 0.7
				? change
				: kind < 0.85
					? { ...change, input: { draft: { ...purchase("Bad"), category_id: "gone" } } }
					: { ...change, base: "???" as never },
		)
	}
	let isFailing = true
	drive.onRequest = () => {
		if (isFailing && roll() < 0.06) throw new TypeError("Failed to fetch")
	}
	let most = 0
	let waited = 0
	while (made.length || drive.changes.length) {
		if (made.length) wait(...made.splice(0, 25))
		else isFailing = false
		await sync()
		const log = remoteLog()
		most = Math.max(most, log?.handled.length ?? 0)
		waited = Math.max(waited, drive.changes.length)
		expect(log?.refused.length ?? 0).toBeLessThanOrEqual(20)
		expect(getSyncSnapshot().kind).not.toBe("conflict")
	}
	const purchases = (await titles()).filter(title => title.startsWith("Purchase "))
	expect(purchases.sort()).toEqual([...expected].sort())
	expect(await countOf("Bad")).toBe(0)
	expect(remoteTitles()).toEqual(await titles())
	expect(waited).toBeLessThanOrEqual(WAITING_LIMITS.files)
	expect(most).toBeLessThanOrEqual(WAITING_LIMITS.files)

	pass(61)
	wait(await kopi("Last", 900, new Date(clock).toISOString()))
	for (let i = 0; i < 2; i++) await sync()
	expect(drive.changes).toEqual([])
	expect(remoteLog()?.handled).toHaveLength(1)
	expect(drive.file?.text.length).toBeLessThan(400_000)
})
