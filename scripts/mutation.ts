// Mutation score of logic and core modules against the domain tests that cover them: StrykerJS
// changes one piece of src/logic/<module>.ts, src/core/<module>.ts for core/<module> or src/mcp/<module>.ts for mcp/<module>, at a time (a flipped condition, an emptied string, a
// removed call) and runs that module's test files; a mutant the tests still pass "survived".
//
//   bun run mutation -- <module> [module ...] [--concurrency <n>]
//
// TARGETS names the test files for every module in src/logic, src/core and src/mcp, including the ones no test file
// is named after (pagination, analytics, ...): a module is measured against the files whose
// behaviours exercise it (research/writer-slices.tsv). Prints each module's score and its
// survivors, writes test-results/mutation/<module>.json (core-<module>.json for core, mcp-<module>.json for mcp), and exits 1 when a module scores
// below BAR or a mapped test file does not exist yet. Opt-in, not in CI: a run costs one
// test-file run per mutant (about 50 s for a 250-line module on the Mac).
// Self-test: tests/tools/mutation.test.ts.
import { spawnSync } from "bun"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const BAR = 75

/** src/logic/<module>.ts, src/core/<module>.ts for core/<module> or src/mcp/<module>.ts for mcp/<module> → the tests/logic/<file>.test.ts files that cover it. */
export const TARGETS: Record<string, string[]> = {
	accounts: ["accounts", "core-accounts"],
	analytics: ["dashboard", "records", "budgets"],
	assistants: ["assistants-switch"],
	"auto-sync": ["auto-sync", "change-pickup"],
	budgets: ["budgets", "core-planning"],
	categories: ["categories", "core-planning"],
	"change-pickup": ["change-pickup", "assistants-switch"],
	connect: ["assistants"],
	"core/accounts": ["accounts", "core-accounts"],
	"core/analytics": ["dashboard", "dashboard-baseline", "core-dashboard", "records", "budgets"],
	"core/assistants": ["assistants"],
	"core/backup": ["change-files", "backup-parsing", "backup", "currency", "settings", "records", "monthly-budgets"],
	"core/budgets": ["budgets", "core-planning"],
	"core/categories": ["categories", "core-planning"],
	"core/change-files": ["change-files", "change-pickup", "mcp-changes"],
	"core/changes": ["record-writes"],
	"core/currencies": ["currency", "record-currency", "accounts", "core-reads", "core-accounts"],
	"core/dashboard": ["dashboard", "core-dashboard"],
	"core/dashboard-pace": ["dashboard", "core-dashboard"],
	"core/dashboard-tables": ["dashboard", "core-dashboard"],
	"core/dates": ["records", "budgets", "record-writes"],
	"core/details": ["core-reads", "records", "statements"],
	"core/duplicates": ["duplicates", "core-reads"],
	"core/incomplete-records": ["incomplete-records", "record-currency"],
	"core/legacy-rows": ["backup", "migrations", "records", "currency"],
	"core/locations": ["locations", "records", "record-writes"],
	"core/monthly-budgets": ["monthly-budgets", "core-planning", "dashboard"],
	"core/operations": ["change-files"],
	"core/pending-copies": ["pending-copies", "pending-copies-baseline"],
	"core/record-choices": ["records", "categories"],
	"core/record-defaults": ["record-defaults"],
	"core/record-reads": ["records", "records-search", "core-reads"],
	"core/records": ["records", "record-currency", "record-writes"],
	"core/rows": ["record-writes", "duplicates", "core-reads"],
	"core/settings": ["settings", "backup"],
	"core/similarity": ["suggestions", "duplicates", "pending-copies"],
	"core/statement-allocations": ["statements", "incomplete-records", "record-currency"],
	"core/statement-enrichment": ["statements", "incomplete-records", "record-currency"],
	"core/statement-reads": ["statements", "core-reads"],
	"core/statements": ["statements", "core-accounts"],
	"core/validate": ["accounts", "statements", "records", "categories", "budgets", "settings"],
	dashboard: ["dashboard"],
	"drive-sync": ["drive-sync", "change-pickup"],
	duplicates: ["duplicates"],
	"filter-params": ["filter-params"],
	importer: ["importer"],
	"incomplete-records": ["incomplete-records", "record-currency"],
	locations: ["locations"],
	"mcp/access": ["mcp-safety", "mcp-sign-in"],
	"mcp/account-tools": ["mcp-accounts", "mcp-safety", "mcp-tools"],
	"mcp/changes": ["mcp-changes", "mcp-accounts", "mcp-planning", "mcp-safety", "mcp-tools"],
	"mcp/clients": ["mcp-sign-in"],
	"mcp/connection": ["mcp-sign-in", "mcp-safety"],
	"mcp/consent": ["mcp-sign-in", "mcp-safety"],
	"mcp/delete-item": ["mcp-accounts", "mcp-planning", "mcp-safety", "mcp-tools"],
	"mcp/drive": ["mcp-safety", "mcp-changes"],
	"mcp/failures": ["mcp-safety"],
	"mcp/fields": ["mcp-tools", "mcp-safety", "mcp-dashboard"],
	"mcp/google": ["mcp-sign-in"],
	"mcp/key": ["assistants", "mcp-safety"],
	"mcp/limits": ["mcp-sign-in"],
	"mcp/metadata": ["mcp-sign-in", "mcp-safety"],
	"mcp/planning-tools": ["mcp-planning", "mcp-safety", "mcp-tools"],
	"mcp/privacy": ["mcp-safety", "mcp-tools"],
	"mcp/public-fetch": ["mcp-documents"],
	"mcp/read-tools": ["mcp-tools", "mcp-safety", "mcp-accounts", "mcp-planning", "mcp-dashboard"],
	"mcp/seal": ["mcp-sign-in"],
	"mcp/server": ["mcp-safety", "mcp-tools", "mcp-sign-in"],
	"mcp/shown": ["mcp-tools", "mcp-safety", "mcp-changes", "mcp-accounts", "mcp-planning", "mcp-dashboard"],
	"mcp/tokens": ["mcp-sign-in", "mcp-safety"],
	"mcp/tool": ["mcp-safety", "mcp-tools"],
	"mcp/workspace": ["mcp-changes", "mcp-safety", "mcp-tools"],
	"mcp/write-tools": ["mcp-changes", "mcp-safety", "mcp-tools", "mcp-accounts"],
	monthly: ["dashboard", "filter-params"],
	"monthly-budgets": ["monthly-budgets", "core-planning"],
	pagination: ["filter-params", "statements", "settings"],
	"pending-copies": ["pending-copies", "pending-copies-baseline"],
	"record-choices": ["records", "categories"],
	"record-currency": ["record-currency"],
	"record-defaults": ["record-defaults"],
	records: ["records", "records-search", "core-reads", "filter-params"],
	replacements: ["statements", "duplicates", "pending-copies"],
	"rule-suggestions": ["suggestions"],
	settings: ["settings"],
	shared: ["shared", "records", "budgets", "categories", "drive-sync", "auto-sync", "duplicates", "sync-presentation"],
	similarity: ["suggestions", "duplicates", "pending-copies"],
	"statement-enrichment": ["statements", "incomplete-records", "record-currency"],
	"statement-rules": ["statement-rules", "secondary-baseline"],
	statements: ["statements", "core-accounts", "filter-params"],
	"suggestion-accuracy": ["suggestions"],
	"suggestion-engine": ["suggestions"],
	"suggestion-learner": ["suggestions"],
	"suggestion-snapshot": ["suggestions"],
	"suggestion-tables": ["suggestions"],
	suggestions: ["suggestions"],
	"sync-presentation": ["sync-presentation"],
	validate: ["accounts", "statements", "records", "categories", "budgets", "settings"],
	workspace: ["backup", "drive-sync", "change-pickup"],
	writes: ["record-writes", "records", "core-planning"],
}

