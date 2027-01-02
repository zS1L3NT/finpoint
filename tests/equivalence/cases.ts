// Every screen the equivalence harness compares, and what each must show before it is
// captured. Paths are written out rather than imported from src/routes.ts: URL paths and
// search-param names are frozen, while the code that builds them may be reshaped, and both
// apps must be driven by exactly the same steps. The expected states name what a user sees
// (headings, fixture rows, empty-state copy, the dialog a click opens), so a blank, stale or
// unopened screen fails as a capture error in both apps instead of comparing equal.

import type { Scenario } from "../fixtures"

export type Variant = {
	name: string
	viewport: { width: number; height: number }
	mobile: boolean
	colorScheme: "dark" | "light"
}

type Role =
	| "button"
	| "checkbox"
	| "combobox"
	| "complementary"
	| "dialog"
	| "heading"
	| "link"
	| "listbox"
	| "radio"
	| "region"
	| "row"
	| "searchbox"
	| "textbox"

/**
 * Something a user sees: the element with this role and accessible name (exact unless a
 * RegExp, any name when left out), narrowed to the ones containing `text`; or the element
 * whose whole text is `text` (exact unless a RegExp); or the page URL (path and query).
 */
export type Sight = (
	| { role: Role; name?: string | RegExp; text?: string | RegExp; checked?: boolean }
	| { text: string | RegExp }
	| { url: RegExp }
) & { on?: "desktop" | "mobile" }

/** The one element a click lands on, located like a Sight; the first when several match. */
export type Click = { role: Role; name?: string | RegExp; text?: string | RegExp }

/**
 * A copy change the operator approved in decision `decision`: an element with this role whose
 * accessible name reads exactly `from` or `to` in the base and `to` in the head. Each app must
 * show its exact copy, found even where an open modal hides it from assistive technology. A base
 * already showing `to` makes the change a no-op for that case: it compares normally, with no
 * painting. Otherwise the ARIA comparison reads that role and name as one, and nothing else. The pixel comparisons paint
 * over `mask` in both apps: the element itself unless given, an element named by `label` when the
 * new copy reflows its neighbours, or nothing (`false`) for a name with no pixels of its own,
 * such as a dialog named by its heading. `pad` grows a labelled region by that many pixels, for
 * copy under a modal's blurred backdrop, whose blur spreads it past its box. A masked region
 * must have the same box in both apps, and the same text once `from` reads `to`. Everything else
 * compares as usual.
 */
export type CopyChange = {
	decision: string
	role: Role
	from: string
	to: string
	mask?: { label: string; pad?: number } | false
}

export type Screen = {
	name: string
	/** `{account}`, `{budget}`, `{statement}` and `{record}` take the scenario's seeded ids. */
	path: string
	scenarios: Scenario[]
	/** What the route shows before any click: `all` in every scenario, plus the scenario's own. */
	ready: Partial<Record<Scenario | "all", Sight[]>>
	/** The HTTP status of the page itself; 200 unless the route is the not-found page. */
	status?: number
	click?: Click
	/** What the click must open or change. Not all of it may hold before the click. */
	opens?: Sight[]
	/** Why `opens` may already hold before the click; leave out unless it must. */
	already?: string
	/** A notification case: this toast must show, and is captured on screen while hovered. */
	toast?: string
	/** Variants the case exists in, when the layout hides its click target elsewhere. */
	variants?: string[]
	/** Approved copy changes this case may show, and nothing else. */
	copy?: CopyChange[]
}

export type Kind = "route" | "click" | "toast"
export type Case = Screen & { id: string; kind: Kind; scenario: Scenario; variant: Variant }

const ALL: Scenario[] = ["empty", "populated", "dense"]
const P: Scenario[] = ["populated"]
const EP: Scenario[] = ["empty", "populated"]
const PD: Scenario[] = ["populated", "dense"]

