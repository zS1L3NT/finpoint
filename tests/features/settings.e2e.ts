// Settings: the default filters (validation, saving, reloads, other tabs and saves in flight) and
// the default location, which is all Settings holds for Locations.
import type { Page } from "@playwright/test"
import { fixture, type Row } from "../fixtures"
import { expect, seed, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"
import { fact, holdWrites, pickOption, releaseWrites } from "../support/record-editing"

const start = (page: Page) => page.getByLabel("Default filter start date", { exact: true })
const end = (page: Page) => page.getByLabel("Default filter end date", { exact: true })
const saveFilters = (page: Page) =>
	page.getByRole("button", { name: "Save default filters", exact: true })

async function chooseEnd(page: Page, option: "Today" | "No default end date") {
	await end(page).click()
	await pickOption(page.getByRole("option", { name: option, exact: true }))
	await expect(end(page)).toContainText(option)
}

test("Settings: default filters save only when changed, and a saved end date and a cleared start date last after a reload", async ({
	page,
}) => {
	await page.goto("/settings")
	// The populated scenario saves 1 October 2026 as the start date and no end date.
	await expect(start(page)).toContainText("1 Oct 2026")
	await expect(end(page)).toContainText("No default end date")
	await expect(saveFilters(page)).toBeDisabled()

	await chooseEnd(page, "Today")
	await expect(saveFilters(page)).toBeEnabled()
	await saveFilters(page).click()
	await expect(page.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await page.reload()
	await expect(end(page)).toContainText("Today")
	await expect(start(page)).toContainText("1 Oct 2026")

	await page.getByRole("button", { name: "Clear date", exact: true }).click()
	await expect(saveFilters(page)).toBeEnabled()
	await saveFilters(page).click()
	await expect(page.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await page.reload()
	await expect(start(page)).toContainText("No default start date")
	await expect(end(page)).toContainText("Today")
})

test("Settings: the default end date can be chosen and saved from the keyboard", async ({
	page,
}) => {
	await page.goto("/settings")
	await expect(saveFilters(page)).toBeDisabled()
	await end(page).focus()
	await page.keyboard.press("Enter")
	const today = page.getByRole("option", { name: "Today", exact: true })
	await expect(today).toBeVisible()
	await today.focus()
	await page.keyboard.press("Enter")
	await expect(end(page)).toContainText("Today")
	await saveFilters(page).focus()
	await page.keyboard.press("Enter")
	await expect(page.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await page.reload()
	await expect(end(page)).toContainText("Today")
})

test("Settings: a default filter saved in another tab arrives live and leaves the filter being edited alone", async ({
	page,
}) => {
	await page.goto("/settings")
	await expect(start(page)).toContainText("1 Oct 2026")
	await page.getByRole("button", { name: "Clear date", exact: true }).click()
	await expect(start(page)).toContainText("No default start date")

	const other = await page.context().newPage()
	await other.goto("/settings")
	await chooseEnd(other, "Today")
	await saveFilters(other).click()
	await expect(other.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await other.close()

	await expect(end(page)).toContainText("Today")
	await expect(start(page)).toContainText("No default start date")
	// The cleared start date is still an unsaved edit.
	await expect(saveFilters(page)).toBeEnabled()
})

test("Settings: an edit put back to its saved value follows the value another tab saves", async ({
	page,
}) => {
	await page.goto("/settings")
	await expect(end(page)).toContainText("No default end date")
	await chooseEnd(page, "Today")
	await expect(saveFilters(page)).toBeEnabled()
	await chooseEnd(page, "No default end date")
	await expect(saveFilters(page)).toBeDisabled()

	const other = await page.context().newPage()
	await other.goto("/settings")
	await chooseEnd(other, "Today")
	await saveFilters(other).click()
	await expect(other.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await other.close()

	await expect(end(page)).toContainText("Today")
	await expect(saveFilters(page)).toBeDisabled()
})

test("Settings: a field changed while a save runs stays an unsaved edit after the save lands", async ({
	page,
}) => {
	await page.goto("/settings")
	await expect(start(page)).toContainText("1 Oct 2026")
	await chooseEnd(page, "Today")
	await holdWrites(page, ["settings"])
	await saveFilters(page).click()
	await expect(page.getByRole("button", { name: "Saving…", exact: true })).toBeVisible()
	await page.getByRole("button", { name: "Clear date", exact: true }).click()
	await expect(start(page)).toContainText("No default start date")

	await releaseWrites(page)
	await expect(page.getByText("Default filters saved.", { exact: true })).toBeVisible()
	await expect(saveFilters(page)).toBeEnabled()
	await expect(start(page)).toContainText("No default start date")
	await expect(end(page)).toContainText("Today")
	// Only the end date was saved: a reload brings the saved start date back.
	await page.reload()
	await expect(start(page)).toContainText("1 Oct 2026")
	await expect(end(page)).toContainText("Today")
})

test("Settings: the default date descriptions name only the screens that use them", async ({
	page,
}) => {
	await page.goto("/settings")
	await expect(
		page.getByText("Initial date range for Records and Allocate to Records.", { exact: true }),
	).toBeVisible()
	await expect(
		page.getByText("Today hides future-dated Records by default.", { exact: true }),
	).toBeVisible()
})

/** The populated Locations plus a Malaysian city with two areas and their places. */
function malaysia() {
	const base = fixture("populated").stores
	const record = (id: string, title: string, location_id: string): Row => ({
		id,
		title,
		people: [],
		location_id,
		to_location_id: null,
		description: null,
		datetime: "2026-10-14 15:00",
		amount: -20,
		category_id: "t1-cat-dining",
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	})
	return fixture("populated", {
		locations: [
			...(base.locations ?? []),
			{ id: "l-my", name: "Malaysia", type: "country", parent_id: null },
			{ id: "l-jb", name: "Johor Bahru", type: "city", parent_id: "l-my" },
			{ id: "l-mall", name: "Paradigm Mall", type: "area", parent_id: "l-jb" },
			{ id: "l-camp5", name: "Camp5", type: "place", parent_id: "l-mall" },
			{ id: "l-area", name: "Paradigm", type: "area", parent_id: "l-jb" },
			{ id: "l-dtf", name: "Din Tai Fung", type: "place", parent_id: "l-area" },
		],
		records: [
			...(base.records ?? []),
			record("r-loc-climb", "Camp5 Climb", "l-camp5"),
			record("r-loc-dinner", "Mall Dinner", "l-dtf"),
		],
	})
}

test("Settings: a new default country and city leave both out of Locations inside them and name them elsewhere", async ({
	page,
}) => {
	await seed(page, malaysia())
	await page.goto("/settings")
	const country = page.getByLabel("Default country", { exact: true })
	await expect(country).toHaveValue("Singapore")
	await country.fill("Malaysia")
	await pickOption(page.getByRole("option", { name: "Malaysia", exact: true }))
	// The city suggestions are the cities inside the chosen country.
	await page.getByLabel("Default city", { exact: true }).fill("Johor")
	await pickOption(page.getByRole("option", { name: "Johor Bahru", exact: true }))
	await page.getByRole("button", { name: "Save default Location", exact: true }).click()
	await expect(page.getByText("Default Location saved.", { exact: true })).toBeVisible()

	await page.goto("/records")
	const main = page.getByRole("main")
	await expect(main).toContainText("@ Din Tai Fung, Paradigm")
	await expect(main).toContainText("@ Camp5, Paradigm Mall")
	await main
		.getByRole("link", { name: "Open FairPrice Run", exact: true })
		.filter({ visible: true })
		.click()
	// Bedok is in Singapore, no longer the default, so the preview names its city.
	const place = await fact(page.getByRole("dialog", { name: "Record", exact: true }), "Location")
	await expect(place).toContainText("Bedok")
	await expect(place).toContainText("Singapore")
})

test("Settings: Locations get only a default country, then a default city, and no list or editor of Locations (D-076)", async ({
	page,
}) => {
	await page.goto("/settings")
	const country = page.getByLabel("Default country", { exact: true })
	const city = page.getByLabel("Default city", { exact: true })
	await expect(country).toHaveValue("Singapore")
	await expect(city).toHaveValue("Singapore")
	// The city comes after the country, in reading order and on screen.
	const [countryBox, cityBox] = [await country.boundingBox(), await city.boundingBox()]
	expect(countryBox && cityBox && cityBox.y > countryBox.y + countryBox.height).toBe(true)
	// No other control on the page is about Locations: no list heading, no add, edit or delete.
	await expect(page.getByText("Default Location", { exact: true })).toBeVisible()
	await expect(page.getByRole("heading", { name: /locations/i })).toHaveCount(0)
	await expect(page.getByText(/^Locations$/i)).toHaveCount(0)
	await expect(page.getByRole("button", { name: /location/i })).toHaveText([
		"Save default Location",
	])
	// None of the populated Locations below the city shows on the page.
	for (const name of ["Bedok", "Maxwell Food Centre", "Tampines Mall", "Orchard"])
		await expect(page.getByText(name)).toHaveCount(0)
	expect(
		await page
			.getByRole("main")
			.getByLabel(/country|city|location/i)
			.count(),
		"only the two default fields are labelled for Locations",
	).toBe(2)
})

test("Settings: the base currency changes only after a warning, relabels every amount without converting it, and lasts after a reload", async ({
	page,
}) => {
	await page.goto("/settings")
	const select = page.getByRole("combobox", { name: "Base currency", exact: true })
	const save = page.getByRole("button", { name: "Save base currency", exact: true })
	const warning = page.getByRole("alertdialog", { name: "Change the base currency to EUR?" })
	await expect(select).toHaveText("SGD · Singapore Dollar")
	await expect(save).toBeDisabled()
	await select.click()
	await pickOption(page.getByRole("option", { name: "EUR · Euro" }))
	await save.click()
	await expect(warning).toContainText("$100.00 becomes €100.00")
	await warning.getByRole("button", { name: "Cancel", exact: true }).click()
	await expect(warning).toHaveCount(0)
	await page.reload()
	await expect(select).toHaveText("SGD · Singapore Dollar")

	await select.click()
	await pickOption(page.getByRole("option", { name: "EUR · Euro" }))
	await save.click()
	await warning.getByRole("button", { name: "Change to EUR", exact: true }).click()
	await expect(page.getByText("Base currency saved.", { exact: true })).toBeVisible()
	await expect(select).toHaveText("EUR · Euro")
	await expect(save).toBeDisabled()

	await page.goto("/accounts")
	const savings = page.getByRole("article").filter({
		has: page.getByRole("heading", { name: "Everyday Savings", exact: true }),
	})
	await expect(savings).toContainText("€15,823.35")
	await expect(savings.getByRole("listitem")).toHaveText("EUR€15,823.35")
	await expect(page.getByRole("main")).not.toContainText("$")
	await page.goto("/")
	await expect(page.getByRole("main")).toContainText("· EUR ·")
	await expect(page.getByRole("main")).toContainText("€")
	await expect(page.getByRole("main")).not.toContainText("$")
})

test("Base currency confirmation: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: {
		type: "modal",
		description: "src/components/dialogs/base-currency-confirmation.tsx",
	},
}, async ({ page }) => {
	await page.goto("/settings")
	await page.getByRole("combobox", { name: "Base currency", exact: true }).click()
	await pickOption(page.getByRole("option", { name: "EUR · Euro" }))
	const warning = page.getByRole("alertdialog", { name: "Change the base currency to EUR?" })
	await expectModalMotion(page, warning, {
		open: () => page.getByRole("button", { name: "Save base currency", exact: true }).click(),
		close: () => warning.getByRole("button", { name: "Cancel", exact: true }).click(),
	})
})
