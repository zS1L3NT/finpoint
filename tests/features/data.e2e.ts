// The Data page: staying local when signed out, backup files, clearing and demo data, the Google
// Drive card and the Drive overwrite confirmation. Google never answers: with Drive turned on,
// fakeDrive stands in for the sign-in broker and the Drive API.
import { readFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalEntrance, expectModalExit, expectModalMotion } from "../support/modal-motion"
import { storedRows } from "../support/record-editing"
import { driveBackup, startOver } from "../support/startup"
import { fakeDrive } from "../support/workflows"

/** Collects every request the page makes to Google and fails each one. */
async function blockGoogle(page: Page) {
	const requests: string[] = []
	await page.route(/^https:\/\/[^/]*(google|gstatic|googleapis)[^/]*\//, route => {
		requests.push(route.request().url())
		return route.abort()
	})
	return requests
}

const recordCount = async (page: Page) => (await storedRows(page, "records")).length

/**
 * The populated scenario after a Drive sync an hour before now (15 October 2026, 04:00 UTC), with
 * the Drive copy last changed two hours before now and a background check at 03:30.
 */
function synced() {
	return fixture("populated", {
		meta: [
			...(fixture("populated").stores.meta ?? []),
			{ key: "drive_file_id", value: "test-file" },
			{ key: "drive_last_sync_at", value: "2026-10-15T03:00:00.000Z" },
			{ key: "drive_remote_time", value: "2026-10-15T02:00:00.000Z" },
			{ key: "drive_last_check_at", value: "2026-10-15T03:30:00.000Z" },
		],
	})
}

/**
 * The backup Drive holds: the populated workspace plus one Record that exists only in Drive, so
 * a copy written over it is told apart from it.
 */
function driveCopy() {
	const stores = fixture("populated").stores
	const records = stores.records ?? []
	return JSON.stringify({
		app: "finpoint",
		version: 10,
		exported_at: "2026-10-15T03:45:00.000Z",
		settings: {},
		tables: {
			...stores,
			records: [...records, { ...records[0], id: "drive-only", title: "Drive-only Record" }],
		},
	})
}

test("Data page: signed out, the workspace stays in this browser and nothing calls Google", async ({
	page,
}) => {
	const google = await blockGoogle(page)
	await page.goto("/sync")
	await expect(page.getByText("Saved in this browser only", { exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: /Download backup/ })).toBeVisible()
	await page.reload()
	await expect(page.getByText("Saved in this browser only", { exact: true })).toBeVisible()
	expect(google).toEqual([])
})

test("Data page: a downloaded backup holds the workspace and restores it into an empty browser", async ({
	page,
}) => {
	await page.goto("/sync")
	const [download] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: /Download backup/ }).click(),
	])
	expect(download.suggestedFilename()).toMatch(/^finpoint-backup-.*\.json$/)
	const backup = JSON.parse(await readFile(await download.path(), "utf8")) as {
		app: string
		tables: { records: unknown[]; statements: unknown[] }
	}
	// The populated scenario has 15 Records and 20 Statements.
	expect(backup.app).toBe("finpoint")
	expect(backup.tables.records).toHaveLength(15)
	expect(backup.tables.statements).toHaveLength(20)
	await expect(page.getByText("Backup file downloaded.", { exact: true })).toBeVisible()

	await seed(page, fixture("empty"))
	await page.goto("/sync")
	await expect(page.getByRole("button", { name: /Download backup/ })).toBeDisabled()
	expect(await recordCount(page)).toBe(0)
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.getByRole("button", { name: /Restore from a backup file/ }).click(),
	])
	await chooser.setFiles([
		{
			name: "finpoint-backup.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(backup)),
		},
	])
	await page.getByRole("button", { name: "Restore", exact: true }).click()
	await expect(page.getByText("Backup file restored.", { exact: true })).toBeVisible()
	expect(await recordCount(page)).toBe(15)
	await page.goto(`/records?record=${IDS.records.salaryIncome}`)
	await expect(page.getByRole("dialog", { name: "Record", exact: true })).toContainText(
		"Monthly Salary",
	)
})

