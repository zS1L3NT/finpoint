// Self-tests of the nine lint-guarded decisions (docs/decisions.md): each Biome plugin in lint/
// must flag the code of a real past mistake, kept verbatim in tests/tools/lint-fixtures/, and
// stay silent on the file that code came from as it is today.
//
// Biome does not run plugins on stdin, so each case builds a throwaway workspace holding this
// repository's biome.json and lint/, puts the code at the path the rule applies to, and lints it
// there. A rule that is not wired in biome.json, or whose scope misses its path, finds nothing.
// The same harness proves the Biome built-ins that enforce the layer rule and two mechanical
// STYLE rules (useImportType, useFilenamingConvention), and the routes plugin.
// Titles carry the id as (D-xxx) in the tool tests' own style; `bun run guards` reads only
// tests/features and tests/logic, so these never count as a decision's guard.
import { afterAll, describe, expect, test } from "bun:test"
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const ROOT = join(import.meta.dir, "../..")
const BIOME = join(ROOT, "node_modules/.bin/biome")
const made: string[] = []
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

type Diagnostic = {
	category: string
	message: string
	location: { path: string; start: { line: number } }
}

/** Every diagnostic Biome reports for `source` placed at `path` in a copy of this repo's lint setup. */
function diagnosticsAt(path: string, source: string): Diagnostic[] {
	const dir = mkdtempSync(join(tmpdir(), "lint-rules-"))
	made.push(dir)
	cpSync(join(ROOT, "biome.json"), join(dir, "biome.json"))
	cpSync(join(ROOT, "lint"), join(dir, "lint"), { recursive: true })
	mkdirSync(dirname(join(dir, path)), { recursive: true })
	writeFileSync(join(dir, path), source)
	// An absolute path with forward slashes: on Windows, Biome writes backslash paths into its JSON
	// report unescaped, which breaks JSON.parse.
	const target = join(realpathSync(dir), path).replaceAll("\\", "/")
	const run = Bun.spawnSync(
		[BIOME, "lint", "--reporter=json", "--max-diagnostics=none", target],
		{
			cwd: dir,
			stdout: "pipe",
			stderr: "pipe",
		},
	)
	const report = JSON.parse(run.stdout.toString()) as { diagnostics: Diagnostic[] }
	// Code Biome cannot parse would pass for the wrong reason.
	expect(report.diagnostics.filter(d => d.category.startsWith("parse"))).toEqual([])
	return report.diagnostics
}

/** The plugin diagnostics Biome reports for `source` placed at `path`. */
const lintAt = (path: string, source: string) =>
	diagnosticsAt(path, source).filter(d => d.category === "plugin")

const ruleAt = (category: string, path: string, source: string) =>
	diagnosticsAt(path, source).filter(d => d.category === category)

const fixtureFile = (name: string) =>
	readFileSync(join(import.meta.dir, "lint-fixtures", name), "utf8")
const fixture = (id: string) => fixtureFile(`${id}.tsx`)

/** One rule: the file today that its fixture's code came from, and the fixture when it is not `<id>.tsx`. */
const RULES: { id: string; file: string; fixture?: string }[] = [
	{ id: "D-005", file: "src/components/table/filter-bar.tsx" },
	{ id: "D-013", file: "src/components/layout/app-sidebar.tsx" },
	{ id: "D-025", file: "app/(month)/page.tsx" },
	{ id: "D-039", file: "app/(month)/page.tsx" },
	{ id: "D-061", file: "src/components/form/rule-suggestions.tsx" },
	{ id: "D-100", file: "app/(month)/page.tsx" },
	{ id: "D-100", file: "app/settings/page.tsx", fixture: "D-100-en-dash.tsx" },
	{ id: "D-101", file: "src/components/dialogs/category.tsx" },
	{ id: "D-102", file: "app/(month)/page.tsx" },
	{ id: "D-103", file: "src/components/dialogs/record-creator.tsx" },
]

describe("lint rules", () => {
	for (const { id, file, fixture: name } of RULES) {
		test(`${file}: the plugin flags its past mistake and passes today's file (${id})`, () => {
			// A past mistake can break two rules at once (the D-039 fixture also writes "monthly
			// budgets"), so this rule's own diagnostics are the ones that must be there.
			const past = lintAt(file, name ? fixtureFile(name) : fixture(id)).filter(d =>
				d.message.endsWith(`(${id})`),
			)
			expect(past.length).toBeGreaterThan(0)

			const today = lintAt(file, readFileSync(join(ROOT, file), "utf8"))
			expect(today.filter(d => d.message.endsWith(`(${id})`))).toEqual([])
		})
	}
})