export const VARIANTS: Variant[] = [
	{
		name: "desktop-dark",
		viewport: { width: 1440, height: 900 },
		mobile: false,
		colorScheme: "dark",
	},
	{
		name: "desktop-light",
		viewport: { width: 1440, height: 900 },
		mobile: false,
		colorScheme: "light",
	},
	{
		name: "mobile-dark",
		viewport: { width: 390, height: 844 },
		mobile: true,
		colorScheme: "dark",
	},
	{
		name: "mobile-light",
		viewport: { width: 390, height: 844 },
		mobile: true,
		colorScheme: "light",
	},
]

// The empty workspace has none of these, so its detail routes show the missing state.
export const IDS: Record<
	Scenario,
	Record<"account" | "budget" | "statement" | "record", string>
> = {
	empty: {
		account: "t1-acc-dbs",
		budget: "t1-b-manual",
		statement: "t1-s-pending",
		record: "t1-r-split",
	},
	populated: {
		account: "t1-acc-dbs",
		budget: "t1-b-manual",
		statement: "t1-s-pending",
		record: "t1-r-split",
	},
	dense: {
		account: "t1-d-acc-01",
		budget: "t1-d-b-01",
		statement: "t1-d-s-0001",
		record: "t1-d-r-01",
	},
}

const heading = (name: string | RegExp): Sight => ({ role: "heading", name })
const dialog = (name?: string | RegExp): Sight => ({ role: "dialog", name })
const listbox: Sight = { role: "listbox" }
const text = (value: string | RegExp): Sight => ({ text: value })
const url = (value: RegExp): Sight => ({ url: value })