test("Data page: cancelling Clear all data, by pointer or keyboard, keeps the workspace", async ({
	page,
}) => {
	await page.goto("/sync")
	const clear = page.getByRole("button", { name: "Clear all data", exact: true })
	await clear.click()
	await expect(
		page.getByRole("button", { name: "Yes, clear everything", exact: true }),
	).toBeVisible()
	await page.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(clear).toBeVisible()
	expect(await recordCount(page)).toBe(15)

	await clear.focus()
	await page.keyboard.press("Enter")
	const cancel = page.getByRole("button", { name: "Cancel", exact: true })
	await expect(cancel).toBeVisible()
	await cancel.focus()
	await page.keyboard.press("Enter")
	await expect(clear).toBeVisible()
	expect(await recordCount(page)).toBe(15)
	await page.goto("/records")
	await expect(
		page
			.getByRole("main")
			.getByRole("link", { name: "Open Monthly Salary", exact: true })
			.filter({ visible: true }),
	).toBeVisible()
})

test("Data page: arming one destructive button disarms the other", async ({ page }) => {
	await page.goto("/sync")
	await page.getByRole("button", { name: "Load demo data", exact: true }).click()
	await expect(
		page.getByRole("button", { name: "Replace with demo data", exact: true }),
	).toBeVisible()
	await page.getByRole("button", { name: "Clear all data", exact: true }).click()
	await expect(
		page.getByRole("button", { name: "Yes, clear everything", exact: true }),
	).toBeVisible()
	await expect(page.getByRole("button", { name: "Load demo data", exact: true })).toBeVisible()
	await expect(
		page.getByRole("button", { name: "Replace with demo data", exact: true }),
	).toHaveCount(0)
	expect(await recordCount(page)).toBe(15)
})

test("Google Drive card: before connecting, it offers Connect Google Drive once and no sync controls", async ({
	page,
}) => {
	await fakeDrive(page, { signedIn: false, modifiedTime: null })
	await page.goto("/sync")
	await expect(page.getByText("Sync across devices", { exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Connect Google Drive" })).toHaveCount(1)
	await expect(page.getByRole("button", { name: "Overwrite Drive" })).toHaveCount(0)
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0)
})

test("Google Drive card: says how sync stands in one line with one time, has no Sync now, and swaps Pause for Reconnect while sign-in has expired (D-097)", async ({
	page,
}) => {
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-15T02:00:00.000Z",
		backup: driveCopy(),
	})
	await seed(page, synced())
	await page.goto("/sync")
	await expect(page.getByText("In sync", { exact: true })).toBeVisible()
	await expect(page.getByText(/^Last synced /)).toBeVisible()
	await expect(page.getByText(/last (drive change|checked)/i)).toHaveCount(0)
	await expect(page.getByRole("button", { name: /^Sync/ })).toHaveCount(0)
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible()

	// The sign-in broker has lost the session: the card asks to reconnect and offers no Pause.
	drive.signedIn = false
	await page.reload()
	await expect(page.getByText("Reconnect to resume syncing.", { exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0)
	await expect(page.getByRole("button", { name: "Overwrite browser" })).toBeDisabled()
	// Every Google request went to the Drive API and was one the Drive answers.
	expect(drive.rejected).toEqual([])
	expect(
		drive.requests.every(request => request.split(" ")[1]?.startsWith("www.googleapis.com/")),
	).toBe(true)
})

/** Drive changed after the last sync and so did this browser: the card asks which copy to keep. */
async function openConflict(page: Page) {
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-15T03:45:00.000Z",
		backup: driveCopy(),
	})
	await seed(page, synced())
	await page.goto("/sync")
	await expect(page.getByText("Both copies changed", { exact: true })).toBeVisible()
	const keep = page.getByRole("button", { name: "Overwrite Drive", exact: true })
	return { drive, keep }
}

