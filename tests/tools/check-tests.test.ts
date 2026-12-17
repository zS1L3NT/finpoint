// Self-tests of scripts/check-tests.ts. Each case plants a small repository (a register, a CI
// file, test helpers and the files under test), runs the real script on it, and checks the
// verdict. The spoofs come from the T13 review: each one passed the first, text-based checker.
// Set CHECK_TESTS_SCRIPT to run these cases against another version of the script.
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const ROOT = join(import.meta.dir, "../..")
const SCRIPT = process.env.CHECK_TESTS_SCRIPT ?? join(ROOT, "scripts/check-tests.ts")
const made: string[] = []
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const BASE: Record<string, string> = {
	// The repository's own compiler options, so imports resolve as they do here.
	"tsconfig.json": readFileSync(join(ROOT, "tsconfig.json"), "utf8"),
	"docs/decisions.md": `- **D-001** Rows open from their amount. *Since 2026; browser test.*
- **D-002** Pending amounts stay put. *Since 2026; domain test.*
`,
	".github/workflows/ci.yml": `jobs:
  core-group:
    strategy:
      matrix:
        include:
          - group: all
            files: tests/features/
  animations-group:
    strategy:
      matrix:
        include:
          - group: features
            files: tests/features/probe.e2e.ts
`,
	"tests/support/browser.ts": `import { test as base, expect } from "@playwright/test"
export const test = base.extend({})
export { expect }
`,
	"tests/support/motion.ts": `import type { Page } from "@playwright/test"
export async function sampleRows(page: Page, selector: string, reveal: () => Promise<void>) { return [] }
export async function samplePopupEntrance(page: Page, selector: string, open: () => Promise<unknown>) {}
export async function samplePopupExit(page: Page, selector: string, close: () => Promise<unknown>) {}
`,
	"tests/support/modal-motion.ts": `import type { Page } from "@playwright/test"
import { samplePopupEntrance, samplePopupExit } from "./motion"
export async function expectModalMotion(page: Page, selector: string, { open, close }: { open: () => Promise<unknown>; close: () => Promise<unknown> }) {
	await samplePopupEntrance(page, selector, open)
	await samplePopupExit(page, selector, close)
}
`,
	"src/logic/records.ts": `export function listRecords() { return [] }
export function createRecord() {}
`,
	"src/components/dialogs/probe.tsx": `export const Probe = () => <Dialog open />
`,
	// The file the proof patches below break.
	"src/a.ts": "a\n",
}

/** Runs the checker on BASE plus `files`; `checks` picks which checks run. */
function check(files: Record<string, string>, ...checks: string[]) {
	const dir = mkdtempSync(join(tmpdir(), "check-tests-"))
	made.push(dir)
	symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"), "dir")
	for (const [path, text] of Object.entries({
		...BASE,
		"scripts/check-tests.ts": readFileSync(SCRIPT, "utf8"),
		...files,
	})) {
		mkdirSync(dirname(join(dir, path)), { recursive: true })
		writeFileSync(join(dir, path), text)
	}
	const run = Bun.spawnSync(["bun", "scripts/check-tests.ts", ...checks], {
		cwd: dir,
		stdout: "pipe",
		stderr: "pipe",
	})
	return { code: run.exitCode, output: `${run.stdout}\n${run.stderr}` }
}
const fails = (result: ReturnType<typeof check>, message: RegExp) => {
	expect(result.output).toMatch(message)
	expect(result.code).toBe(1)
}
const passes = (result: ReturnType<typeof check>) => {
	expect(result.output).toContain(": ok (")
	expect(result.code).toBe(0)
}

const browser = (body: string) => ({
	"tests/features/probe.e2e.ts": `import { expect, test } from "../support/browser"
${body}
`,
})
const domain = (body: string) => ({
	"tests/logic/probe.test.ts": `import { expect, test } from "bun:test"
${body}
`,
})
const guardD002 = domain(
	`test("pending Statement: keeps its amount (D-002)", () => { expect(1).toBe(1) })`,
)
const modalTest = (
	body: string,
	options = `tag: "@motion", annotation: { type: "modal", description: "src/components/dialogs/probe.tsx" }`,
) =>
	browser(`import { expectModalMotion } from "../support/modal-motion"
test("Probe dialog: opens and closes with and without motion", { ${options} }, async ({ page }) => {
${body}
})`)

