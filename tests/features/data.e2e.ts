// The Data page: staying local when signed out, backup files, clearing and demo data, the Google
// Drive card and the Drive overwrite confirmation. Google never answers: with Drive turned on,
// fakeDrive stands in for the sign-in broker and the Drive API.
import { readFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import { fixture, IDS } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { expectModalEntrance, expectModalExit } from "../support/motion"
import { storedRows } from "../support/record-editing"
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

/** The text under each of the Drive card's time labels. */
async function driveTimes(page: Page) {
	const terms = (await page.getByRole("term").allInnerTexts()).map(text => text.trim())
	const values = (await page.getByRole("definition").allInnerTexts()).map(text => text.trim())
	return Object.fromEntries(terms.map((term, index) => [term, values[index]]))
}

test("Google Drive card: shows Last synced and Last Drive change but no Last checked time, offers Pause, and hides Pause while sign-in has expired (D-097)", async ({
	page,
}) => {
	const drive = await fakeDrive(page, {
		signedIn: true,
		modifiedTime: "2026-10-15T02:00:00.000Z",
		backup: driveCopy(),
	})
	await seed(page, synced())
	await page.goto("/sync")
	const pause = page.getByRole("button", { name: "Pause", exact: true })
	await expect(pause).toBeVisible()
	await expect(page.getByText("Connected", { exact: true })).toBeVisible()
	await expect
		.poll(async () => Object.keys(await driveTimes(page)))
		.toEqual(expect.arrayContaining(["Last synced", "Last Drive change"]))
	const times = await driveTimes(page)
	expect(times["Last synced"]).not.toBe("Never")
	expect(times["Last Drive change"]).not.toBe("Never")
	// The background check at 03:30 is a technical detail the card never shows.
	await expect(page.getByText(/last checked/i)).toHaveCount(0)
	expect(Object.keys(times)).not.toContain("Last checked")

	// The sign-in broker has lost the session: the card asks to reconnect and offers no Pause.
	drive.signedIn = false
	await page.reload()
	await expect(page.getByText("Sign-in expired", { exact: false }).first()).toBeVisible()
	await expect(page.getByRole("button", { name: "Reconnect", exact: true })).toBeVisible()
	await expect(page.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0)
	await expect(page.getByText(/last checked/i)).toHaveCount(0)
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
	const keep = page.getByRole("button", { name: "Keep this browser", exact: true })
	await expect(keep).toBeVisible()
	return { drive, keep }
}

const confirmation = (page: Page) =>
	page.getByRole("alertdialog", { name: "Replace the Google Drive backup?", exact: true })

test("Drive overwrite confirmation: Cancel keeps both copies, and Replace Drive backup writes this browser's copy to Drive", async ({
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
	await confirmation(page)
		.getByRole("button", { name: "Replace Drive backup", exact: true })
		.click()
	await expect(confirmation(page)).toHaveCount(0)
	await expect(page.getByText("Saved data to your Drive.", { exact: true })).toBeVisible()
	await expect(keep).toHaveCount(0)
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

test("Drive overwrite confirmation: opens and closes on Cancel with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/drive-overwrite-confirmation.tsx",
	},
}, async ({ page }) => {
	const { keep } = await openConflict(page)
	await expectModalMotion(page, '[role="alertdialog"]', {
		open: () => keep.click(),
		close: () =>
			confirmation(page).getByRole("button", { name: "Cancel", exact: true }).click(),
	})
})

test("Drive overwrite confirmation: closes on Replace Drive backup with motion, and without movement under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		const { drive, keep } = await openConflict(page)
		await expectModalEntrance(page, '[role="alertdialog"]', () => keep.click())
		await expectModalExit(page, '[role="alertdialog"]', () =>
			confirmation(page)
				.getByRole("button", { name: "Replace Drive backup", exact: true })
				.click(),
		)
		await expect(page.getByText("Saved data to your Drive.", { exact: true })).toBeVisible()
		expect(drive.rejected).toEqual([])
	}
})