const WRITTEN: {
	id: string
	path: string
	title: string
	cases: { flagged: boolean; code: string }[]
}[] = [
	{
		id: "D-005",
		path: "src/components/table/filter-bar.tsx",
		title: "a destructive variant is caught in every JSX spelling",
		cases: [
			{
				flagged: true,
				code: `export const a = <Button variant={"destructive"}>Clear</Button>`,
			},
			{ flagged: true, code: `export const a = <Button variant={ 'destructive' } />` },
			{
				flagged: true,
				code: `export const a = <Button variant='destructive'>Clear</Button>`,
			},
			{ flagged: true, code: "export const a = <Button variant={`destructive`} />" },
			{
				flagged: true,
				code: `export const a = <Button variant={x ? "destructive" : "ghost"} />`,
			},
			{
				flagged: true,
				code: `export const a = <Button data-filter-clear variant={"outline"}>Clear</Button>`,
			},
			{
				flagged: false,
				code: `export const a = <Button data-filter-clear variant={"ghost"}>Clear</Button>`,
			},
			{
				flagged: false,
				code: `export const a = <Button data-filter-clear variant='ghost'>Clear</Button>`,
			},
			{ flagged: false, code: `export const a = <Button variant={"outline"}>Other</Button>` },
		],
	},
	{
		id: "D-013",
		path: "src/components/layout/x.tsx",
		title: "SidebarRail is caught under an alias and as a namespace member",
		cases: [
			{
				flagged: true,
				code: `import { SidebarRail as Rail } from "@/components/ui/sidebar"`,
			},
			{
				flagged: true,
				code: `import { type SidebarRail as Rail } from "@/components/ui/sidebar"`,
			},
			{
				flagged: true,
				code: `import { Sidebar, SidebarRail } from "@/components/ui/sidebar"`,
			},
			{ flagged: true, code: `export const a = <S.SidebarRail className="x" />` },
			{
				flagged: false,
				code: `import { Sidebar, SidebarRailing } from "@/components/ui/sidebar"`,
			},
			{ flagged: false, code: `export const a = <Sidebar />` },
		],
	},
	{
		id: "D-025",
		path: "src/components/x.tsx",
		title: "pending Records are caught beside other members and inside braces",
		cases: [
			{
				flagged: true,
				code: `export const a = { title: "Pending records", description: "Review them" }`,
			},
			{
				flagged: true,
				code: `export const a = { id: 1, description: "Pending record", other: 2 }`,
			},
			{ flagged: true, code: `export const a = { "title": "Pending records" }` },
			{ flagged: true, code: `export const a = { title: cond ? "Pending records" : "x" }` },
			{ flagged: true, code: `export const a = <Input title={"Pending records"} />` },
			{ flagged: true, code: `export const a = <Input title={ 'Pending records' } />` },
			{ flagged: true, code: `export const a = <p>{"Pending records"}</p>` },
			{
				flagged: false,
				code: `export const a = { title: "Pending Statement", description: "Fine" }`,
			},
			{ flagged: false, code: `export const a = { label: "Pending records" }` },
			{ flagged: false, code: `export const a = { title: "Incomplete Records" }` },
		],
	},
	{
		id: "D-039",
		path: "src/components/x.tsx",
		title: "digits and instructions in a card description's text are caught, and a child element's attributes pass",
		cases: [
			{
				flagged: true,
				code: `export const a = <CardDescription>Spending over 30 days</CardDescription>`,
			},
			{
				flagged: true,
				code: `export const a = <CardDescription>Click a bar to drill in</CardDescription>`,
			},
			{
				flagged: true,
				code: `export const a = <CardDescription><Icon className="mt-1" />Hover for 2 totals</CardDescription>`,
			},
			{
				flagged: false,
				code: `export const a = <CardDescription>Net spending</CardDescription>`,
			},
			{
				flagged: false,
				code: `export const a = <CardDescription><Icon className="mt-1 size-4" />Net spending</CardDescription>`,
			},
		],
	},
	{
		id: "D-061",
		path: "src/components/form/x.tsx",
		title: "a negative margin is caught at the start of a template chunk",
		cases: [
			{ flagged: true, code: "export const a = <div className={`-mt-2 flex`} />" },
			{ flagged: true, code: "export const a = <div className={`sm:-mt-2 flex`} />" },
			{ flagged: true, code: "export const a = <div className={`flex ${x} -mx-1`} />" },
			{ flagged: true, code: "export const a = <div className={`flex mt-[-4px]`} />" },
			{ flagged: false, code: "export const a = <div className={`mt-2 mb-1 gap-1`} />" },
			{ flagged: false, code: "export const a = <div className={`-translate-y-1 flex`} />" },
		],
	},
	{
		id: "D-101",
		path: "src/components/x.tsx",
		title: "a Search placeholder is judged by its string, not by spacing or braces",
		cases: [
			{ flagged: true, code: `export const a = <Input placeholder={ "Search records" } />` },
			{ flagged: true, code: `export const a = <Input placeholder={'Search records'} />` },
			{ flagged: true, code: "export const a = <Input placeholder={`Search ${thing}`} />" },
			{
				flagged: true,
				code: `export const a = <Input placeholder={x ? "Search a..." : "Search b"} />`,
			},
			{
				flagged: false,
				code: `export const a = <Input placeholder={ "Search records..." } />`,
			},
			{ flagged: false, code: `export const a = <Input placeholder="Pick a category" />` },
			{ flagged: false, code: `export const a = <Input aria-label="Search records" />` },
			{
				flagged: false,
				code: `export const a = <Input placeholder={x ? "Pick" : "Search a..."} />`,
			},
		],
	},
	{
		id: "D-100",
		path: "src/components/x.tsx",
		title: "an en or em dash is caught alone, in a range and in a sentence, and a hyphen passes",
		cases: [
			{ flagged: true, code: `export const a = "–"` },
			{ flagged: true, code: `export const a = '–'` },
			{ flagged: true, code: `export const a = x ? "–" : "-"` },
			{ flagged: true, code: `export const a = <td>–</td>` },
			{ flagged: true, code: `export const a = <td> – </td>` },
			{ flagged: true, code: `export const a = <td>—</td>` },
			{ flagged: true, code: "export const a = <td>{`–`}</td>" },
			{ flagged: true, code: "export const a = ` – `" },
			{ flagged: true, code: "export const a = `${x} — ${y}`" },
			{ flagged: true, code: `export const a = "1–5"` },
			{ flagged: true, code: `export const a = "Settings – Data"` },
			{ flagged: true, code: "export const a = `${from} – ${to}`" },
			{ flagged: true, code: "export const a = `${from}–${to} Dec`" },
			{ flagged: true, code: `export const a = <p>days 1–5</p>` },
			{ flagged: true, code: `export const a = <Input aria-label="Dates 1 Dec – 5 Dec" />` },
			{ flagged: true, code: `export const a = "$10 – $50"` },
			{ flagged: false, code: `export const a = "-"` },
			{ flagged: false, code: `export const a = "1-5"` },
			{ flagged: false, code: `export const a = "Settings - Data"` },
			{ flagged: false, code: "export const a = `${from} - ${to}`" },
			{ flagged: false, code: `export const a = <p>days 1-5</p>` },
			{ flagged: false, code: `export const a = "$10 - $50"` },
			{ flagged: false, code: `// 1–5 in a comment` },
		],
	},
	{
		id: "create action",
		path: "src/components/x.tsx",
		title: "an old create or edit name is caught, and the Create <Entity> names and other New copy pass",
		cases: [
			{ flagged: true, code: `export const a = <Button>New Budget</Button>` },
			{ flagged: true, code: `export const a = <Button><Icon /> New rule</Button>` },
			{ flagged: true, code: `export const a = "New rule"` },
			{ flagged: true, code: `export const a = "New Statement Rule"` },
			{ flagged: true, code: `export const a = <Button>New Monthly Budget</Button>` },
			{ flagged: true, code: `export const a = <Button>Create a rule</Button>` },
			{ flagged: true, code: `export const a = isEditing ? "Edit rule" : "Create rule"` },
			{ flagged: true, code: `export const a = <DialogTitle>Create a Budget</DialogTitle>` },
			{ flagged: true, code: `export const a = <Button>New Record</Button>` },
			{ flagged: true, code: `export const a = <Button>Create record</Button>` },
			{ flagged: true, code: `export const a = <DialogTitle>Edit Rule</DialogTitle>` },
			{ flagged: true, code: `export const a = "Create a Category"` },
			{ flagged: true, code: `export const a = "New Pending Statement"` },
			{ flagged: false, code: `export const a = <Button>Create Budget</Button>` },
			{ flagged: false, code: `export const a = <Button>Create Monthly Budget</Button>` },
			{ flagged: false, code: `export const a = "Create Statement Rule"` },
			{ flagged: false, code: `export const a = "Edit Statement Rule"` },
			{ flagged: false, code: `export const a = <Badge>New</Badge>` },
			{ flagged: false, code: `export const a = <p>New to Finpoint?</p>` },
			{ flagged: false, code: `export const a = { label: "New Account", value: "new" }` },
			{
				flagged: false,
				code: `export const a = <p>Autofill new Records when a rule matches.</p>`,
			},
			{ flagged: false, code: `export const a = <p>No rules yet</p>` },
			{ flagged: false, code: `export const a = <Button>Create Record</Button>` },
			{ flagged: false, code: `export const a = "Create Category"` },
			{ flagged: false, code: `export const a = "Create Pending Statement"` },
		],
	},
	{
		id: "budget amount",
		path: "src/components/x.tsx",
		title: "limit and target words for a Budget amount are caught, and Budget amount and other limits pass",
		cases: [
			{ flagged: true, code: `export const a = { value: x, label: "Budget limit" }` },
			{ flagged: true, code: `export const a = <p>Monthly Budget target</p>` },
			{ flagged: true, code: "export const a = `Now ${pace} / day · target spend ${x}`" },
			{ flagged: true, code: `export const a = <p>Set a target amount</p>` },
			{ flagged: true, code: "export const a = `${n} over limit`" },
			{ flagged: true, code: `export const a = "Spending limit reached"` },
			{ flagged: false, code: `export const a = { value: x, label: "Budget amount" }` },
			{ flagged: false, code: "export const a = `${n} over Budget amount`" },
			{ flagged: false, code: `export const a = <p>Show 3 more Categories</p>` },
			{ flagged: false, code: `export const a = <Table limit={5} />` },
			{ flagged: false, code: `export const a = "Rows are limited to 250."` },
			{ flagged: false, code: `export const a = "Security and its limits"` },
			{ flagged: false, code: `// Budget limit in a comment` },
		],
	},
	{
		id: "D-102",
		path: "src/components/x.tsx",
		title: "a status phrase is caught with either word in lower case, in text, attributes, strings and templates",
		cases: [
			{ flagged: true, code: `export const a = <p>1 incomplete Record</p>` },
			{ flagged: true, code: `export const a = <p>2 Incomplete records</p>` },
			{ flagged: true, code: `export const a = "No pending Statements"` },
			{ flagged: true, code: `export const a = "Back to Pending statements"` },
			{ flagged: true, code: `export const a = <p>6 unallocated Statements</p>` },
			{ flagged: true, code: `export const a = <p>4 Unbudgeted spending records</p>` },
			{ flagged: true, code: `export const a = <p>4 unbudgeted spending Records</p>` },
			{ flagged: true, code: `export const a = <p>4 Unbudgeted Spending Records</p>` },
			{
				flagged: true,
				code: "export const a = `${n} pending Statements`",
			},
			{
				flagged: true,
				code: `export const a = <Input aria-label="Select pending Statement" />`,
			},
			{
				flagged: true,
				code: `export const a = toast.error("Pending statement could not be replaced.")`,
			},
			{ flagged: false, code: `export const a = <p>1 Incomplete Record</p>` },
			{ flagged: false, code: `export const a = <p>6 Unallocated Statements</p>` },
			{ flagged: false, code: `export const a = <p>No Pending Statements</p>` },
			{ flagged: false, code: `export const a = <p>4 Unbudgeted spending Records</p>` },
			{ flagged: false, code: `export const a = <Badge>Pending</Badge>` },
			{
				flagged: false,
				code: `export const a = <p>The imported Statement must be fully unallocated.</p>`,
			},
			{ flagged: false, code: `export const a = <p>Records that are incomplete</p>` },
			{ flagged: false, code: `export const a = <p>All unbudgeted spending is shown</p>` },
			{ flagged: false, code: `// 1 incomplete Record, in a comment` },
		],
	},
	{
		id: "D-103",
		path: "src/components/x.tsx",
		title: "a two-word domain name with a lower-case word is caught, and Create New Record with it",
		cases: [
			{ flagged: true, code: `export const a = <p>Monthly budgets</p>` },
			{ flagged: true, code: `export const a = <p>monthly budget</p>` },
			{ flagged: true, code: `export const a = "Create monthly budget"` },
			{ flagged: true, code: `export const a = "Default Monthly budget"` },
			{ flagged: true, code: "export const a = `Edit monthly budget ${x}`" },
			{ flagged: true, code: `export const a = <PageHeader title="Statement rules" />` },
			{ flagged: true, code: `export const a = "Create a statement rule"` },
			{ flagged: true, code: `export const a = "Statement rule"` },
			{
				flagged: true,
				code: `export const a = <DialogTitle>Create New Record</DialogTitle>`,
			},
			{ flagged: false, code: `export const a = <p>Monthly Budgets</p>` },
			{ flagged: false, code: `export const a = "Create Monthly Budget"` },
			{ flagged: false, code: `export const a = <PageHeader title="Statement Rules" />` },
			{ flagged: false, code: `export const a = <p>All budgets</p>` },
			{ flagged: false, code: `export const a = <DialogTitle>Create Record</DialogTitle>` },
			{ flagged: false, code: `export const a = <p>Create a new Record</p>` },
			{ flagged: false, code: `export const a = <Input id="monthly-budget-archived" />` },
			{ flagged: false, code: `export const a = monthly_budget_id` },
		],
	},
	{
		id: "D-101",
		path: "src/components/x.tsx",
		title: "searchPlaceholder, as a prop or an object key, is judged like placeholder",
		cases: [
			{
				flagged: true,
				code: `export const a = <Table searchPlaceholder="Search records" />`,
			},
			{
				flagged: true,
				code: `export const a = <Table searchPlaceholder={"Search records"} />`,
			},
			{
				flagged: true,
				code: `export const a = { searchPlaceholder: "Search descriptions" }`,
			},
			{
				flagged: true,
				code: `export const a = { "searchPlaceholder": 'Search descriptions' }`,
			},
			{ flagged: true, code: "export const a = { placeholder: `Search ${thing}` }" },
			{
				flagged: true,
				code: `export const a = { searchPlaceholder: x ? "Search a..." : "Search b" }`,
			},
			{
				flagged: false,
				code: `export const a = <Table searchPlaceholder="Search records..." />`,
			},
			{
				flagged: false,
				code: `export const a = { searchPlaceholder: "Search descriptions..." }`,
			},
			{ flagged: false, code: `export const a = { searchPlaceholder: "Pick a category" }` },
			{ flagged: false, code: `export const a = { title: "Search descriptions" }` },
			{ flagged: false, code: `export const a = <Table searchLabel="Search records" />` },
		],
	},
	{
		id: "spelling",
		path: "src/components/x.tsx",
		title: "an American spelling is caught in text, attributes, strings and templates, and the British spelling, classes and keys pass",
		cases: [
			{ flagged: true, code: `export const a = <p>Organize your Records</p>` },
			{ flagged: true, code: `export const a = "Authorize the Drive connection."` },
			{ flagged: true, code: `export const a = "Google rejected the authorization."` },
			{ flagged: true, code: `export const a = <Input aria-label="Choose a color" />` },
			{ flagged: true, code: `export const a = <p>Pick a color.</p>` },
			{ flagged: true, code: `export const a = "The color field is required."` },
			{ flagged: true, code: "export const a = `Your favorite ${thing}`" },
			{ flagged: true, code: `export const a = "Center the chart"` },
			{ flagged: true, code: `export const a = "This license ends at once"` },
			{ flagged: true, code: `export const a = <p>Behavior</p>` },
			{ flagged: true, code: `export const a = <p>Your tax advisor</p>` },
			{ flagged: true, code: `export const a = "Analyze the Statements"` },
			{ flagged: true, code: "export const a = () => toast.error(`${name}: pick a color`)" },
			{ flagged: true, code: `export const a = () => toast.error("pick a color")` },
			{ flagged: true, code: `export const a = <Input placeholder="pick a color" />` },
			{ flagged: false, code: `export const a = "Organise your Records"` },
			{ flagged: false, code: `export const a = "Authorise the Drive connection."` },
			{ flagged: false, code: `export const a = <p>Pick a colour.</p>` },
			{ flagged: false, code: `export const a = "The Colour field is required."` },
			{ flagged: false, code: `export const a = "a revocable licence"` },
			{ flagged: false, code: `export const a = "Centre the chart"` },
			{ flagged: false, code: `export const a = "to license the data"` },
			{
				flagged: false,
				code: `export const a = "flex items-center text-center gap-2 capitalize"`,
			},
			{ flagged: false, code: `export const a = "text-gray-500 scroll-behavior"` },
			{ flagged: false, code: `export const a = <Popover align="center" />` },
			{ flagged: false, code: `export const a = "authorization_code"` },
			{ flagged: false, code: `export const a = "Authorization"` },
			{ flagged: false, code: "export const a = `Authorization: Bearer ${token}`" },
			{ flagged: false, code: `export const a = "color"` },
			{ flagged: false, code: `export const a = "var(--color-emerald-500)"` },
			{ flagged: false, code: `export const a = { color: "red", center: 1 }` },
			{ flagged: false, code: `export const a = x.favorite // The favorite color` },
			{ flagged: false, code: `export const a = fetch("https://example.com/organize")` },
			{ flagged: false, code: `export const a = <div data-state="canceled" />` },
			{ flagged: false, code: `export const a = status === "canceled"` },
			{ flagged: false, code: `export const a = <Input className="Center" title="color" />` },
		],
	},
	{
		id: "plural",
		path: "src/components/x.tsx",
		title: "a hand-built s suffix is caught in templates, text and strings, and pluralize and irregular plurals pass",
		cases: [
			{ flagged: true, code: 'export const a = `${n} day${n === 1 ? "" : "s"} left`' },
			{ flagged: true, code: `export const a = <p>{n} Record{n === 1 ? "" : "s"}</p>` },
			{ flagged: true, code: `export const a = n !== 1 ? "s" : ""` },
			{ flagged: true, code: `export const a = n === 1 ? '' : 's'` },
			{ flagged: true, code: "export const a = n === 1 ? `` : `s`" },
			{ flagged: true, code: `export const a = x ? (n === 1 ? "" : "s") : "t"` },
			{ flagged: true, code: `export const a = n > 1 ? "s" : ""` },
			{ flagged: false, code: `export const a = pluralize(n, "Record")` },
			{ flagged: false, code: `export const a = n === 1 ? "match" : "matches"` },
			{ flagged: false, code: `export const a = n === 1 ? "" : "es"` },
			{ flagged: false, code: `export const a = n === 1 ? "y" : "ies"` },
			{ flagged: false, code: `export const a = x ? "" : "sx"` },
			{ flagged: false, code: `export const a = x ? "a" : "s"` },
			{ flagged: false, code: `export const a = x ? "s" : "t"` },
			{ flagged: false, code: `export const a = "http" + (secure ? "s" : "")` },
		],
	},
	{
		id: "sync state",
		path: "src/components/x.tsx",
		title: "an alias of Changes waiting to sync is caught, and the phrase itself and other sync copy pass",
		cases: [
			{ flagged: true, code: `export const a = "Unsynced changes"` },
			{ flagged: true, code: `export const a = <p>You have pending changes.</p>` },
			{ flagged: true, code: `export const a = <p>Changes pending</p>` },
			{ flagged: true, code: `export const a = "Local edits are not on Drive yet."` },
			{ flagged: true, code: `export const a = "Changes not yet synced"` },
			{ flagged: true, code: "export const a = `${n} queued changes`" },
			{ flagged: true, code: `export const a = "Pending sync"` },
			{ flagged: true, code: `export const a = "Waiting for sync"` },
			{ flagged: false, code: `export const a = "Changes waiting to sync"` },
			{ flagged: false, code: `export const a = "Nothing waiting to sync."` },
			{
				flagged: false,
				code: `export const a = "Your changes will sync when you're back online."`,
			},
			{
				flagged: false,
				code: `export const a = <DialogTitle>Edit Pending Statement</DialogTitle>`,
			},
			{
				flagged: false,
				code: `export const a = "Changes that exist only in Drive will be lost."`,
			},
			{ flagged: false, code: `export const a = "Last Drive change"` },
			{ flagged: false, code: `export const a = "unsaved changes"` },
		],
	},
	{
		id: "react types",
		path: "src/components/x.tsx",
		title: "a React type imported by name is caught, and value imports and other packages pass",
		cases: [
			{ flagged: true, code: `import type { ReactNode } from "react"` },
			{ flagged: true, code: `import { type ComponentProps, useState } from "react"` },
			{ flagged: true, code: `import { useState, type RefObject } from 'react'` },
			{ flagged: true, code: `import React, { type FC } from "react"` },
			{ flagged: false, code: `import { useState } from "react"` },
			{ flagged: false, code: `import { Suspense, memo } from "react"` },
			{ flagged: false, code: `import React from "react"` },
			{ flagged: false, code: `import type { Foo } from "foo"` },
			{ flagged: false, code: `import { type Bar } from "bar"` },
			{ flagged: false, code: `import type { DayPickerProps } from "react-day-picker"` },
			{ flagged: false, code: `import { type Baz } from "react-hook-form"` },
		],
	},
	{
		id: "validation error",
		path: "src/logic/x.ts",
		title: "a hand-built error map is caught, and a single field's message passes",
		cases: [
			{
				flagged: true,
				code: `export const a = new ValidationError({ name: ["x"], email: ["y"] })`,
			},
			{ flagged: true, code: `export const a = new ValidationError(errors)` },
			{ flagged: true, code: `export const a = new ValidationError({ ...errors })` },
			{ flagged: true, code: `export const a = new ValidationError({ a, b })` },
			{ flagged: false, code: `export const a = new ValidationError({ name: ["x"] })` },
			{ flagged: false, code: `export const a = new ValidationError({ name: ["x", "y"] })` },
			{ flagged: false, code: `export const a = new ValidationError({ "a b": ["x"] })` },
			{ flagged: false, code: `export const a = new ValidationError({ [field]: [result] })` },
			{
				flagged: false,
				code: `export const a = new ValidationError({ field: [one, nested[0]] })`,
			},
			{
				flagged: false,
				code: 'export const a = new ValidationError({ a: [`x ${y.length > 1 ? "them" : "it"}`] })',
			},
			{ flagged: false, code: `export const a = new Error("x")` },
		],
	},
	{
		id: "motion",
		path: "src/components/x.tsx",
		title: "a duration class over 300ms and a non-ease-out class are caught, and the allowed ones pass",
		cases: [
			{
				flagged: true,
				code: `export const a = <div className="transition duration-500 ease-out" />`,
			},
			{ flagged: true, code: `export const a = <div className="duration-1000" />` },
			{ flagged: true, code: `export const a = <div className="hover:duration-700" />` },
			{
				flagged: true,
				code: `export const a = <div className="duration-[450ms] ease-out" />`,
			},
			{
				flagged: true,
				code: `export const a = <div className="transition duration-150 ease-in-out" />`,
			},
			{
				flagged: true,
				code: "export const a = <div className={`transition ease-in ${x}`} />",
			},
			{ flagged: true, code: `export const a = <div className="duration-[0.5s]" />` },
			{ flagged: true, code: `export const a = <div className="duration-[500.5ms]" />` },
			{ flagged: true, code: `export const a = <div className="md:duration-[1s]" />` },
			{
				flagged: false,
				code: `export const a = <div className="transition duration-300 ease-out" />`,
			},
			{ flagged: false, code: `export const a = <div className="duration-150 ease-out" />` },
			{ flagged: false, code: `export const a = <div className="duration-75" />` },
			{ flagged: false, code: `export const a = <div className="duration-[250ms]" />` },
			{ flagged: false, code: `export const a = <div className="duration-[0.3s]" />` },
			{ flagged: false, code: `export const a = <div className="duration-[300ms]" />` },
			{
				flagged: false,
				code: `export const a = <div className="motion-reduce:transition-none" />`,
			},
			{ flagged: false, code: `export const a = { duration: 0.45 }` },
			{ flagged: false, code: `export const a = "duration"` },
		],
	},
	{
		id: "type scale",
		path: "src/components/x.tsx",
		title: "tracking-tight on small text and 11px text are caught, and large text and rem micro text pass",
		cases: [
			{ flagged: true, code: `export const a = <p className="text-xs tracking-tight" />` },
			{
				flagged: true,
				code: `export const a = <p className="text-sm font-medium tracking-tight" />`,
			},
			{
				flagged: true,
				code: `export const a = <p className="text-[0.6875rem] tracking-tight" />`,
			},
			{
				flagged: true,
				code: `export const a = <p className="text-base tracking-tight md:text-xl" />`,
			},
			{
				flagged: true,
				code: `export const a = <p className="text-[11px] text-muted-foreground" />`,
			},
			{ flagged: true, code: `export const a = <p className="md:text-[11px]" />` },
			{
				flagged: true,
				code: `export const a = <p className="text-[1rem] tracking-tight" />`,
			},
			{
				flagged: true,
				code: `export const a = <p className="text-[14px] tracking-tight" />`,
			},
			{
				flagged: false,
				code: `export const a = <p className="text-lg font-semibold tracking-tight" />`,
			},
			{
				flagged: false,
				code: `export const a = <p className="text-xl tracking-tight md:text-2xl" />`,
			},
			{ flagged: false, code: `export const a = <p className="tracking-tight" />` },
			{
				flagged: false,
				code: `export const a = <p className="text-xs text-muted-foreground" />`,
			},
			{ flagged: false, code: `export const a = <p className="text-[0.6875rem]" />` },
			{ flagged: false, code: `export const a = <p className="text-[12px]" />` },
			{
				flagged: false,
				code: `export const a = <p className="text-[2rem] tracking-tight" />`,
			},
			{
				flagged: false,
				code: `export const a = <p className="text-[1.125rem] tracking-tight" />`,
			},
			{
				flagged: false,
				code: `export const a = <p className="text-[24px] tracking-tight" />`,
			},
			{
				flagged: true,
				code: `export const a = <p className="text-sm/relaxed tracking-tight" />`,
			},
			{
				flagged: false,
				code: `export const a = <p className="text-2xl/tight tracking-tight" />`,
			},
		],
	},
]