describe("guards", () => {
	test("check-tests guards: a running test whose title ends with the id guards it", () => {
		passes(
			check(
				{
					...browser(`test("list rows: open from the amount (D-001)", async () => {})`),
					...guardD002,
				},
				"guards",
			),
		)
	})
	test("check-tests guards: a commented-out test guards nothing", () => {
		fails(
			check(
				{
					...browser(
						`// test("list rows: open from the amount (D-001)", async () => {})`,
					),
					...guardD002,
				},
				"guards",
			),
			/D-001 is guarded by a browser test but no running test/,
		)
	})
	test("check-tests guards: a skipped test guards nothing", () => {
		fails(
			check(
				{
					...browser(
						`test.skip("list rows: open from the amount (D-001)", async () => {})`,
					),
					...guardD002,
				},
				"guards",
			),
			/D-001: a skipped, fixme or expected-failure test guards nothing/,
		)
	})
	test("check-tests guards: a fixme or expected-failure test guards nothing", () => {
		fails(
			check(
				{
					...browser(
						`test.fail("list rows: open from the amount (D-001)", async () => {})`,
					),
					...guardD002,
				},
				"guards",
			),
			/guards nothing/,
		)
		fails(
			check(
				{
					...browser(
						`test.fixme("list rows: open from the amount (D-001)", async () => {})`,
					),
					...guardD002,
				},
				"guards",
			),
			/guards nothing/,
		)
	})
	test("check-tests guards: a test in a skipped describe guards nothing", () => {
		fails(
			check(
				{
					...browser(
						`test.describe.skip("lists", () => { test("list rows: open from the amount (D-001)", async () => {}) })`,
					),
					...guardD002,
				},
				"guards",
			),
			/guards nothing/,
		)
	})
	test("check-tests guards: a test skipped at run time guards nothing", () => {
		fails(
			check(
				{
					...browser(
						`test("list rows: open from the amount (D-001)", async () => { test.skip(true, "later") })`,
					),
					...guardD002,
				},
				"guards",
			),
			/guards nothing/,
		)
	})
	test("check-tests guards: a concatenated title is rejected, not read as ending with the id", () => {
		fails(
			check(
				{
					...browser(
						`test("list rows: open from the amount (D-001)" + " extra", async () => {})`,
					),
					...guardD002,
				},
				"guards",
			),
			/a test title must be one literal string/,
		)
	})
	const lintD003 = {
		"docs/decisions.md": `- **D-003** Copy has no long dash. Guard: \`lint/D-003.grit\`. *holds; lint rule.*\n`,
	}
	const plugin = `register_diagnostic(span = $x, message = "No long dash. (D-003)", severity = "error")\n`
	test("check-tests guards: a lint rule decision with a wired plugin naming its id passes", () => {
		passes(
			check(
				{
					...lintD003,
					"lint/D-003.grit": plugin,
					"biome.json": `{ "plugins": ["./lint/D-003.grit"] }`,
				},
				"guards",
			),
		)
	})
	test("check-tests guards: a lint rule decision without a plugin naming its id fails", () => {
		fails(
			check(
				{
					...lintD003,
					"lint/D-004.grit": plugin.replace("D-003", "D-004"),
					"biome.json": `{ "plugins": ["./lint/D-004.grit"] }`,
				},
				"guards",
			),
			/D-003 is guarded by a lint rule but no plugin in lint\/ has a message ending with \(D-003\)/,
		)
	})
	test("check-tests guards: a plugin that biome.json does not list guards nothing", () => {
		fails(
			check({ ...lintD003, "lint/D-003.grit": plugin, "biome.json": "{}" }, "guards"),
			/lint\/D-003.grit guards D-003 but no override lists it/,
		)
	})
	test("check-tests guards: a plugin path in an unrelated biome.json property guards nothing", () => {
		fails(
			check(
				{
					...lintD003,
					"lint/D-003.grit": plugin,
					"biome.json": `{ "files": { "includes": ["./lint/D-003.grit"] }, "overrides": [{ "includes": ["a"], "plugins": [] }] }`,
				},
				"guards",
			),
			/lint\/D-003.grit guards D-003 but no override lists it/,
		)
	})
	test("check-tests guards: an unknown id fails", () => {
		fails(
			check(
				{
					...browser(`test("list rows: open from the amount (D-001)", async () => {})`),
					...domain(`test("pending Statement: keeps its amount (D-999)", () => {})`),
				},
				"guards",
			),
			/D-999 is not in docs\/decisions.md/,
		)
	})
})

describe("broken decisions", () => {
	const brokenD001 = {
		"docs/decisions.md": `- **D-001** Rows open from their amount. *broken, to restore; browser test.*
- **D-002** Pending amounts stay put. *broken, to restore; domain test.*
`,
	}
	test("check-tests guards: a broken decision is guarded by one test.fixme or test.todo stating it", () => {
		passes(
			check(
				{
					...brokenD001,
					...browser(
						`test.fixme("list rows: open from the amount (D-001)", async () => {})`,
					),
					...domain(`test.todo("pending Statement: keeps its amount (D-002)", () => {})`),
				},
				"guards",
			),
		)
	})
	test("check-tests guards: a running guard of a broken decision fails", () => {
		fails(
			check(
				{
					...brokenD001,
					...browser(`test("list rows: open from the amount (D-001)", async () => {})`),
					...domain(`test.todo("pending Statement: keeps its amount (D-002)", () => {})`),
				},
				"guards",
			),
			/D-001 is broken, to restore in docs\/decisions.md:1; mark its guard test.fixme/,
		)
	})
	test("check-tests guards: a broken decision with no fixme guard fails", () => {
		fails(
			check(
				{
					...brokenD001,
					...domain(`test.todo("pending Statement: keeps its amount (D-002)", () => {})`),
				},
				"guards",
			),
			/D-001 is guarded by a browser test but no test.fixme \(test.todo in bun\) title ends with \(D-001\)/,
		)
	})
	test("check-tests guards: a skipped or expected-failure guard of a broken decision fails", () => {
		for (const body of [
			`test.skip("list rows: open from the amount (D-001)", async () => {})`,
			`test.fail("list rows: open from the amount (D-001)", async () => {})`,
			`test.describe.skip("lists", () => { test.fixme("list rows: open from the amount (D-001)", async () => {}) })`,
		])
			fails(
				check(
					{
						...brokenD001,
						...browser(body),
						...domain(
							`test.todo("pending Statement: keeps its amount (D-002)", () => {})`,
						),
					},
					"guards",
				),
				/D-001 is broken, to restore; its guard must be a plain test.fixme/,
			)
	})
	test("check-tests guards: two fixme guards of one broken decision fail", () => {
		fails(
			check(
				{
					...brokenD001,
					...browser(
						`test.fixme("list rows: open from the amount (D-001)", async () => {})\ntest.fixme("Statement rows: open from the amount (D-001)", async () => {})`,
					),
					...domain(`test.todo("pending Statement: keeps its amount (D-002)", () => {})`),
				},
				"guards",
			),
			/D-001 has 2 guard tests/,
		)
	})
})

