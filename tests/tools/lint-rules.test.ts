// Self-tests of the seven lint-guarded decisions (docs/decisions.md): each Biome plugin in lint/
// must flag the code of a real past mistake, kept verbatim in tests/tools/lint-fixtures/, and
// stay silent on the file that code came from as it is today.
//
// Biome does not run plugins on stdin, so each case builds a throwaway workspace holding this
// repository's biome.json and lint/, puts the code at the path the rule applies to, and lints it
// there. A rule that is not wired in biome.json, or whose scope misses its path, finds nothing.
// Titles carry the id as (D-xxx) in the tool tests' own style; `bun run guards` reads only
// tests/features and tests/logic, so these never count as a decision's guard.
import { afterAll, describe, expect, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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

/** The plugin diagnostics Biome reports for `source` placed at `path` in a copy of this repo's lint setup. */
function lintAt(path: string, source: string): Diagnostic[] {
	const dir = mkdtempSync(join(tmpdir(), "lint-rules-"))
	made.push(dir)
	cpSync(join(ROOT, "biome.json"), join(dir, "biome.json"))
	cpSync(join(ROOT, "lint"), join(dir, "lint"), { recursive: true })
	mkdirSync(dirname(join(dir, path)), { recursive: true })
	writeFileSync(join(dir, path), source)
	const run = Bun.spawnSync([BIOME, "lint", "--reporter=json", "--max-diagnostics=none", path], {
		cwd: dir,
		stdout: "pipe",
		stderr: "pipe",
	})
	const report = JSON.parse(run.stdout.toString()) as { diagnostics: Diagnostic[] }
	// Code Biome cannot parse would pass for the wrong reason.
	expect(report.diagnostics.filter(d => d.category.startsWith("parse"))).toEqual([])
	return report.diagnostics.filter(d => d.category === "plugin")
}

const fixture = (id: string) =>
	readFileSync(join(import.meta.dir, "lint-fixtures", `${id}.tsx`), "utf8")

/** One rule: the file today that its fixture's code came from. */
const RULES = [
	{ id: "D-005", file: "src/components/table/filter-bar.tsx" },
	{ id: "D-013", file: "src/components/layout/app-sidebar.tsx" },
	{ id: "D-025", file: "app/(month)/page.tsx" },
	{ id: "D-039", file: "app/(month)/page.tsx" },
	{ id: "D-061", file: "src/components/form/rule-suggestions.tsx" },
	{ id: "D-100", file: "app/(month)/page.tsx" },
	{ id: "D-101", file: "src/components/dialogs/category.tsx" },
]

describe("lint rules", () => {
	for (const { id, file } of RULES) {
		test(`${file}: the plugin flags its past mistake and passes today's file (${id})`, () => {
			const past = lintAt(file, fixture(id))
			expect(past.length).toBeGreaterThan(0)
			for (const d of past) expect(d.message.endsWith(`(${id})`)).toBe(true)

			const today = lintAt(file, readFileSync(join(ROOT, file), "utf8"))
			expect(today.filter(d => d.message.endsWith(`(${id})`))).toEqual([])
		})
	}
})

/**
 * Spellings of each rule's mistake that no past commit shows, written for this test (not lifted from
 * history, unlike the fixtures above). Each line is one case. `flagged` lines must carry a plugin
 * diagnostic and the others must carry none, so a rule that drifts into over-matching goes red too.
 */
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
			{ flagged: false, code: `export const a = { title: "Incomplete records" }` },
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
