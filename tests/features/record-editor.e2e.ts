import type { Locator, Page } from "@playwright/test"
import { instrument } from "../../scripts/bench-probe"
import { IDS, type Row } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalExit, expectModalMotion } from "../support/modal-motion"
import { expectPaintedStill, paintedRows, record } from "../support/painted"
import { paintedEdgeBelow } from "../support/painted-series"
import {
	borderPixels,
	chooseCategory,
	colour,
	computed,
	createRecordFor,
	expectHeldRead,
	heldReadCount,
	holdReads,
	holdWrites,
	markedPixels,
	openRecordCreator,
	openRecordEditor,
	pickOption,
	populatedWith,
	releaseReads,
	releaseWrites,
	rowLink,
	select,
	storedRows,
} from "../support/record-editing"
import { box, settle } from "../support/shell"
import { startOver, V10_SCHEMA } from "../support/startup"

const longText = "Editor café 日本語 — ".repeat(12)

/** Whether a painted colour is the autofill green: green clearly above red and blue. */
const green = ([r, g, b]: number[]) => (g ?? 0) > (r ?? 0) + 40 && (g ?? 0) > (b ?? 0)
/** Whether a painted colour is the Mismatch amber: red over green over blue. */
const amber = ([r, g, b]: number[]) => (r ?? 0) > (g ?? 0) && (g ?? 0) > (b ?? 0) + 40

/** Whether a field paints the autofill green somewhere on its border. */
const paintsGreen = async (page: Page, field: Locator) => {
	// A focused field paints its focus ring over the border, so read it unfocused.
	await field.evaluate(element => (element as HTMLElement).blur())
	return (await borderPixels(page, field)).some(pixel => green(pixel))
}

const recordPreview = (page: Page) => page.getByRole("dialog", { name: "Record", exact: true })

/** The Record's own Amount, not an Allocation's (which is also named Amount). */
const recordAmount = (dialog: Locator) => dialog.getByLabel("Amount", { exact: true }).first()

/** A rule a Statement description matches, as the Statement Rules page stores it. */
function rule(
	id: string,
	name: string,
	minute: number,
	match: string,
	actions: Row,
	enabled = true,
) {
	const at = `2026-10-01T00:${String(minute).padStart(2, "0")}:00.000Z`
	return {
		id,
		name,
		enabled,
		conditions: { mode: "all", items: [{ operator: "contains", value: match }] },
		actions,
		created_at: at,
		updated_at: at,
	}
}

const starbucksRule = rule("rule-starbucks", "Starbucks coffee", 1, "starbucks", {
	title: { value: "Morning coffee" },
	category_id: { value: IDS.categories.dining },
})

/**
 * Two September coffees with the team at Raffles Place, which teach the creator to suggest
 * "Coffee with team", "Alex" and "Raffles Place" for a Starbucks Statement.
 */
function learnedCoffee() {
	const coffee = (day: string) => ({
		statement: {
			id: `s-coffee-${day}`,
			account_id: IDS.accounts.uob,
			datetime: `2026-09-${day} 12:00`,
			description: `STARBUCKS 30${day}`,
			amount: -7.2,
			is_pending: 0,
		},
		record: {
			id: `r-coffee-${day}`,
			title: "Coffee with team",
			people: ["Alex"],
			location_id: "l-raffles",
			to_location_id: null,
			description: null,
			datetime: `2026-09-${day} 12:00`,
			amount: -7.2,
			category_id: IDS.categories.dining,
			treatment_choice: { kind: "category" },
			monthly_budget_choice: { kind: "category" },
			revision: 1,
		},
		allocation: { statement_id: `s-coffee-${day}`, record_id: `r-coffee-${day}`, amount: -7.2 },
	})
	const days = [coffee("01"), coffee("02")]
	return {
		statements: days.map(day => day.statement),
		records: days.map(day => day.record),
		allocations: days.map(day => day.allocation),
		locations: [
			{ id: "l-raffles", name: "Raffles Place", type: "place", parent_id: "t1-l-sg-city" },
		],
	}
}

// ---------------------------------------------------------------------------------------------
// Mismatch and Allocations

test("Record editor: a Mismatch gives Amount an amber border and one quiet line, Mismatch · Allocated $X · Use total, never an alert (D-058)", async ({
	page,
}) => {
	// Hawker Dinner is -$60.00 with -$25.00 allocated.
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	const amount = recordAmount(dialog)
	// The box holds the Record's currency as well as its digits, so it draws the border.
	const box = dialog
		.getByRole("group")
		.filter({ has: page.getByLabel("Record currency", { exact: true }) })
		.last()
	expect(amber(await colour(box, "border-top-color")), "amber border").toBe(true)
	const line = dialog.getByRole("status").filter({ hasText: "Mismatch" })
	await expect(line).toHaveCount(1)
	await expect(line).toContainText("Mismatch")
	await expect(line).toContainText("Allocated -$25.00")
	await expect(line.getByRole("button", { name: "Use total -$25.00", exact: true })).toHaveText(
		"Use total",
	)
	await expect(dialog.getByRole("alert")).toHaveCount(0)

	// A matching amount has neither the border nor any Allocated line.
	await amount.fill("-25")
	await expect(line).toHaveCount(0)
	await expect(dialog.getByText(/Allocated/)).toHaveCount(0)
	expect(amber(await colour(box, "border-top-color"))).toBe(false)
})

test("Record creator: an Allocation short of the amount warns that the Record stays Incomplete, and Use total takes the Allocations' total", async ({
	page,
}) => {
	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	await dialog.getByLabel("Title", { exact: true }).fill("Short supper")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await recordAmount(dialog).fill("-20")
	const mismatch = dialog.getByRole("status").filter({ hasText: "Mismatch" })
	await expect(mismatch).toContainText("Allocated -$6.80")
	await expect(mismatch).toContainText(
		"This Record has a Mismatch until its amount equals its Allocations.",
	)
	await mismatch.getByRole("button", { name: "Use total -$6.80", exact: true }).click()
	await expect(mismatch).toHaveCount(0)
	await expect(recordAmount(dialog)).toHaveValue("-6.80")

	await recordAmount(dialog).fill("-20")
	await expect(mismatch).toBeVisible()
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.goto("/records")
	await rowLink(page, "Short supper").click()
	await expect(recordPreview(page).getByText("Mismatch", { exact: true })).toBeVisible()
	await expect(recordPreview(page)).toContainText("$6.80 of $20.00 allocated")
})

test("Record creator: an Allocation over what the Statement has left says how much over it is while typing, and saves", async ({
	page,
}) => {
	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	const over = dialog.getByRole("status").filter({ hasText: "over" })
	await expect(over).toHaveCount(0)
	await dialog.getByLabel("Title", { exact: true }).fill("Greedy supper")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	const allocation = dialog.getByLabel("Amount", { exact: true }).last()
	await allocation.fill("-60")
	await expect(over).toHaveText("$53.20 over")
	await expect(allocation).toHaveAttribute("aria-invalid", "false")
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.goto("/statements")
	await expect(
		page.getByText("$53.20 over", { exact: true }).filter({ visible: true }),
	).toBeVisible()
})

const puttTransfer = populatedWith({
	statements: [
		{
			id: "putt",
			account_id: "t1-acc-dbs",
			datetime: "2026-10-14 20:00",
			description: "PUTT TRANSFER",
			amount: 19.53,
			index: 0,
			is_pending: 0,
		},
	],
})

test("Netted repayment: money a friend took off is offered once the rest is allocated, and reads as Netted on both previews", async ({
	page,
}) => {
	await seed(page, puttTransfer)
	const create = async (title: string, amount: string) => {
		const dialog = await createRecordFor(page, ["putt"])
		await dialog.getByLabel("Title", { exact: true }).fill(title)
		await dialog.getByLabel("Title", { exact: true }).press("Escape")
		await chooseCategory(page, dialog)
		await dialog.getByLabel("Amount", { exact: true }).last().fill(amount)
		await recordAmount(dialog).fill(amount)
		await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
		await expect(dialog).toHaveCount(0)
	}
	await create("Putt dinner", "19.40")
	await create("Putt luggage", "1.49")

	await openRecordEditor(page, "t1-r-partial")
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await editor.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	await expect(page.getByRole("button", { name: /PUTT TRANSFER/ })).toContainText(
		"-$1.36$1.36 over",
	)

	const dialog = await createRecordFor(page, ["putt"])
	await expect(recordAmount(dialog)).toHaveValue("-1.36")
	await expect(dialog.getByLabel("Amount", { exact: true }).last()).toHaveValue("-1.36")
	await expect(dialog.getByText("Netted", { exact: true })).toBeVisible()
	await dialog.getByLabel("Title", { exact: true }).fill("Showerhead")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	await page.goto("/statements?statement=putt")
	const statement = page.getByRole("dialog", { name: "Statement", exact: true })
	await expect(statement).toContainText("Fully allocated across 3 Records")
	await expect(statement.getByText("Netted", { exact: true })).toHaveCount(1)
	const showerhead = statement.getByRole("button", { name: "Open Showerhead", exact: true })
	await expect(showerhead).toContainText("Netted")
	await expect(showerhead).toContainText("-$1.36")

	await showerhead.click()
	const row = recordPreview(page).getByRole("button", { name: "Open PUTT TRANSFER" })
	await expect(row).toContainText("Netted")
	await expect(row).toContainText("-$1.36of $19.53")
})

test("Netted repayment: a Statement with only the netted line says how much is left, not less", async ({
	page,
}) => {
	await seed(page, puttTransfer)
	const dialog = await createRecordFor(page, ["putt"])
	await dialog.getByLabel("Title", { exact: true }).fill("Showerhead")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await dialog.getByLabel("Amount", { exact: true }).last().fill("-1.36")
	await expect(recordAmount(dialog)).toHaveValue("-1.36")
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)

	await page.goto("/statements?statement=putt")
	await expect(page.getByRole("dialog", { name: "Statement", exact: true })).toContainText(
		"-$1.36 of $19.53 allocated · $20.89 left",
	)
})

/** A travel card that bought won, a dinner two friends paid back, and lockers charged in SGD. */
const travelRows = () => {
	const row = (id: string, description: string, time: string, amount: number, won?: number) => ({
		id,
		account_id: "travel",
		datetime: `2026-10-15 ${time}`,
		description,
		amount,
		...(won && { currency: "KRW", native_amount: won }),
		index: 0,
		is_pending: 0,
	})
	return {
		accounts: [
			{
				id: "travel",
				name: "Travel card",
				opening_balance: 0,
				closed_at: null,
				origin: "imported",
				bank: "Revolut",
			},
		],
		statements: [
			row("won", "Exchanged to KRW", "08:00", 300, 310000),
			row("sgd", "Exchanged to KRW", "08:00", -300),
			row("dinner", "Noodle House", "09:22", -37.74, -39000),
			row("alex", "Transfer from ALEX", "10:27", 14.06, 14533),
			row("sam", "Transfer from SAM", "10:29", 19.43, 20073),
			row("lockers", "Station Lockers", "07:19", -20.16),
			row("share", "Transfer from ALEX", "10:40", 6.71, 6939),
		],
		records: [
			{
				id: "luggage",
				title: "Luggage",
				people: [],
				description: null,
				datetime: "2026-10-15 07:19",
				amount: -13.45,
				category_id: IDS.categories.groceries,
				revision: 1,
				treatment_choice: { kind: "category" },
				monthly_budget_choice: { kind: "category" },
				location_id: null,
				to_location_id: null,
			},
		],
		allocations: [
			{ statement_id: "lockers", record_id: "luggage", amount: -20.16 },
			{ statement_id: "share", record_id: "luggage", amount: 6.71 },
		],
	}
}