describe("titles", () => {
	test("check-tests titles: a title held in a variable is rejected", () => {
		fails(
			check(
				browser(`const title = "bad title [BB-001]"\ntest(title, async () => {})`),
				"titles",
			),
			/a test title must be one literal string/,
		)
	})
	test("check-tests titles: a concatenated describe title is rejected", () => {
		fails(
			check(
				browser(
					`test.describe("bad [BB-001]" + " group", () => { test("list rows: open", async () => {}) })`,
				),
				"titles",
			),
			/a describe title must be a literal string/,
		)
	})
	test("check-tests titles: a describe title with a bracketed code is rejected", () => {
		fails(
			check(
				browser(
					`test.describe("lists [BB-001]", () => { test("list rows: open", async () => {}) })`,
				),
				"titles",
			),
			/describe titles carry no bracketed codes/,
		)
	})
	test("check-tests titles: a test function passed through a variable is rejected", () => {
		fails(
			check(browser(`const t = test\nt("list rows: open", async () => {})`), "titles"),
			/use test\(\.\.\.\) directly/,
		)
	})
	test("check-tests titles: an unsupported declaration form is rejected", () => {
		fails(
			check(domain(`test.each([1, 2])("pending Statement: case %d", () => {})`), "titles"),
			/unsupported test form/,
		)
	})
})

describe("selectors", () => {
	test("check-tests selectors: a role selector and a commented CSS selector pass", () => {
		passes(
			check(
				browser(
					`test("list rows: open", async ({ page }) => {\n\t// page.locator(".row")\n\tawait page.locator('[role="dialog"]').click()\n})`,
				),
				"selectors",
			),
		)
	})
	test("check-tests selectors: a CSS selector in a helper the test imports fails", () => {
		fails(
			check(
				{
					"tests/support/probe.ts": `import type { Page } from "@playwright/test"\nexport const findRow = (page: Page) => page.locator(".row > td:nth-child(2)")\n`,
					...browser(
						`import { findRow } from "../support/probe"\ntest("list rows: open", async ({ page }) => { await findRow(page).click() })`,
					),
				},
				"selectors",
			),
			/tests\/support\/probe.ts:2: selector ".row > td:nth-child\(2\)" is not an ARIA attribute selector/,
		)
	})
	test("check-tests selectors: a selector a helper forwards is checked at the caller", () => {
		fails(
			check(
				{
					"tests/support/probe.ts": `import type { Page } from "@playwright/test"\nexport const find = (page: Page, selector: string) => page.locator(selector)\n`,
					...browser(
						`import { find } from "../support/probe"\ntest("list rows: open", async ({ page }) => { await find(page, ".row").click() })`,
					),
				},
				"selectors",
			),
			/selector ".row" is not an ARIA attribute selector/,
		)
	})
	test("check-tests selectors: test ids, data attributes and classes fail", () => {
		const result = check(
			browser(
				`test("list rows: open", async ({ page }) => {\n\tawait page.getByTestId("row").click()\n\tawait page.locator('[data-slot="row"]').click()\n\tawait expect(page.getByRole("row")).toHaveClass(/active/)\n})`,
			),
			"selectors",
		)
		fails(result, /test id/)
		fails(result, /\[data-slot="row"\]/)
		fails(result, /CSS class/)
	})
	for (const [name, body] of [
		["getElementsByTagName", `[...document.getElementsByTagName("button")]`],
		["getElementsByTagName by index", `document["getElementsByTagName"]("main")`],
		["document.links", `[...document.links]`],
		["document.links by index", `document["links"]`],
		["window.document.links", `window.document.links`],
	] as const)
		test(`check-tests selectors: ${name} fails in a test and in a helper it imports`, () => {
			const evaluate = (code: string) => `await page.evaluate(() => { return ${code} })`
			fails(
				check(
					browser(`test("list rows: open", async ({ page }) => { ${evaluate(body)} })`),
					"selectors",
				),
				/DOM shape/,
			)
			fails(
				check(
					{
						"tests/support/probe.ts": `import type { Page } from "@playwright/test"\nexport const find = (page: Page) => ${evaluate(body).replace("await ", "")}\n`,
						...browser(
							`import { find } from "../support/probe"\ntest("list rows: open", async ({ page }) => { await find(page) })`,
						),
					},
					"selectors",
				),
				/tests\/support\/probe.ts:2: .*DOM shape/,
			)
		})
	test("check-tests selectors: role links, and links on something other than the document, pass", () => {
		passes(
			check(
				browser(
					`test("list rows: open", async ({ page }) => {\n\tconst menu = { links: [] }\n\texpect(menu.links).toEqual([])\n\tawait page.getByRole("link", { name: "Open" }).click()\n\tawait page.evaluate(() => document.querySelectorAll('[role="link"]').length)\n})`,
				),
				"selectors",
			),
		)
	})
	test("check-tests: --pending is no longer a flag", () => {
		const result = check({}, "--pending")
		expect(result.output).toMatch(/No check named --pending/)
		expect(result.code).toBe(2)
	})
})