const confirmation = (page: Page) =>
	page.getByRole("alertdialog", { name: "Overwrite the Google Drive copy?", exact: true })

test("Drive overwrite confirmation: Cancel keeps both copies, and Overwrite Drive writes this browser's copy to Drive", async ({
	page,
}) => {
	const { drive, keep } = await openConflict(page)
	const remote = driveCopy()
	await keep.click()
	await expect(confirmation(page)).toContainText("Changes that exist only in Drive will be lost.")
	await confirmation(page).getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(confirmation(page)).toHaveCount(0)
	await expect(keep).toBeVisible()
	// Drive still holds its own copy, untouched.
	expect(drive.backup).toBe(remote)
	expect(drive.modifiedTime).toBe("2026-10-15T03:45:00.000Z")

	await keep.click()
	await confirmation(page).getByRole("button", { name: "Overwrite Drive", exact: true }).click()
	await expect(confirmation(page)).toHaveCount(0)
	await expect(page.getByText("Saved data to your Drive.", { exact: true })).toBeVisible()
	await expect(page.getByText("Both copies changed", { exact: true })).toHaveCount(0)
	// Drive now holds this browser's workspace: the populated scenario's 15 Records and 20
	// Statements, and not the Record that existed only in Drive.
	const stores = fixture("populated").stores
	const saved = JSON.parse(drive.backup ?? "{}") as {
		app: string
		tables: { records: { id: string; title: string }[]; statements: { id: string }[] }
	}
	expect(saved.app).toBe("finpoint")
	expect(saved.tables.records.map(record => record.title).sort()).toEqual(
		(stores.records ?? []).map(record => String(record.title)).sort(),
	)
	expect(saved.tables.records).toHaveLength(15)
	expect(saved.tables.statements.map(statement => statement.id).sort()).toEqual(
		(stores.statements ?? []).map(statement => String(statement.id)).sort(),
	)
	expect(saved.tables.statements).toHaveLength(20)
	expect(drive.backup).not.toContain("Drive-only Record")
	expect(drive.requests.filter(request => request.startsWith("PATCH "))).toEqual([
		"PATCH www.googleapis.com/upload/drive/v3/files/test-file",
	])
	expect(drive.rejected).toEqual([])
})

test("Drive overwrite confirmation: Tab and Shift+Tab cycle through its two buttons without leaving it, and Escape closes it", async ({
	page,
}) => {
	const { keep } = await openConflict(page)
	await keep.focus()
	await page.keyboard.press("Enter")
	const dialog = confirmation(page)
	await expect(dialog).toBeVisible()
	// Which button has focus, once focus is back inside the dialog. The dialog may briefly hand
	// focus to a guard outside it on the way round.
	const focused = new Set<string>()
	for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
		await page.keyboard.press(key)
		await expect
			.poll(() => dialog.evaluate(element => element.contains(document.activeElement)))
			.toBe(true)
		focused.add(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""))
	}
	expect([...focused].sort()).toEqual(["Cancel", "Overwrite Drive"])
	await page.keyboard.press("Escape")
	await expect(dialog).toHaveCount(0)
	await expect(keep).toBeVisible()
})

test("Drive overwrite confirmation: it takes focus when it opens, and closing it with Cancel or Escape leaves the page usable, so it opens again from the keyboard", async ({
	page,
}) => {
	const { keep } = await openConflict(page)
	const dialog = confirmation(page)
	const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
	for (const close of ["Cancel", "Escape"] as const) {
		await keep.focus()
		await page.keyboard.press("Enter")
		await expect(dialog, `${close}: opens from the keyboard`).toBeVisible()
		await expect(cancel, `${close}: focus moves into the dialog, onto Cancel`).toBeFocused()
		if (close === "Cancel") await cancel.click()
		else await page.keyboard.press("Escape")
		await expect(dialog, `${close}: the dialog closes`).toHaveCount(0)
		await expect(keep, `${close}: the page behind it is reachable again`).toBeVisible()
		await keep.focus()
		await expect(keep, `${close}: focus can move back to Overwrite Drive`).toBeFocused()
	}
})