describe("lint rules, written variants", () => {
	for (const { id, path, title, cases } of WRITTEN) {
		test(`${path}: written case, ${title} (${id})`, () => {
			const found = lintAt(path, cases.map(c => c.code).join("\n") + "\n")
			for (const d of found) expect(d.message.endsWith(`(${id})`)).toBe(true)
			const lines = new Set(found.map(d => d.location.start.line))
			const want = cases.flatMap((c, index) => (c.flagged ? [index + 1] : []))
			expect([...lines].sort((a, b) => a - b)).toEqual(want)
		})
	}
})

/**
 * The layer rule (STYLE.md): code outside src/logic and src/data never imports persistence, and
 * persistence imports no logic or UI. It is Biome's noRestrictedImports, configured in biome.json.
 * Type-only imports are included: no UI file imports a type from src/data today (types live in
 * @/types), and a row type from there is the same dependency, so it is a mistake too.
 */
const LAYER = "lint/style/noRestrictedImports"

describe("layer rule", () => {
	/** A past mistake and the file today that its code came from. */
	for (const { fixture: name, file, from } of [
		{ fixture: "layer-sync-page.tsx", file: "app/sync/page.tsx", from: "c756d54e^" },
		{
			fixture: "layer-duplicates-page.tsx",
			file: "app/allocator/duplicates/page.tsx",
			from: "c5703c45",
		},
		{ fixture: "layer-data-seed.ts", file: "src/data/seed.ts", from: "65ef2349^" },
	])
		test(`${file}: the layer rule flags its past mistake from ${from} and passes today's file`, () => {
			const past = ruleAt(LAYER, file, fixtureFile(name))
			expect(past.length).toBeGreaterThan(0)
			for (const d of past) expect(d.message).toContain("(layer rule)")

			expect(ruleAt(LAYER, file, readFileSync(join(ROOT, file), "utf8"))).toEqual([])
		})

	const cases = (path: string, list: [boolean, string][]) => {
		const found = ruleAt(LAYER, path, list.map(([, code]) => code).join("\n") + "\n")
		const want = list.flatMap(([flagged], index) => (flagged ? [index + 1] : []))
		expect([...new Set(found.map(d => d.location.start.line))].sort((a, b) => a - b)).toEqual(
			want,
		)
	}

	const UI_PATHS = [
		"src/components/x.tsx",
		"src/components/dialogs/x.tsx",
		"src/hooks/x.ts",
		"src/lib/x.ts",
		"src/routes.ts",
		"src/history.tsx",
		"app/x/page.tsx",
		"app/layout.tsx",
		"app/api/auth/route.ts",
	]
	for (const path of UI_PATHS)
		test(`${path}: written case, persistence is caught in every spelling and logic, lib and types pass`, () => {
			const relative = "../".repeat(path.split("/").length - 1) + "src/data/db"
			cases(path, [
				[true, `import { db } from "@/data/db"`],
				[true, `import type { StatementRow } from "@/data/db"`],
				[true, `import { type StatementRow } from "@/data/db"`],
				[true, `import db from "@/data"`],
				[true, `import { seedStarterDataOnce } from "@/data/seed"`],
				[true, `import * as data from "@/data/export-import"`],
				[true, `import "@/data/db"`],
				[true, `export { db } from "@/data/db"`],
				[true, `export * from "@/data/db"`],
				[true, `export type { StatementRow } from "@/data/db"`],
				[true, `export const load = () => import("@/data/db")`],
				[true, `import { db } from "${relative}"`],
				[true, `import { db } from "./data/db"`],
				[false, `import { listRecords } from "@/logic/records"`],
				[false, `import { cn } from "@/lib/utils"`],
				[false, `import type { Statement } from "@/types"`],
				[false, `import { pathAccounts } from "@/routes"`],
				[false, `import { Button } from "@/components/ui/button"`],
				[false, `import Dexie from "dexie"`],
				[false, `import { dataset } from "@/lib/database-utils"`],
				[false, `export { listRecords } from "@/logic/records"`],
			])
		})

	test("app/providers.tsx: written case, the one boot and seeding exception passes and its neighbours do not", () => {
		const boot = [
			`import { db } from "@/data/db"`,
			`import { seedStarterDataOnce } from "@/data/seed"`,
		].join("\n")
		expect(ruleAt(LAYER, "app/providers.tsx", boot)).toEqual([])
		expect(ruleAt(LAYER, "app/other.tsx", boot).length).toBe(2)
		expect(ruleAt(LAYER, "src/components/providers.tsx", boot).length).toBe(2)
		expect(ruleAt(LAYER, "app/accounts/providers.tsx", boot).length).toBe(2)
	})

	test("src/logic/x.ts: written case, logic may read persistence, relative or aliased", () => {
		cases("src/logic/x.ts", [
			[false, `import { db } from "@/data/db"`],
			[false, `import type { StatementRow } from "@/data/db"`],
			[false, `import { db } from "../data/db"`],
			[false, `export { db } from "@/data/db"`],
		])
	})

	test("src/data/x.ts: written case, persistence imports lib, routes and types but never logic or UI", () => {
		cases("src/data/x.ts", [
			[false, `import { db } from "@/data/db"`],
			[false, `import { db } from "./db"`],
			[false, `import { slugify } from "@/lib/utils"`],
			[false, `import { pathDataSettings } from "@/routes"`],
			[false, `import type { Statement } from "@/types"`],
			[false, `import type { RecordRow } from "@/core/rows"`],
			[false, `import Dexie from "dexie"`],
			[true, `import { slugify } from "@/logic/shared"`],
			[true, `import { listRecords } from "@/logic"`],
			[true, `import type { X } from "@/logic/records"`],
			[true, `export { listRecords } from "@/logic/records"`],
			[true, `import { listRecords } from "../logic/records"`],
			[true, `import { Button } from "@/components/ui/button"`],
			[true, `import type { FieldErrorItem } from "@/components/form/field"`],
			[true, `import { useSettings } from "@/hooks/use-settings"`],
			[true, `import { History } from "@/history"`],
			[true, `import Providers from "../../app/providers"`],
		])
	})

	test("src/core/x.ts: written case, core imports core, lib and types but no persistence, logic, UI, Dexie or current-base helper", () => {
		cases("src/core/x.ts", [
			[false, `import { keyOf } from "@/core/rows"`],
			[false, `import { keyOf } from "./rows"`],
			[false, `import { roundCurrency } from "@/core/currencies"`],
			[false, `import { round2 } from "@/lib/utils"`],
			[false, `import { LocationIndex } from "@/lib/locations"`],
			[false, `import type { Statement } from "@/types"`],
			[false, `import { DateTime } from "luxon"`],
			[true, `import { db } from "@/data/db"`],
			[true, `import type { StatementRow } from "@/data/db"`],
			[true, `import { db } from "../data/db"`],
			[true, `export { db } from "@/data/db"`],
			[true, `export const load = () => import("@/data/db")`],
			[true, `import { newId } from "@/logic/shared"`],
			[true, `import { newId } from "../logic/shared"`],
			[true, `import { Button } from "@/components/ui/button"`],
			[true, `import { useSettings } from "@/hooks/use-settings"`],
			[true, `import { History } from "@/history"`],
			[true, `import Providers from "../../app/providers"`],
			[true, `import Dexie from "dexie"`],
			[true, `import type { Table } from "dexie"`],
			[true, `import { useLiveQuery } from "dexie-react-hooks"`],
			[true, `import { baseCurrency } from "@/lib/currencies"`],
			[true, `import { roundCurrency } from "../lib/currencies"`],
			[true, `import { formatCurrency } from "@/lib/utils"`],
		])
	})

	test("src/mcp/x.ts: written case, the MCP server imports core, lib and types but no persistence, logic, UI, Dexie or current-base helper", () => {
		cases("src/mcp/x.ts", [
			[false, `import { recordList } from "@/core/record-reads"`],
			[false, `import { openDrive } from "@/mcp/drive"`],
			[false, `import { round2 } from "@/lib/utils"`],
			[false, `import { findFile } from "@/lib/drive-files"`],
			[false, `import type { Statement } from "@/types"`],
			[false, `import { z } from "zod"`],
			[true, `import { db } from "@/data/db"`],
			[true, `import type { StatementRow } from "@/data/db"`],
			[true, `import { findBackupFile } from "../data/google-drive"`],
			[true, `export const load = () => import("@/data/db")`],
			[true, `import { listRecords } from "@/logic/records"`],
			[true, `export { listRecords } from "../logic/records"`],
			[true, `import { Button } from "@/components/ui/button"`],
			[true, `import { useSettings } from "@/hooks/use-settings"`],
			[true, `import Providers from "../../app/providers"`],
			[true, `import Dexie from "dexie"`],
			[true, `import { baseCurrency } from "@/lib/currencies"`],
			[true, `import { formatCurrency } from "@/lib/utils"`],
		])
	})
})