describe("imports", () => {
	test("check-tests imports: a stable function imported by a relative path passes", () => {
		passes(
			check(
				domain(
					`import { listRecords } from "../../src/logic/records"\ntest("Records list: is empty", () => { expect(listRecords()).toEqual([]) })`,
				),
				"imports",
			),
		)
	})
	test("check-tests imports: a non-stable function imported by a relative path fails", () => {
		fails(
			check(
				domain(
					`import { createRecord } from "../../src/logic/records"\ntest("Records: are created", () => { createRecord() })`,
				),
				"imports",
			),
			/createRecord \(src\/logic\/records.ts\) is not in the stable logic list/,
		)
	})
	test("check-tests imports: a single-quoted alias import fails the same way", () => {
		fails(
			check(
				domain(
					`import { createRecord } from '@/logic/records'\ntest("Records: are created", () => { createRecord() })`,
				),
				"imports",
			),
			/createRecord \(src\/logic\/records.ts\) is not in the stable logic list/,
		)
	})
	test("check-tests imports: a dynamic import fails", () => {
		fails(
			check(
				domain(
					`test("Records: are created", async () => { const { createRecord } = await import("@/logic/records"); createRecord() })`,
				),
				"imports",
			),
			/use a static import/,
		)
	})
	test("check-tests imports: a re-export through a test helper fails", () => {
		fails(
			check(
				{
					"tests/support/reexport.ts": `export { createRecord as make } from "@/logic/records"\n`,
					...domain(
						`import { make } from "../support/reexport"\ntest("Records: are created", () => { make() })`,
					),
				},
				"imports",
			),
			/tests\/support\/reexport.ts:1: createRecord \(src\/logic\/records.ts\) is not in the stable logic list/,
		)
	})
	test("check-tests imports: an import of a file that does not exist fails however it is spelled", () => {
		fails(
			check(
				browser(
					`import { IDS } from '../support/data.ts'\ntest("list rows: open", async () => { expect(IDS).toBeTruthy() })`,
				),
				"imports",
			),
			/resolves to no file/,
		)
	})
})

describe("motion", () => {
	test("check-tests motion: an untagged test calling an aliased sampler fails", () => {
		fails(
			check(
				browser(
					`import { samplePopupEntrance as entrance } from "../support/motion"\ntest("Probe dialog: opens", async ({ page }) => { await entrance(page, '[role="dialog"]', async () => {}) })`,
				),
				"motion",
			),
			/samples animation frames; tag it/,
		)
	})
	test("check-tests motion: a tag written in a comment does not count", () => {
		fails(
			check(
				browser(
					`import { samplePopupEntrance } from "../support/motion"\ntest("Probe dialog: opens", async ({ page }) => {\n\t// tag: "@motion"\n\tawait samplePopupEntrance(page, '[role="dialog"]', async () => {})\n})`,
				),
				"motion",
			),
			/tag it/,
		)
	})
	test("check-tests motion: a sampler reached through a helper needs the tag too", () => {
		fails(
			check(
				{
					"tests/support/wrap.ts": `import type { Page } from "@playwright/test"\nimport { sampleRows } from "./motion"\nexport async function rows(page: Page) { return sampleRows(page, '[role="row"]', async () => {}) }\n`,
					...browser(
						`import { rows } from "../support/wrap"\ntest("Records table: rows cascade in", async ({ page }) => { await rows(page) })`,
					),
				},
				"motion",
			),
			/tag it/,
		)
	})
	test("check-tests motion: a tagged test passes", () => {
		passes(
			check(
				browser(
					`import { samplePopupEntrance } from "../support/motion"\ntest("Probe dialog: opens", { tag: "@motion" }, async ({ page }) => { await samplePopupEntrance(page, '[role="dialog"]', async () => {}) })`,
				),
				"motion",
			),
		)
	})
})