if (import.meta.main) {
	try {
		main()
	} catch (error) {
		console.error(`mutation: ${(error as Error).message}`)
		process.exit(1)
	}
}

function main() {
	const ROOT = join(import.meta.dir, "..")
	const args = process.argv.slice(2).filter(arg => arg !== "--")
	const at = args.indexOf("--concurrency")
	const concurrency = at === -1 ? 4 : Number(args[at + 1])
	const modules = args.filter((arg, i) => !arg.startsWith("--") && (at === -1 || i !== at + 1))
	if (!modules.length) {
		console.error("Usage: bun run mutation -- <module> [module ...] [--concurrency <n>]")
		process.exit(2)
	}

	const out = join(ROOT, "test-results/mutation")
	mkdirSync(out, { recursive: true })
	const below: string[] = []
	for (const name of modules) {
		const source = /^(core|mcp)\//.test(name) ? `src/${name}.ts` : `src/logic/${name}.ts`
		const file = name.replace("/", "-")
		const targets = TARGETS[name]
		if (!targets) throw new Error(`${name} is not in TARGETS in scripts/mutation.ts; add its test files there.`)
		const tests = targets.map(file => `tests/logic/${file}.test.ts`)
		const missing = [source, ...tests].filter(file => !existsSync(join(ROOT, file)))
		if (missing.length) throw new Error(`${missing.join(", ")} not written yet; a score needs every mapped test file.`)
		const config = join(out, `${file}.config.json`)
		const report = join(out, `${file}.json`)
		writeFileSync(
			config,
			JSON.stringify({
				testRunner: "command",
				commandRunner: { command: `bun test ${tests.join(" ")}` },
				mutate: [source],
				coverageAnalysis: "off",
				concurrency,
				reporters: ["clear-text", "json"],
				clearTextReporter: { allowColor: false, logTests: false },
				jsonReporter: { fileName: report },
				// The sandbox copy skips build output and the browser suites.
				ignorePatterns: [".next", "test-results", "playwright-report", "graphify-out", "tests/features"],
				tempDirName: ".stryker-tmp",
				cleanTempDir: "always",
			}),
		)
		console.log(`\n▶ ${source} against ${tests.join(", ")}`)
		const run = spawnSync(["bunx", "stryker", "run", config], { cwd: ROOT, stdout: "inherit", stderr: "inherit" })
		if (run.exitCode !== 0 || !existsSync(report)) throw new Error(`Stryker failed on ${source}.`)
		const { files } = JSON.parse(readFileSync(report, "utf8")) as {
			files: Record<string, { mutants: { status: string }[] }>
		}
		const mutants = Object.values(files).flatMap(file => file.mutants)
		const detected = mutants.filter(m => m.status === "Killed" || m.status === "Timeout").length
		const valid = mutants.filter(m => !["CompileError", "RuntimeError", "Ignored"].includes(m.status)).length
		if (!valid) {
			console.log(`${name}: nothing to mutate`)
			continue
		}
		const score = (100 * detected) / valid
		console.log(`${name}: ${score.toFixed(1)}% (${detected} of ${valid} mutants detected; bar ${BAR}%)`)
		if (score < BAR) below.push(name)
	}
	if (below.length) {
		console.log(`\nBelow ${BAR}%: ${below.join(", ")}. Kill the survivors above with tests, or list each one you leave with its reason.`)
		process.exit(1)
	}
}