test("Record creator: a bill paid in won is split in won, and Amount follows until it is typed", async ({
	page,
}) => {
	await seed(page, populatedWith(travelRows()))
	const creator = await createRecordFor(page, ["dinner", "alex", "sam"])
	await expect(creator.getByLabel("Record currency", { exact: true })).toHaveText("KRW")
	const [amount, dinner, ...friends] = await creator.getByLabel("Amount", { exact: true }).all()
	if (!amount || !dinner) throw new Error("Expected an Amount and an Allocation")
	await expect(amount).toHaveValue("-4394")
	await expect(dinner).toHaveValue("-39000")
	for (const friend of friends) await friend.fill("13000")
	await expect(amount).toHaveValue("-13000")
	await expect(creator.getByText("-$12.58", { exact: true })).toBeVisible()
	await expect(creator.getByLabel("SGD value", { exact: true })).toHaveCount(0)
	await expect(creator.getByText("of ₩14,533", { exact: true })).toBeVisible()

	await amount.fill("-12000")
	await expect(creator.getByRole("status")).toContainText("Allocated -₩13,000")
	await friends[0]?.fill("12000")
	await expect(amount).toHaveValue("-12000")
	await friends[0]?.fill("13000")
	await creator.getByRole("button", { name: "Use total -₩13,000" }).click()
	await expect(amount).toHaveValue("-13000")

	await creator.getByLabel("Title", { exact: true }).fill("Noodles")
	await chooseCategory(page, creator)
	await creator.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator).toHaveCount(0)
	expect((await storedRows(page, "records")).find(r => r.title === "Noodles")).toMatchObject({
		amount: -12.58,
		currency: "KRW",
		native_amount: -13000,
	})

	await page.goto("/records")
	await rowLink(page, "Noodles").click()
	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview.getByText("-₩13,000", { exact: true })).toBeVisible()
	await expect(preview.getByText("-$12.58", { exact: true })).toBeVisible()
	await expect(preview.getByText("89.5% of ₩14,533", { exact: true })).toBeVisible()
})

/** Opens the creator and types a dinner paid in won, without what it cost in SGD. */
async function createUnpricedDinner(page: Page) {
	await seed(page, populatedWith({ ...travelRows(), allocations: [] }))
	const creator = await openRecordCreator(page)
	await creator.getByLabel("Title", { exact: true }).fill("Night market")
	await chooseCategory(page, creator)
	await select(page, creator, "Record currency", "KRW · South Korean Won")
	await recordAmount(creator).fill("-21000")
	await expect(creator.getByLabel("SGD value", { exact: true })).toHaveValue("")
	await creator.getByLabel("Time", { exact: true }).fill("19:00")
	await creator.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator).toHaveCount(0)
	const record = (await storedRows(page, "records")).find(r => r.title === "Night market")
	expect(record).toMatchObject({ amount: 0, currency: "KRW", native_amount: -21000 })
	return String(record?.id)
}

async function allocateStatement(page: Page, editor: Locator, description: string) {
	await editor.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	await sheet.getByLabel("Search Statements").fill(description)
	await sheet.getByRole("button", { name: new RegExp(description) }).click()
	await sheet.getByRole("button", { name: "Close", exact: true }).click()
	await expect(sheet).toHaveCount(0)
}

test("Record without its SGD value: saves from the creator as a Mismatch, and a Statement charged in SGD completes it", async ({
	page,
}) => {
	const id = await createUnpricedDinner(page)
	const editor = await openRecordEditor(page, id)
	await expect(editor.getByText("Mismatch", { exact: true }).first()).toBeVisible()
	await allocateStatement(page, editor, "Station Lockers")
	const [amount, share] = await editor.getByLabel("Amount", { exact: true }).all()
	if (!amount || !share) throw new Error("Expected an Amount and an Allocation")
	await expect(amount).toHaveValue("-21000")
	await expect(share).toHaveValue("-21000")
	await expect(editor.getByText("-$20.16", { exact: true }).first()).toBeVisible()
	await expect(editor.getByText("Mismatch", { exact: true })).toHaveCount(0)

	// Only part of it on this card: the rest is at the same rate, and still to allocate.
	await share.fill("-10500")
	await expect(amount).toHaveValue("-21000")
	await expect(editor.getByText("-$40.32", { exact: true }).first()).toBeVisible()
	await expect(editor.getByText("Mismatch", { exact: true }).first()).toBeVisible()
	await share.fill("-21000")
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)
	expect((await storedRows(page, "records")).find(r => r.id === id)).toMatchObject({
		amount: -20.16,
		native_amount: -21000,
	})
})

test("Record without its SGD value: one typed later is kept when a Statement is allocated", async ({
	page,
}) => {
	const id = await createUnpricedDinner(page)
	const editor = await openRecordEditor(page, id)
	await editor.getByLabel("SGD value", { exact: true }).fill("19.50")
	await expect(editor.getByLabel("SGD value", { exact: true })).toHaveValue("-$19.50")
	await allocateStatement(page, editor, "Noodle House")
	await expect(editor.getByText("-$19.50", { exact: true }).first()).toBeVisible()
	await expect(editor.getByText("Mismatch", { exact: true }).first()).toBeVisible()
})

test("Record without its SGD value: the sheet that allocates to it shows what is left in won", async ({
	page,
}) => {
	await createUnpricedDinner(page)
	await page.goto("/allocator?select=1")
	await page.getByRole("checkbox", { name: "Select Statement lockers", exact: true }).click()
	await page.getByRole("button", { name: "Allocate to Incomplete Record", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate to Incomplete Record" })
	await sheet.getByLabel("Search Records").fill("Night market")
	const row = sheet.getByRole("button", { name: /Night market/ })
	await expect(row).toContainText("-₩21,000")
	await expect(row).toContainText("₩21,000 left")
	await row.click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(editor.getByText("-$20.16", { exact: true }).first()).toBeVisible()
	await expect(editor.getByText("Mismatch", { exact: true })).toHaveCount(0)
})

test("amount fields: a Record's Amount and its Allocations take a click anywhere in the box, keep the sign they show and flip it the same way", async ({
	page,
}) => {
	await seed(page, populatedWith({ ...travelRows(), allocations: [] }))
	const creator = await createRecordFor(page, ["dinner", "lockers"])
	const amounts = await creator.getByLabel("Amount", { exact: true }).all()
	expect(amounts).toHaveLength(3)
	const [, dinner, lockers] = amounts
	if (!dinner || !lockers) throw new Error("Expected two Allocations")
	await lockers.fill("20700")
	await expect(lockers).toHaveValue("-20700")

	for (const amount of amounts) {
		await amount.evaluate(input => input.scrollIntoView({ block: "center" }))
		const field = await amount.evaluateHandle(input => input.closest('[role="group"]'))
		const [around, flip] = [
			await field.asElement()?.boundingBox(),
			await box(
				creator
					.getByRole("button", { name: "Make amount positive", exact: true })
					.nth(amounts.indexOf(amount)),
			),
		]
		if (!around) throw new Error("Expected the box around an amount")
		const digits = await box(amount)
		for (const [x, y] of [
			[flip.x - 4, around.y + around.height / 2],
			[flip.x - 4, around.y + 2],
			[flip.x - 4, around.y + around.height - 2],
			[digits.x - 3, around.y + around.height / 2],
		] as const) {
			await amount.evaluate(input => (input as HTMLInputElement).blur())
			await page.mouse.click(x, y)
			await expect(amount).toBeFocused()
		}
	}

	await dinner.click()
	await dinner.press("ControlOrMeta+a")
	await dinner.pressSequentially("13000")
	await expect(dinner).toHaveValue("-13000")
	await expect(creator.getByText("Netted", { exact: true })).toHaveCount(0)
	await dinner.press("Home")
	await dinner.press("Delete")
	await expect(dinner).toHaveValue("13000")
	await expect(creator.getByText("Netted", { exact: true })).toBeVisible()
	await creator.getByRole("button", { name: "Make amount negative", exact: true }).first().click()

	// What the bank charged in SGD turns with its won.
	await creator.getByRole("button", { name: "Make amount positive", exact: true }).last().click()
	await expect(lockers).toHaveValue("20700")
	await expect(creator.getByLabel("SGD value", { exact: true })).toHaveValue("$20.16")
	await creator.getByRole("button", { name: "Make amount negative", exact: true }).last().click()
	await expect(creator.getByLabel("SGD value", { exact: true })).toHaveValue("-$20.16")

	await dinner.fill("-40000")
	await expect(creator.getByRole("status").filter({ hasText: "over" })).toHaveText("₩1,000 over")
})

test("currency picker: opens on the chosen currency, finds one by name or code, and Escape closes only the list", async ({
	page,
}) => {
	await seed(page, populatedWith(travelRows()))
	const editor = await openRecordEditor(page, "luggage")
	const picker = editor.getByRole("combobox", { name: "Record currency", exact: true })
	const search = page.getByPlaceholder("Search currencies...")
	const options = page.getByRole("option")
	await picker.click()
	await expect(options.first()).toHaveText("SGD · Singapore Dollar")
	await expect(options.first()).toHaveAttribute("aria-selected", "true")
	// Its own Statements' currency comes before the rest.
	await expect(options.nth(1)).toHaveText("KRW · South Korean Won")
	await expect(options.nth(2)).toHaveText("AUD · Australian Dollar")
	await search.fill("dollar z")
	await expect(options).toHaveCount(0)
	await expect(page.getByText("No currencies found.", { exact: true })).toBeVisible()
	await search.fill("MYR")
	await expect(options).toHaveText(["MYR · Malaysian Ringgit"])
	await search.press("Escape")
	await expect(search).toHaveCount(0)
	await expect(editor).toBeVisible()
	await expect(picker).toHaveText("SGD")

	await picker.click()
	await search.fill("korean")
	await expect(options).toHaveText(["KRW · South Korean Won"])
	await search.press("Enter")
	await expect(search).toHaveCount(0)
	await expect(picker).toHaveText("KRW")
	const symbols = editor.getByText("₩", { exact: true })
	await expect(symbols, "the Amount and both Allocations start with ₩").toHaveCount(3)
})

test("Record editor: a Record saved in SGD switches to won, asking only for what the bank charged in SGD", async ({
	page,
}) => {
	await seed(page, populatedWith(travelRows()))
	const editor = await openRecordEditor(page, "luggage")
	await select(page, editor, "Record currency", "KRW · South Korean Won")
	const amount = editor.getByLabel("Amount", { exact: true }).first()
	const [share, missing] = await editor.getByPlaceholder("Enter KRW amount").all()
	if (!share || !missing) throw new Error("Expected two Allocations")
	await expect(share).toHaveValue("6939")
	await expect(amount).toHaveValue("")
	await expect(missing).toHaveValue("")
	await expect(editor.getByRole("status")).toHaveCount(0)

	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(editor.getByText("Enter the KRW amount.")).toBeVisible()
	await expect(missing).toBeFocused()
	await missing.pressSequentially("20700")
	await expect(missing).toHaveValue("-20700")
	await expect(amount).toHaveValue("-13761")
	await expect(editor.getByText("-₩13,761", { exact: true })).toBeVisible()
	await missing.fill("")
	await expect(amount).toHaveValue("")
	await missing.fill("20700")

	// Only what the bank charged in SGD can be shared between Records in SGD.
	const charged = editor.getByLabel("SGD value", { exact: true })
	const limit = editor.getByText("of -$20.16", { exact: true })
	await expect(charged).toHaveValue("-$20.16")
	await expect(limit).toHaveCount(0)
	await charged.fill("")
	await charged.pressSequentially("0.55")
	await expect(charged).toHaveValue("-$0.55")
	await expect(missing).toHaveValue("-20700")
	await expect(limit).toBeVisible()
	await charged.fill("20.16")
	await expect(limit).toHaveCount(0)
	await editor.getByRole("button", { name: "Save changes" }).click()

	const preview = page.getByRole("dialog", { name: "Record", exact: true })
	await expect(preview.getByText("-₩13,761", { exact: true })).toBeVisible()
	await expect(preview.getByText("-₩20,700", { exact: true })).toBeVisible()
	const saved = (await storedRows(page, "allocations")).filter(a => a.record_id === "luggage")
	expect(saved.map(a => [a.statement_id, a.amount, a.native_amount]).sort()).toEqual([
		["lockers", -20.16, -20700],
		["share", 6.71, 6939],
	])

	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	await select(page, editor, "Record currency", "SGD · Singapore Dollar")
	await expect(amount).toHaveValue("-13.45")
	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(preview.getByText("-$13.45", { exact: true })).toBeVisible()
	await expect(preview.getByText("-₩13,761", { exact: true })).toHaveCount(0)
})

test("Record editor: removing an Allocation keeps the other card and its amount, and saves as a Mismatch", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.split)
	const amounts = dialog.getByLabel("Amount", { exact: true })
	// The Record's amount, then each Allocation, newest Statement first.
	await expect(amounts).toHaveCount(3)
	await expect(amounts.nth(1)).toHaveValue("-40")
	await expect(amounts.nth(2)).toHaveValue("-60")
	await amounts.nth(1).fill("-39")
	await dialog
		.getByRole("button", { name: "Remove Uniqlo Basics · Contactless 1001", exact: true })
		.click()
	await expect(amounts).toHaveCount(2)
	await expect(amounts.nth(1)).toHaveValue("-39")
	await expect(
		dialog.getByRole("button", {
			name: "Remove Uniqlo Basics · Contactless 1002",
			exact: true,
		}),
	).toBeVisible()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()

	const preview = recordPreview(page)
	await expect(preview.getByText("Mismatch", { exact: true })).toBeVisible()
	await expect(
		preview.getByRole("button", { name: /^Open Uniqlo Basics · Contactless/ }),
	).toHaveText(/Contactless 1002/)
	await page.reload()
	await expect(preview).toContainText("$39.00 of $100.00 allocated")
})