test("Drive conflict: Overwrite browser takes in the Drive copy at once, without a confirmation", async ({
	page,
}) => {
	const { drive } = await openConflict(page)
	const remote = drive.backup
	await page.getByRole("button", { name: "Overwrite browser", exact: true }).click()
	await expect(page.getByText("Restored data from your Drive.", { exact: true })).toBeVisible()
	await expect(page.getByText("Both copies changed", { exact: true })).toHaveCount(0)
	// The Drive copy holds one Record this browser never had.
	expect(await recordCount(page)).toBe(16)
	expect(drive.backup).toBe(remote)
	expect(drive.rejected).toEqual([])
})

test("Google Drive card: with no connection it says Offline and disables the buttons that need Drive", async ({
	page,
	context,
}) => {
	await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-15T02:00:00.000Z",
		backup: driveCopy(),
	})
	await seed(page, synced())
	await page.goto("/sync")
	await expect(page.getByText("In sync", { exact: true })).toBeVisible()

	await context.setOffline(true)
	await expect(page.getByRole("heading", { name: "Offline", exact: true })).toBeVisible()
	await expect(page.getByText("In sync", { exact: true })).toHaveCount(0)
	for (const name of ["Overwrite browser", "Overwrite Drive"])
		await expect(page.getByRole("button", { name, exact: true })).toBeDisabled()
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled()
})

test("Google Drive card: its buttons keep their places when sync is paused, in conflict or signed out", async ({
	page,
}) => {
	const places = async (connection: string) => {
		const names = ["Overwrite browser", "Overwrite Drive", connection, "Disconnect"]
		const boxes = await Promise.all(
			names.map(name => page.getByRole("button", { name, exact: true }).boundingBox()),
		)
		return boxes.map(box => box && [Math.round(box.x), Math.round(box.y)])
	}
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-15T02:00:00.000Z",
		backup: driveCopy(),
	})
	await seed(page, synced())
	await page.goto("/sync")
	await expect(page.getByText("In sync", { exact: true })).toBeVisible()
	const inSync = await places("Pause")

	await page.getByRole("button", { name: "Pause", exact: true }).click()
	await expect(page.getByText("Sync paused", { exact: true })).toBeVisible()
	expect(await places("Resume")).toEqual(inSync)
	await page.getByRole("button", { name: "Resume", exact: true }).click()
	await expect(page.getByText("In sync", { exact: true })).toBeVisible()

	drive.signedIn = false
	await page.reload()
	await expect(page.getByText("Reconnect to resume syncing.", { exact: true })).toBeVisible()
	expect(await places("Reconnect")).toEqual(inSync)

	await openConflict(page)
	expect(await places("Pause")).toEqual(inSync)
})

// Broken today, and not a register decision: the confirmation opens from state (`confirmingPush`
// in app/sync/page.tsx), not from an AlertDialogTrigger, so Radix has no trigger to return focus to.
// Measured at 54640bcd, on desktop and mobile, after opening it by keyboard from Overwrite Drive:
// closing with Cancel and closing with Escape both leave document.activeElement on <body>. The app
// code is byte-identical at a289a8fb, so the first suite's alert-dialog check passed only because
// its harness dialog had a trigger. Phase 2 changes no app code; when focus is restored, drop
// `.fixme`.
test.fixme("Drive overwrite confirmation: closing it with Cancel or Escape returns focus to Overwrite Drive", async ({
	page,
}) => {
	const { keep } = await openConflict(page)
	const dialog = confirmation(page)
	for (const close of ["Cancel", "Escape"] as const) {
		await keep.focus()
		await page.keyboard.press("Enter")
		await expect(dialog, `${close}: opens from the keyboard`).toBeVisible()
		if (close === "Cancel")
			await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
		else await page.keyboard.press("Escape")
		await expect(dialog, `${close}: the dialog closes`).toHaveCount(0)
		await expect(keep, `${close}: focus is back on Overwrite Drive`).toBeFocused()
	}
})