describe("modals", () => {
	test("check-tests modals: an awaited expectModalMotion in a tagged test covers the modal", () => {
		passes(
			check(
				modalTest(
					`\tawait expectModalMotion(page, '[role="dialog"]', { open: async () => {}, close: async () => {} })`,
				),
				"modals",
			),
		)
	})
	test("check-tests modals: a call written in a comment does not cover the modal", () => {
		fails(
			check(modalTest(`\t/* expectModalMotion( */`), "modals"),
			/must await expectModalMotion/,
		)
	})
	test("check-tests modals: a call in a callback that never runs does not cover the modal", () => {
		fails(
			check(
				modalTest(
					`\tconst later = () => expectModalMotion(page, '[role="dialog"]', { open: async () => {}, close: async () => {} })`,
				),
				"modals",
			),
			/must await expectModalMotion/,
		)
	})
	test("check-tests modals: a local no-op named expectModalMotion does not cover the modal", () => {
		fails(
			check(
				modalTest(
					`\tconst expectModalMotion = async (..._: unknown[]) => {}\n\tawait expectModalMotion(page, '[role="dialog"]', {})`,
				),
				"modals",
			),
			/must await expectModalMotion/,
		)
	})
	test("check-tests modals: a call in a function after the test does not cover the modal", () => {
		const files = modalTest(`\tawait page.goto("/")`)
		files["tests/features/probe.e2e.ts"] +=
			`async function other(page: import("@playwright/test").Page) {\n\tawait expectModalMotion(page, '[role="dialog"]', { open: async () => {}, close: async () => {} })\n}\n`
		fails(check(files, "modals"), /must await expectModalMotion/)
	})
	test("check-tests modals: a skipped or untagged test does not cover the modal", () => {
		const call = `\tawait expectModalMotion(page, '[role="dialog"]', { open: async () => {}, close: async () => {} })`
		fails(
			check(
				modalTest(
					call,
					`annotation: { type: "modal", description: "src/components/dialogs/probe.tsx" }`,
				),
				"modals",
			),
			/must be tagged @motion/,
		)
		const skipped = modalTest(call)
		skipped["tests/features/probe.e2e.ts"] = (
			skipped["tests/features/probe.e2e.ts"] as string
		).replace('test("Probe', 'test.skip("Probe')
		fails(check(skipped, "modals"), /a skipped test does not cover/)
	})
})

// Round 2 of the T13 review.
describe("registration", () => {
	test("check-tests registration: nested describes, configure and steps are read as written", () => {
		passes(
			check(
				{
					...browser(
						`test.describe("lists", () => {\n\ttest.describe.configure({ mode: "serial" })\n\ttest.describe("rows", () => {\n\t\ttest("list rows: open from the amount (D-001)", async () => {\n\t\t\tawait test.step("Records open", async () => {})\n\t\t})\n\t})\n})`,
					),
					...guardD002,
				},
				"guards",
				"titles",
			),
		)
	})
	test("check-tests registration: a test declared inside a function that never runs fails", () => {
		fails(
			check(
				{
					...browser(
						`function unused() {\n\ttest("list rows: open from the amount (D-001)", async () => {})\n}`,
					),
					...guardD002,
				},
				"guards",
				"titles",
			),
			/declare tests at the top level or directly inside a describe/,
		)
	})
	test("check-tests registration: a test declared in a loop or a condition fails", () => {
		fails(
			check(
				{
					...browser(
						`for (const item of []) {\n\ttest("list rows: open from the amount (D-001)", async () => {})\n}`,
					),
					...guardD002,
				},
				"guards",
				"titles",
			),
			/declare tests at the top level or directly inside a describe/,
		)
		fails(
			check(
				{
					...browser(
						`if (process.env.CI) test("list rows: open from the amount (D-001)", async () => {})`,
					),
					...guardD002,
				},
				"guards",
				"titles",
			),
			/declare tests at the top level or directly inside a describe/,
		)
	})
	test("check-tests registration: test reached through a namespace import fails", () => {
		fails(
			check(
				{
					"tests/features/probe.e2e.ts": `import * as pw from "@playwright/test"\npw.test("bad [BB-001]", async () => {})\n`,
				},
				"titles",
			),
			/import test by name/,
		)
	})
})

describe("local motion helpers", () => {
	const helper = `import { samplePopupExit } from "../support/motion"\nasync function close(page: import("@playwright/test").Page) {\n\tawait samplePopupExit(page, '[role="dialog"]', async () => {})\n}\n`
	test("check-tests motion: a tagged test calling a local sampler helper passes", () => {
		passes(
			check(
				browser(
					`${helper}test("Probe dialog: closes", { tag: "@motion" }, async ({ page }) => {\n\tawait close(page)\n})`,
				),
				"motion",
			),
		)
	})
	test("check-tests motion: an untagged test calling a local sampler helper fails", () => {
		fails(
			check(
				browser(
					`${helper}test("Probe dialog: closes", async ({ page }) => {\n\tawait close(page)\n})`,
				),
				"motion",
			),
			/samples animation frames; tag it/,
		)
	})
	test("check-tests motion: a hook calling a local sampler helper fails", () => {
		fails(
			check(
				browser(`${helper}test.beforeEach(async ({ page }) => {\n\tawait close(page)\n})`),
				"motion",
			),
			/not in a hook or at the top level/,
		)
	})
})

describe("configured paths", () => {
	const withAlias = (BASE["tsconfig.json"] as string).replace(
		'"paths": {',
		'"paths": {\n\t\t\t"#logic/*": ["./src/logic/*"],',
	)
	test("check-tests imports: a tsconfig path alias gets the same verdict as a relative import", () => {
		expect(withAlias).toContain("#logic/*")
		fails(
			check(
				{
					"tsconfig.json": withAlias,
					...domain(
						`import { createRecord } from "#logic/records"\ntest("Records: are created", () => { createRecord() })`,
					),
				},
				"imports",
			),
			/createRecord \(src\/logic\/records.ts\) is not in the stable logic list/,
		)
		passes(
			check(
				{
					"tsconfig.json": withAlias,
					...domain(
						`import { listRecords } from "#logic/records"\ntest("Records list: is empty", () => { expect(listRecords()).toEqual([]) })`,
					),
				},
				"imports",
			),
		)
	})
})