/** A Record of `count` one-dollar Statements, one Allocation each. */
function sharedBill(count: number) {
	const id = `bill-${count}`
	const parts = Array.from({ length: count }, (_, i) => `${id}-${i}`)
	return {
		statements: parts.map((part, index) => ({
			id: part,
			account_id: IDS.accounts.uob,
			datetime: "2026-10-14 12:00",
			description: `Part ${part}`,
			amount: -1,
			index: index + 1,
			is_pending: 0,
		})),
		records: [{ ...withPeople(id, "14", []), title: `Bill of ${count}`, amount: -count }],
		allocations: parts.map(statement_id => ({ statement_id, record_id: id, amount: -1 })),
	}
}

test("Record editor: changing one Allocation's amount redraws that card, not every card", async ({
	page,
}) => {
	const [few, many] = [sharedBill(2), sharedBill(40)]
	await seed(
		page,
		populatedWith({
			statements: [...few.statements, ...many.statements],
			records: [...few.records, ...many.records],
			allocations: [...few.allocations, ...many.allocations],
		}),
	)
	await page.addInitScript(instrument)
	const redrawn = async (id: string) => {
		const dialog = await openRecordEditor(page, id)
		const amount = dialog.getByLabel("Amount", { exact: true }).nth(1)
		await expect(amount).toHaveValue("-1")
		await page.evaluate(() => window.__bench.idle(500, 10_000))
		await page.evaluate(() => window.__bench.begin())
		await amount.press("ArrowUp")
		await expect(amount).toHaveValue("-0.99")
		await page.evaluate(() => window.__bench.idle(500, 10_000))
		return page.evaluate(() => window.__bench.end().fibers)
	}
	const alone = await redrawn("bill-2")
	expect(alone).toBeGreaterThan(0)
	expect(await redrawn("bill-40")).toBeLessThan(alone * 1.5)
})

test("Record editor: no Analytics button, no partial-allocation bar and no Allocated or fully allocated line (D-063)", async ({
	page,
}) => {
	for (const id of [IDS.records.split, IDS.records.partiallyAllocated]) {
		const dialog = await openRecordEditor(page, id)
		await expect(dialog.getByLabel("Title", { exact: true })).not.toHaveValue("")
		await expect(dialog.getByRole("button", { name: /Analytics/ })).toHaveCount(0)
		await expect(dialog.getByRole("progressbar")).toHaveCount(0)
		await expect(dialog.getByText(/fully allocated/i)).toHaveCount(0)
		await expect(dialog.getByText(/^Allocated\b/)).toHaveCount(id === IDS.records.split ? 0 : 1)
	}
})

test("Record editor: pressing Enter in a field never removes an allocated Statement (D-065)", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.split)
	await expect(dialog.getByRole("button", { name: /^Remove Uniqlo Basics/ })).toHaveCount(2)
	// A new title marks the saved Record apart from the one before the save.
	await dialog.getByLabel("Title", { exact: true }).fill("Uniqlo Basics, saved by Enter")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	// The Amount field has no suggestion list, so Enter goes straight to the form.
	await recordAmount(dialog).press("Enter")
	await expect(dialog).toHaveCount(0)
	await expect(recordPreview(page)).toContainText("Uniqlo Basics, saved by Enter")

	// What was stored: both Allocations, with their amounts, and so no Mismatch.
	await page.reload()
	const preview = recordPreview(page)
	await expect(preview).toContainText("Uniqlo Basics, saved by Enter")
	for (const [statement, amount] of [
		["Uniqlo Basics · Contactless 1001", "-$60.00"],
		["Uniqlo Basics · Contactless 1002", "-$40.00"],
	] as const)
		await expect(
			preview.getByRole("button", { name: new RegExp(`^Open ${statement}`) }),
		).toContainText(amount)
	await expect(
		preview.getByRole("button", { name: /^Open Uniqlo Basics · Contactless/ }),
	).toHaveCount(2)
	await expect(preview.getByText("Mismatch", { exact: true })).toHaveCount(0)
})

// ---------------------------------------------------------------------------------------------
// Autofill

test("Record creator: rule autofill gives filled fields a green border and a screen-reader note naming the rule (D-059)", async ({
	page,
}) => {
	await seed(page, populatedWith({}, { statement_rules: [starbucksRule] }))
	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	const note = "Autofilled by the “Starbucks coffee” Statement Rule."
	const title = dialog.getByLabel("Title", { exact: true })
	const category = dialog.getByLabel("Category", { exact: true })
	await expect(title).toHaveValue("Morning coffee")
	await expect(category).toHaveValue("Dining Out")
	for (const field of [title, category]) {
		await expect(field).toHaveAccessibleDescription(note)
		expect(await paintsGreen(page, field), "green border").toBe(true)
	}
	// A field the rule left alone has neither.
	const description = dialog.getByLabel("Description", { exact: true })
	await expect(description).toHaveAccessibleDescription("")
	expect(await paintsGreen(page, description)).toBe(false)
})

test("Record creator: editing an autofilled field drops its rule note and keeps the others, and the edit is saved", async ({
	page,
}) => {
	await seed(page, populatedWith({}, { statement_rules: [starbucksRule] }))
	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	const title = dialog.getByLabel("Title", { exact: true })
	await title.fill("Morning coffee, edited")
	await title.press("Escape")
	await expect(title).toHaveAccessibleDescription("")
	await expect(dialog.getByLabel("Category", { exact: true })).toHaveAccessibleDescription(
		"Autofilled by the “Starbucks coffee” Statement Rule.",
	)
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await page.goto("/records")
	await rowLink(page, "Morning coffee, edited").click()
	await expect(recordPreview(page)).toContainText("Dining Out")
})

test("Record creator: date and time are separate fields, and a date-only Statement marks the date but not the time (D-060)", async ({
	page,
}) => {
	// STARBUCKS 4455 has only a date; the bank's first line of a day (index 0) keeps its time.
	await seed(
		page,
		populatedWith({
			statements: [
				{
					id: "s-timed",
					account_id: IDS.accounts.dbs,
					datetime: "2026-10-14 09:45",
					description: "COFFEE BEAN 0001",
					amount: -5.5,
					index: 0,
					is_pending: 0,
				},
			],
		}),
	)
	const dateOnly = await createRecordFor(page, ["t1-s-free-1"])
	const date = dateOnly.getByLabel("Date", { exact: true })
	const time = dateOnly.getByLabel("Time", { exact: true })
	await expect(date).toHaveAccessibleDescription("Copied from the Statement date.")
	expect(await paintsGreen(page, date), "date marked").toBe(true)
	await expect(time).toHaveAccessibleDescription("")
	expect(await paintsGreen(page, time), "time unmarked").toBe(false)
	await dateOnly.getByRole("button", { name: "Close", exact: true }).click()

	const timed = await createRecordFor(page, ["s-timed"])
	const timedTime = timed.getByLabel("Time", { exact: true })
	await expect(timedTime).toHaveValue("09:45")
	await expect(timedTime).toHaveAccessibleDescription("From the Statement.")
	expect(await paintsGreen(page, timedTime), "a real time is marked on its own field").toBe(true)
})

test("Record creator: a Statement with a time beats date-only ones, and the other dates and times are chips below", async ({
	page,
}) => {
	const statement = (id: string, datetime: string, index: number) => ({
		id,
		account_id: IDS.accounts.dbs,
		datetime,
		description: `TOP UP ${id}`,
		amount: -5.5,
		index,
		is_pending: 0,
	})
	await seed(
		page,
		populatedWith({
			statements: [
				statement("s-date-only", "2026-10-13 00:00", 1),
				statement("s-morning", "2026-10-14 07:47", 0),
				statement("s-evening", "2026-10-14 18:30", 0),
			],
		}),
	)
	const dialog = await createRecordFor(page, ["s-date-only", "s-morning", "s-evening"])
	const date = dialog.getByLabel("Date", { exact: true })
	const time = dialog.getByLabel("Time", { exact: true })
	await expect(date).toHaveText("14 Oct 2026")
	await expect(time).toHaveValue("07:47")

	const chips = dialog.getByLabel("Dates and times from the Statements").getByRole("button")
	await expect(chips).toHaveText(["13 Oct 2026", "6:30 PM"])
	await expect
		.poll(async () => (await box(chips.last())).y - (await box(chips.first())).y, {
			message: "one row once the chips have risen in",
		})
		.toBe(0)

	await chips.last().click()
	await expect(date).toHaveText("14 Oct 2026")
	await expect(time).toHaveValue("18:30")
	await expect(chips).toHaveText(["13 Oct 2026", "7:47 AM"])
	await chips.first().click()
	await expect(date).toHaveText("13 Oct 2026")
	await expect(time).toHaveValue("18:30")
	await expect(chips).toHaveText(["14 Oct 2026", "7:47 AM"])
})

test.describe("12-hour time field", () => {
	test.use({ locale: "en-US" })

	test("Record creator: four digits typed into a 12-hour Time field are read as a 24-hour time", async ({
		page,
		isMobile,
	}) => {
		const dialog = await createRecordFor(page, ["t1-s-free-1"])
		const time = dialog.getByLabel("Time", { exact: true })
		for (const [typed, value] of [
			["2359", "23:59"],
			["2000", "20:00"],
			["2130", "21:30"],
			["0015", "00:15"],
			// A phone's time field is one wheel with no typed segments of its own.
			...(isMobile ? [] : [["1947", "19:47"] as const]),
		] as const) {
			await dialog.getByLabel("Date", { exact: true }).focus()
			await page.keyboard.press("Tab")
			await expect(time).toBeFocused()
			await page.keyboard.type(typed)
			await expect(time, `${typed} typed`).toHaveValue(value)
		}

		if (isMobile) return
		await dialog.getByLabel("Date", { exact: true }).focus()
		await page.keyboard.press("Tab")
		await page.keyboard.type("230")
		await expect(time, "a three-digit 12-hour time stays 2:30").toHaveValue(/^(02|14):30$/)
	})
})

