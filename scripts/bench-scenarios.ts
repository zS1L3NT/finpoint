import { expect as baseExpect, type Page } from "@playwright/test"
import type { Fixture } from "../tests/fixtures"
import { OVERVIEW, sheet } from "../tests/support/dashboard"
import { recordFormWorkspace } from "./bench-seed"

const expect = baseExpect.configure({ timeout: 60_000 })

// Each Interaction starts on `path`, once the page has settled; `prepare` then sets up the state
// the measured `act` starts from, so a close is measured without its open. Roles and labels
// are the ones tests/features use.
export type Route = { name: string; path: string }
export type Interaction = {
	name: string
	path: string
	/** Needs the Statements `--bank-copies` adds. */
	bankCopies?: boolean
	/** Its own seed, for data the dense workspace lacks. */
	workspace?: (copies: number) => Fixture
	prepare?: (page: Page) => Promise<void>
	act: (page: Page) => Promise<void>
}

const TITLE = "Coffee break"
const RECORD_SEARCH = "Search title, People, Location, description..."
const STATEMENT_SEARCH = "Search descriptions..."
const BUDGET = "/budgets/t1-d-b-01"

export const ROUTES: Route[] = [
	{ name: "Dashboard", path: OVERVIEW },
	{ name: "Dashboard with Records sheet", path: `${OVERVIEW}&records=1` },
	{ name: "Records", path: "/records" },
	{ name: "Statements", path: "/statements" },
	{ name: "Workflows", path: "/allocator" },
	{ name: "Workflows: Replace Pending", path: "/allocator/pending" },
	{ name: "Workflows: Fix Duplicates", path: "/allocator/duplicates" },
	{ name: "Accounts", path: "/accounts" },
	{ name: "Account detail", path: "/accounts/t1-d-acc-01" },
	{ name: "Budgets", path: "/budgets" },
	{ name: "Budget detail", path: BUDGET },
	{ name: "Categories", path: "/categories" },
	{ name: "Statement Rules", path: "/statement-rules" },
	{ name: "Data", path: "/sync" },
	{ name: "Importer", path: "/importer" },
]

const creator = (page: Page) => page.getByRole("dialog", { name: "Create Record", exact: true })
const editor = (page: Page) => page.getByRole("dialog", { name: "Edit Record", exact: true })
const title = (dialog: ReturnType<typeof creator>) => dialog.getByLabel("Title", { exact: true })

async function openCreator(page: Page) {
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	await expect(creator(page)).toBeVisible()
}

async function openEditor(page: Page) {
	await page
		.getByRole("dialog", { name: "Record", exact: true })
		.getByRole("button", { name: "Edit", exact: true })
		.click()
	await expect(editor(page)).toBeVisible()
}

const attachSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Attach Records to Budget", exact: true })
const incompleteSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Allocate to Incomplete Record", exact: true })
const statementSheet = (page: Page) =>
	page.getByRole("dialog", { name: "Allocate Statements to Record", exact: true })

async function openAttachSheet(page: Page) {
	await page.getByRole("button", { name: "Attach Records", exact: true }).click()
	await expect(attachSheet(page).getByRole("checkbox").first()).toBeVisible()
}

async function openIncompleteSheet(page: Page) {
	await page.getByRole("button", { name: "Allocate to Incomplete Record", exact: true }).click()
	await expect(incompleteSheet(page).getByRole("listitem").first()).toBeVisible()
}

async function openStatementSheet(page: Page) {
	await editor(page).getByRole("button", { name: "Allocate Statement", exact: true }).click()
	await expect(statementSheet(page).getByRole("listitem").first()).toBeVisible()
}

async function showMore(page: Page, times: number) {
	for (let i = 0; i < times; i++)
		await attachSheet(page)
			.getByRole("button", { name: /^Show more/ })
			.click()
}

async function drill(page: Page) {
	await page
		.getByRole("group", { name: "Categories in Oct 2026", exact: true })
		.getByRole("link")
		.first()
		.click()
	await expect(sheet(page)).toBeVisible()
}

const ruleText = (page: Page) => page.getByLabel("Text to look for", { exact: true })

async function openRule(page: Page) {
	await page.getByRole("button", { name: "Create Statement Rule", exact: true }).first().click()
	await expect(ruleText(page)).toBeVisible()
}