test("Drive overwrite confirmation: opens and closes on Cancel with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/drive-overwrite-confirmation.tsx",
	},
}, async ({ page }) => {
	const { keep } = await openConflict(page)
	await expectModalMotion(page, confirmation(page), {
		open: () => keep.click(),
		close: () =>
			confirmation(page).getByRole("button", { name: "Cancel", exact: true }).click(),
	})
})

test("Drive overwrite confirmation: closes on Overwrite Drive with motion, and without movement under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		const { drive, keep } = await openConflict(page)
		await expectModalEntrance(page, confirmation(page), () => keep.click())
		await expectModalExit(page, confirmation(page), () =>
			confirmation(page)
				.getByRole("button", { name: "Overwrite Drive", exact: true })
				.click(),
		)
		await expect(page.getByText("Saved data to your Drive.", { exact: true })).toBeVisible()
		expect(drive.rejected).toEqual([])
	}
})

// ---------------------------------------------------------------------------------------------
// Startup seeding beside existing rows (BD-044)

/** A Drive copy another device saved, holding one Account this browser has never had. */
const elsewhere = driveBackup({
	accounts: [{ id: "drive-acc", name: "DRIVE COPY", balance: 0, bank: "UOB" }],
})

/** Drive was left alone: it still holds the other device's copy, and nothing was uploaded. */
function expectDriveUntouched(drive: Awaited<ReturnType<typeof fakeDrive>>) {
	expect(
		drive.requests.filter(request => request.includes("/upload/")),
		"no upload reached Drive",
	).toEqual([])
	expect(drive.backup === elsewhere, "Drive still holds the other device's copy").toBe(true)
	expect(drive.rejected).toEqual([])
}

test("Drive sync: starter rows seeded beside an existing workspace still count as changes, so a Drive copy waits for a decision instead of replacing them", async ({
	page,
}) => {
	// A workspace that holds an Account but was never seeded, as one restored before seeding
	// ran. Starting the app seeds the starter Categories beside it.
	await seed(
		page,
		fixture("empty", {
			accounts: [{ id: "frank", name: "FRANK", balance: 0, bank: "OCBC" }],
			meta: [],
		}),
	)
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-14T09:00:00.000Z",
		backup: elsewhere,
	})
	await page.goto("/sync")
	await expect(page.getByText("Both copies changed").first()).toBeVisible({ timeout: 20_000 })
	// While the conflict waits for a decision, Drive keeps the other device's copy.
	expectDriveUntouched(drive)

	await page.goto("/accounts")
	await expect(page.getByRole("main").getByText("FRANK", { exact: true })).toBeVisible()
	await expect(page.getByRole("main").getByText("DRIVE COPY", { exact: true })).toHaveCount(0)
	await page.goto("/categories")
	await expect(page.getByRole("main").getByText("Groceries", { exact: true })).toBeVisible()
	expectDriveUntouched(drive)
})

test("Drive sync: a fresh workspace's untouched starter rows give way to the Drive copy", async ({
	page,
}) => {
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-14T09:00:00.000Z",
		backup: elsewhere,
	})
	await startOver(page, "/accounts")
	await expect(page.getByRole("main").getByText("DRIVE COPY", { exact: true })).toBeVisible({
		timeout: 20_000,
	})
	await page.goto("/sync")
	await expect(page.getByText("Both copies changed")).toHaveCount(0)
	// Taking in the Drive copy writes nothing back to Drive.
	expectDriveUntouched(drive)
})