test("Record creator: rule autofill of Treatment and Monthly Budget follows the analytics rules", async ({
	page,
}) => {
	const open = async (actions: Row) => {
		await seed(
			page,
			populatedWith(
				{},
				{ statement_rules: [rule("rule-a", "Coffee analytics", 1, "starbucks", actions)] },
			),
		)
		return createRecordFor(page, ["t1-s-free-1"])
	}
	const note = "Autofilled by the “Coffee analytics” Statement Rule."

	await test.step("an autofilled Category brings its default Monthly Budget, with no budget note", async () => {
		const dialog = await open({ category_id: { value: IDS.categories.dining } })
		const budget = dialog.getByLabel("Monthly Budget", { exact: true })
		await expect(budget).toHaveText("Daily")
		await expect(dialog).toContainText("Set by Dining Out")
		await expect(budget).toHaveAccessibleDescription(/^(?!Autofilled)/)
	})
	await test.step("an autofilled Income Treatment keeps an autofilled Monthly Budget out", async () => {
		const dialog = await open({
			analytics_treatment: { value: "income" },
			monthly_budget_id: { value: IDS.monthlyBudgets.recurring },
		})
		const treatment = dialog.getByLabel("Treatment", { exact: true })
		await expect(treatment).toContainText("Income")
		await expect(treatment).toHaveAccessibleDescription(note)
		await expect(dialog.getByLabel("Monthly Budget", { exact: true })).toHaveCount(0)
	})
	await test.step("an autofilled Monthly Budget stays when the Category changes", async () => {
		const dialog = await open({ monthly_budget_id: { value: IDS.monthlyBudgets.recurring } })
		const budget = dialog.getByLabel("Monthly Budget", { exact: true })
		await expect(budget).toContainText("Recurring")
		await expect(budget).toHaveAccessibleDescription(note)
		await chooseCategory(page, dialog, "Groceries")
		await expect(budget).toContainText("Recurring")
	})
})

test("Record creator: a long Location suggestion is cut short instead of widening its field", async ({
	page,
}) => {
	const learned = learnedCoffee()
	const name = "Incheon Airport Terminal 2 Arrivals Hall Coffee Counter ".repeat(3).trim()
	learned.locations = learned.locations.map(place => ({ ...place, name }))
	await seed(page, populatedWith(learned))
	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	const suggestion = dialog.getByRole("button", { name, exact: true })
	await expect(suggestion).toBeVisible()
	const width = async (field: Locator) => Math.round((await field.boundingBox())?.width ?? 0)
	const named = (label: string) => width(dialog.getByLabel(label, { exact: true }))
	// Polled, since the dialog scales in as it opens.
	await expect
		.poll(async () => {
			const [title, location, description, chip] = await Promise.all([
				named("Title"),
				named("Location"),
				named("Description"),
				width(suggestion),
			])
			return { location: location === title, chip: chip > 0 && chip <= description }
		})
		.toEqual({ location: true, chip: true })
})

test("Record creator: learned suggestions apply on click, and paused rules and archived Monthly Budgets stay out", async ({
	page,
}) => {
	const rules = [
		starbucksRule,
		rule("rule-groceries", "Groceries", 3, "sheng siong", {
			title: { value: "Groceries" },
			category_id: { value: IDS.categories.groceries },
			monthly_budget_id: { value: IDS.monthlyBudgets.recurring },
		}),
		rule("rule-grab", "Grab rides", 4, "grab ride 7712", { title: { value: "Taxi" } }, false),
		rule("rule-archived", "Archived travel", 5, "sheng", {
			monthly_budget_id: { value: IDS.monthlyBudgets.travelArchived },
			people: { value: ["Sam"] },
		}),
	]
	await seed(page, populatedWith(learnedCoffee(), { statement_rules: rules }))

	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	const title = dialog.getByLabel("Title", { exact: true })
	await expect(title).toHaveValue("Morning coffee")
	const chip = dialog.getByRole("button", { name: "Coffee with team", exact: true })
	await expect(chip).toHaveAttribute(
		"title",
		"Learned from 2 past Records like “Coffee with team”",
	)
	await expect(dialog.getByRole("button", { name: "Raffles Place", exact: true })).toHaveCount(1)
	await chip.click()
	await expect(title).toHaveValue("Coffee with team")
	await expect(chip).toHaveCount(0)
	await dialog.getByRole("button", { name: "Alex", exact: true }).click()
	await expect(dialog.getByRole("button", { name: "Alex", exact: true })).toHaveCount(0)
	await dialog.getByRole("button", { name: "Close", exact: true }).click()

	// The paused Grab rule leaves the title empty.
	const grab = await createRecordFor(page, [IDS.statements.separatePair[0]])
	await expect(grab.getByLabel("Title", { exact: true })).toHaveValue("")
	await expect(grab).not.toContainText("Taxi")
	await grab.getByRole("button", { name: "Close", exact: true }).click()

	// SHENG SIONG matches both rules; the archived Travel budget never shows.
	const sheng = await createRecordFor(page, ["t1-s-free-2"])
	await expect(sheng.getByLabel("Title", { exact: true })).toHaveValue("Groceries")
	const budget = sheng.getByLabel("Monthly Budget", { exact: true })
	await expect(budget).toContainText("Recurring")
	await expect(budget).not.toContainText("Travel")
})

test("Record creator: similar Statements each get their own Record with the same details", async ({
	page,
}) => {
	const dialog = await createRecordFor(page, [IDS.statements.separatePair[0]])
	await dialog.getByLabel("Also create a Record for 1 similar Statement").check()
	await expect(dialog).toContainText("GRAB RIDE 7713")
	await dialog.getByLabel("Title", { exact: true }).fill("Grab to work")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog).toHaveCount(0)
	await expect(page.getByText("Created 2 Records.")).toBeVisible()

	for (const id of IDS.statements.separatePair) {
		await page.goto(`/statements?statement=${id}`)
		const statement = page.getByRole("dialog", { name: "Statement", exact: true })
		await expect(
			statement.getByRole("button", { name: "Open Grab to work", exact: true }),
		).toContainText("-$18.00")
	}
	await page.goto("/records")
	await expect(rowLink(page, "Grab to work")).toHaveCount(2)
})

test("Record creator: a long similar Statement description never narrows the Record fields", async ({
	page,
}) => {
	const description = (day: string) =>
		`BAT ANTHROPIC* CLAUDE SUB AN USA ${day}DEC, XXXX-XXXX-XXXX-2124, 000003823104481`
	const statement = (id: string, day: string, index: number) => ({
		id,
		account_id: "t1-acc-revolut",
		datetime: `2026-12-${day} 00:00`,
		description: description(day),
		amount: -30.84,
		index,
		is_pending: 0,
	})
	await seed(
		page,
		populatedWith({
			statements: [statement("long-a", "11", 90), statement("long-b", "12", 91)],
		}),
	)

	const dialog = await createRecordFor(page, ["long-a"])
	await expect(dialog.getByLabel("Also create a Record for 1 similar Statement")).toBeVisible()
	// Each column's heading spans its column.
	const fields = await box(dialog.getByRole("heading", { name: "Record information" }))
	const allocations = await box(dialog.getByRole("heading", { name: "Statement Allocations" }))
	const width = allocations.x + allocations.width - fields.x
	expect(width).toBeLessThan((await box(dialog)).width)
	// Two columns from lg (2fr and 3fr around a 2rem gap); one column below it.
	const wide = (page.viewportSize()?.width ?? 0) >= 1024
	expect(fields.width).toBeCloseTo(wide ? ((width - 32) * 2) / 5 : width, 0)
	// The similar Statement's description truncates, so its date and amount stay in view.
	const date = await box(dialog.getByText(/12 Dec 2026/))
	expect(date.x + date.width).toBeLessThan(allocations.x + allocations.width)
})

// ---------------------------------------------------------------------------------------------
// Fields, validation and persistence

test("Record creator: validates required fields, applies Category defaults, and persists amounts and long text", async ({
	page,
}) => {
	for (const amount of ["-12.34", "0"]) {
		await test.step(`amount ${amount}`, async () => {
			const title = `${longText}(${amount})`
			const dialog = await openRecordCreator(page)
			await expect(dialog.getByLabel("Treatment", { exact: true })).toContainText("Automatic")
			await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
			await expect(dialog.getByLabel("Title", { exact: true })).toHaveAttribute(
				"aria-invalid",
				"true",
			)
			await expect(dialog.getByLabel("Category", { exact: true })).toHaveAttribute(
				"aria-invalid",
				"true",
			)

			await dialog.getByLabel("Title", { exact: true }).fill(title)
			await dialog.getByLabel("Title", { exact: true }).press("Escape")
			await dialog.getByLabel("Description", { exact: true }).fill(longText)
			await recordAmount(dialog).fill(amount)
			await dialog.getByLabel("Time", { exact: true }).fill("12:00")
			await chooseCategory(page, dialog)
			// Groceries spends from Daily; the fields say where that came from.
			await expect(dialog.getByLabel("Treatment", { exact: true })).toHaveText("Spending")
			await expect(dialog.getByLabel("Monthly Budget", { exact: true })).toHaveText("Daily")
			await expect(dialog.getByText("Set by Groceries").first()).toBeVisible()
			await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
			await expect(dialog).toHaveCount(0)

			await page.reload()
			await rowLink(page, title.trim()).click()
			const preview = recordPreview(page)
			await expect(preview).toContainText(longText.trim())
			await preview.getByRole("button", { name: "Edit", exact: true }).click()
			const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
			await expect(recordAmount(editor)).toHaveValue(amount)
			await expect(editor.getByLabel("Description", { exact: true })).toHaveValue(
				longText.trim(),
			)
		})
	}
})

test("Record creator: clearing the date shows date validation, and archived Monthly Budgets are not offered", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	await dialog.getByLabel("Title", { exact: true }).fill("Date validation")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await dialog.getByLabel("Monthly Budget", { exact: true }).click()
	await expect(page.getByRole("option", { name: "Daily", exact: true })).toBeVisible()
	await expect(page.getByRole("option", { name: "Travel", exact: true })).toHaveCount(0)
	await pickOption(page.getByRole("option", { name: "Daily", exact: true }))

	await dialog.getByLabel("Time", { exact: true }).fill("12:00")
	const date = dialog.getByLabel("Date", { exact: true })
	await expect(date).toContainText("15 Oct 2026")
	await date.click()
	// Clicking the selected day clears it.
	await page.getByRole("button", { name: /October 15(th)?, 2026/ }).click()
	await page.keyboard.press("Escape")
	await expect(dialog).toBeVisible()
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(date).toHaveAttribute("aria-invalid", "true")
	await expect(dialog.getByRole("alert").filter({ hasText: /date|time/i })).toBeVisible()
})

test("Record creator: a failed save shows the correction line in the footer", async ({ page }) => {
	const dialog = await openRecordCreator(page)
	await dialog.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(dialog.getByText("Correct the highlighted fields, then save again.")).toBeVisible()
})

/** The text fields of a Record form and the placeholder each shows when empty. */
const PLACEHOLDERS = {
	Title: "What was this for?",
	People: "Add People",
	Location: "e.g. Shop, Area, City",
	Amount: "0.00",
	Category: "Select Category",
	Description: "Optional notes",
} as const

/**
 * The placeholder colours a Record form paints: each text field's placeholder (both Location
 * modes), and, when `empty` names them, the empty Date button's and Time input's own text.
 */
