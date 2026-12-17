// The baseline for the list filter specs (U05). Run `bun tests/support/filter-params-baseline.ts`
// at the base commit (ac15a40c) to write `tests/logic/filter-params.base.json`, or after the
// refactor with `--rev ac15a40c` to read the old sources from git. `--check` regenerates in memory
// and fails when the committed file differs.
//
// It lifts the old rules out of the base sources as written, strips their types with
// `typescript.transpileModule`, and evaluates them over URLs built from every param each list
// reads: the three `parse*Filters`, each page's active-count array and clear set, the Allocator's
// `listStatements` filters, and the Records sheet's `FILTER_KEYS`, `cleared` and `filters`. The
// output is the old behaviour, recorded; the domain test holds the spec functions to it row for row.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

export const BASE_FILE = "tests/logic/filter-params.base.json"

export const LISTS = ["records", "statements", "allocator", "sheet"] as const
export type ListName = (typeof LISTS)[number]

/** One URL (its query string), the index of what it produced, and the URL left after Clear. */
export type Row = [input: string, output: number, cleared: string]
export type Baseline = Record<ListName, { outputs: unknown[]; rows: Row[] }>

/** What every list is tried with, one param at a time: `null` is absent. */
const VALUES = [
	null,
	"",
	"true",
	"false",
	"1",
	"0",
	"abc",
	"42",
	"all",
	"a,b",
	",",
	" ",
	"Infinity",
	"-5.5",
]
/** The coupled params try every pair of these. */
const PAIR_VALUES = [null, "", "true", "false", "1", "0", "abc", "42", "all"]
/** Params no list reads, tried too: Clear and the count must leave them alone. The Allocator also gets `is_unallocated`, which its filters must ignore. */
const UNRELATED = ["per_page", "record", "month"]
const EVERYTHING: Record<string, string> = {
	query: "coffee",
	page: "2",
	per_page: "50",
	record: "r1",
	month: "March",
	account_id: "acct",
	treatment: "spending",
	location: "loc",
	monthly_budget_id: "mb",
	category_ids: "a,b",
	start_date: "2026-01-05",
	end_date: "2026-01-20",
	min_amount: "5",
	max_amount: "50",
	records: "1",
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const PATHS = {
	helpers: "src/logic/filter-params.ts",
	records: "src/logic/records.ts",
	statements: "src/logic/statements.ts",
	monthly: "src/logic/monthly.ts",
	recordsPage: "app/records/page.tsx",
	statementsPage: "app/statements/page.tsx",
	allocatorPage: "app/allocator/page.tsx",
	sheet: "src/hooks/use-records-sheet.ts",
}
// The pairs whose params change each other's count, so every combination of their values is tried.
const PAIRS: Record<ListName, [string, string][]> = {
	records: [
		["start_date", "end_date"],
		["min_amount", "max_amount"],
		["monthly_budget_id", "show_unbudgeted"],
	],
	statements: [
		["start_date", "end_date"],
		["min_amount", "max_amount"],
		["account_id", "is_pending"],
	],
	allocator: [
		["start_date", "end_date"],
		["min_amount", "max_amount"],
		["account_id", "is_pending"],
	],
	sheet: [
		["start_date", "end_date"],
		["monthly_budget_id", "show_unbudgeted"],
	],
}

/** Records every param name read, so the baseline can prove it varied all of them. */
class Spy extends URLSearchParams {
	static reads = new Set<string>()
	override get(name: string) {
		Spy.reads.add(name)
		return super.get(name)
	}
	override has(name: string, value?: string) {
		Spy.reads.add(name)
		return super.has(name, value)
	}
}

function read(path: string, rev?: string): ts.SourceFile {
	const text = rev
		? execFileSync("git", ["show", `${rev}:${path}`], { cwd: ROOT, encoding: "utf8" })
		: readFileSync(join(ROOT, path), "utf8")
	return ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)
}

function js(code: string): string {
	return ts.transpileModule(code, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
	}).outputText
}

function run<T>(code: string, ...args: [string, unknown][]): T {
	return new Function(...args.map(a => a[0]), js(code))(...args.map(a => a[1]))
}

function fail(message: string): never {
	throw new Error(message)
}