/** A base from before the filter sidebar shows its filters in a row, with nothing to open. */
const openFilters = async (page: Page) => {
	const button = page.getByRole("button", { name: /^Filters/ })
	if ((await button.count()) && (await button.getAttribute("aria-expanded")) !== "true")
		await button.click()
}
const next = (page: Page) => page.getByRole("link", { name: "Go to next page" })
const tick = (page: Page, name: RegExp) =>
	page.getByRole("main").getByRole("checkbox", { name }).filter({ visible: true }).first()

async function scroll(page: Page) {
	for (let i = 0; i < 12; i++) {
		await page.mouse.wheel(0, 400)
		await page.waitForTimeout(60)
	}
}

/** Two Revolut exports of one trip, 1,000 rows with 40 exchanges, sharing 400 rows. */
function revolutFiles() {
	const rows = Array.from({ length: 1000 }, (_, i) => {
		const pair = i % 25 < 2
		const minute = (pair ? i - (i % 25) : i) * 200
		const at = new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString().slice(0, 19)
		const [type, name, amount, currency] = pair
			? ["Exchange", "Exchanged to KRW", ...(i % 25 ? [-100, "SGD"] : [100000, "KRW"])]
			: ["Card Payment", `Shop ${i % 90}`, -1000 * (1 + (i % 9)), "KRW"]
		return [type, at, name, amount, 0, currency, "COMPLETED"].join(",")
	})
	const header = "Type,Started Date,Description,Amount,Fee,Currency,State"
	return [rows.slice(0, 700), rows.slice(300)].map((part, i) => ({
		name: `revolut-${i + 1}.csv`,
		mimeType: "text/csv",
		buffer: Buffer.from([header, ...part].join("\n")),
	}))
}

async function chooseRevolut(page: Page) {
	await page.getByRole("radio", { name: /Revolut/ }).click()
	await page.getByLabel("Account", { exact: true }).click()
	await page.getByRole("option", { name: "New Account", exact: true }).click()
	await page.getByLabel("Account ID", { exact: true }).fill("bench-revolut")
	await page.getByLabel("Account name", { exact: true }).fill("Bench")
	await page.locator('input[type="file"]').setInputFiles(revolutFiles())
}

async function runImport(page: Page) {
	await page.getByRole("button", { name: /^(Review import|Import 2 files)$/ }).click()
	// A base from before the review dialog imports at once and says so on the page.
	const imported = page.getByText(/new statements? imported/i)
	const nothing = page.getByRole("dialog", { name: "Nothing to import", exact: true })
	const confirm = page
		.getByRole("dialog", { name: "Review import", exact: true })
		.getByRole("button", { name: /^(Import [\d,]+ Statements?|Confirm changes|Confirm import)$/ })
	await expect(imported.or(nothing).or(confirm).first()).toBeVisible({ timeout: 300_000 })
	if (!(await confirm.isVisible())) return
	await confirm.click()
	await expect(page.getByRole("dialog", { name: "Import complete", exact: true })).toBeVisible({
		timeout: 300_000,
	})
}

const preview = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true })
const queueItem = (page: Page, position: number) =>
	page
		.getByRole("region", { name: "Pending Statements", exact: true })
		.getByRole("button", { name: /market/ })
		.nth(position)
const replace = (page: Page) => page.getByRole("button", { name: "Replace", exact: true }).first()

async function choosePending(page: Page, position: number) {
	await queueItem(page, position).click()
	await expect(replace(page)).toBeVisible()
}

/** The editor of a Record from `recordFormWorkspace`. */
const form = (name: string, id: string, act: Interaction["act"]): Interaction => ({
	name: `Record editor, ${name}`,
	path: `/records?record=${id}`,
	workspace: recordFormWorkspace,
	prepare: openEditor,
	act,
})
const typeNotes = (page: Page) =>
	editor(page).getByLabel("Description", { exact: true }).pressSequentially(TITLE, { delay: 80 })
/** Steps the first Allocation's amount, as typing in it does, keeping it valid. */
async function stepAllocation(page: Page) {
	const amount = editor(page).getByLabel("Amount", { exact: true }).nth(1)
	for (let i = 0; i < 8; i++) await amount.press("ArrowUp", { delay: 80 })
}