async function placeholderColours(dialog: Locator, empty: boolean) {
	const colours: string[] = []
	const check = async (label: string, text: string) => {
		const field = dialog.getByLabel(label, { exact: true }).first()
		await expect(field, `${label} has its placeholder`).toHaveAttribute("placeholder", text)
		colours.push(
			await field.evaluate(element => getComputedStyle(element, "::placeholder").color),
		)
	}
	for (const [label, text] of Object.entries(PLACEHOLDERS)) await check(label, text)
	const format = dialog.getByRole("group", { name: "Location format" })
	await format.getByRole("radio", { name: "From and to" }).click()
	await check("From Location", "From")
	await check("To Location", "To")
	await format.getByRole("radio", { name: "One place" }).click()
	if (empty) {
		const date = dialog.getByLabel("Date", { exact: true })
		await expect(date).toHaveText("Select date")
		colours.push(await computed(date, "color"))
		const time = dialog.getByLabel("Time", { exact: true })
		await expect(time).toHaveValue("")
		colours.push(await computed(time, "color"))
	}
	return colours
}

/**
 * Clears every Amount control in a Record form, the Record's and each Allocation card's, and
 * returns each one's placeholder colour once it shows its placeholder.
 */
async function amountPlaceholderColours(dialog: Locator) {
	const amounts = dialog.getByLabel("Amount", { exact: true })
	const colours: string[] = []
	for (const amount of await amounts.all()) {
		await amount.fill("")
		await expect(amount, "an empty Amount shows nothing but its placeholder").toHaveValue("")
		const placeholder = (await amount.getAttribute("placeholder")) ?? ""
		expect(placeholder.trim(), "every Amount has a placeholder").not.toBe("")
		colours.push(
			await amount.evaluate(element => getComputedStyle(element, "::placeholder").color),
		)
	}
	return colours
}

test("Record editor: every field has a placeholder, Allocation Amounts included, all painted in one colour, in the creator and Edit Record (D-062)", async ({
	page,
}) => {
	const creator = await openRecordCreator(page)
	const colours = await placeholderColours(creator, true)
	await creator.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(creator).toHaveCount(0)

	const allocating = await createRecordFor(page, ["t1-s-free-1"])
	await expect(allocating.getByLabel("Amount", { exact: true })).toHaveCount(2)
	colours.push(...(await amountPlaceholderColours(allocating)))
	await page.keyboard.press("Escape")

	const editor = await openRecordEditor(page, IDS.records.nulls)
	colours.push(...(await placeholderColours(editor, false)))
	await page.keyboard.press("Escape")

	const split = await openRecordEditor(page, IDS.records.split)
	await expect(split.getByLabel("Amount", { exact: true })).toHaveCount(3)
	colours.push(...(await amountPlaceholderColours(split)))

	expect(new Set(colours).size, "one placeholder colour across fields").toBe(1)
})

test("Record editor: optional fields left empty, a long title, and the sign and penny steps persist", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.nulls)
	await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Kopi Run")
	await expect(dialog.getByLabel("People", { exact: true })).toHaveValue("")
	await expect(dialog.getByLabel("Location", { exact: true })).toHaveValue("")
	await expect(dialog.getByLabel("Description", { exact: true })).toHaveValue("")
	await dialog.getByLabel("Title", { exact: true }).fill(longText)
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	const amount = recordAmount(dialog)
	await amount.fill("0")
	await amount.press("ArrowDown")
	await expect(amount).toHaveValue("-0.01")
	await dialog.getByRole("button", { name: "Make amount positive", exact: true }).first().click()
	await expect(amount).toHaveValue("0.01")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(recordPreview(page)).toContainText(longText.trim())

	await page.reload()
	await recordPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	const reopened = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(reopened.getByLabel("Title", { exact: true })).toHaveValue(longText.trim())
	await expect(recordAmount(reopened)).toHaveValue("0.01")
	await expect(reopened.getByLabel("Location", { exact: true })).toHaveValue("")
	await expect(reopened.getByLabel("Description", { exact: true })).toHaveValue("")
})

test("amount fields: arrow keys step by 0.01 (D-066)", async ({ page }) => {
	const dialog = await openRecordCreator(page)
	const amount = recordAmount(dialog)
	await amount.fill("1")
	await amount.press("ArrowUp")
	await expect(amount).toHaveValue("1.01")
	await amount.press("ArrowDown")
	await amount.press("ArrowDown")
	await expect(amount).toHaveValue("0.99")
})

test("amount fields: refuse text and a third decimal, flip the sign, and hide the sign toggle when they cannot go below zero", async ({
	page,
}) => {
	const dialog = await openRecordCreator(page)
	const amount = recordAmount(dialog)
	await amount.fill("")
	await amount.pressSequentially("12abc")
	await expect(amount).toHaveValue("12")
	await amount.pressSequentially(".345")
	await expect(amount).toHaveValue("12.34")
	await dialog.getByRole("button", { name: "Make amount negative", exact: true }).click()
	await expect(amount).toHaveValue("-12.34")
	const sign = dialog.getByRole("button", { name: "Make amount positive", exact: true })
	const [box, toggle] = [await amount.boundingBox(), await sign.boundingBox()]
	if (!box || !toggle) throw new Error("Expected the amount and its sign toggle")
	const middle = toggle.y + toggle.height / 2 - (box.y + box.height / 2)
	expect(Math.abs(middle), "the toggle is level with the digits").toBeLessThanOrEqual(0.5)
	await sign.click()
	await expect(amount).toHaveValue("12.34")

	// A Budget's amount never goes below zero, so it has no sign to flip.
	await page.goto("/budgets")
	await page.getByRole("button", { name: "Create Budget", exact: true }).click()
	const budget = page.getByRole("dialog", { name: "Create Budget", exact: true })
	await expect(budget.getByLabel("Amount", { exact: true })).toBeVisible()
	await expect(budget.getByRole("button", { name: /^Make amount/ })).toHaveCount(0)
	await budget.getByLabel("Amount", { exact: true }).fill("")
	await budget.getByLabel("Amount", { exact: true }).pressSequentially("-5")
	await expect(budget.getByLabel("Amount", { exact: true })).toHaveValue("5")
})

test("Record editor: people are added as chips, and a Location splits into From and To", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.nulls)
	const people = dialog.getByLabel("People", { exact: true })
	await people.fill("Jia")
	await expect(page.getByRole("option", { name: "Jia Le", exact: true })).toBeVisible()
	await people.press("Enter")
	await people.fill("Someone New")
	await expect(page.getByRole("option", { name: "Add “Someone New”", exact: true })).toBeVisible()
	await people.press("Enter")
	await expect(people).toHaveValue("")
	await expect(page.getByRole("option")).toHaveCount(0)

	const location = dialog.getByLabel("Location", { exact: true })
	await location.fill("Home")
	await location.press("Escape")
	await dialog.getByRole("radio", { name: "From and to" }).click()
	await expect(dialog.getByLabel("From Location", { exact: true })).toHaveValue("Home")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	// Both ends are needed once it goes from one place to another.
	await expect(dialog.getByLabel("To Location", { exact: true })).toHaveAttribute(
		"aria-invalid",
		"true",
	)
	await dialog.getByLabel("To Location", { exact: true }).fill("Changi")
	await dialog.getByLabel("To Location", { exact: true }).press("Escape")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()

	const preview = recordPreview(page)
	await expect(preview).toContainText("Jia Le")
	await expect(preview).toContainText("Someone New")
	await expect(preview).toContainText("From Home")
	await expect(preview).toContainText("To Changi")
	await page.reload()
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	const reopened = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(reopened.getByRole("radio", { name: "From and to" })).toBeChecked()
	await expect(reopened.getByLabel("To Location", { exact: true })).toHaveValue("Changi")
	// Back to one place keeps only the first.
	await reopened.getByRole("radio", { name: "One place" }).click()
	await expect(reopened.getByLabel("To Location", { exact: true })).toHaveCount(0)
	await reopened.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(preview).not.toContainText("Changi")
	await expect(preview).toContainText("Home")
})

test("Record editor: a non-spending Treatment hides the Monthly Budget, and the inherited default names its source", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.groceries)
	const budget = dialog.getByLabel("Monthly Budget", { exact: true })
	await expect(budget).toHaveText("Daily")
	await expect(dialog.getByText("Set by Groceries").first()).toBeVisible()
	await select(page, dialog, "Treatment", "Transfer / excluded")
	await expect(budget).toHaveCount(0)
	await select(page, dialog, "Treatment", "Spending")
	await expect(budget).toHaveText("Daily")
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await page.reload()
	await recordPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	await expect(budget).toHaveText("Daily")
})

// ---------------------------------------------------------------------------------------------
// Delete, concurrent saves and other tabs

test("Record editor: Delete needs a second click, and Cancel or closing the dialog disarms it (D-067)", async ({
	page,
}) => {
	await page.goto("/records")
	const row = rowLink(page, "Kopi Run")
	const preview = recordPreview(page)
	const dialog = page.getByRole("dialog", { name: "Edit Record", exact: true })
	const confirm = dialog.getByRole("button", { name: "Yes, delete Record", exact: true })
	const arm = async () => {
		await preview.getByRole("button", { name: "Edit", exact: true }).click()
		await dialog.getByRole("button", { name: "Delete", exact: true }).click()
		await expect(confirm).toBeVisible()
	}
	await row.click()
	await arm()
	// One click only arms it: the Record is still in the list behind.
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(preview).toContainText("Kopi Run")
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeVisible()
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click()

	await arm()
	await page.keyboard.press("Escape")
	await expect(dialog).toHaveCount(0)
	await expect(row).toBeVisible()
	await row.click()
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toBeVisible()

	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	await confirm.click()
	await expect(dialog).toHaveCount(0)
	await expect(row).toHaveCount(0)
})

test("Record editor: an armed Delete cannot run while a save is still writing, so the Record survives", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.nulls)
	await dialog.getByLabel("Title", { exact: true }).fill("Saved during delete")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await dialog.getByRole("button", { name: "Delete", exact: true }).click()
	const confirm = dialog.getByRole("button", { name: "Yes, delete Record", exact: true })
	await expect(confirm).toBeVisible()

	await holdWrites(page, ["records"])
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	// While the save is held, the confirmation is locked, and trying it changes nothing.
	await expect.soft(confirm).toBeDisabled()
	await confirm.click({ force: true })
	await releaseWrites(page)

	await expect(dialog).toHaveCount(0)
	await page.goto("/records")
	await expect(rowLink(page, "Saved during delete")).toBeVisible()
	await page.reload()
	await expect(rowLink(page, "Saved during delete")).toBeVisible()
})

test("Record editor: saving over a change made in another tab is refused and keeps the other tab's value", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.nulls)
	await dialog.getByLabel("Title", { exact: true }).fill("From the first tab")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")

	const other = await page.context().newPage()
	const otherDialog = await openRecordEditor(other, IDS.records.nulls)
	await otherDialog.getByLabel("Title", { exact: true }).fill("From the second tab")
	await otherDialog.getByLabel("Title", { exact: true }).press("Escape")
	await otherDialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(otherDialog).toHaveCount(0)
	await other.close()

	await expect(async () => {
		await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
		await expect(dialog).toBeVisible({ timeout: 500 })
	}).toPass()
	await expect(dialog).toBeVisible()
	await page.goto("/records")
	await expect(rowLink(page, "From the second tab")).toBeVisible()
	await expect(rowLink(page, "From the first tab")).toHaveCount(0)
})