/** A top-level function by name, without its `export`. */
function functionNamed(file: ts.SourceFile, name: string): string {
	const fn = file.statements.find(
		(s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === name,
	)
	if (!fn) fail(`${name} is not in ${file.fileName}.`)
	return fn.getText().replace(/^export\s+/, "")
}

const declaredName = (s: ts.Statement) =>
	ts.isVariableStatement(s) ? s.declarationList.declarations[0]?.name.getText() : undefined

/** The statements of a file's default-exported component that declare `names`, in source order. */
function componentStatements(file: ts.SourceFile, names: string[]) {
	const component = file.statements.find(
		(s): s is ts.FunctionDeclaration =>
			ts.isFunctionDeclaration(s) &&
			!!s.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword),
	)
	if (!component?.body) fail(`${file.fileName} has no default component.`)
	const found = component.body.statements.filter(s => names.includes(declaredName(s) ?? ""))
	const missing = names.filter(name => !found.some(s => declaredName(s) === name))
	if (missing.length) fail(`${file.fileName} lacks ${missing.join(", ")}.`)
	if (found.length !== names.length) fail(`${file.fileName} declares one of ${names} twice.`)
	return found
}

/** Pages are lifted by variable name, as L05 lifted its chains. */
const PAGE_NAMES = {
	recordsPage: [
		"startDate",
		"endDate",
		"minAmount",
		"maxAmount",
		"isAllocated",
		"monthlyBudgetId",
		"treatment",
		"location",
		"categoryIdsParam",
		"filters",
		"showUnbudgeted",
		"categoryIds",
		"clearFilters",
		"activeFilterCount",
	],
	statementsPage: [
		"accountId",
		"isPending",
		"isUnallocated",
		"startDate",
		"endDate",
		"minAmount",
		"maxAmount",
		"activeFilterCount",
		"clearFilters",
	],
	allocatorPage: [
		"accountId",
		"isPending",
		"startDate",
		"endDate",
		"minAmount",
		"maxAmount",
		"activeFilterCount",
		"clearFilters",
	],
} as const

const HELPERS = ["flagParam", "looseFlagParam", "listParam", "numberParam", "textParam"]
type Parsers = Record<
	"parseRecordFilters" | "parseStatementFilters" | "parseMonthlyFilters",
	(p: URLSearchParams) => unknown
>
type Page = (params: URLSearchParams) => { count: number; clear: Record<string, null> }
type Sheet = (params: URLSearchParams) => { filters: unknown; cleared: Record<string, null> }

/** The old helpers and the three `parse*Filters`, each lifted as written. */
function parsers(rev?: string): Parsers {
	const exports: Record<string, unknown> = {}
	new Function("exports", js(read(PATHS.helpers, rev).text))(exports)
	const helpers = HELPERS.map((name): [string, unknown] => [name, exports[name]])
	for (const [name, helper] of helpers)
		if (typeof helper !== "function") fail(`${name} is not in ${PATHS.helpers}.`)
	const lift = (path: string, name: keyof Parsers) =>
		run<Parsers[typeof name]>(
			`${functionNamed(read(path, rev), name)}\nreturn ${name}`,
			...helpers,
		)
	return {
		parseRecordFilters: lift(PATHS.records, "parseRecordFilters"),
		parseStatementFilters: lift(PATHS.statements, "parseStatementFilters"),
		parseMonthlyFilters: lift(PATHS.monthly, "parseMonthlyFilters"),
	}
}

/** A page's raw reads, `filters`, count and clear set, evaluated for one URL. */
function page(path: keyof typeof PAGE_NAMES, parse: Parsers, rev?: string): Page {
	const statements = componentStatements(read(PATHS[path], rev), [...PAGE_NAMES[path]])
	const chain = run<
		(
			searchParams: URLSearchParams,
			setParams: (changes: Record<string, null>) => void,
			useCallback: (fn: unknown) => unknown,
			parsers: Parsers,
		) => { activeFilterCount: number; clearFilters: () => void }
	>(
		`const chain = (searchParams, setParams, useCallback, { parseRecordFilters, parseStatementFilters }) => {\n${statements.map(s => s.getText()).join("\n")}\nreturn { activeFilterCount, clearFilters }\n}\nreturn chain`,
	)
	return params => {
		let clear: Record<string, null> | undefined
		const { activeFilterCount, clearFilters } = chain(
			params,
			changes => {
				clear = changes
			},
			fn => fn,
			parse,
		)
		clearFilters()
		if (!clear) fail(`${path} clears nothing.`)
		return { count: activeFilterCount, clear }
	}
}