describe("core clock", () => {
	test("src/core/x.ts: written case, the current time and random values are caught, and values passed in are not", () => {
		const list: [boolean, string][] = [
			[true, `export const a = Date.now()`],
			[true, `export const a = { now: Date.now }`],
			[true, `export const a = new Date()`],
			[true, `export const a = new Date().toISOString()`],
			[true, `export const a = new Date`],
			[true, `export const a = Date()`],
			[true, `export const a = performance.now()`],
			[true, `export const a = Temporal.Now.instant()`],
			[true, `export const a = DateTime.now()`],
			[true, `export const a = DateTime.local()`],
			[true, `export const a = DateTime.utc()`],
			[true, `export const a = Math.random()`],
			[true, `export const a = crypto.randomUUID()`],
			[false, `export const a = new Date("2026-10-01T00:00Z")`],
			[false, `export const a = new Date(value).getTime()`],
			[false, `export const a = DateTime.fromFormat(value, "yyyy-MM-dd")`],
			[false, `export const a = context.now`],
			[false, `export const a = Math.round(value)`],
		]
		const found = lintAt("src/core/x.ts", list.map(([, code]) => code).join("\n") + "\n")
		for (const d of found) expect(d.message.endsWith("(core clock)")).toBe(true)
		expect([...new Set(found.map(d => d.location.start.line))].sort((a, b) => a - b)).toEqual(
			list.flatMap(([flagged], index) => (flagged ? [index + 1] : [])),
		)
	})
})