test("Record editor: a Statement attached but not saved survives a write from another tab", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	await sheet.getByLabel("Search Statements").fill("STARBUCKS")
	await sheet.getByRole("button", { name: /STARBUCKS 4455/ }).click()
	await sheet.getByRole("button", { name: "Done", exact: true }).click()
	const removes = dialog.getByRole("button", { name: /^Remove / })
	await expect(removes).toHaveCount(2)

	const other = await page.context().newPage()
	await other.goto("/statements")
	await other.getByRole("button", { name: "Create Statement", exact: true }).click()
	const otherDialog = other.getByRole("dialog", { name: "Create Statement" })
	await otherDialog.getByLabel("Description", { exact: true }).fill("From another tab")
	await otherDialog.getByLabel("Amount", { exact: true }).fill("-2")
	await otherDialog.getByRole("button", { name: "Create Statement", exact: true }).click()
	await expect(otherDialog).toHaveCount(0)
	await other.close()

	await expect
		.poll(async () =>
			(await storedRows(page, "statements")).some(
				row => row.description === "From another tab",
			),
		)
		.toBe(true)
	await expect(dialog).toBeVisible()
	await expect(removes).toHaveCount(2)
	await expect(dialog).toContainText("STARBUCKS 4455")
})

// ---------------------------------------------------------------------------------------------
// Search sheets

test("Statement search sheet: filters, stages a Statement that Done returns to the editor, and the editor's Cancel discards it", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	await sheet.getByLabel("Search Statements").fill("SHENG")
	await expect(sheet.getByRole("button", { name: /SHENG SIONG 9902/ })).toBeVisible()
	await expect(sheet.getByRole("button", { name: /STARBUCKS/ })).toHaveCount(0)
	await sheet.getByRole("button", { name: /SHENG SIONG 9902/ }).click()
	await expect(sheet.getByText("1 Statement selected for Allocation")).toBeVisible()
	// Closing the sheet stages it like Done; Cancel on the editor then discards it.
	await page.keyboard.press("Escape")
	await expect(sheet).toHaveCount(0)
	await expect(dialog.getByText("SHENG SIONG 9902")).toBeVisible()
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
	const preview = recordPreview(page)
	await expect(preview).toContainText("Hawker Dinner · UOB ONE 3344")
	await expect(preview).not.toContainText("SHENG SIONG 9902")
	await preview.getByRole("button", { name: "Edit", exact: true }).click()
	await expect(dialog).not.toContainText("SHENG SIONG 9902")

	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	await sheet.getByLabel("Search Statements").fill("STARBUCKS")
	await sheet.getByRole("button", { name: /STARBUCKS 4455/ }).click()
	await sheet.getByRole("button", { name: "Done", exact: true }).click()
	await expect(sheet).toHaveCount(0)
	await expect(dialog.getByText("STARBUCKS 4455")).toBeVisible()
	await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(preview.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
	await expect(preview.getByText("Hawker Dinner · UOB ONE 3344", { exact: true })).toBeVisible()
	await page.reload()
	await expect(preview.getByText("STARBUCKS 4455", { exact: true })).toBeVisible()
})

