// Self-test of scripts/mutation.ts: every logic, core and MCP module has test files to be measured against
// (review-T13 finding 8), so `bun run mutation -- <module>` can run for each of them.
import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { TARGETS } from "../../scripts/mutation"

const ROOT = join(import.meta.dir, "../..")

test("mutation targets: every module in src/logic, src/core and src/mcp maps to at least one domain test file", () => {
	const modules = (folder: string, prefix = "") =>
		readdirSync(join(ROOT, folder))
			.filter(file => file.endsWith(".ts"))
			.map(file => prefix + file.slice(0, -3))
	expect(Object.keys(TARGETS).sort()).toEqual(
		[
			...modules("src/logic"),
			...modules("src/core", "core/"),
			...modules("src/mcp", "mcp/"),
		].sort(),
	)
	for (const files of Object.values(TARGETS)) {
		expect(files.length).toBeGreaterThan(0)
		for (const file of files) expect(file).toMatch(/^[a-z]+(-[a-z]+)*$/)
	}
})