const FORM_INTERACTIONS: Interaction[] = [
	form("250 Allocations: type Description", "t1-form-krw-250", typeNotes),
	form("1 Allocation: change its amount", "t1-form-sgd-1", stepAllocation),
	form("25 Allocations: change one amount", "t1-form-sgd-25", stepAllocation),
	form("250 Allocations: change one amount", "t1-form-sgd-250", stepAllocation),
	form("25 KRW Allocations: change one amount", "t1-form-krw-25", stepAllocation),
	{
		name: "Record creator: type a Title thousands match",
		path: "/records",
		workspace: recordFormWorkspace,
		prepare: openCreator,
		act: page => title(creator(page)).pressSequentially("Dense", { delay: 80 }),
	},
	{
		name: "Record creator: arrow through thousands of Titles",
		path: "/records",
		workspace: recordFormWorkspace,
		prepare: async page => {
			await openCreator(page)
			await title(creator(page)).fill("Dense")
			await expect(page.getByRole("option").first()).toBeVisible()
		},
		act: async page => {
			for (let i = 0; i < 12; i++)
				await title(creator(page)).press("ArrowDown", { delay: 40 })
		},
	},
]

export const INTERACTIONS: Interaction[] = [
	...FORM_INTERACTIONS,
	{
		name: "Statement preview: open",
		path: "/statements",
		act: async page => {
			await page
				.getByRole("main")
				.getByRole("link", { name: /market|Dense/ })
				.filter({ visible: true })
				.first()
				.click()
			await expect(preview(page, "Statement")).toBeVisible()
		},
	},
	{
		name: "Record preview: open",
		path: "/records",
		act: async page => {
			await page
				.getByRole("main")
				.getByRole("link", { name: /Dense/ })
				.filter({ visible: true })
				.first()
				.click()
			await expect(preview(page, "Record")).toBeVisible()
		},
	},
	{
		name: "Replace Pending: select a Statement",
		path: "/allocator/pending",
		bankCopies: true,
		act: page => choosePending(page, 0),
	},
	{
		name: "Replace Pending: select another Statement",
		path: "/allocator/pending",
		bankCopies: true,
		prepare: page => choosePending(page, 0),
		act: async page => {
			await queueItem(page, 1).click()
			await expect(page).toHaveURL(/pending_statement_id=/)
		},
	},
	{
		name: "Replace Pending: search the queue",
		path: "/allocator/pending",
		bankCopies: true,
		act: async page => {
			await page.getByPlaceholder(STATEMENT_SEARCH).pressSequentially("ashop", { delay: 80 })
			await expect(page).toHaveURL(/query=ashop/)
		},
	},
	{
		name: "Replace Pending: open the review",
		path: "/allocator/pending",
		bankCopies: true,
		prepare: page => choosePending(page, 0),
		act: async page => {
			await replace(page).click()
			await expect(preview(page, "Review Statement replacement")).toBeVisible()
		},
	},
	{
		name: "Record creator: type Title",
		path: "/records",
		prepare: openCreator,
		act: page => title(creator(page)).pressSequentially(TITLE, { delay: 80 }),
	},
	{
		name: "Record editor: type Title",
		path: "/records?record=t1-d-r-01",
		prepare: openEditor,
		act: page => title(editor(page)).pressSequentially(TITLE, { delay: 80 }),
	},
	{
		name: "Record editor: save",
		path: "/records?record=t1-d-r-01",
		prepare: async page => {
			await openEditor(page)
			await title(editor(page)).fill(TITLE)
			await title(editor(page)).press("Escape")
		},
		act: async page => {
			await editor(page).getByRole("button", { name: "Save changes", exact: true }).click()
			await expect(editor(page)).toHaveCount(0)
		},
	},
	{ name: "Record creator: open", path: "/records", act: openCreator },
	{
		name: "Record creator: close",
		path: "/records",
		prepare: openCreator,
		act: async page => {
			await creator(page).getByRole("button", { name: "Close", exact: true }).click()
			await expect(creator(page)).toHaveCount(0)
		},
	},
	{ name: "Records sheet: open (Dashboard drill)", path: OVERVIEW, act: drill },
	{
		name: "Records sheet: close",
		path: OVERVIEW,
		prepare: drill,
		act: async page => {
			await sheet(page).getByRole("button", { name: "Close", exact: true }).click()
			await expect(page.getByRole("dialog")).toHaveCount(0)
		},
	},
	{
		name: "Dashboard: previous month",
		path: OVERVIEW,
		act: async page => {
			await page.getByRole("button", { name: "Previous month", exact: true }).click()
			await expect(page).toHaveURL(/month=September/)
		},
	},
	{
		name: "Dashboard: next month",
		path: "/?month=September&year=2026",
		act: async page => {
			await page.getByRole("button", { name: "Next month", exact: true }).click()
			await expect(page).toHaveURL(/month=October/)
		},
	},
	{
		name: "Records: filter by Category",
		path: "/records",
		prepare: async page => {
			await openFilters(page)
			await page.getByRole("button", { name: "Any Category", exact: true }).click()
			await expect(page.getByRole("option").first()).toBeVisible()
		},
		act: async page => {
			await page.getByRole("option").first().click()
			await page.keyboard.press("Escape")
			await expect(page).toHaveURL(/category_ids=/)
		},
	},
	{
		name: "Records: close Category filter",
		path: "/records",
		prepare: async page => {
			await openFilters(page)
			await page.getByRole("button", { name: "Any Category", exact: true }).click()
			await expect(page.getByRole("option").first()).toBeVisible()
		},
		act: async page => {
			await page.keyboard.press("Escape")
			await expect(page.getByRole("option")).toHaveCount(0)
		},
	},
	{
		name: "Records: search",
		path: "/records",
		act: async page => {
			await page.getByPlaceholder(RECORD_SEARCH).pressSequentially("Dense 1", { delay: 80 })
			await expect(page).toHaveURL(/query=Dense/)
		},
	},
	{
		name: "Records: next page",
		path: "/records",
		act: async page => {
			await next(page).click()
			await expect(page).toHaveURL(/page=2/)
		},
	},
	{
		name: "Statements: filter by Account",
		path: "/statements",
		prepare: async page => {
			await openFilters(page)
			await page.getByRole("combobox").filter({ hasText: "All Accounts" }).click()
			await expect(page.getByRole("option").nth(1)).toBeVisible()
		},
		act: async page => {
			const option = page.getByRole("option").nth(1)
			await option.hover()
			await option.click()
			await expect(page).toHaveURL(/account_ids?=/)
		},
	},
	{
		name: "Statements: search",
		path: "/statements",
		act: async page => {
			await page.getByPlaceholder(STATEMENT_SEARCH).pressSequentially("Dense 1", { delay: 80 })
			await expect(page).toHaveURL(/query=Dense/)
		},
	},
	{
		name: "Statements: next page",
		path: "/statements",
		act: async page => {
			await next(page).click()
			await expect(page).toHaveURL(/page=2/)
		},
	},
	{
		name: "Accounts: search",
		path: "/accounts",
		act: async page => {
			await page
				.getByPlaceholder("Search Accounts...")
				.pressSequentially("Account 1", { delay: 80 })
			await expect(page.getByRole("heading", { name: "Open · 11", exact: true })).toBeVisible()
		},
	},
	{
		name: "Account detail: search",
		path: "/accounts/t1-d-acc-01",
		act: async page => {
			await page
				.getByPlaceholder("Search Statements...")
				.pressSequentially("Record 1", { delay: 80 })
			await expect(page).toHaveURL(/query=Record/)
		},
	},
	{
		name: "Workflows: filter by Account",
		path: "/allocator",
		prepare: async page => {
			await openFilters(page)
			await page.getByRole("combobox").filter({ hasText: "All Accounts" }).click()
			await expect(page.getByRole("option").nth(1)).toBeVisible()
		},
		act: async page => {
			await page.getByRole("option").nth(1).click()
			await expect(page).toHaveURL(/account_id=/)
		},
	},
	{
		name: "Workflows: search",
		path: "/allocator",
		act: async page => {
			await page.getByPlaceholder(STATEMENT_SEARCH).pressSequentially("Dense 1", { delay: 80 })
			await expect(page).toHaveURL(/query=Dense/)
		},
	},
	{
		name: "Workflows: next page",
		path: "/allocator",
		act: async page => {
			await next(page).click()
			await expect(page).toHaveURL(/page=2/)
		},
	},
	{
		name: "Workflows: tick first Statement",
		path: "/allocator?select=1",
		act: async page => {
			await tick(page, /^Select Statement /).click()
			await expect(page.getByText(/^1 selected ·/)).toBeVisible()
		},
	},
	{
		name: "Statement Rule editor: type a condition",
		path: "/statement-rules",
		prepare: openRule,
		act: async page => {
			await ruleText(page).pressSequentially("Dense 1", { delay: 80 })
			await expect(page.getByText("No Statements match these conditions.")).toBeVisible()
			await ruleText(page).fill("")
			await ruleText(page).pressSequentially("Dense Record 1", { delay: 80 })
			await expect(page.getByRole("heading", { name: /matching Statements$/ })).toHaveText(
				/^\d+ matching/,
			)
		},
	},
	{
		name: "Allocate to Incomplete Record sheet: search",
		path: "/allocator?select=1",
		prepare: async page => {
			await tick(page, /^Select Statement /).click()
			await openIncompleteSheet(page)
		},
		act: async page => {
			await incompleteSheet(page)
				.getByLabel("Search Records")
				.pressSequentially("Record 1", { delay: 80 })
			await expect(incompleteSheet(page).getByText("Dense Record 7", { exact: true })).toHaveCount(0)
		},
	},
	{
		name: "Allocate Statement sheet: open",
		path: "/records?record=t1-d-r-07",
		prepare: openEditor,
		act: openStatementSheet,
	},
	{
		name: "Allocate Statement sheet: search",
		path: "/records?record=t1-d-r-07",
		prepare: async page => {
			await openEditor(page)
			await openStatementSheet(page)
		},
		act: async page => {
			await statementSheet(page)
				.getByLabel("Search Statements")
				.pressSequentially("separate", { delay: 80 })
			await expect(statementSheet(page).getByText(/DUPLICATE/)).toHaveCount(0)
		},
	},
	{
		name: "Settings: measure accuracy",
		path: "/settings",
		act: async page => {
			await page.getByRole("button", { name: "Measure accuracy", exact: true }).click()
			await expect(page.getByRole("button", { name: "Measure again", exact: true })).toBeVisible({
				timeout: 300_000,
			})
		},
	},
	{
		name: "Budget detail: tick a Record",
		path: BUDGET,
		act: async page => {
			await tick(page, /^Select (?!all)/).click()
			await expect(page.getByText(/^1 selected ·/)).toBeVisible()
		},
	},
	{ name: "Attach Records sheet: open", path: BUDGET, act: openAttachSheet },
	{
		name: "Attach Records sheet: search",
		path: BUDGET,
		prepare: openAttachSheet,
		act: async page => {
			await attachSheet(page)
				.getByLabel("Search Records")
				.pressSequentially("Record 1", { delay: 80 })
			await expect(attachSheet(page).getByText("Dense Record 2", { exact: true })).toHaveCount(0)
		},
	},
	{
		name: "Attach Records sheet: Show more, 10 times",
		path: BUDGET,
		prepare: openAttachSheet,
		act: page => showMore(page, 10),
	},
	{
		name: "Attach Records sheet: tick a Record after 10 Show more",
		path: BUDGET,
		prepare: async page => {
			await openAttachSheet(page)
			await showMore(page, 10)
		},
		act: async page => {
			await attachSheet(page).getByRole("checkbox").last().click()
			await expect(attachSheet(page).getByText(/^1 selected ·/)).toBeVisible()
		},
	},
	{
		name: "Budget detail: scroll",
		path: BUDGET,
		prepare: page => page.mouse.move(640, 400),
		act: scroll,
	},
	{
		name: "Records: scroll (100 a page)",
		path: "/records?per_page=100",
		prepare: page => page.mouse.move(640, 400),
		act: scroll,
	},
	// Last, because they add 1,000 Statements to the workspace every other row is measured in.
	{
		name: "Importer: import 1,000 Revolut rows",
		path: "/importer",
		prepare: chooseRevolut,
		act: runImport,
	},
	{
		name: "Importer: import the same rows again",
		path: "/importer",
		prepare: chooseRevolut,
		act: runImport,
	},
]