describe("mechanical STYLE rules", () => {
	test("src/lib/x.ts: written case, a type-only import is written import type (useImportType)", () => {
		const of = (code: string) => ruleAt("lint/style/useImportType", "src/lib/x.ts", code)
		expect(
			of(`import { Statement } from "@/types"\nexport const a: Statement[] = []`).length,
		).toBe(1)
		expect(
			of(
				`import { Statement, Record } from "@/types"\nexport const a: Statement | Record = 1`,
			).length,
		).toBe(1)
		expect(
			of(`import type { Statement } from "@/types"\nexport const a: Statement[] = []`),
		).toEqual([])
		expect(
			of(`import { type Statement } from "@/types"\nexport const a: Statement[] = []`).length,
		).toBe(1)
		expect(
			of(`import { type Statement, cn } from "@/types"\nexport const a: Statement = cn`),
		).toEqual([])
		expect(of(`import { cn } from "@/lib/utils"\nexport const a = cn("x")`)).toEqual([])
	})

	test("src/lib: written case, a file name is kebab-case, with Next's dynamic and group folders allowed (useFilenamingConvention)", () => {
		const flagged = (path: string) =>
			ruleAt("lint/style/useFilenamingConvention", path, "export const a = 1").length
		for (const path of [
			"src/lib/BadName.ts",
			"src/lib/badName.ts",
			"src/lib/bad_name.ts",
			"src/components/RecordRow.tsx",
			"src/hooks/useThing.ts",
		])
			expect([path, flagged(path)]).toEqual([path, 1])
		for (const path of [
			"src/lib/good-name.ts",
			"src/lib/city-list.ts",
			"src/hooks/use-thing.ts",
			"src/components/record-row.tsx",
			"app/accounts/[id]/page.tsx",
			"app/(month)/page.tsx",
			"app/api/auth/exchange/route.ts",
			"app/layout.tsx",
			"src/routes.ts",
		])
			expect([path, flagged(path)]).toEqual([path, 0])
	})
})