test("Record search sheet: selected Statements allocate to an Incomplete Record", async ({
	page,
}) => {
	await page.goto("/allocator?select=1")
	await page.getByRole("checkbox", { name: "Select Statement t1-s-free-2", exact: true }).click()
	await page.getByRole("button", { name: "Allocate to Incomplete Record", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate to Incomplete Record" })
	await sheet.getByLabel("Search Records").fill("StashAway")
	await sheet.getByRole("button", { name: /StashAway Deposit/ }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(editor.getByText("SHENG SIONG 9902")).toBeVisible()
	await editor.getByRole("button", { name: "Save changes", exact: true }).click()
	await expect(editor).toHaveCount(0)

	await page.goto("/records?record=t1-r-saving")
	const preview = recordPreview(page)
	await expect(preview.getByText("SHENG SIONG 9902", { exact: true })).toBeVisible()
	await expect(preview.getByText("Mismatch", { exact: true })).toBeVisible()
})

/**
 * Checks that the sheet's results region paints nothing while its read is held: no rows, no
 * status or loading copy, and one flat colour from below the search box to the sheet's foot,
 * so no skeleton or other placeholder shows either.
 */
async function expectBlankResults(page: Page, sheet: Locator) {
	await expect(sheet.getByRole("listitem")).toHaveCount(0)
	await expect(sheet.getByRole("checkbox")).toHaveCount(0)
	await expect(sheet.getByRole("status")).toHaveCount(0)
	await expect(sheet.getByRole("progressbar")).toHaveCount(0)
	await expect(sheet.getByText(/statements?\b.*(found|match)|loading|please wait/i)).toHaveCount(
		0,
	)
	const search = await sheet.getByLabel("Search Statements").boundingBox()
	const frame = await sheet.boundingBox()
	if (!search || !frame) throw new Error("The sheet and its search need boxes")
	// Below the search bar and its bottom border.
	const top = search.y + search.height + 20
	const marked = await markedPixels(page, {
		x: frame.x + 8,
		y: top,
		width: frame.width - 16,
		height: Math.min(frame.y + frame.height, page.viewportSize()?.height ?? 0) - top - 8,
	})
	expect(marked, "nothing paints in the results region").toBe(0)
}

test("Statement search sheet: shows nothing while its query is held, then its results", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	await holdReads(page, "statements")
	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	await expect(sheet).toBeVisible()
	await expectHeldRead(page)
	await expectBlankResults(page, sheet)
	await releaseReads(page)
	await expect(sheet.getByRole("button", { name: /SHENG SIONG 9902/ })).toBeVisible()
})

test("Statement search sheet: a changed search and a chosen Statement answer from the loaded Statements without reading them again", async ({
	page,
}) => {
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	const starbucks = sheet.getByRole("button", { name: /STARBUCKS 4455/ })
	const sheng = sheet.getByRole("button", { name: /SHENG SIONG 9902/ })
	const grab = sheet.getByRole("button", { name: /GRAB RIDE 771/ })
	await sheet.getByLabel("Search Statements").fill("STARBUCKS")
	await expect(starbucks).toBeVisible()
	await expect(sheng).toHaveCount(0)

	await holdReads(page, "statements")
	await expectHeldRead(page)
	const reads = await heldReadCount(page)
	await sheet.getByLabel("Search Statements").fill("SHENG SIONG")
	await expect(sheng).toBeVisible()
	await expect(starbucks).toHaveCount(0)
	await sheet.getByLabel("Search Statements").fill("no such Statement")
	await expect(sheet.getByText("No Statements available to allocate.")).toBeVisible()
	await sheet.getByLabel("Search Statements").fill("grab")
	await expect(grab).toHaveCount(2)
	await grab.first().click()
	await expect(sheet.getByText("1 Statement selected for Allocation")).toBeVisible()
	await expect(grab).toHaveCount(1)
	expect(await heldReadCount(page), "no further read of the Statements").toBe(reads)
	await releaseReads(page)
	await expect(grab).toHaveCount(1)
})

test("Statement search sheet: exact amounts come first and are counted, in every search, and another tab's Statement joins them", async ({
	page,
}) => {
	// Hawker Dinner has 35.00 left of its 60.00.
	const statement = (id: string, day: string, amount: number) => ({
		id,
		account_id: IDS.accounts.dbs,
		datetime: `2026-10-${day} 12:00`,
		description: `Exact probe ${id}`,
		amount,
		index: 1,
		is_pending: 0,
	})
	await seed(
		page,
		populatedWith({
			statements: [
				statement("newest", "14", -9),
				statement("exact-new", "04", -35),
				statement("exact-old", "02", -35),
				statement("oldest", "01", -9),
			],
		}),
	)
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	await dialog.getByRole("button", { name: "Allocate Statement", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	const probes = async () =>
		(await sheet.getByRole("listitem").allInnerTexts()).map(
			text => text.match(/^Exact probe (\S+)/)?.[1] ?? "other",
		)
	await expect(sheet.getByText("Needs -$35.00 · 2 exact matches")).toBeVisible()
	expect((await probes()).slice(0, 3)).toEqual(["exact-new", "exact-old", "newest"])
	await sheet.getByLabel("Search Statements").fill("probe")
	await expect.poll(probes).toEqual(["exact-new", "exact-old", "newest", "oldest"])
	await sheet.getByLabel("Search Statements").fill("probe exact-old")
	await expect.poll(probes).toEqual(["exact-old"])
	await expect(sheet.getByText("Needs -$35.00 · 1 exact match")).toBeVisible()
	await sheet.getByLabel("Search Statements").fill("probe")
	await expect.poll(probes).toHaveLength(4)

	const other = await page.context().newPage()
	await other.goto("/statements")
	await other.getByRole("button", { name: "Create Statement", exact: true }).click()
	const entry = other.getByRole("dialog", { name: "Create Statement" })
	await entry.getByLabel("Description", { exact: true }).fill("Exact probe second-tab")
	await entry.getByLabel("Amount", { exact: true }).fill("-35")
	await entry.getByRole("button", { name: "Create Statement", exact: true }).click()
	await expect(entry).toHaveCount(0)
	await other.close()
	await expect.poll(probes).toEqual(["second-tab", "exact-new", "exact-old", "newest", "oldest"])
	await expect(sheet.getByText("Needs -$35.00 · 3 exact matches")).toBeVisible()
})

// ---------------------------------------------------------------------------------------------
// Suggestions and People

/** The text of every option in the open list, as painted, in order. */
const optionTexts = async (page: Page) =>
	(await page.getByRole("option").allInnerTexts()).map(text => text.trim())

/**
 * Types `text` into an empty suggestion field and expects exactly `matches` (any order), then
 * clears it and expects no list at all, and finally asks the empty field for its list with
 * ArrowDown and still expects none.
 */
async function expectOnlyMatches(page: Page, field: Locator, text: string, matches: string[]) {
	await field.fill(text)
	await expect(page.getByRole("option")).toHaveCount(matches.length)
	expect((await optionTexts(page)).sort()).toEqual([...matches].sort())
	// Clearing what was typed must take the list away, not widen it to everything.
	await field.fill("")
	await expect(page.getByRole("option")).toHaveCount(0)
	await field.press("ArrowDown")
	await expect(page.getByRole("option")).toHaveCount(0)
}

test("Record creator: Title, People and Location suggestions list only what the typed text matches, and nothing while the field is empty (D-077)", async ({
	page,
}) => {
	// The populated workspace's Records include the titles FairPrice Run and Kopi Run, the
	// People Jia Le and Rong Xin, and the Places Bedok, Maxwell Food Centre, Tampines Mall and
	// Orchard.
	const dialog = await openRecordCreator(page)
	await expectOnlyMatches(page, dialog.getByLabel("Title", { exact: true }), "Run", [
		"FairPrice Run",
		"Kopi Run",
		"Use “Run”",
	])
	await expectOnlyMatches(page, dialog.getByLabel("People", { exact: true }), "Ji", [
		"Jia Le",
		"Add “Ji”",
	])
	await expectOnlyMatches(page, dialog.getByLabel("Location", { exact: true }), "Tam", [
		"Tampines Mall",
		"Use “Tam”",
	])
})

test("Record creator: an arrow key in a short Title list redraws two options, not every one", async ({
	page,
}) => {
	const titles = Array.from({ length: 60 }, (_, i) => `Lunch ${String(i + 1).padStart(3, "0")}`)
	await seed(
		page,
		populatedWith({
			records: titles.map((title, i) => ({ ...withPeople(`lunch-${i}`, "01", []), title })),
		}),
	)
	await page.addInitScript(instrument)
	const dialog = await openRecordCreator(page)
	const field = dialog.getByLabel("Title", { exact: true })
	const expectActive = async (name: string) => {
		const id = await page.getByRole("option", { name, exact: true }).getAttribute("id")
		await expect(field).toHaveAttribute("aria-activedescendant", id ?? "")
	}
	await field.fill("Lunch")
	await expect(page.getByRole("option")).toHaveCount(61)
	await field.press("ArrowDown")
	await expectActive("Lunch 002")
	await page.evaluate(() => window.__bench.idle(500, 10_000))
	await page.evaluate(() => window.__bench.begin())
	await field.press("ArrowDown")
	await expectActive("Lunch 003")
	await page.evaluate(() => window.__bench.idle(500, 10_000))
	const redrawn = await page.evaluate(() => window.__bench.end().fibers)
	expect(redrawn).toBeGreaterThan(0)
	expect(redrawn).toBeLessThan(60)
})

test("Record creator: hundreds of matching Titles mount only the ones in view, and every one is reached by scrolling and by keyboard", async ({
	page,
}) => {
	const titles = Array.from({ length: 400 }, (_, i) => `Lunch ${String(i + 1).padStart(3, "0")}`)
	await seed(
		page,
		populatedWith({
			records: titles.map((title, i) => ({ ...withPeople(`lunch-${i}`, "01", []), title })),
		}),
	)
	await page.addInitScript(instrument)
	const dialog = await openRecordCreator(page)
	const field = dialog.getByLabel("Title", { exact: true })
	const list = page.getByRole("listbox")
	const options = page.getByRole("option")
	const use = page.getByRole("option", { name: "Use “Lunch”", exact: true })

	await page.evaluate(() => window.__bench.idle(500, 10_000))
	await page.evaluate(() => window.__bench.begin())
	await field.fill("Lunch")
	await expect(options.first()).toHaveText("Lunch 001")
	await expect(options.first()).toHaveAttribute("aria-setsize", "401")
	await page.evaluate(() => window.__bench.idle(500, 10_000))
	// Not even for a moment while the list opens: each option draws several components.
	expect(await page.evaluate(() => window.__bench.end().fibers)).toBeLessThan(800)
	await expect(options.first()).toHaveAttribute("aria-posinset", "1")
	expect(await options.count()).toBeLessThan(60)

	// A page at a time, the way a wheel goes down the list, every Title and the new one pass by.
	const seen = new Set<string>()
	await expect
		.poll(
			async () => {
				for (const text of await options.allTextContents()) seen.add(text)
				await list.evaluate(element => {
					element.scrollTop += element.clientHeight
				})
				return seen.size
			},
			{ intervals: [50], timeout: 30_000 },
		)
		.toBe(401)
	expect([...seen]).toEqual([...titles, "Use “Lunch”"])
	await expect(use).toBeInViewport()
	await page.getByRole("option", { name: "Lunch 398", exact: true }).click()
	await expect(field).toHaveValue("Lunch 398")
	await expect(list).toHaveCount(0)

	// Up from the first option wraps to the last, far from the rows that were mounted.
	await field.fill("Lunch")
	await expect(page.getByRole("option", { name: "Lunch 001", exact: true })).toBeInViewport()
	await field.press("ArrowUp")
	await expect(use).toBeInViewport()
	await field.press("ArrowUp")
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch 400")
	await expect(list).toHaveCount(0)

	await field.fill("Lunch")
	await expect(page.getByRole("option", { name: "Lunch 001", exact: true })).toBeInViewport()
	for (let i = 0; i < 40; i++) await field.press("ArrowDown")
	await expect(page.getByRole("option", { name: "Lunch 041", exact: true })).toBeInViewport()
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch 041")
})

test("Record creator: Enter picks the highlighted Title after the list has scrolled away from it", async ({
	page,
}) => {
	const titles = Array.from({ length: 1200 }, (_, i) => `Lunch ${String(i + 1).padStart(3, "0")}`)
	await seed(
		page,
		populatedWith({
			records: titles.map((title, i) => ({ ...withPeople(`lunch-${i}`, "01", []), title })),
		}),
	)
	const dialog = await openRecordCreator(page)
	const field = dialog.getByLabel("Title", { exact: true })
	const list = page.getByRole("listbox")
	const option = (name: string) => page.getByRole("option", { name, exact: true })
	/** The text of the option a screen reader is pointed at. */
	const announced = async () => {
		const id = await field.getAttribute("aria-activedescendant")
		return page.evaluate(id => id && document.getElementById(id)?.textContent, id)
	}
	const scrollAway = async (first: string) => {
		await expect(option(first)).toBeInViewport()
		await list.evaluate(element => {
			element.scrollTop = element.scrollHeight / 2
		})
		await expect(option(first)).not.toBeInViewport()
		await expect(option("Lunch 402")).toBeInViewport()
	}

	await field.fill("Lunch")
	await scrollAway("Lunch 001")
	expect(await announced()).toBe("Lunch 001")
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch 001")
	await expect(list).toHaveCount(0)

	// So does scrolling with the mouse on a highlighted option.
	await field.fill("Lunch")
	await expect(option("Lunch 001")).toBeInViewport()
	// Playwright retries a hover on a moving option by scrolling the list, which hides the first one.
	await settle(page)
	await option("Lunch 003").hover()
	await expect.poll(announced).toBe("Lunch 003")
	await scrollAway("Lunch 001")
	expect(await announced()).toBe("Lunch 003")
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch 003")
	await expect(list).toHaveCount(0)

	// Typing on highlights the new first option and leaves the list scrolled.
	await field.fill("Lunch")
	await scrollAway("Lunch 001")
	await field.press("End")
	await field.pressSequentially(" 1")
	await expect(option("Use “Lunch 1”")).toHaveAttribute("aria-setsize", "302")
	await expect.poll(announced).toBe("Lunch 100")
	await expect(option("Lunch 100")).not.toBeInViewport()
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch 100")
	await expect(list).toHaveCount(0)

	// Up from the first option goes to the last, which Enter picks with no wait between them.
	await field.fill("Lunch")
	await expect(option("Lunch 001")).toBeInViewport()
	await field.press("ArrowUp")
	await field.press("Enter")
	await expect(field).toHaveValue("Lunch")
	await expect(list).toHaveCount(0)

	await field.press("Backspace")
	await expect(option("Lunch 001")).toBeInViewport()
	for (let i = 0; i < 30; i++) {
		await field.press("ArrowDown")
		expect(await announced()).toBe(`Lunch ${String(i + 2).padStart(3, "0")}`)
	}
	await expect(option("Lunch 031")).toBeInViewport()
})

/** A Record of the populated workspace's shape naming `people`. */
const withPeople = (id: string, day: string, people: string[]) => ({
	id,
	title: `Supper ${id}`,
	people,
	location_id: null,
	to_location_id: null,
	description: null,
	datetime: `2026-10-${day} 21:00`,
	amount: -12,
	category_id: IDS.categories.dining,
	treatment_choice: { kind: "category" },
	monthly_budget_choice: { kind: "category" },
	revision: 1,
})

/** The People field's row of chips: one remove button per chip, beside the name it shows. */
const peopleChips = (dialog: Locator) =>
	dialog
		.getByRole("toolbar")
		.filter({ has: dialog.page().getByRole("combobox", { name: "People", exact: true }) })

/** Expects the People field to show exactly `people` as chips, in any order. */
async function expectChips(dialog: Locator, people: string[]) {
	const row = peopleChips(dialog)
	await expect(row.getByRole("button")).toHaveCount(people.length)
	for (const person of people) await expect(row.getByText(person, { exact: true })).toBeVisible()
}

test("Record editor: a Record names several People as chips, suggested from past People by how often they appear, and an old People text becomes its first person unchanged (D-079)", async ({
	page,
}) => {
	// An older version stored People as one text. After the update the Record still names it,
	// whole, as its one person.
	await startOver(page, "/records?record=old-dinner", {
		version: 10,
		schema: V10_SCHEMA,
		stores: {
			accounts: [{ id: "acc", name: "DBS", balance: 0, bank: "DBS" }],
			categories: [
				{
					id: "food",
					name: "Food",
					icon: "circle",
					color: "#123456",
					parent_category_id: null,
					analytics_treatment: "spending",
					default_monthly_budget_id: null,
				},
			],
			records: [
				{
					id: "old-dinner",
					title: "Old dinner",
					amount: -5,
					datetime: "2026-10-03 12:00",
					category_id: "food",
					people: "Sam & Alex",
					location: null,
					description: null,
					treatment_choice: { kind: "category" },
					monthly_budget_choice: { kind: "category" },
					revision: 1,
				},
			],
			meta: [{ key: "seeded_v2", value: "1" }],
		},
	})
	await recordPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	const upgraded = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expectChips(upgraded, ["Sam & Alex"])

	// Ivan is on four Records, Hana on three and Dan on two. They were first recorded in the
	// order Hana, Dan, Ivan, and the alphabet puts them Dan, Hana, Ivan, so only counting
	// gives Ivan, Hana, Dan.
	await seed(
		page,
		populatedWith({
			records: [
				withPeople("d079-a", "01", ["Hana", "Dan"]),
				withPeople("d079-b", "02", ["Ivan"]),
				withPeople("d079-c", "03", ["Ivan", "Hana"]),
				withPeople("d079-d", "04", ["Ivan"]),
				withPeople("d079-e", "05", ["Ivan", "Hana", "Dan"]),
			],
		}),
	)
	const creator = await openRecordCreator(page)
	await creator.getByLabel("People", { exact: true }).fill("an")
	await expect(page.getByRole("option")).toHaveCount(4)
	expect(await optionTexts(page)).toEqual(["Ivan", "Hana", "Dan", "Add “an”"])

	const editor = await openRecordEditor(page, "d079-e")
	await expectChips(editor, ["Ivan", "Hana", "Dan"])
})

// ---------------------------------------------------------------------------------------------
// Motion

test("Record creator: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/record-creator.tsx" },
}, async ({ page }) => {
	await page.goto("/records")
	const create = page.getByRole("button", { name: "Create Record", exact: true })
	await expect(create).toBeVisible()
	await expectModalMotion(
		page,
		page.getByRole("dialog", { name: "Create Record", exact: true }),
		{
			open: () => create.click(),
			close: () => page.keyboard.press("Escape"),
		},
	)
})

test("Record editor: its preview opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/record-editor.tsx" },
}, async ({ page }) => {
	await page.goto("/records")
	const row = page.getByText("-$84.20", { exact: true }).filter({ visible: true })
	await expect(row).toBeVisible()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Record", exact: true }), {
		open: () => row.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Statement search sheet: animates in and out when dismissed, and out again when Done completes it", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/sheets/search-sheet-shell.tsx" },
}, async ({ page }) => {
	const dialog = await openRecordEditor(page, IDS.records.partiallyAllocated)
	const allocate = dialog.getByRole("button", { name: "Allocate Statement", exact: true })
	// The Statement search sheet opens over the Record editor.
	const sheet = page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })
	await expectModalMotion(page, sheet, {
		open: () => allocate.click(),
		close: () => page.keyboard.press("Escape"),
	})
	await page.emulateMedia({ reducedMotion: "no-preference" })
	await allocate.click()
	await sheet.getByRole("button", { name: /STARBUCKS 4455/ }).click()
	await expectModalExit(page, sheet, () =>
		sheet.getByRole("button", { name: "Done", exact: true }).click(),
	)
})

test("allocator Record creator: Cancel and Create keep the popup and backdrop through the exit", {
	tag: "@motion",
}, async ({ page }) => {
	const creator = await createRecordFor(page, ["t1-s-free-1"])
	await expectModalExit(page, creator, () =>
		page.getByRole("button", { name: "Cancel", exact: true }).click(),
	)

	const dialog = await createRecordFor(page, ["t1-s-free-1"])
	await dialog.getByLabel("Title", { exact: true }).fill("Exit probe")
	await dialog.getByLabel("Title", { exact: true }).press("Escape")
	await chooseCategory(page, dialog)
	await expectModalExit(page, dialog, () =>
		dialog.getByRole("button", { name: "Create Record", exact: true }).click(),
	)
})