// One entry per path helper in src/routes.ts, the preview variants its query routes open, and
// the not-found page.
const ROUTES: Screen[] = [
	{
		name: "dashboard",
		path: "/?view=summary",
		scenarios: ALL,
		ready: {
			all: [heading("Dashboard"), heading("October 2026")],
			empty: [text("No spending yet")],
			populated: [text("$5,203.50"), { role: "button", name: "Edit Daily" }],
			dense: [text("$104.00"), { role: "button", name: "Edit Daily" }],
		},
	},
	{
		name: "importer",
		path: "/importer",
		scenarios: ALL,
		ready: {
			all: [
				heading("Importer"),
				{
					role: "button",
					name: /^Drop (bank exports|files) here or (click to choose|browse)/,
				},
			],
		},
	},
	{
		name: "allocator",
		path: "/allocator",
		scenarios: ALL,
		ready: {
			all: [heading("Workflows"), { role: "link", name: "Allocate to Records" }],
			empty: [text(/^(No statements found|No Unallocated Statements)\.$/)],
			populated: [{ role: "link", name: "STARBUCKS 4455" }],
			dense: [{ role: "link", name: "DENSE SEPARATE 6612" }],
		},
	},
	{
		name: "allocator-pending",
		path: "/allocator/pending",
		scenarios: ALL,
		ready: {
			all: [heading("Workflows"), { role: "region", name: /^Pending [Ss]tatements$/ }],
			empty: [text(/^No [Pp]ending Statements/)],
			populated: [{ role: "button", name: /^Pasar malam snacks / }],
			dense: [{ role: "button", name: /^Dense pending 52 / }],
		},
	},
	{
		name: "allocator-duplicates",
		path: "/allocator/duplicates",
		scenarios: ALL,
		ready: {
			all: [heading("Workflows"), { role: "radio", name: "Suggested" }],
			empty: [text(/^No duplicates found/)],
			populated: [{ role: "button", name: /^DON DON DONKI / }],
			dense: [{ role: "button", name: /^DENSE DUPLICATE 5544/ }],
		},
	},
	// A phone shows the queue or the group, never both, so the group's own cases open it by address.
	{
		name: "allocator-duplicates-group",
		path: "/allocator/duplicates?statement_id=t1-s-dup-a",
		scenarios: P,
		ready: {
			all: [
				heading("Workflows"),
				{ role: "radio", name: "Keep DON DON DONKI PURCHASE 8821" },
			],
		},
	},
	{
		name: "statements",
		path: "/statements",
		scenarios: ALL,
		ready: {
			all: [heading("Statements")],
			empty: [text(/^No [Ss]tatements found\.$/)],
			populated: [{ role: "link", name: "STARBUCKS 4455" }],
			dense: [{ role: "link", name: "Dense Record 27 · SGD 1027" }],
		},
	},
	{
		name: "statement",
		path: "/statements?statement={statement}",
		scenarios: ALL,
		ready: {
			empty: [heading("Statements"), text(/^No [Ss]tatements found\.$/)],
			populated: [dialog("Statement"), text(/^Sunday, 11 October 2026\s*8:20 PM$/)],
			dense: [dialog("Statement"), text(/^Friday, 2 October 2026\s*12:00 PM$/)],
		},
	},
	{
		name: "statement-imported",
		path: "/statements?statement=t1-s-salary",
		scenarios: P,
		ready: { populated: [dialog("Statement"), text(/^Thursday, 1 October 2026\s*9:02 AM$/)] },
	},
	{
		name: "accounts",
		path: "/accounts",
		scenarios: ALL,
		ready: {
			all: [heading("Accounts"), { role: "searchbox", name: /^Search [Aa]ccounts$/ }],
			empty: [
				text(/^No [Aa]ccounts yet\. Import a bank export or create a Manual Account\.$/),
			],
			populated: [heading("Everyday Savings")],
			dense: [heading("Dense Account 1")],
		},
	},
	{
		name: "account",
		path: "/accounts/{account}",
		scenarios: ALL,
		ready: {
			all: [heading("Account")],
			empty: [text("Account not found.")],
			populated: [heading("Everyday Savings"), { role: "link", name: "SHENG SIONG 9902" }],
			dense: [heading("Dense Account 1"), { role: "link", name: "DENSE 5544 DUPLICATE" }],
		},
	},
	{
		name: "records",
		path: "/records",
		scenarios: ALL,
		ready: {
			all: [heading("Records"), { role: "button", name: "Create Record" }],
			empty: [text(/^No [Rr]ecords found\.$/)],
			populated: [{ role: "link", name: "Open Uniqlo Basics" }],
			dense: [{ role: "link", name: "Open Dense Record 27" }],
		},
	},
	{
		name: "record",
		path: "/records?record={record}",
		scenarios: ALL,
		ready: {
			empty: [heading("Records"), text(/^No [Rr]ecords found\.$/)],
			populated: [dialog("Record"), text(/^Monday, 12 October 2026\s*3:05 PM$/)],
			dense: [dialog("Record"), text(/^Friday, 2 October 2026\s*12:00 PM$/)],
		},
	},
	{
		name: "record-nulls",
		path: "/records?record=t1-r-nulls",
		scenarios: P,
		ready: { populated: [dialog("Record"), text(/^Thursday, 8 October 2026\s*8:30 AM$/)] },
	},
	{
		name: "record-pending",
		path: "/records?record=t1-r-pending",
		scenarios: P,
		ready: { populated: [dialog("Record"), text(/^Sunday, 11 October 2026\s*8:15 PM$/)] },
	},
	{
		name: "budgets",
		path: "/budgets",
		scenarios: ALL,
		ready: {
			all: [heading("Budgets"), { role: "button", name: /^(New|Create) Budget$/ }],
			empty: [text(/^No [Bb]udgets yet\.$/)],
			populated: [heading("October Daily")],
			dense: [heading("Dense Budget 1")],
		},
	},
	{
		name: "budget",
		path: "/budgets/{budget}",
		scenarios: ALL,
		ready: {
			all: [heading("Budget")],
			empty: [text("Budget not found.")],
			populated: [heading("October Buffer"), { role: "link", name: "Open FairPrice Run" }],
			dense: [heading("Dense Budget 1"), { role: "link", name: "Open Dense Record 12" }],
		},
	},
	{
		name: "statement-rules",
		path: "/statement-rules",
		scenarios: ALL,
		ready: {
			all: [
				heading(/^Statement [Rr]ules$/),
				{ role: "button", name: /^(New rule|Create Statement Rule)$/ },
			],
			empty: [text(/^No (rules|Statement Rules) yet$/)],
			populated: [{ role: "button", name: "Edit Starbucks coffee" }],
			dense: [text(/^No (rules|Statement Rules) yet$/)],
		},
	},
	{
		name: "categories",
		path: "/categories",
		scenarios: ALL,
		ready: {
			all: [heading("Categories"), { role: "button", name: "Create Category" }],
			empty: [text(/^No [Cc]ategories yet\.$/)],
			populated: [{ role: "button", name: "Edit Groceries" }],
			dense: [heading(/^Spending 6 [Cc]ategories/)],
		},
	},
	{
		name: "sync",
		path: "/sync",
		scenarios: ALL,
		ready: {
			all: [heading("Data"), { role: "button", name: "Download backup" }],
		},
	},
	{
		name: "settings",
		path: "/settings",
		scenarios: ALL,
		ready: {
			all: [heading("Settings"), { role: "button", name: "Measure accuracy" }],
			empty: [
				{
					role: "button",
					name: "Default filter start date",
					text: "No default start date",
				},
			],
			populated: [{ role: "button", name: "Default filter start date", text: "1 Oct 2026" }],
			dense: [{ role: "button", name: "Default filter start date", text: "1 Oct 2026" }],
		},
	},
	{
		name: "privacy",
		path: "/privacy",
		scenarios: P,
		ready: { all: [heading("Privacy Policy"), heading("Financial data stays on your device")] },
	},
	{
		name: "terms",
		path: "/terms",
		scenarios: P,
		ready: { all: [heading("Terms of Service"), heading("How sync behaves")] },
	},
	{
		name: "not-found",
		path: "/no-such-page",
		scenarios: P,
		status: 404,
		ready: { all: [heading("Page not found"), { role: "link", name: "Go to Dashboard" }] },
	},
]