/** The Allocator's `listStatements` filters, the object literal as the page writes it. */
function allocatorFilters(parse: Parsers, rev?: string) {
	const file = read(PATHS.allocatorPage, rev)
	const statement = componentStatements(file, ["statementsQuery"])[0] as ts.VariableStatement
	let filters: ts.Expression | undefined
	const visit = (node: ts.Node) => {
		if (
			!filters &&
			ts.isCallExpression(node) &&
			node.expression.getText() === "listStatements"
		) {
			const [arg] = node.arguments
			if (arg && ts.isObjectLiteralExpression(arg)) filters = arg
		}
		ts.forEachChild(node, visit)
	}
	visit(statement)
	if (!filters) fail("The Allocator page does not call listStatements with a filter object.")
	const evaluate = run<(searchParams: URLSearchParams, query: string, parse: Parsers) => unknown>(
		`const evaluate = (searchParams, query, { parseStatementFilters }) => (${filters.getText()})\nreturn evaluate`,
	)
	return (params: URLSearchParams) => evaluate(params, "", parse)
}

/** The Records sheet's `FILTER_KEYS`, `cleared` and `filters`, lifted from `use-records-sheet.ts`. */
function sheet(rev?: string): { chain: Sheet; keys: string[] } {
	const file = read(PATHS.sheet, rev)
	const keys = file.statements.find(s => declaredName(s) === "FILTER_KEYS")
	const hook = file.statements.find(
		(s): s is ts.FunctionDeclaration =>
			ts.isFunctionDeclaration(s) && s.name?.text === "useRecordsSheet",
	)
	if (!keys || !hook?.body) fail(`${PATHS.sheet} lacks FILTER_KEYS or useRecordsSheet.`)
	const cleared = hook.body.statements.find(s => declaredName(s) === "cleared")
	const result = hook.body.statements.find(ts.isReturnStatement)?.expression
	const filters =
		result && ts.isObjectLiteralExpression(result)
			? result.properties.find(
					(p): p is ts.PropertyAssignment =>
						ts.isPropertyAssignment(p) && p.name.getText() === "filters",
				)
			: undefined
	if (!cleared || !filters) fail(`${PATHS.sheet} lacks cleared or filters.`)
	const chain = run<Sheet>(
		`${keys.getText()}\nconst chain = params => {\n${cleared.getText()}\nreturn { filters: ${filters.initializer.getText()}, cleared }\n}\nreturn chain`,
	)
	const names = run<string[]>(`${keys.getText()}\nreturn [...FILTER_KEYS]`)
	return { chain, keys: names }
}

/** Applies a `setParams` change the way `useUrlParams` does: a null removes the param. */
export function applyChanges(
	params: URLSearchParams,
	changes: Record<string, string | null>,
): string {
	const next = new URLSearchParams(params)
	for (const [key, value] of Object.entries(changes)) {
		if (value) next.set(key, value)
		else next.delete(key)
	}
	return next.toString()
}

const url = (entries: [string, string | null][]) =>
	new URLSearchParams(entries.filter((e): e is [string, string] => e[1] !== null)).toString()

/** The inputs one list is tried with: each name alone, each coupled pair crossed, three full sets. */
function inputs(names: string[], pairs: [string, string][]): string[] {
	const all = new Set<string>([""])
	for (const name of names) for (const value of VALUES) all.add(url([[name, value]]))
	for (const [a, b] of pairs) {
		if (!names.includes(a) || !names.includes(b))
			fail(`${a} or ${b} is not a param of its list.`)
		for (const x of PAIR_VALUES)
			for (const y of PAIR_VALUES)
				all.add(
					url([
						[a, x],
						[b, y],
					]),
				)
	}
	all.add(url(names.map(name => [name, EVERYTHING[name] ?? "true"])))
	all.add(url(names.map(name => [name, EVERYTHING[name] ?? "1"])))
	all.add(url(names.map(name => [name, ""])))
	return [...all]
}

function table(rows: [string, unknown, string][]): { outputs: unknown[]; rows: Row[] } {
	const outputs: unknown[] = []
	const seen = new Map<string, number>()
	return {
		outputs,
		rows: rows.map(([input, output, cleared]) => {
			const key = JSON.stringify(output)
			if (!seen.has(key)) seen.set(key, outputs.push(JSON.parse(key)) - 1)
			return [input, seen.get(key) as number, cleared]
		}),
	}
}