describe("modal paths", () => {
	const call = `await expectModalMotion(page, '[role="dialog"]', { open: async () => {}, close: async () => {} })`
	test("check-tests modals: a call in a dead branch does not cover the modal", () => {
		fails(
			check(modalTest(`\tif (false) {\n\t\t${call}\n\t}`), "modals"),
			/must await expectModalMotion/,
		)
	})
	test("check-tests modals: a call in a loop or a step callback does not cover the modal", () => {
		fails(
			check(modalTest(`\tfor (const _ of []) ${call}`), "modals"),
			/must await expectModalMotion/,
		)
		fails(
			check(
				modalTest(`\tawait test.step("opens", async () => {\n\t\t${call}\n\t})`),
				"modals",
			),
			/must await expectModalMotion/,
		)
	})
})

// Round 3 of the T13 review.
describe("samplers as values", () => {
	const helper = `import { samplePopupExit } from "../support/motion"\nasync function close({ page }: { page: import("@playwright/test").Page }) {\n\tawait samplePopupExit(page, '[role="dialog"]', async () => {})\n}\n`
	test("check-tests motion: a local sampler passed to test.step fails", () => {
		fails(
			check(
				browser(
					`${helper}test("Probe dialog: closes", async () => {\n\tawait test.step("Probe dialog: closes it", close)\n})`,
				),
				"motion",
				"titles",
			),
			/call a frame sampler directly/,
		)
	})
	test("check-tests motion: a local sampler passed to a hook fails", () => {
		fails(
			check(
				browser(
					`${helper}test.beforeEach(close)\ntest("Probe dialog: opens", async () => {})`,
				),
				"motion",
				"titles",
			),
			/call a frame sampler directly/,
		)
	})
	test("check-tests motion: an imported sampler passed as a value fails", () => {
		fails(
			check(
				browser(
					`import { samplePopupExit } from "../support/motion"\ntest("Probe dialog: closes", { tag: "@motion" }, async () => {\n\tconst sample = samplePopupExit\n})`,
				),
				"motion",
			),
			/call a frame sampler directly/,
		)
	})
})

// T14 review: a RegExp's .test() is a member name, not the test runner.
describe("member names", () => {
	test("check-tests titles: calling .test() on a regular expression is not a test declaration", () => {
		passes(
			check(
				browser(
					`const pattern = /Records/\ntest("Probe list: names Records", async () => {\n\texpect(/Records/.test("Records")).toBe(true)\n\texpect(pattern.test("Records")).toBe(true)\n})`,
				),
				"titles",
			),
		)
	})
	test("check-tests titles: the test runner kept in a variable still fails", () => {
		fails(
			check(
				browser(`const alias = test\nalias("Probe list: opens", async () => {})`),
				"titles",
			),
			/directly; the checker cannot follow it/,
		)
	})
})

// Round 4 of the T13 review: declaring a helper is not passing the sampler as a value.
describe("sampler helper declarations", () => {
	const sample = `await samplePopupExit(page, '[role="dialog"]', async () => {})`
	const imports = `import { samplePopupExit } from "../support/motion"\n`
	const tagged = (body: string) =>
		`test("Probe dialog: closes", { tag: "@motion" }, async ({ page }) => {\n\t${body}\n})`
	test("check-tests motion: a tagged test calling a local arrow sampler helper passes", () => {
		passes(
			check(
				browser(
					`${imports}const close = async (page: import("@playwright/test").Page) => {\n\t${sample}\n}\n${tagged("await close(page)")}`,
				),
				"motion",
			),
		)
	})
	test("check-tests motion: a tagged test calling a local function-expression sampler helper passes", () => {
		passes(
			check(
				browser(
					`${imports}const close = async function (page: import("@playwright/test").Page) {\n\t${sample}\n}\n${tagged("await close(page)")}`,
				),
				"motion",
			),
		)
	})
	test("check-tests motion: an object key spelled like a sampler is not a use of it", () => {
		passes(
			check(
				browser(`${imports}const labels = { samplePopupExit: "close" }\n${tagged(sample)}`),
				"motion",
			),
		)
	})
	test("check-tests motion: a sampler in a shorthand object property is still a value use", () => {
		fails(
			check(browser(`${imports}${tagged("const helpers = { samplePopupExit }")}`), "motion"),
			/call a frame sampler directly/,
		)
	})
})

describe("helper namespaces", () => {
	const locators = {
		"tests/support/locators.ts": `import type { Page } from "@playwright/test"\nexport function dialog(page: Page) {\n\treturn page.getByRole("dialog")\n}\n`,
		"tests/support/helpers.ts": `export * from "./locators"\nexport * from "./helpers"\n`,
	}
	test("check-tests registration: a namespace of role helpers behind a star barrel passes", () => {
		passes(
			check(
				{
					...locators,
					...browser(
						`import * as helpers from "../support/helpers"\ntest("Probe dialog: opens", async ({ page }) => {\n\tawait helpers.dialog(page).isVisible()\n})`,
					),
				},
				"titles",
				"motion",
				"selectors",
			),
		)
	})
	test("check-tests registration: a namespace whose star barrel exposes test fails", () => {
		fails(
			check(
				{
					"tests/support/runner.ts": `export * from "./browser"\n`,
					...browser(
						`import * as helpers from "../support/runner"\nhelpers.test("Probe dialog: opens", async () => {})`,
					),
				},
				"titles",
			),
			/import test by name/,
		)
	})
})