test("allocator Record editor: saving animates the editor out over its backdrop", {
	tag: "@motion",
}, async ({ page }) => {
	await page.goto("/allocator?select=1")
	await page.getByRole("checkbox", { name: "Select Statement t1-s-free-2", exact: true }).click()
	await page.getByRole("button", { name: "Allocate to Incomplete Record", exact: true }).click()
	const sheet = page.getByRole("dialog", { name: "Allocate to Incomplete Record" })
	await sheet.getByLabel("Search Records").fill("StashAway")
	await sheet.getByRole("button", { name: /StashAway Deposit/ }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await expect(editor.getByText("SHENG SIONG 9902")).toBeVisible()
	await expectModalExit(page, editor, () =>
		editor.getByRole("button", { name: "Save changes", exact: true }).click(),
	)
})

test("Record creator: the Mismatch line slides open with the field note instead of jumping in", {
	tag: "@motion",
}, async ({ page }) => {
	const dialog = await openRecordCreator(page)
	await expect(dialog.getByRole("status")).toHaveCount(0)
	const samples = await paintedRows(page, dialog.getByRole("status"), () =>
		recordAmount(dialog).fill("-12.34"),
	)
	const line = samples.find(sample => sample.text.includes("Mismatch"))
	expect(line, "the Mismatch line is sampled").toBeDefined()
	const tops = (line?.frames ?? []).map(frame => Math.round(frame.y))
	// The note opens over several frames, so the line passes through in-between positions.
	expect(new Set(tops).size, `positions ${tops.join(", ")}`).toBeGreaterThan(2)
})

test("Record editor: an Allocation card grows around its error, pushing the next card down, without squashing its amount, its remove button or the error", {
	tag: "@motion",
}, async ({ page }) => {
	// A tall viewport keeps both Allocation cards on screen while the first grows.
	await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: 1400 })
	// Uniqlo Basics has two Allocations, Contactless 1001 and Contactless 1002, one card each.
	const dialog = await openRecordEditor(page, IDS.records.split)
	const removes = await Promise.all(
		["Contactless 1001", "Contactless 1002"].map(async statement => {
			const button = dialog.getByRole("button", {
				name: `Remove Uniqlo Basics · ${statement}`,
				exact: true,
			})
			return { button, y: (await box(button)).y }
		}),
	)
	// The upper card errs; the lower card is the next one.
	const [upper, lower] = removes.toSorted((a, b) => a.y - b.y)
	if (!upper || !lower) throw new Error("Two Allocation cards")
	const [first, second] = [upper.button, lower.button]
	// The upper Allocation's Amount is the one between its remove button and the next card's.
	const amounts = dialog.getByLabel("Amount", { exact: true })
	const index = (
		await amounts.evaluateAll(fields => fields.map(field => field.getBoundingClientRect().y))
	).findIndex(y => y > upper.y && y < lower.y)
	expect(index, "the upper Allocation has an Amount").toBeGreaterThan(-1)
	const amount = amounts.nth(index)
	await expect(amount).not.toHaveValue("0")
	await amount.fill("0")
	// The card's own bottom edge: where its fill ends, going down from just left of its Amount
	// (inside the card's padding, clear of the Amount's box and of the error under it).
	const inside = () =>
		amount.evaluate(field => {
			const box = (field.closest('[role="group"]') ?? field).getBoundingClientRect()
			return { x: box.x - 5, y: box.y + box.height / 2 }
		})
	const edgeBefore = await paintedEdgeBelow(page, await inside())
	const error = dialog.getByText("Amount must not be zero.", { exact: true })
	const { targets } = await record(page, [amount, first, second, error], () =>
		dialog.getByRole("button", { name: "Save changes", exact: true }).click(),
	)
	await expect(error).toHaveCount(1)
	const [field, own, following, message] = targets.map(samples => samples[0])
	if (!field || !own || !following || !message)
		throw new Error("The amount, both remove buttons and the error paint")
	// The card grows: the next card's remove button moves down from the first one's.
	const gap = (index: number) =>
		(following.frames.at(index)?.y ?? 0) - (own.frames.at(index)?.y ?? 0)
	expect(gap(-1) - gap(0), "the next card moves down as the card grows").toBeGreaterThan(4)
	// The card itself grows: its own painted edge moves down from its own remove button, which
	// sits above the Amount, so a card that only moves down, or only gains outer space, does not count.
	const edgeAfter = await paintedEdgeBelow(page, await inside())
	const height = (edge: number, index: number) => edge - (own.frames.at(index)?.y ?? edge)
	expect(
		height(edgeAfter, -1) - height(edgeBefore, 0),
		"the card's own edge moves down from its remove button",
	).toBeGreaterThan(4)
	// The error opens inside the card: under its Amount, above the card's edge.
	const rest = (sample: typeof field) => sample.frames.at(-1) ?? { y: 0, height: 0 }
	expect(rest(message).y, "the error sits under the Amount").toBeGreaterThan(
		rest(field).y + rest(field).height - 1,
	)
	expect(
		rest(message).y + rest(message).height,
		"the error sits inside the card",
	).toBeLessThanOrEqual(edgeAfter)
	for (const sample of [field, own, following, message])
		for (const frame of sample.frames)
			expect(
				[frame.scaleX, frame.scaleY].map(scale => Math.round(scale * 1000) / 1000),
				`${sample.text} is never squashed (${frame.time})`,
			).toEqual([1, 1])
})

test("Record editor: typing an Allocation over its Statement slides the next card down as the note opens, instead of jumping it", {
	tag: "@motion",
}, async ({ page }) => {
	await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: 1400 })
	const dialog = await openRecordEditor(page, IDS.records.split)
	// Newest Statement first: Contactless 1002's $40.00, then Contactless 1001's $60.00.
	const amount = dialog.getByLabel("Amount", { exact: true }).nth(1)
	await expect(amount).toHaveValue("-40")
	const next = dialog.getByRole("button", {
		name: "Remove Uniqlo Basics · Contactless 1001",
		exact: true,
	})
	const { targets } = await record(page, [amount, next], () => amount.fill("-45"))
	await expect(dialog.getByRole("status").filter({ hasText: "$5.00 over" })).toBeVisible()
	const [own, following] = targets.map(samples => samples[0]?.frames ?? [])
	const gaps = (following ?? []).flatMap(frame => {
		const card = own?.find(other => other.time === frame.time)
		return card ? [Math.round(frame.y - card.y)] : []
	})
	expect((gaps.at(-1) ?? 0) - (gaps[0] ?? 0), "the note pushes it down").toBeGreaterThan(4)
	expect(new Set(gaps).size, `positions ${gaps.join(", ")}`).toBeGreaterThan(3)
})

test("Record creator: learned chips rise in after it opens, and appear without moving under reduced motion", {
	tag: "@motion",
}, async ({ page }) => {
	// A tall viewport fits the whole creator, so every chip is on screen while it enters.
	await page.setViewportSize({ width: page.viewportSize()?.width ?? 1440, height: 1400 })
	await seed(page, populatedWith(learnedCoffee(), { statement_rules: [starbucksRule] }))
	const creator = page.getByRole("dialog", { name: "Create Record", exact: true })
	const chips = creator.getByLabel("Suggestions from past Records").getByRole("button")
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await page.goto("/allocator?select=1")
		await page
			.getByRole("checkbox", { name: "Select Statement t1-s-free-1", exact: true })
			.click()
		const { targets } = await record(page, [chips, creator], () =>
			page.getByRole("button", { name: "Create Record", exact: true }).click(),
		)
		const learned = (targets[0] ?? []).filter(sample => sample.frames.length > 0)
		expect(learned.map(sample => sample.text).toSorted()).toEqual([
			"Alex",
			"Coffee with team",
			"Raffles Place",
		])
		if (reducedMotion === "reduce") expectPaintedStill(learned, 3)
		else {
			const dialog = targets[1]?.[0]?.frames ?? []
			for (const chip of learned) {
				// Read against the creator, which enters with its own fade and zoom.
				const relative = chip.frames.flatMap(frame => {
					const around = dialog.find(other => other.time === frame.time)
					return around && around.opacity > 0.05
						? [
								{
									opacity: frame.opacity / around.opacity,
									offset: (frame.y - around.y) / around.scaleY,
								},
							]
						: []
				})
				const rest = relative.at(-1)
				if (!rest) throw new Error(`${chip.text} was not painted inside the creator`)
				expect(rest.opacity, `${chip.text} settles visible`).toBeGreaterThan(0.99)
				expect(
					Math.min(...relative.map(value => value.opacity)),
					`${chip.text} fades in after the creator`,
				).toBeLessThan(0.9)
				expect(
					Math.max(...relative.map(value => value.offset)) - rest.offset,
					`${chip.text} rises into place`,
				).toBeGreaterThan(1)
			}
		}
		await page.keyboard.press("Escape")
		await expect(creator).toHaveCount(0)
	}
})

test("Expected Payment dialog: opens and closes with motion and respects reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/expected-payment.tsx" },
}, async ({ page }) => {
	const editor = await openRecordEditor(page, IDS.records.partiallyAllocated)
	const add = editor.getByRole("button", { name: "Add Expected Payment" })
	await add.scrollIntoViewIfNeeded()
	await expectModalMotion(page, page.getByRole("dialog", { name: "Add Expected Payment" }), {
		open: () => add.click(),
		close: () => page.keyboard.press("Escape"),
	})
})

test("Expected Payments: a share fills the gap and survives reopening the Record", async ({
	page,
}) => {
	const editor = await openRecordEditor(page, IDS.records.partiallyAllocated)
	await editor.getByRole("button", { name: "Add Expected Payment" }).click()
	const entry = page.getByRole("dialog", { name: "Add Expected Payment" })
	await expect(entry.getByLabel("Person", { exact: true })).toHaveValue("Jia Le")
	await entry.getByRole("button", { name: "Add Expected Payment" }).click()
	await expect(editor.getByText("Mismatch", { exact: true })).toHaveCount(0)
	await editor.getByRole("button", { name: "Save changes" }).click()
	await expect(editor).toBeHidden()
	await openRecordEditor(page, IDS.records.partiallyAllocated)
	await expect(
		editor.getByRole("button", { name: "Edit Expected Payment for Jia Le" }),
	).toBeVisible()
	await expect(editor.getByText("Mismatch", { exact: true })).toHaveCount(0)
})

test("Expected Payments: splitting a revised total can give a friend their share of a refund", async ({
	page,
}) => {
	const editor = await openRecordCreator(page)
	await recordAmount(editor).fill("-100")
	await editor.getByRole("button", { name: "Split equally" }).click()
	const split = page.getByRole("dialog", { name: "Split equally" })
	const people = split.getByLabel("People", { exact: true })
	await people.fill("Jia")
	await expect(page.getByRole("option", { name: "Jia Le", exact: true })).toBeVisible()
	await people.press("Enter")
	await split.getByLabel("Total", { exact: true }).fill("90")
	await split.getByText("You owe", { exact: true }).click()
	await split.getByRole("button", { name: "Split equally" }).click()
	await expect(recordAmount(editor)).toHaveValue("45")
	await expect(
		editor.getByRole("button", { name: "Edit Expected Payment for Jia Le" }),
	).toBeVisible()
})

test("Expected Payments: Enter in a nested payment dialog leaves the Record unsaved", async ({
	page,
}) => {
	await page.goto("/?month=October&year=2026&records=1&is_allocated=false")
	await page.getByRole("link", { name: "Open Hawker Dinner", exact: true }).click()
	await recordPreview(page).getByRole("button", { name: "Edit", exact: true }).click()
	const editor = page.getByRole("dialog", { name: "Edit Record", exact: true })
	await editor.getByRole("button", { name: "Add Expected Payment" }).click()
	const entry = page.getByRole("dialog", { name: "Add Expected Payment" })
	await entry.getByLabel("Amount", { exact: true }).press("Enter")
	await expect(entry).toBeHidden()
	await expect(editor.getByText("Expected", { exact: true })).toBeVisible()
	await editor.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(recordPreview(page).getByText("Mismatch", { exact: true })).toBeVisible()
})