/** JSON drops what `undefined` would have been, as the domain test does on its side. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null))

export function generate(rev?: string): Baseline {
	for (const pkg of ["typescript"]) {
		const path = createRequire(join(ROOT, "package.json")).resolve(pkg)
		if (!path.startsWith(join(ROOT, "node_modules"))) fail(`${pkg} loads from ${path}.`)
	}
	Spy.reads.clear()
	const parse = parsers(rev)
	const pages = {
		records: page("recordsPage", parse, rev),
		statements: page("statementsPage", parse, rev),
		allocator: page("allocatorPage", parse, rev),
	}
	const allocator = allocatorFilters(parse, rev)
	const lifted = sheet(rev)
	const parses = {
		records: parse.parseRecordFilters,
		statements: parse.parseStatementFilters,
		allocator,
	}

	const lists = {} as Baseline
	const varied = new Set<string>([...UNRELATED, "query", "page", "records"])
	for (const name of ["records", "statements", "allocator"] as const) {
		// The clear set is where the old page names its params; the parse and the count read only these.
		const names = Object.keys(pages[name](new Spy("")).clear)
		for (const n of names) varied.add(n)
		lists[name] = table(
			inputs(
				[...names, ...UNRELATED, ...(name === "allocator" ? ["is_unallocated"] : [])],
				PAIRS[name],
			).map(input => {
				const params = new Spy(input)
				const { count, clear } = pages[name](params)
				return [
					input,
					{ filters: plain(parses[name](new Spy(input))), count },
					applyChanges(params, clear),
				]
			}),
		)
	}
	const sheetNames = [...lifted.keys, "records", "query", "page", ...UNRELATED]
	const sheetInputs = inputs(sheetNames, PAIRS.sheet)
	const withSheet = [
		...sheetInputs,
		...sheetInputs
			.filter(i => !new URLSearchParams(i).has("records"))
			.map(i => `${i ? `${i}&` : ""}records=1`),
	]
	for (const n of lifted.keys) varied.add(n)
	lists.sheet = table(
		[...new Set(withSheet)].map(input => {
			const params = new Spy(input)
			const { filters, cleared } = lifted.chain(params)
			return [
				input,
				{
					monthly: plain(parse.parseMonthlyFilters(new Spy(input))),
					filters: plain(filters),
				},
				applyChanges(params, cleared),
			]
		}),
	)

	const unseen = [...Spy.reads].filter(name => !varied.has(name))
	if (unseen.length) fail(`The old code reads ${unseen.join(", ")}, which no row varies.`)
	const base = lists
	assertCoverage(base)
	return base
}

/** Fails unless the rows cover what the lists branch on. */
export function assertCoverage(base: Baseline): void {
	const missing: string[] = []
	for (const name of LISTS) {
		const { rows } = base[name]
		const inputs = new Set(rows.map(row => row[0]))
		if (!inputs.has("")) missing.push(`${name}: no URL without params`)
		for (const [a, b] of PAIRS[name])
			for (const x of PAIR_VALUES)
				for (const y of PAIR_VALUES)
					if (
						!inputs.has(
							url([
								[a, x],
								[b, y],
							]),
						)
					)
						missing.push(`${name}: ${a}=${x} with ${b}=${y}`)
	}
	for (const name of ["records", "statements", "allocator"] as const) {
		const counts = base[name].outputs.map(o => (o as { count: number }).count)
		if (!counts.includes(0) || Math.max(...counts) < 3)
			missing.push(`${name}: counts from 0 to 3 or more`)
	}
	if (!base.sheet.outputs.some(o => (o as { filters: unknown }).filters === null))
		missing.push("sheet: a closed sheet")
	if (!base.sheet.outputs.some(o => (o as { filters: unknown }).filters !== null))
		missing.push("sheet: an open sheet")
	if (missing.length) fail(`The baseline lacks rows for: ${missing.slice(0, 20).join("; ")}.`)
}

/** One line per output and per row, so a change to either reads as a small diff. */
export function serialize(base: Baseline): string {
	const lines = (items: unknown[]) =>
		items.map(item => `\t\t\t${JSON.stringify(item)}`).join(",\n")
	const lists = LISTS.map(
		name =>
			`\t"${name}": {\n\t\t"outputs": [\n${lines(base[name].outputs)}\n\t\t],\n\t\t"rows": [\n${lines(base[name].rows)}\n\t\t]\n\t}`,
	)
	return `{\n${lists.join(",\n")}\n}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2)
	const rev = args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined
	const base = generate(rev)
	const file = join(ROOT, BASE_FILE)
	if (args.includes("--check")) {
		if (!existsSync(file) || readFileSync(file, "utf8") !== serialize(base)) {
			console.error(`${BASE_FILE} differs from a fresh baseline.`)
			process.exit(1)
		}
	} else writeFileSync(file, serialize(base))
	for (const name of LISTS)
		console.log(
			`${name}: ${base[name].rows.length} rows, ${base[name].outputs.length} distinct outputs`,
		)
}