describe("painted sampler", () => {
	const painted = {
		"tests/support/painted.ts": `import type { Locator, Page } from "@playwright/test"\nexport async function paintedRows(page: Page, items: Locator, reveal: () => Promise<unknown>) { return [] }\n`,
	}
	test("check-tests motion: calling the painted sampler without @motion fails", () => {
		fails(
			check(
				{
					...painted,
					...browser(
						`import { paintedRows } from "../support/painted"\ntest("list rows: enter", async ({ page }) => { await paintedRows(page, page.getByRole("row"), async () => {}) })`,
					),
				},
				"motion",
			),
			/samples animation frames; tag it/,
		)
	})
})

describe("groups", () => {
	const ci = (core: string[], animations: string[]) => ({
		".github/workflows/ci.yml": `jobs:
  core-group:
    strategy:
      matrix:
        include:
${core.map((files, i) => `          - group: core-${i}\n            files: ${files}`).join("\n")}
  animations-group:
    strategy:
      matrix:
        include:
${animations.map((files, i) => `          - group: motion-${i}\n            files: ${files}`).join("\n")}
`,
	})
	const plain = {
		"tests/features/plain.e2e.ts": `import { test } from "../support/browser"\ntest("list rows: open", async () => {})\n`,
	}
	const motion = {
		"tests/features/moving.e2e.ts": `import { test } from "../support/browser"\ntest("list rows: open", async () => {})\ntest("list rows: enter", { tag: "@motion" }, async () => {})\n`,
	}
	const files = { ...plain, ...motion }
	test("check-tests groups: each file is in one core group, and a file with @motion tests in one animations group", () => {
		passes(
			check(
				{
					...files,
					...ci(
						["tests/features/plain.e2e.ts", "tests/features/moving.e2e.ts"],
						["tests/features/moving.e2e.ts"],
					),
				},
				"groups",
			),
		)
	})
	test("check-tests groups: a file in no core group fails", () => {
		fails(
			check(
				{
					...files,
					...ci(["tests/features/plain.e2e.ts"], ["tests/features/moving.e2e.ts"]),
				},
				"groups",
			),
			/tests\/features\/moving.e2e.ts runs in no core-group group/,
		)
	})
	test("check-tests groups: a file in two core groups fails", () => {
		fails(
			check(
				{
					...files,
					...ci(
						[
							"tests/features/plain.e2e.ts tests/features/moving.e2e.ts",
							"tests/features/plain.e2e.ts",
						],
						["tests/features/moving.e2e.ts"],
					),
				},
				"groups",
			),
			/plain.e2e.ts runs in core-group groups core-0 and core-1/,
		)
	})
	test("check-tests groups: a file with @motion tests in no animations group fails", () => {
		fails(
			check(
				{ ...files, ...ci(["tests/features/"], ["tests/features/plain.e2e.ts"]) },
				"groups",
			),
			/tests\/features\/moving.e2e.ts runs in no animations-group group/,
		)
	})
	test("check-tests groups: a file without @motion tests in an animations group fails", () => {
		fails(
			check(
				{
					...files,
					...ci(
						["tests/features/"],
						["tests/features/moving.e2e.ts tests/features/plain.e2e.ts"],
					),
				},
				"groups",
			),
			/plain.e2e.ts, which has no @motion test to run in an animations group/,
		)
	})
	test("check-tests groups: a group filter that matches no file fails", () => {
		fails(
			check(
				{
					...files,
					...ci(
						["tests/features/ tests/features/gone.e2e.ts"],
						["tests/features/moving.e2e.ts"],
					),
				},
				"groups",
			),
			/core-group group core-0: tests\/features\/gone.e2e.ts matches no test file/,
		)
	})
})