describe("route strings", () => {
	test("src/components/layout/app-sidebar.tsx: the plugin flags its past mistake and passes today's file (routes)", () => {
		const file = "src/components/layout/app-sidebar.tsx"
		const past = lintAt(file, fixtureFile("routes-sidebar.tsx"))
		expect(past.length).toBeGreaterThan(0)
		for (const d of past) expect(d.message.endsWith("(routes)")).toBe(true)

		const today = lintAt(file, readFileSync(join(ROOT, file), "utf8"))
		expect(today.filter(d => d.message.endsWith("(routes)"))).toEqual([])
	})

	test("src/components/x.tsx: written case, typed paths are caught in links, router calls and pathname checks, and pathX() passes (routes)", () => {
		const list: [boolean, string][] = [
			[true, `export const a = <Link href="/accounts" />`],
			[true, `export const a = <Link href={"/accounts"} />`],
			[true, "export const a = <Link href={`/accounts/${id}`} />"],
			[true, `export const a = <Link href={x ? "/a" : pathB()} />`],
			[true, `export const a = <NavLink to="/budgets" />`],
			[true, `export const a = () => router.push("/budgets")`],
			[true, "export const a = () => router.replace(`/budgets/${id}`)"],
			[true, `export const a = () => router.prefetch( "/budgets" )`],
			[true, `export const a = () => redirect("/")`],
			[true, `export const a = () => router.push(x ? "/a" : pathB())`],
			[true, `export const a = pathname === "/"`],
			[true, `export const a = pathname !== "/importer"`],
			[true, `export const a = pathname.startsWith("/sync")`],
			[false, `export const a = <Link href={pathAccount(id)} />`],
			[false, `export const a = <Link href={pathAccounts({ q: "/x" })} />`],
			[false, `export const a = <Link href="https://example.com/x" />`],
			[false, `export const a = <Link href="#top" />`],
			[false, `export const a = <a href="mailto:a@b.c" download="/x" title="/y" />`],
			[false, `export const a = () => router.push(pathBudget(id))`],
			[false, `export const a = () => router.push(pathBudget(id), { scroll: "/x" })`],
			[false, `export const a = () => ticks.push("/")`],
			[false, `export const a = pathname === pathDashboard()`],
			[false, `export const a = pathname.startsWith(pathAllocator())`],
			[false, `export const a = name === "/x"`],
			[false, `export const a = <a href="/api/auth/logout" />`],
			[false, "export const a = () => router.push(`/api/auth/exchange?code=${code}`)"],
			[false, `export const a = <Link href="//cdn.example.com/x" />`],
			[false, `export const a = () => redirect("//example.com")`],
			[true, `export const a = <Link href="/apiary" />`],
			[true, `export const a = { href: "/accounts" }`],
			[true, `export const a = "/budgets/" + id`],
			[true, "export const a = `/allocator/pending?x=${y}`"],
			[true, `export const a = ["/records", pathStatements()]`],
			[true, `export const a = <Link href={href}>{x ? "/statement-rules" : "-"}</Link>`],
			[false, `export const a = "/accountsX"`],
			[false, `export const a = "/api/accounts"`],
			[false, `export const a = "/favicon.svg"`],
			[false, `export const a = <img src="/accounts/logo.svg" alt="" />`],
			[false, `export const a = "/budgets/chart.png?v=2"`],
			[false, `export const a = "text/accounts"`],
			[false, `export const a = "/"`],
			[false, `export const a = pathAccounts()`],
		]
		const found = lintAt("src/components/x.tsx", list.map(([, code]) => code).join("\n") + "\n")
		for (const d of found) expect(d.message.endsWith("(routes)")).toBe(true)
		const want = list.flatMap(([flagged], index) => (flagged ? [index + 1] : []))
		expect([...new Set(found.map(d => d.location.start.line))].sort((a, b) => a - b)).toEqual(
			want,
		)
	})

	test("lint/routes.grit: the segments the plugin flags anywhere are the first segments of src/routes.ts (routes)", () => {
		const table = readFileSync(join(ROOT, "src/routes.ts"), "utf8")
		const inTable = new Set([...table.matchAll(/"\/([a-z-]+)/g)].map(match => match[1]))
		const plugin = readFileSync(join(ROOT, "lint/routes.grit"), "utf8")
		const listed = plugin.match(/\^\[\\"'`\]\/\(\?:([a-z|-]+)\)\(\?:/)?.[1]?.split("|")
		expect(listed).toBeDefined()
		expect([...new Set(listed)].sort()).toEqual([...inTable].sort())
	})

	test("src/routes.ts: written case, the route table and non-UI code are out of the plugin's scope (routes)", () => {
		const code = `export const pathImporter = () => "/importer"\nexport const a = pathname === "/x"\n`
		expect(lintAt("src/routes.ts", code)).toEqual([])
		expect(lintAt("src/lib/x.ts", code)).toEqual([])
		expect(lintAt("src/components/x.tsx", code).length).toBe(2)
		expect(lintAt("app/x/page.tsx", code).length).toBe(2)
	})
})

describe("double cast", () => {
	test("app/allocator/page.tsx: the plugin flags its past mistake and passes today's file (double cast)", () => {
		const file = "app/allocator/page.tsx"
		const past = lintAt(file, fixtureFile("double-cast-allocator.tsx"))
		expect(past.length).toBeGreaterThan(0)
		for (const d of past) expect(d.message.endsWith("(double cast)")).toBe(true)

		const today = lintAt(file, readFileSync(join(ROOT, file), "utf8"))
		expect(today.filter(d => d.message.endsWith("(double cast)"))).toEqual([])
	})

	test("src/components/x.tsx: written case, as unknown as is caught in every spelling and a single cast passes (double cast)", () => {
		const list: [boolean, string][] = [
			[true, "export const a = x as unknown as Foo"],
			[true, "export const a = f() as unknown as Promise<Foo[]>"],
			[true, "export const a = g(x as unknown as Foo)"],
			[true, "export const a = (x as unknown) as Foo"],
			[true, "export const a = x as unknown   as Foo"],
			[false, "export const a = x as Foo"],
			[false, "export const a = x as unknown"],
			[false, "export const a = { x: y as unknown, z: w as Foo }"],
			[false, "export const a = x satisfies Foo"],
		]
		const found = lintAt("src/components/x.tsx", list.map(([, code]) => code).join("\n") + "\n")
		for (const d of found) expect(d.message.endsWith("(double cast)")).toBe(true)
		const want = list.flatMap(([flagged], index) => (flagged ? [index + 1] : []))
		expect([...new Set(found.map(d => d.location.start.line))].sort((a, b) => a - b)).toEqual(
			want,
		)
	})

	test("src/logic/x.ts: written case, the plugin covers UI paths only (double cast)", () => {
		const code = "export const a = x as unknown as Foo\n"
		for (const path of ["src/components/x.ts", "src/hooks/x.ts", "app/x/page.ts"])
			expect(lintAt(path, code).length).toBe(1)
		for (const path of ["src/logic/x.ts", "src/data/x.ts", "src/lib/x.ts"])
			expect(lintAt(path, code)).toEqual([])
	})
})

describe("async transaction", () => {
	test("src/logic/x.ts: written case, a transaction whose scope is a plain arrow is caught and an async one passes (async transaction)", () => {
		const list: [boolean, string][] = [
			[true, `export const a = db.transaction("r", db.records, () => read())`],
			[true, `export const a = db.transaction("r", [db.a, db.b], () => Promise.all([x()]))`],
			[true, `export const a = db.transaction("rw", db.a, db.b, () => read())`],
			[true, `export const a = db.transaction("r", db.a, trans => read(trans))`],
			[false, `export const a = db.transaction("r", db.records, async () => read())`],
			[false, `export const a = db.transaction("rw", db.a, db.b, async () => read())`],
			[false, `export const a = db.transaction("rw", db.a, async () => x.map(() => 1))`],
		]
		const code = list.map(([, line]) => line).join("\n") + "\n"
		for (const path of ["src/logic/x.ts", "src/data/x.ts"]) {
			const found = lintAt(path, code)
			for (const d of found) expect(d.message.endsWith("(async transaction)")).toBe(true)
			expect(found.map(d => d.location.start.line).sort((a, b) => a - b)).toEqual(
				list.flatMap(([flagged], index) => (flagged ? [index + 1] : [])),
			)
		}
		expect(lintAt("app/x/page.tsx", code)).toEqual([])
	})
})

describe("allocator name", () => {
	test("src/components/dialogs/statement.tsx: the plugin flags its past mistake and passes today's file (allocator)", () => {
		const file = "src/components/dialogs/statement.tsx"
		const past = lintAt(file, fixtureFile("allocator-statement.tsx"))
		expect(past.length).toBeGreaterThan(0)
		for (const d of past) expect(d.message.endsWith("(allocator)")).toBe(true)

		const today = lintAt(file, readFileSync(join(ROOT, file), "utf8"))
		expect(today.filter(d => d.message.endsWith("(allocator)"))).toEqual([])
	})

	test("src/components/x.tsx: written case, the internal name Allocator is caught in text and strings, and the page labels pass (allocator)", () => {
		const list: [boolean, string][] = [
			[true, `export const a = <p>Allocate from the Allocator.</p>`],
			[true, `export const a = "the Allocator"`],
			[true, "export const a = `${n} in the Allocator`"],
			[false, `export const AllocatorPage = () => null`],
			[false, `export const a = <p>Allocate to Records, in Workflows</p>`],
			[false, `export const a = "allocator"`],
			[false, `export const a = <Link href={pathAllocator()}>Workflows</Link>`],
		]
		const found = lintAt("src/components/x.tsx", list.map(([, code]) => code).join("\n") + "\n")
		for (const d of found) expect(d.message.endsWith("(allocator)")).toBe(true)
		const want = list.flatMap(([flagged], index) => (flagged ? [index + 1] : []))
		expect([...new Set(found.map(d => d.location.start.line))].sort((a, b) => a - b)).toEqual(
			want,
		)
	})

	test("src/logic/x.ts: written case, the plugin covers logic messages, app and components, and skips the UI primitives (allocator)", () => {
		const code = `export const a = "Allocate this Statement from the Allocator."\n`
		for (const path of ["src/logic/x.ts", "src/components/x.tsx", "app/x/page.tsx"])
			expect(lintAt(path, code).map(d => d.message.endsWith("(allocator)"))).toEqual([true])
		for (const path of ["src/components/ui/x.tsx", "tests/x.ts"])
			expect(lintAt(path, code)).toEqual([])
	})
})

describe("copy rule scope", () => {
	const CODE = {
		"D-102": `export const a = "Choose a pending Statement to replace."\n`,
		"D-103": `export const a = "Monthly budget not found."\n`,
		"D-025": `export const a = { title: "Pending records" }\n`,
	}
	for (const [id, code] of Object.entries(CODE))
		test(`src/logic/x.ts: written case, the plugin covers logic messages, app and components, and skips the UI primitives (${id})`, () => {
			for (const path of ["src/logic/x.ts", "src/components/x.tsx", "app/x/page.tsx"]) {
				const found = lintAt(path, code)
				expect(found.map(d => d.message.endsWith(`(${id})`))).toEqual([true])
			}
			for (const path of ["src/components/ui/x.tsx", "tests/x.ts"])
				expect(lintAt(path, code)).toEqual([])
		})
})

describe("rule scope", () => {
	const APP = ["src/logic/x.ts", "src/components/x.tsx", "src/hooks/x.ts", "app/x/page.tsx"]
	const SKIPPED = ["src/components/ui/x.tsx", "tests/x.tsx"]
	const SCOPES: { tag: string; code: string; inside: string[]; outside: string[] }[] = [
		{
			tag: "spelling",
			code: `export const a = "Organize your Records"\n`,
			inside: APP,
			outside: [...SKIPPED, "src/lib/city-list.ts"],
		},
		{
			tag: "plural",
			code: 'export const a = `${n} day${n === 1 ? "" : "s"}`\n',
			inside: APP,
			outside: [...SKIPPED, "src/lib/utils.ts"],
		},
		{
			tag: "sync state",
			code: `export const a = "Unsynced changes"\n`,
			inside: APP,
			outside: SKIPPED,
		},
		{
			tag: "create action",
			code: `export const a = "New rule"\n`,
			inside: APP,
			outside: SKIPPED,
		},
		{
			tag: "budget amount",
			code: `export const a = "Budget limit"\n`,
			inside: APP,
			outside: SKIPPED,
		},
		{
			tag: "react types",
			code: `import type { ReactNode } from "react"\n`,
			inside: APP,
			outside: SKIPPED,
		},
		{
			tag: "motion",
			code: `export const a = <div className="duration-500" />\n`,
			inside: ["src/components/x.tsx", "app/x/page.tsx"],
			outside: SKIPPED,
		},
		{
			tag: "type scale",
			code: `export const a = <div className="text-xs tracking-tight" />\n`,
			inside: ["src/components/x.tsx", "app/x/page.tsx"],
			outside: SKIPPED,
		},
		{
			tag: "core clock",
			code: `export const a = Date.now()\n`,
			inside: ["src/core/x.ts"],
			outside: ["src/logic/x.ts", "src/data/x.ts", "src/lib/x.ts", "tests/x.ts"],
		},
		{
			tag: "validation error",
			code: `export const a = new ValidationError(errors)\n`,
			inside: ["src/logic/x.ts", "src/core/x.ts"],
			outside: [
				"src/core/validate.ts",
				"src/logic/validate.ts",
				"src/components/x.tsx",
				"src/data/x.ts",
				"tests/x.ts",
			],
		},
	]
	for (const { tag, code, inside, outside } of SCOPES)
		test(`src/x: written case, the plugin covers its paths and skips the rest (${tag})`, () => {
			for (const path of inside)
				expect([path, lintAt(path, code).map(d => d.message.endsWith(`(${tag})`))]).toEqual(
					[path, [true]],
				)
			for (const path of outside) expect([path, lintAt(path, code)]).toEqual([path, []])
		})
})