const route = (name: string) => {
	const screen = ROUTES.find(r => r.name === name)
	if (!screen) throw new Error(`No route named ${name}.`)
	return screen
}

/** One click on a route's ready state, and what it must open or change. */
const click = (
	at: string,
	scenarios: Scenario[],
	name: string,
	target: Click,
	opens: Sight[],
	extra: Partial<Screen> = {},
): Screen => ({
	...route(at),
	name: `${at} ${name}`,
	scenarios,
	click: target,
	opens,
	...extra,
})

const desktop = { variants: ["desktop-dark", "desktop-light"] }

// The first state one click opens: each create and edit button, row click, filter control,
// preview link and dashboard drill. Populated data unless a click needs another workspace.
const CLICKS: Screen[] = [
	// Shell
	// Desktop collapses the sidebar to icons; mobile opens it as a drawer.
	click("dashboard", P, "toggle-sidebar", { role: "button", name: "Toggle Sidebar" }, [
		{ role: "button", name: "Appearance", on: "desktop" },
		{ role: "radio", name: "Light", on: "mobile" },
	]),
	// The Appearance switch sits in the sidebar, which mobile keeps closed.
	click(
		"dashboard",
		P,
		"appearance-light",
		{ role: "radio", name: "Light" },
		[{ role: "radio", name: "Light", checked: true }],
		desktop,
	),
	// Dashboard: month navigation, drills into the Records sheet, Monthly Budgets, filters
	click("dashboard", P, "previous-month", { role: "button", name: "Previous month" }, [
		heading("September 2026"),
	]),
	click("dashboard", P, "month-picker", { role: "button", name: "Oct 2026" }, [dialog()]),
	click("dashboard", P, "spending-drill", { role: "link", name: "View Total spending Records" }, [
		dialog("Records"),
		url(/[?&]records=1/),
	]),
	click("dashboard", P, "income-drill", { role: "link", name: "View Total income Records" }, [
		dialog("Income"),
		url(/[?&]records=1/),
	]),
	click("dashboard", P, "calendar-day-drill", { role: "button", name: /^5 October:/ }, [
		dialog("Records"),
		{ role: "link", name: /FairPrice Run/ },
	]),
	click("dashboard", P, "biggest-change-drill", { role: "link", name: /^Housing / }, [
		dialog("Housing"),
	]),
	// D-025 renamed this link and its sheet from Pending to incomplete, and D-102 capitalised the
	// link. Either approved copy
	// opens the case, so a base from before the rename still captures, and the rename is the
	// only difference the case allows. The link's new width moves the links after it, so its
	// whole row is the masked region, grown past the sheet backdrop's 4px blur.
	click(
		"dashboard",
		P,
		"incomplete-records-link",
		{ role: "link", name: /^4 (Pending|incomplete|Incomplete) Records$/ },
		[dialog(/^(Pending|Incomplete)$/)],
		{
			copy: [
				{
					decision: "D-025",
					role: "link",
					from: "4 Pending Records",
					to: "4 Incomplete Records",
					mask: { label: "Review this month", pad: 16 },
				},
				{
					decision: "D-025",
					role: "dialog",
					from: "Pending",
					to: "Incomplete",
					mask: false,
				},
				{ decision: "D-025", role: "heading", from: "Pending", to: "Incomplete" },
			],
		},
	),
	click(
		"dashboard",
		P,
		"unallocated-link",
		{ role: "link", name: /^6 [Uu]nallocated Statements$/ },
		[heading("Workflows"), { role: "button", name: "Back to overview" }, url(/^\/allocator/)],
	),
	click("dashboard", P, "spending-scope", { role: "combobox", name: "Spending scope" }, [
		listbox,
	]),
	click(
		"dashboard",
		EP,
		"new-monthly-budget",
		{ role: "button", name: /^(New|Create Monthly Budget)$/ },
		[dialog(/^Create [Mm]onthly [Bb]udget$/)],
	),
	click("dashboard", P, "edit-monthly-budget", { role: "button", name: "Edit Daily" }, [
		dialog("Edit Daily"),
	]),
	click("dashboard", P, "monthly-budget-drill", { role: "button", name: "Daily" }, [
		{ role: "combobox", name: "Spending scope", text: "Daily" },
	]),
	// Workflows: Allocate to Records
	click("allocator", P, "status-filter", { role: "combobox", text: "Any status" }, [listbox]),
	click("allocator", P, "account-filter", { role: "combobox", text: "All Accounts" }, [listbox]),
	click("allocator", P, "amount-filter", { role: "button", name: "Any amount" }, [dialog()]),
	click("allocator", P, "date-filter", { role: "button", name: "Any date" }, [dialog()]),
	click(
		"allocator",
		P,
		"select-row",
		{ role: "checkbox", name: /^Select [Ss]tatement t1-s-free-1$/ },
		[{ role: "complementary", text: /1 selected/ }],
	),
	click("allocator", P, "row", { role: "link", name: "STARBUCKS 4455" }, [dialog("Statement")]),
	click("allocator", P, "duplicate-link", { role: "link", name: "Duplicate?" }, [
		{ role: "button", name: "Back to Workflows" },
		url(/^\/allocator\/duplicates/),
	]),
	click("allocator", P, "pending-tab", { role: "link", name: "Replace Pending" }, [
		{ role: "region", name: /^Pending [Ss]tatements$/ },
		url(/^\/allocator\/pending/),
	]),
	// Workflows: Replace Pending and Fix Duplicates
	click("allocator-pending", P, "row", { role: "button", name: /^Pasar malam snacks/ }, [
		{ role: "region", name: "Replacements" },
	]),
	click("allocator-pending", P, "account-filter", { role: "combobox", text: "All Accounts" }, [
		listbox,
	]),
	click(
		"allocator-duplicates-group",
		P,
		"keep",
		{ role: "radio", name: "Keep DON DON DONKI PURCHASE 8821" },
		[text("Keeping 1, deleting 0")],
	),
	click(
		"allocator-duplicates-group",
		P,
		"not-duplicates",
		{ role: "button", name: "Not duplicates" },
		[text(/^No duplicates found/)],
	),
	click("allocator-duplicates", P, "view-filter", { role: "radio", name: "All same-day" }, [
		url(/view=all/),
	]),
	click(
		"allocator-duplicates",
		P,
		"account-filter",
		{ role: "combobox", name: /^Filter [Aa]ccount$/ },
		[listbox],
	),
	click(
		"allocator-duplicates-group",
		P,
		"row",
		{ role: "link", name: "DON DON DONKI PURCHASE 8821" },
		[dialog("Statement")],
	),
	// Statements and their previews
	click("statements", EP, "create", { role: "button", name: "Create Statement" }, [
		dialog("Create Statement"),
	]),
	click("statements", P, "status-filter", { role: "combobox", text: "Any status" }, [listbox]),
	click("statements", P, "allocation-filter", { role: "combobox", text: "Any allocation" }, [
		listbox,
	]),
	click("statements", P, "account-filter", { role: "combobox", text: "All Accounts" }, [listbox]),
	click("statements", P, "amount-filter", { role: "button", name: "Any amount" }, [dialog()]),
	click("statements", P, "date-filter", { role: "button", name: "Any date" }, [dialog()]),
	click("statements", P, "row", { role: "link", name: "STARBUCKS 4455" }, [dialog("Statement")]),
	// Only a pending Statement has an editor; an imported one shows no Edit button.
	click("statement", P, "edit", { role: "button", name: "Edit" }, [
		dialog("Edit Statement"),
		{ role: "textbox", name: "Amount" },
		{ role: "textbox", name: "Description" },
	]),
	click("statement", PD, "open-record", { role: "button", name: /^Open / }, [dialog("Record")]),
	// Accounts
	click("accounts", P, "edit", { role: "button", name: /^(Rename|Edit) Vault$/ }, [
		dialog("Edit Account"),
	]),
	click("accounts", P, "unallocated-link", { role: "link", name: "4 unallocated" }, [
		{ role: "button", name: "Back to Accounts" },
		url(/^\/allocator/),
	]),
	click("account", P, "edit", { role: "button", name: "Edit Account" }, [dialog("Edit Account")]),
	click("account", P, "back", { role: "button", name: "Back to Accounts" }, [
		{ role: "searchbox", name: /^Search [Aa]ccounts$/ },
		url(/^\/accounts$/),
	]),
	click("account", P, "row", { role: "link", name: "Pasar malam snacks" }, [dialog("Statement")]),
	// Records and their previews
	click("records", EP, "create", { role: "button", name: "Create Record" }, [
		dialog(/^Create (New )?Record$/),
	]),
	click("records", P, "category-filter", { role: "button", name: /^Any [Cc]ategory$/ }, [
		{ role: "listbox", name: "Suggestions" },
	]),
	click("records", P, "location-filter", { role: "button", name: /^Any [Ll]ocation$/ }, [
		{ role: "listbox", name: "Suggestions" },
	]),
	click("records", P, "budget-filter", { role: "combobox", text: "All budgets" }, [listbox]),
	click("records", P, "treatment-filter", { role: "combobox", text: "Any treatment" }, [listbox]),
	click("records", P, "status-filter", { role: "combobox", text: "Any status" }, [listbox]),
	click("records", P, "date-filter", { role: "button", name: "Any date" }, [dialog()]),
	click("records", P, "amount-filter", { role: "button", name: "Any amount" }, [dialog()]),
	click("records", P, "row", { role: "link", name: "Open Monthly Rent" }, [dialog("Record")]),
	click("record", PD, "edit", { role: "button", name: "Edit" }, [
		dialog("Edit Record"),
		{ role: "textbox", name: "Amount" },
		{ role: "textbox", name: "Description" },
	]),
	click("record", PD, "open-statement", { role: "button", name: /^Open / }, [
		dialog("Statement"),
	]),
	// Budgets
	click("budgets", EP, "create", { role: "button", name: /^(New|Create) Budget$/ }, [
		dialog("Create Budget"),
	]),
	click("budgets", P, "edit", { role: "button", name: "Edit October Daily" }, [
		dialog("Edit Budget"),
	]),
	click("budgets", P, "row", { role: "link", name: "October Daily" }, [
		heading("Budget"),
		{ role: "button", name: "Back to Budgets" },
		url(/^\/budgets\/t1-b-/),
	]),
	click("budget", P, "edit", { role: "button", name: "Edit Budget" }, [dialog("Edit Budget")]),
	click("budget", P, "attach", { role: "button", name: "Attach Records" }, [
		dialog("Attach Records to Budget"),
	]),
	click("budget", P, "select-row", { role: "checkbox", name: "Select FairPrice Run" }, [
		{ role: "complementary", text: /1 selected/ },
	]),
	click("budget", P, "row", { role: "link", name: "Open FairPrice Run" }, [dialog("Record")]),
	click("budget", P, "category-drill", { role: "link", name: /^Groceries / }, [
		dialog("Groceries"),
	]),
	// Statement rules and Categories
	click(
		"statement-rules",
		EP,
		"create",
		{ role: "button", name: /^(New rule|Create Statement Rule)$/ },
		[dialog(/^(New rule|Create Statement Rule)$/)],
	),
	click("statement-rules", P, "edit", { role: "button", name: "Edit Starbucks coffee" }, [
		dialog(/^Edit (rule|Statement Rule)$/),
	]),
	click("statement-rules", P, "pause", { role: "button", name: "Pause Groceries" }, [
		{ role: "button", name: "Resume Groceries" },
	]),
	click("categories", EP, "create", { role: "button", name: "Create Category" }, [
		dialog("Create Category"),
	]),
	click("categories", P, "edit", { role: "button", name: "Edit Groceries" }, [
		dialog("Edit Category"),
	]),
	click(
		"categories",
		P,
		"add-subcategory",
		{ role: "button", name: /^Add [Ss]ubcategory to Groceries$/ },
		[dialog("Create Category")],
	),
	// Data and Settings
	click("sync", P, "clear-all", { role: "button", name: "Clear all data" }, [
		{ role: "button", name: "Yes, clear everything" },
	]),
	click("sync", ["empty"], "load-demo", { role: "button", name: "Load demo data" }, [
		{ role: "button", name: "Replace with demo data" },
	]),
	click("settings", P, "start-date", { role: "button", name: "Default filter start date" }, [
		dialog(),
	]),
	click("settings", P, "end-date", { role: "combobox", name: "Default filter end date" }, [
		listbox,
	]),
	click("settings", P, "country", { role: "combobox", name: "Default country" }, [listbox]),
	click("settings", P, "measure-accuracy", { role: "button", name: "Measure accuracy" }, [
		text(/^(Replayed on|On) your newest 13 Records/),
	]),
]

// Notification cases: the toast a route or click raises, captured on screen and in the
// accessibility tree while the pointer holds it open. Every other case waits for toasts to
// close and compares only the text of each one it raised.
const TOASTS: Screen[] = [
	{
		...route("record"),
		name: "record-missing",
		scenarios: ["empty"],
		toast: "Unable to open this Record.",
	},
	{
		...route("statement"),
		name: "statement-missing",
		scenarios: ["empty"],
		toast: "Unable to open this Statement.",
	},
	click("sync", P, "download-backup", { role: "button", name: "Download backup" }, [], {
		toast: "Backup file downloaded.",
	}),
]

export const CASES: Case[] = [...ROUTES, ...CLICKS, ...TOASTS].flatMap(screen => {
	const kind: Kind = screen.toast ? "toast" : screen.click ? "click" : "route"
	return screen.scenarios.flatMap(scenario =>
		VARIANTS.filter(v => !screen.variants || screen.variants.includes(v.name)).map(variant => ({
			...screen,
			id: `${kind} ${screen.name} · ${scenario} · ${variant.name}`,
			kind,
			scenario,
			variant,
		})),
	)
})