describe("proofs", () => {
	const patch = (path: string) =>
		`diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n`
	test("check-tests proofs: decision, behaviour, variant, control and id-less behaviour proofs pass", () => {
		passes(
			check(
				{
					"tests/proofs/D-001.diff": patch("src/a.ts"),
					"tests/proofs/D-001-control.diff": patch("src/a.ts"),
					"tests/proofs/D-002-paused-rule.diff": patch("src/a.ts"),
					"tests/proofs/D-001-precision-control.diff": patch("src/a.ts"),
					"tests/proofs/BB-204.diff": `--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-a\n+b\n`,
					"tests/proofs/BD-044-control.diff": patch("src/a.ts"),
					"tests/proofs/behaviour-cascade-tail-collapse.diff": patch("src/a.ts"),
				},
				"proofs",
			),
		)
	})
	for (const [name, why] of [
		["D-1.diff", /name a proof/],
		["d-001.diff", /name a proof/],
		["D-001_width.diff", /name a proof/],
		["D-001-Width.diff", /name a proof/],
		["behaviour.diff", /name a proof/],
		["D-001.patch", /name a proof/],
		["D-999.diff", /D-999 is not in docs\/decisions.md/],
	] as const)
		test(`check-tests proofs: ${name} fails`, () => {
			fails(check({ [`tests/proofs/${name}`]: patch("src/a.ts") }, "proofs"), why)
		})
	test("check-tests proofs: a patch that changes a test fails", () => {
		fails(
			check({ "tests/proofs/D-001.diff": patch("tests/features/lists.e2e.ts") }, "proofs"),
			/changes tests\/features\/lists.e2e.ts; a proof breaks app code/,
		)
	})
	test("check-tests proofs: a file that is not a patch fails", () => {
		fails(check({ "tests/proofs/D-001.diff": "breaks D-001\n" }, "proofs"), /not a patch/)
	})
	test("check-tests proofs: a patch the code has outgrown fails, naming git's reason", () => {
		const result = check(
			{ "src/a.ts": "changed\n", "tests/proofs/D-001.diff": patch("src/a.ts") },
			"proofs",
		)
		fails(
			result,
			/tests\/proofs\/D-001.diff: the patch no longer applies to the working tree.*src\/a.ts:1/,
		)
	})
	test("check-tests proofs: a patch for a file that is gone fails", () => {
		const result = check({ "tests/proofs/D-001.diff": patch("src/gone.ts") }, "proofs")
		fails(result, /D-001.diff: the patch no longer applies.*src\/gone.ts/)
	})
	test("check-tests proofs: only the patch that no longer applies is reported", () => {
		const result = check(
			{
				"tests/proofs/D-001.diff": patch("src/a.ts"),
				"tests/proofs/D-002.diff": patch("src/gone.ts"),
			},
			"proofs",
		)
		fails(result, /D-002.diff: the patch no longer applies/)
		expect(result.output).not.toContain("D-001.diff")
	})
})

describe("pages", () => {
	const interactive = (body = "export default function AccountsPage() { return null }") =>
		`"use client"\n\n${body}\n`
	const fixtures = (files: Record<string, string>) => ({
		"app/accounts/page.tsx": interactive(),
		"app/privacy/page.tsx": "export default function PrivacyPage() { return null }\n",
		"app/terms/page.tsx": "export default function TermsPage() { return null }\n",
		...files,
	})
	test("check-tests pages: interactive pages with the directive, static pages without it, and a dynamic route's params pass", () => {
		passes(
			check(
				fixtures({
					"app/accounts/[id]/page.tsx": interactive(
						"export default function AccountPage({ params }: { params: Promise<{ id: string }> }) { return null }",
					),
					"app/budgets/page.tsx": interactive(
						"const BudgetsPage = () => null\nexport default BudgetsPage",
					),
					"app/sync/page.tsx": interactive("export default () => null"),
					"app/records/[id]/page.tsx": interactive(
						"export default function RecordPage({ params: routeParams }: { params: P }) { return null }",
					),
				}),
				"pages",
			),
		)
	})
	test("check-tests pages: an interactive page without the directive fails", () => {
		fails(
			check(
				fixtures({
					"app/accounts/page.tsx": "export default function A() { return null }\n",
				}),
				"pages",
			),
			/app\/accounts\/page.tsx:1: an interactive page starts with "use client"/,
		)
	})
	test("check-tests pages: the directive after another statement does not count", () => {
		fails(
			check(
				fixtures({
					"app/accounts/page.tsx": `import { use } from "react"\n"use client"\nexport default function A() { return null }\n`,
				}),
				"pages",
			),
			/an interactive page starts with "use client"/,
		)
	})
	for (const name of ["privacy", "terms"])
		test(`check-tests pages: the static ${name} page with the directive fails`, () => {
			fails(
				check(fixtures({ [`app/${name}/page.tsx`]: interactive() }), "pages"),
				new RegExp(`app/${name}/page.tsx:1: a static content page is a server component`),
			)
		})
	for (const [label, signature] of [
		["searchParams", "{ searchParams }: { searchParams: Promise<{ q?: string }> }"],
		["params with searchParams", "{ params, searchParams }: P"],
		["a props object", "props: { params: P }"],
		["a rest pattern", "{ ...props }: P"],
		["a renamed other prop", "{ id }: { id: string }"],
		["two parameters", "{ params }: P, other: string"],
		["a rest of params", "{ ...params }: P"],
	] as const)
		test(`check-tests pages: a page taking ${label} fails`, () => {
			fails(
				check(
					fixtures({
						"app/accounts/[id]/page.tsx": interactive(
							`export default function A(${signature}) { return null }`,
						),
					}),
					"pages",
				),
				/app\/accounts\/\[id\]\/page.tsx:3: a page takes no props except a dynamic route's `\{ params \}`/,
			)
		})
	test("check-tests pages: props are caught on an arrow and on an identifier export too", () => {
		const result = check(
			fixtures({
				"app/budgets/page.tsx": interactive(
					"const BudgetsPage = ({ searchParams }: P) => null\nexport default BudgetsPage",
				),
				"app/sync/page.tsx": interactive("export default ({ searchParams }: P) => null"),
			}),
			"pages",
		)
		fails(result, /app\/budgets\/page.tsx:3: a page takes no props/)
		expect(result.output).toMatch(/app\/sync\/page.tsx:3: a page takes no props/)
	})
	test("check-tests pages: a default export it cannot read fails rather than passes", () => {
		fails(
			check(
				fixtures({ "app/accounts/page.tsx": interactive("export default wrap(A)") }),
				"pages",
			),
			/app\/accounts\/page.tsx:1: the default export is not a function/,
		)
	})
})
