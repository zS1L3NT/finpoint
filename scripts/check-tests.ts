// Checks the test suite's structure. Each failure names the file (and line) to edit.
//
//   bun scripts/check-tests.ts [check ...]
//
// Checks (all by default):
//   guards     every decision in docs/decisions.md guarded by a browser or domain test has
//              exactly one running test whose own title ends with its id; no test names an
//              unknown id; a skipped, fixme or expected-failure test guards nothing. A decision
//              marked "broken, to restore" instead has exactly one test.fixme (Playwright) or
//              test.todo (bun) guard that states it as written, until it is restored. A
//              decision guarded by a lint rule has a plugin in lint/ whose messages end with its
//              id, wired in biome.json
//   titles     new-suite test titles are literal and read `<subject>: <behaviour>`, with no
//              bracketed code but a trailing decision id
//   selectors  the suite and every test helper it reaches find elements by role, label and
//              text, never by CSS class, DOM shape (getElementsByTagName, document.links),
//              data attributes or test ids
//   motion     a browser test that samples animation frames, directly or through a helper, is
//              tagged @motion
//   imports    tests/logic and its helpers import only the stable logic list; every import is
//              static and resolvable
//   groups     every browser test file runs in exactly one core CI group; a file with @motion
//              tests also runs in exactly one animations group, and a file without them in none
//   modals     every modal in src/ and app/ has a running @motion test that awaits
//              expectModalMotion on it
//   pages      every app/**/page.tsx starts with "use client", except the static legal pages
//              (privacy, terms), which must not; a page's default export takes no parameter, or
//              only a dynamic route's `{ params }`
//   proofs     every sabotage patch in tests/proofs is named <id>.diff, <id>-<what it breaks>.diff
//              or <id>[-<what>]-control.diff, for a decision in docs/decisions.md, a behaviour
//              (BB-NNN or BD-NNN) or behaviour-<what it breaks>; changes no file in tests/; and applies
//              cleanly to the working tree (git apply --check), so a proof never goes stale
//
// Tests are read with the TypeScript parser, not as text: comments never count, titles must be
// literals, tags and annotations come from the test's options object, and imports resolve to
// the files they name however they are spelled. Self-tests: tests/tools/check-tests.test.ts.
import { readFileSync, realpathSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { Glob, YAML } from "bun"
import ts from "typescript"

// The real path, so files the TypeScript resolver returns (also real paths) compare equal.
const ROOT = realpathSync(join(import.meta.dir, ".."))
const args = process.argv.slice(2)
const only = args

type Problem = { file: string; line?: number; message: string }
const problems: Problem[] = []
const report = (file: string, message: string, line?: number) => problems.push({ file, line, message })

const read = (file: string) => readFileSync(join(ROOT, file), "utf8")
const isFile = (file: string) => {
	try {
		return statSync(join(ROOT, file)).isFile()
	} catch {
		return false
	}
}
const files = (pattern: string) =>
	[...new Glob(pattern).scanSync({ cwd: ROOT })].map(f => f.replaceAll("\\", "/")).sort()

const BROWSER = files("tests/features/**/*.e2e.ts")
const DOMAIN = files("tests/logic/**/*.test.ts")
const NEW_FILES = [...BROWSER, ...DOMAIN]

// The two frame-sampler modules. painted.ts follows Locators; motion.ts holds the row-cascade
// and popup-entrance measurements, which tests call with Locators or no selector at all.
const MOTION = "tests/support/motion.ts"
const PAINTED = "tests/support/painted.ts"
const MODAL_MOTION = "tests/support/modal-motion.ts#expectModalMotion"
// Test helpers the selector and import rules do not walk into, each audited. The frame
// samplers read data-slot to pair a modal with its own backdrop and measure computed styles;
// tests reach them only through their exported functions, whose selector arguments are checked.
const AUDITED: Record<string, string> = {
	[MOTION]: "frame-measurement internals, called only through checked arguments",
}
// The seams tests/logic writes through (ruling D3); their own imports of changing logic are
// the point of them.
const ADAPTERS = new Set([
	"tests/support/record-writes.ts",
	"tests/support/import-statements.ts",
	"tests/support/database.ts",
	"tests/support/sync-presentation-baseline.ts",
	"tests/support/filter-params-baseline.ts",
])
// db, the backup functions and the snapshot hash (stored as the Drive baseline) are frozen seams; no Phase 3 unit owns google-drive.ts.
const DATA_SEAMS = new Set([
	"src/data/db.ts",
	"src/data/export-import.ts",
	"src/data/google-drive.ts",
	"src/data/snapshot-hash.ts",
])
// Calls whose first argument is a CSS selector string.
const SELECTOR_METHODS = new Set([
	"locator",
	"frameLocator",
	"waitForSelector",
	"querySelector",
	"querySelectorAll",
	"closest",
	"matches",
	"$",
	"$$",
	"$eval",
	"$$eval",
])
// An ARIA attribute selector: [role="row"], [aria-selected=true], optionally chained.
const ARIA = /^(\s*\[(role|aria-[a-z]+)(\s*[~|^$*]?=\s*("[^"]*"|'[^']*'|[\w-]+))?\])+\s*$/

// ---------------------------------------------------------------------------------------------
// Modules: imports, exports and top-level functions, resolved to repository files.

type Target = { file?: string; external?: string; unresolved?: string }
type Binding = Target & { name: string; typeOnly: boolean }
type Dep = Target & {
	kind: "import" | "export" | "dynamic" | "require"
	spec: string
	line: number
	typeOnly: boolean
	names: { name: string; typeOnly: boolean }[]
	namespace: boolean
}
type Mod = {
	file: string
	source: ts.SourceFile
	bindings: Map<string, Binding>
	deps: Dep[]
	reexports: Map<string, Target & { name: string }>
	stars: Target[]
	declared: Set<string>
	functions: Map<string, ts.FunctionLikeDeclaration>
	exportAlias: Map<string, string>
}

// Imports resolve the way the compiler resolves them, with this repository's tsconfig (its
// moduleResolution and every path alias), so an alias gets the same verdict as a relative path.
const compilerOptions: ts.CompilerOptions = (() => {
	const path = join(ROOT, "tsconfig.json")
	const { config, error } = ts.readConfigFile(path, ts.sys.readFile)
	if (error || !config) {
		console.error(`check-tests: cannot read ${path}; imports resolve with the repository's compiler options.`)
		process.exit(2)
	}
	return ts.parseJsonConfigFileContent(config, ts.sys, ROOT).options
})()
const resolutionCache = ts.createModuleResolutionCache(ROOT, name => name, compilerOptions)
const aliased = (spec: string) =>
	Object.keys(compilerOptions.paths ?? {}).some(pattern =>
		pattern.endsWith("*") ? spec.startsWith(pattern.slice(0, -1)) : spec === pattern,
	)
function resolveSpec(from: string, spec: string): Target {
	const { resolvedModule } = ts.resolveModuleName(spec, join(ROOT, from), compilerOptions, ts.sys, resolutionCache)
	if (resolvedModule) {
		const file = relative(ROOT, realpathSync(resolvedModule.resolvedFileName)).replaceAll("\\", "/")
		const inside = !file.startsWith("..") && !file.split("/").includes("node_modules")
		return inside && !resolvedModule.isExternalLibraryImport ? { file } : { external: spec }
	}
	return spec.startsWith(".") || spec.startsWith("/") || aliased(spec) ? { unresolved: spec } : { external: spec }
}

const lineOf = (node: ts.Node) =>
	node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1
const hasExport = (node: ts.Node) =>
	ts.canHaveModifiers(node) &&
	(ts.getModifiers(node) ?? []).some(m => m.kind === ts.SyntaxKind.ExportKeyword)
const literalText = (node: ts.Node | undefined) =>
	node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined

const modules = new Map<string, Mod | undefined>()
function mod(file: string): Mod | undefined {
	if (modules.has(file)) return modules.get(file)
	if (!/\.(ts|tsx)$/.test(file) || !isFile(file)) {
		modules.set(file, undefined)
		return undefined
	}
	const source = ts.createSourceFile(
		file,
		read(file),
		ts.ScriptTarget.Latest,
		true,
		file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	)
	const m: Mod = {
		file,
		source,
		bindings: new Map(),
		deps: [],
		reexports: new Map(),
		stars: [],
		declared: new Set(),
		functions: new Map(),
		exportAlias: new Map(),
	}
	modules.set(file, m)
	for (const statement of source.statements) {
		if (ts.isImportDeclaration(statement)) {
			const spec = (statement.moduleSpecifier as ts.StringLiteral).text
			const target = resolveSpec(file, spec)
			const clause = statement.importClause
			const typeOnly = clause?.isTypeOnly ?? false
			const dep: Dep = { ...target, kind: "import", spec, line: lineOf(statement), typeOnly, names: [], namespace: false }
			if (clause?.name) {
				m.bindings.set(clause.name.text, { ...target, name: "default", typeOnly })
				dep.names.push({ name: "default", typeOnly })
			}
			const named = clause?.namedBindings
			if (named && ts.isNamespaceImport(named)) {
				m.bindings.set(named.name.text, { ...target, name: "*", typeOnly })
				dep.namespace = true
			} else if (named) {
				for (const element of named.elements) {
					const name = (element.propertyName ?? element.name).text
					const elementType = typeOnly || element.isTypeOnly
					m.bindings.set(element.name.text, { ...target, name, typeOnly: elementType })
					dep.names.push({ name, typeOnly: elementType })
				}
			}
			m.deps.push(dep)
		} else if (ts.isExportDeclaration(statement)) {
			const clause = statement.exportClause
			if (statement.moduleSpecifier) {
				const spec = (statement.moduleSpecifier as ts.StringLiteral).text
				const target = resolveSpec(file, spec)
				const dep: Dep = {
					...target,
					kind: "export",
					spec,
					line: lineOf(statement),
					typeOnly: statement.isTypeOnly,
					names: [],
					namespace: !clause || ts.isNamespaceExport(clause),
				}
				if (clause && ts.isNamedExports(clause))
					for (const element of clause.elements) {
						const name = (element.propertyName ?? element.name).text
						m.reexports.set(element.name.text, { ...target, name })
						dep.names.push({ name, typeOnly: statement.isTypeOnly || element.isTypeOnly })
					}
				else if (!clause) m.stars.push(target)
				m.deps.push(dep)
			} else if (clause && ts.isNamedExports(clause)) {
				for (const element of clause.elements)
					m.exportAlias.set(element.name.text, (element.propertyName ?? element.name).text)
			}
		} else if (ts.isFunctionDeclaration(statement) && statement.name) {
			m.declared.add(statement.name.text)
			m.functions.set(statement.name.text, statement)
		} else if (ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				for (const name of bindingNames(declaration.name)) m.declared.add(name)
				const init = declaration.initializer
				if (ts.isIdentifier(declaration.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)))
					m.functions.set(declaration.name.text, init)
			}
		} else if (
			(ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) &&
			statement.name
		) {
			m.declared.add(statement.name.text)
		}
	}
	const visit = (node: ts.Node) => {
		if (ts.isCallExpression(node)) {
			const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword
			const require = ts.isIdentifier(node.expression) && node.expression.text === "require"
			if (dynamic || require) {
				const spec = literalText(node.arguments[0]) ?? "<computed>"
				m.deps.push({
					...(spec === "<computed>" ? { unresolved: spec } : resolveSpec(file, spec)),
					kind: dynamic ? "dynamic" : "require",
					spec,
					line: lineOf(node),
					typeOnly: false,
					names: [],
					namespace: true,
				})
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(source)
	return m
}

function bindingNames(name: ts.BindingName): string[] {
	if (ts.isIdentifier(name)) return [name.text]
	return name.elements.flatMap(element =>
		ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
	)
}

/** The file and name that finally define an export, following re-exports. */
function definition(file: string, name: string, seen = new Set<string>()): string {
	const key = `${file}#${name}`
	const m = mod(file)
	if (!m || seen.has(key)) return key
	seen.add(key)
	const local = m.exportAlias.get(name) ?? name
	const binding = m.bindings.get(local)
	if (binding && binding.name !== "*")
		return binding.file ? definition(binding.file, binding.name, seen) : `${binding.external ?? binding.unresolved}#${binding.name}`
	if (m.declared.has(local)) return `${file}#${local}`
	const re = m.reexports.get(name)
	if (re) return re.file ? definition(re.file, re.name, seen) : `${re.external ?? re.unresolved}#${re.name}`
	for (const star of m.stars) {
		if (!star.file) continue
		const found = definition(star.file, name, seen)
		const [defFile] = found.split("#")
		if (defFile !== star.file || mod(star.file)?.declared.has(name)) return found
	}
	return key
}

/** True when an identifier names a local declaration rather than the module-level binding. */
function shadowed(id: ts.Identifier): boolean {
	const name = id.text
	for (let node: ts.Node | undefined = id.parent; node && !ts.isSourceFile(node); node = node.parent) {
		if (ts.isFunctionLike(node)) {
			for (const parameter of node.parameters) if (bindingNames(parameter.name).includes(name)) return true
			if ((ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) && node.name?.text === name && node !== id.parent)
				return true
		}
		if (ts.isCatchClause(node) && node.variableDeclaration && bindingNames(node.variableDeclaration.name).includes(name))
			return true
		const statements = ts.isBlock(node) || ts.isModuleBlock(node) ? node.statements : ts.isCaseClause(node) ? node.statements : undefined
		for (const statement of statements ?? []) {
			if (ts.isVariableStatement(statement)) {
				for (const declaration of statement.declarationList.declarations)
					if (bindingNames(declaration.name).includes(name)) return true
			} else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name)
				return true
		}
		if ((ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) && node.initializer && ts.isVariableDeclarationList(node.initializer))
			for (const declaration of node.initializer.declarations)
				if (bindingNames(declaration.name).includes(name)) return true
	}
	return false
}

const RUNNERS = new Set(["bun:test", "@playwright/test"])
/** True when a module exposes `test` or `describe`, directly or through its star re-exports. */
function exposesRunner(target: Target, seen = new Set<string>()): boolean {
	if (target.external !== undefined) return RUNNERS.has(target.external)
	if (!target.file || seen.has(target.file)) return false
	seen.add(target.file)
	const m = mod(target.file)
	if (!m) return false
	if (["test", "describe"].some(name => m.declared.has(name) || m.reexports.has(name) || m.exportAlias.has(name)))
		return true
	return m.stars.some(star => exposesRunner(star, seen))
}

/** The definition a callee refers to: a local function, an import, or a namespace member. */
function resolveCallee(m: Mod, callee: ts.Expression): string | undefined {
	if (ts.isIdentifier(callee)) {
		if (shadowed(callee)) return undefined
		if (m.declared.has(callee.text)) return `${m.file}#${callee.text}`
		const binding = m.bindings.get(callee.text)
		if (!binding || binding.name === "*") return undefined
		return binding.file ? definition(binding.file, binding.name) : `${binding.external ?? binding.unresolved}#${binding.name}`
	}
	if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && !shadowed(callee.expression)) {
		const binding = m.bindings.get(callee.expression.text)
		if (binding?.name === "*" && binding.file) return definition(binding.file, callee.name.text)
	}
	return undefined
}

const testOwned = (target: Target) => /^tests\/.*\.tsx?$/.test(target.file ?? "")
/** Test-owned modules a file reaches through imports, with the chain that reaches each. */
function reach(start: string, stop: (file: string) => boolean): Map<string, string[]> {
	const found = new Map<string, string[]>([[start, [start]]])
	const queue = [start]
	while (queue.length) {
		const file = queue.shift() as string
		if (file !== start && stop(file)) continue
		for (const dep of mod(file)?.deps ?? []) {
			if (!testOwned(dep) || dep.typeOnly || found.has(dep.file as string)) continue
			found.set(dep.file as string, [...(found.get(file) ?? []), dep.file as string])
			queue.push(dep.file as string)
		}
	}
	return found
}

function walk(node: ts.Node, visit: (node: ts.Node) => void) {
	visit(node)
	ts.forEachChild(node, child => walk(child, visit))
}

// ---------------------------------------------------------------------------------------------
// Tests: every test and describe call, with its suite ancestry, options and body.

type Suite = { title: string; skipped: boolean; tags: string[]; parent?: Suite }
type Test = {
	file: string
	line: number
	title: string
	modifiers: string[]
	runtimeSkip: boolean
	tags: string[]
	annotations: { type: string; description?: string }[]
	body: ts.FunctionLikeDeclaration
	suite?: Suite
}
const SKIPPING = new Set(["skip", "fixme", "fail", "todo", "failing"])
const ALLOWED = new Set([
	"use",
	"step",
	"info",
	"slow",
	"setTimeout",
	"beforeEach",
	"afterEach",
	"beforeAll",
	"afterAll",
	"expect",
])

const running = (t: Test) => {
	if (t.runtimeSkip || t.modifiers.some(m => SKIPPING.has(m))) return false
	for (let suite = t.suite; suite; suite = suite.parent) if (suite.skipped) return false
	return true
}
/** A guard held back until its decision is restored: test.fixme or test.todo, nothing else skipping it. */
const pendingGuard = (t: Test) => {
	const skipping = t.modifiers.filter(m => SKIPPING.has(m))
	if (t.runtimeSkip || skipping.length !== 1 || !["fixme", "todo"].includes(skipping[0] as string)) return false
	for (let suite = t.suite; suite; suite = suite.parent) if (suite.skipped) return false
	return true
}
const effectiveTags = (t: Test) => {
	const tags = [...t.tags]
	for (let suite = t.suite; suite; suite = suite.parent) tags.push(...suite.tags)
	return tags
}

/** The local names this file uses for `test` (Playwright or bun) and bun's `describe`. */
function testRoots(m: Mod): Map<string, "test" | "describe"> {
	const roots = new Map<string, "test" | "describe">()
	for (const [local, binding] of m.bindings) {
		if (binding.typeOnly) continue
		const def = binding.file ? definition(binding.file, binding.name) : `${binding.external}#${binding.name}`
		const [from, name] = def.split("#")
		if (from === "bun:test" && (name === "test" || name === "it")) roots.set(local, "test")
		else if (from === "bun:test" && name === "describe") roots.set(local, "describe")
		else if (from === "@playwright/test" && name === "test") roots.set(local, "test")
		else if (from?.startsWith("tests/") && name === "test") roots.set(local, "test")
	}
	return roots
}

function readOptions(file: string, node: ts.Expression | undefined) {
	const out = { tags: [] as string[], annotations: [] as Test["annotations"] }
	if (!node) return out
	if (!ts.isObjectLiteralExpression(node)) {
		report(file, "pass test options as an object literal, so tags and annotations can be read", lineOf(node))
		return out
	}
	for (const property of node.properties) {
		if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
			report(file, "write test options as plain `key: value` properties", lineOf(property))
			continue
		}
		const values = ts.isArrayLiteralExpression(property.initializer)
			? [...property.initializer.elements]
			: [property.initializer]
		if (property.name.text === "tag") {
			for (const value of values) {
				const tag = literalText(value)
				if (tag === undefined) report(file, "a tag must be a literal string such as \"@motion\"", lineOf(value))
				else out.tags.push(tag)
			}
		} else if (property.name.text === "annotation") {
			for (const value of values) {
				const fields = new Map<string, string | undefined>()
				if (ts.isObjectLiteralExpression(value))
					for (const field of value.properties)
						if (ts.isPropertyAssignment(field) && ts.isIdentifier(field.name))
							fields.set(field.name.text, literalText(field.initializer))
				const type = fields.get("type")
				if (type === undefined) report(file, "an annotation must be { type: \"...\", description: \"...\" } with literal strings", lineOf(value))
				else out.annotations.push({ type, description: fields.get("description") })
			}
		}
	}
	return out
}

function discover(file: string): Test[] {
	const m = mod(file) as Mod
	const roots = testRoots(m)
	const tests: Test[] = []
	const fileSuite: Suite = { title: "", skipped: false, tags: [] }
	const fail = (node: ts.Node, message: string) => report(file, message, lineOf(node))

	// Tests register only as statements of the module or of a describe callback, so the checker
	// counts exactly the tests that run: not ones inside helpers, loops or conditionals.
	const placed = (call: ts.CallExpression, container: ts.Node) => {
		if (ts.isArrowFunction(container) && container.body === call) return true
		const statement = call.parent
		if (!ts.isExpressionStatement(statement)) return false
		if (ts.isSourceFile(container)) return statement.parent === container
		return ts.isFunctionLike(container) && "body" in container && container.body === statement.parent
	}
	for (const statement of m.source.statements) {
		const named = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined
		if (!named || !ts.isNamespaceImport(named)) continue
		const binding = m.bindings.get(named.name.text)
		if (binding && exposesRunner(binding))
			fail(statement, `import test by name (import { test } from ...), not as a namespace; the checker reads tests through their own name`)
	}

	const visit = (node: ts.Node, suite: Suite, inTest: Test | undefined, container: ts.Node = m.source) => {
		// A test root used as a value would declare tests the checker cannot see.
		if (ts.isIdentifier(node) && roots.has(node.text) && !shadowed(node)) {
			const parent = node.parent
			const used =
				(ts.isCallExpression(parent) && parent.expression === node) ||
				(ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
				// A member name such as /x/.test(value) is not the imported test.
				(ts.isPropertyAccessExpression(parent) && parent.name === node) ||
				ts.isImportSpecifier(parent) ||
				ts.isImportClause(parent)
			if (!used) fail(node, `use ${node.text}(...) directly; the checker cannot follow it through a variable`)
		}
		if (ts.isCallExpression(node)) {
			const path: string[] = []
			let callee: ts.Expression = node.expression
			while (ts.isPropertyAccessExpression(callee)) {
				path.unshift(callee.name.text)
				callee = callee.expression
			}
			const role = ts.isIdentifier(callee) && !shadowed(callee) ? roots.get(callee.text) : undefined
			if (role) {
				const call = node
				const head = role === "describe" ? "describe" : path[0]
				const rest = role === "describe" ? path : path.slice(1)
				const titleArg = call.arguments[0]
				const fn = call.arguments.at(-1)
				const inline = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? fn : undefined
				// test.skip(title, fn) declares a test; test.skip(condition, reason) skips at run time.
				const declaring =
					inline !== undefined &&
					call.arguments.length >= 2 &&
					!(titleArg && (ts.isArrowFunction(titleArg) || ts.isFunctionExpression(titleArg)))

				if (head === "describe") {
					if (rest[0] === "configure" && rest.length === 1) return walkArgs(call, suite, inTest, container)
					if (!rest.every(r => ["only", "skip", "fixme", "serial", "parallel", "todo"].includes(r)))
						return fail(call, `unsupported describe form ${callee.getText()}.${path.join(".")}; use describe(title, fn)`)
					if (rest.includes("only")) fail(call, "remove .only")
					const title = literalText(titleArg)
					if (title === undefined) fail(call, "a describe title must be a literal string")
					if (!inline) return fail(call, "a describe callback must be an inline function")
					const options = readOptions(file, call.arguments.length === 3 ? call.arguments[1] : undefined)
					const child: Suite = {
						title: title ?? "",
						skipped: rest.some(r => SKIPPING.has(r)),
						tags: options.tags,
						parent: suite,
					}
					if (title !== undefined) checkSuiteTitle(file, title, lineOf(call))
					if (!placed(call, container))
						fail(call, "declare describe at the top level or directly inside another describe, not inside a function, loop or condition")
					return visit(inline.body, child, undefined, inline)
				}
				if (head === undefined || (SKIPPING.has(head) && declaring) || (head === "only" && declaring)) {
					if (rest.length) return fail(call, `unsupported test form ${callee.getText()}.${path.join(".")}`)
					if (head === "only") fail(call, "remove .only")
					if (inTest) fail(call, "declare tests at the top level or inside describe, not inside another test")
					else if (!placed(call, container))
						fail(call, "declare tests at the top level or directly inside a describe, not inside a function, loop or condition; such a test may never register")
					const title = literalText(titleArg)
					if (title === undefined)
						fail(call, "a test title must be one literal string; do not build it from variables, concatenation or templates")
					if (!inline) return fail(call, "a test body must be an inline function")
					const options = readOptions(file, call.arguments.length === 3 ? call.arguments[1] : undefined)
					const test: Test = {
						file,
						line: lineOf(call),
						title: title ?? "",
						modifiers: head ? [head] : [],
						runtimeSkip: false,
						tags: options.tags,
						annotations: options.annotations,
						body: inline,
						suite: suite === fileSuite ? undefined : suite,
					}
					if (title !== undefined) tests.push(test)
					return visit(inline.body, suite, test)
				}
				if (SKIPPING.has(head)) {
					// test.skip(condition) and friends: skip the enclosing test, describe or file.
					if (inTest) inTest.runtimeSkip = true
					else suite.skipped = true
					return walkArgs(call, suite, inTest, container)
				}
				if (ALLOWED.has(head) && rest.length === 0) return walkArgs(call, suite, inTest, container)
				if (head === "describe") return
				return fail(call, `unsupported test form ${callee.getText()}.${path.join(".")}; declare tests with test(title, fn)`)
			}
		}
		ts.forEachChild(node, child => visit(child, suite, inTest, container))
	}
	const walkArgs = (call: ts.CallExpression, suite: Suite, inTest: Test | undefined, container: ts.Node) => {
		for (const argument of call.arguments) visit(argument, suite, inTest, container)
	}
	visit(m.source, fileSuite, undefined)
	// Tests registered before a later file-level skip call are skipped too, as in the runners.
	for (const test of tests) if (!test.suite && fileSuite.skipped) test.runtimeSkip = true
	return tests
}

function checkSuiteTitle(file: string, title: string, line: number) {
	if (/@\w/.test(title)) report(file, `tags go in the describe's options, not its title: "${title}"`, line)
	if (/\[|\]|\([A-Z]+-\d+\)/.test(title))
		report(file, `describe titles carry no bracketed codes; a decision id ends its test's own title: "${title}"`, line)
}

// ---------------------------------------------------------------------------------------------
// What the new suite calls: frame samplers and functions that take a selector.

const NEW_TESTS = NEW_FILES.flatMap(discover)
// The new suite's files and the test helpers they reach, minus the audited internals.
const SCANNED = [...new Set(NEW_FILES.flatMap(file => [...reach(file, f => f in AUDITED).keys()]))].filter(
	file => !(file in AUDITED),
)

// Every exported function of a frame-sampler module is a sampler.
const samplers = new Set(
	[MOTION, PAINTED].flatMap(file =>
		[...(mod(file)?.functions.keys() ?? [])]
			.filter(name => {
				const fn = mod(file)?.functions.get(name)
				return fn && (hasExport(fn) || hasExport(fn.parent?.parent?.parent ?? fn))
			})
			.map(name => `${file}#${name}`),
	),
)
const selectorHelpers = new Map<string, Set<number>>()

const callsIn = (node: ts.Node) => {
	const calls: ts.CallExpression[] = []
	walk(node, n => {
		if (ts.isCallExpression(n)) calls.push(n)
	})
	return calls
}
const innermostFunction = (node: ts.Node) => {
	for (let n = node.parent; n; n = n.parent) if (ts.isFunctionLike(n)) return n
	return undefined
}
/** The index of the enclosing function's parameter this identifier refers to, if any. */
function parameterIndex(id: ts.Identifier, fn: ts.FunctionLikeDeclaration): number {
	for (let n: ts.Node | undefined = id.parent; n && n !== fn; n = n.parent)
		if (ts.isFunctionLike(n) && n.parameters.some(p => bindingNames(p.name).includes(id.text))) return -1
	return fn.parameters.findIndex(p => ts.isIdentifier(p.name) && p.name.text === id.text)
}
function selectorArguments(m: Mod, call: ts.CallExpression): ts.Expression[] {
	const out: ts.Expression[] = []
	if (ts.isPropertyAccessExpression(call.expression) && SELECTOR_METHODS.has(call.expression.name.text) && call.arguments[0])
		out.push(call.arguments[0])
	const def = resolveCallee(m, call.expression)
	for (const index of (def ? selectorHelpers.get(def) : undefined) ?? []) if (call.arguments[index]) out.push(call.arguments[index])
	return out
}

// Helpers that sample frames or forward a selector, found by following calls to a fixed point.
for (let changed = true; changed; ) {
	changed = false
	for (const file of SCANNED) {
		const m = mod(file) as Mod
		for (const [name, fn] of m.functions) {
			const key = `${file}#${name}`
			const calls = callsIn(fn)
			if (!samplers.has(key) && calls.some(call => samplers.has(resolveCallee(m, call.expression) ?? ""))) {
				samplers.add(key)
				changed = true
			}
			for (const call of calls)
				for (const argument of selectorArguments(m, call)) {
					if (!ts.isIdentifier(argument) || innermostFunction(call) !== fn) continue
					const index = parameterIndex(argument, fn)
					const known = selectorHelpers.get(key) ?? new Set()
					if (index >= 0 && !known.has(index)) {
						selectorHelpers.set(key, known.add(index))
						changed = true
					}
				}
		}
	}
}

// ---------------------------------------------------------------------------------------------

const checks: Record<string, () => void> = {
	guards() {
		const register = "docs/decisions.md"
		const text = read(register)
		const decisions = new Map<string, { guard: string; broken: boolean; line: number }>()
		for (const match of text.matchAll(/^- \*\*(D-\d{3})\*\* .*\*([^*]*); ([a-z ]+)\.\*$/gm)) {
			decisions.set(match[1] as string, {
				guard: match[3] as string,
				broken: (match[2] as string).startsWith("broken"),
				line: text.slice(0, match.index).split("\n").length,
			})
		}
		if (decisions.size === 0) report(register, "no decision lines found; the format changed")
		const guards = new Map<string, Test[]>()
		for (const t of NEW_TESTS) {
			const id = t.title.match(/\((D-\d{3})\)$/)?.[1]
			if (!id) continue
			const decision = decisions.get(id)
			if (decision?.broken) {
				if (running(t))
					report(
						t.file,
						`${id} is broken, to restore in ${register}:${decision.line}; mark its guard test.fixme (test.todo in bun) until the code is restored, then change the status there`,
						t.line,
					)
				else if (!pendingGuard(t))
					report(t.file, `${id} is broken, to restore; its guard must be a plain test.fixme (test.todo in bun), not skipped or expected to fail`, t.line)
			} else if (!running(t)) {
				report(t.file, `${id}: a skipped, fixme or expected-failure test guards nothing; make it run or drop the id`, t.line)
				continue
			}
			guards.set(id, [...(guards.get(id) ?? []), t])
		}
		for (const [id, tests] of guards) {
			const decision = decisions.get(id)
			const where = tests.map(t => `${t.file}:${t.line}`).join(", ")
			if (!decision) {
				for (const t of tests) report(t.file, `${id} is not in ${register}; fix the id or add the decision`, t.line)
				continue
			}
			if (tests.length > 1)
				for (const t of tests) report(t.file, `${id} has ${tests.length} guard tests (${where}); keep one`, t.line)
			const want = { "browser test": ".e2e.ts", "domain test": ".test.ts" }[decision.guard]
			for (const t of tests) {
				if (!want)
					report(
						t.file,
						`${id} is guarded by ${decision.guard} in ${register}:${decision.line}; drop the id from this title or change the guard there`,
						t.line,
					)
				else if (!t.file.endsWith(want))
					report(t.file, `${id} is guarded by a ${decision.guard} (${register}:${decision.line}); move this test to a ${want} file`, t.line)
			}
		}
		const plugins = files("lint/*.grit")
		// A plugin counts only when it sits in a `plugins` array, at the top or in an override.
		let biome: { plugins?: unknown; overrides?: { plugins?: unknown }[] } = {}
		try {
			if (isFile("biome.json")) biome = JSON.parse(read("biome.json"))
		} catch {}
		const wired = new Set(
			[biome.plugins, ...(biome.overrides ?? []).map(override => override.plugins)]
				.flatMap(list => (Array.isArray(list) ? list : []))
				.filter((entry): entry is string => typeof entry === "string"),
		)
		for (const [id, { guard, line }] of decisions) {
			if (guard !== "lint rule") continue
			const plugin = plugins.find(file => read(file).includes(`(${id})`))
			if (!plugin) report(register, `${id} is guarded by a lint rule but no plugin in lint/ has a message ending with (${id}); add lint/${id}.grit`, line)
			else if (!wired.has(`./${plugin}`)) report("biome.json", `${plugin} guards ${id} but no override lists it under plugins; wire it in biome.json`)
		}
		for (const [id, { guard, broken, line }] of decisions) {
			if (guards.has(id) || !["browser test", "domain test"].includes(guard)) continue
			const folder = guard === "browser test" ? "tests/features" : "tests/logic"
			const kind = broken ? "test.fixme (test.todo in bun)" : "running test"
			report(register, `${id} is guarded by a ${guard} but no ${kind} title ends with (${id}); add one in ${folder}`, line)
		}
	},

	titles() {
		for (const t of NEW_TESTS) {
			const withoutId = t.title.replace(/ \(D-\d{3}\)$/, "")
			if (!/^[^:]+: \S/.test(withoutId)) report(t.file, `title must read "<subject>: <behaviour>": "${t.title}"`, t.line)
			if (/@\w/.test(t.title)) report(t.file, `tags go in the test's options ({ tag: "@motion" }), not its title: "${t.title}"`, t.line)
			if (/\[|\]|\([A-Z]+-\d+\)/.test(withoutId))
				report(t.file, `title carries a bracketed code; only a trailing decision id is allowed: "${t.title}"`, t.line)
		}
	},

	selectors() {
		for (const file of SCANNED) {
			const m = mod(file) as Mod
			walk(m.source, node => {
				// x.name and x["name"] are the same member.
				const member = ts.isPropertyAccessExpression(node)
					? node.name.text
					: ts.isElementAccessExpression(node)
						? literalText(node.argumentExpression)
						: undefined
				if (member === "getByTestId") report(file, "finds elements by a test id; use getByRole, getByLabel or getByText", lineOf(node))
				if (["className", "classList", "dataset", "getElementsByClassName"].includes(member ?? ""))
					report(file, `reads ${member}; find and assert by role, label and text`, lineOf(node))
				if (member === "getElementsByTagName")
					report(file, "finds elements by tag name, which is DOM shape; use getByRole, getByLabel or getByText", lineOf(node))
				if (member === "links" && /(^|\.)document$/.test((node as ts.PropertyAccessExpression | ts.ElementAccessExpression).expression.getText()))
					report(file, "reads document.links, which is DOM shape; use getByRole(\"link\", { name })", lineOf(node))
				if (!ts.isCallExpression(node)) return
				const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ""
				const attribute = literalText(node.arguments[0])
				if (method === "toHaveClass") report(file, "asserts a CSS class; assert what the user sees", lineOf(node))
				if (["toHaveAttribute", "getAttribute", "hasAttribute"].includes(method) && attribute && /^(data-|class$|style$)/.test(attribute))
					report(file, `reads the ${attribute} attribute; assert roles, ARIA state or visible text`, lineOf(node))
				for (const argument of selectorArguments(m, node)) {
					const selector = literalText(argument)
					const fn = innermostFunction(node)
					const forwarded =
						ts.isIdentifier(argument) &&
						fn &&
						[...m.functions].some(([name, f]) => f === fn && selectorHelpers.get(`${file}#${name}`)?.has(parameterIndex(argument, fn)))
					if (forwarded) continue
					if (selector === undefined)
						report(file, "pass a literal ARIA selector such as '[role=\"dialog\"]', or use getByRole", lineOf(argument))
					else if (!ARIA.test(selector))
						report(file, `selector "${selector}" is not an ARIA attribute selector; use getByRole, getByLabel or getByText`, lineOf(argument))
				}
			})
		}
	},

	motion() {
		for (const file of NEW_FILES.filter(f => f.startsWith("tests/features/"))) {
			const m = mod(file) as Mod
			const tests = NEW_TESTS.filter(t => t.file === file)
			const helpers = new Set<ts.Node>(m.functions.values())
			// A call inside one of the file's own top-level helpers is part of a definition: the
			// fixed point above made that helper a sampler, so the tests calling it are checked.
			const inHelper = (node: ts.Node) => {
				for (let n = node.parent; n; n = n.parent) if (helpers.has(n)) return true
				return false
			}
			for (const call of callsIn(m.source)) {
				if (!samplers.has(resolveCallee(m, call.expression) ?? "")) continue
				const owner = tests.find(t => t.body.pos <= call.pos && call.end <= t.body.end)
				if (!owner && inHelper(call)) continue
				if (!owner) report(file, "sample frames inside a @motion test, not in a hook or at the top level", lineOf(call))
				else if (!effectiveTags(owner).includes("@motion"))
					report(file, `"${owner.title}" samples animation frames; tag it { tag: "@motion" }`, owner.line)
			}
			// A sampler passed as a value (to test.step, a hook or anything else) runs where the
			// checker cannot follow it; only a direct call is checked against its test's tags.
			walk(m.source, node => {
				const reference = ts.isIdentifier(node)
					? !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
					: ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
				if (!reference) return
				const parent = node.parent
				if (ts.isCallExpression(parent) && parent.expression === node) return
				if (ts.isIdentifier(node) && ts.isPropertyAccessExpression(parent) && parent.expression === node) return
				if (
					ts.isImportSpecifier(parent) ||
					ts.isImportClause(parent) ||
					ts.isNamespaceImport(parent) ||
					ts.isExportSpecifier(parent) ||
					// Names that declare a helper or label an object key are not uses of the sampler.
					((ts.isFunctionDeclaration(parent) ||
						ts.isFunctionExpression(parent) ||
						ts.isVariableDeclaration(parent) ||
						ts.isPropertyAssignment(parent)) &&
						parent.name === node)
				)
					return
				if (samplers.has(resolveCallee(m, node as ts.Expression) ?? ""))
					report(file, "call a frame sampler directly inside a @motion test (await close(page)); do not pass it to test.step, a hook or another function", lineOf(node))
			})
		}
	},

	imports() {
		const logicReach = new Set(
			NEW_FILES.filter(f => f.startsWith("tests/logic/")).flatMap(file => [
				...reach(file, f => ADAPTERS.has(f) || f in AUDITED).keys(),
			]),
		)
		for (const file of SCANNED) {
			const m = mod(file) as Mod
			for (const dep of m.deps) {
				if (dep.kind === "dynamic" || dep.kind === "require") {
					report(file, `${dep.kind === "require" ? "require" : "import"}(${dep.spec}): use a static import so the checker sees what is used`, dep.line)
					continue
				}
				if (dep.unresolved) {
					report(file, `${dep.spec} resolves to no file`, dep.line)
					continue
				}
				if (!logicReach.has(file) || ADAPTERS.has(file) || dep.typeOnly || !dep.file?.startsWith("src/")) continue
				if (dep.namespace) {
					report(file, `import named functions from ${dep.spec}, not the whole module, so they can be checked against the stable list`, dep.line)
					continue
				}
				for (const { name, typeOnly } of dep.names) {
					if (typeOnly) continue
					const [defFile = "", defName = ""] = definition(dep.file, name).split("#")
					if (defFile.startsWith("src/data/") && !DATA_SEAMS.has(defFile))
						report(file, `${name} comes from ${defFile}, not a frozen seam; seed with tests/support/database.ts`, dep.line)
					if (defFile.startsWith("src/logic/") && !STABLE.has(defName))
						report(
							file,
							`${defName} (${defFile}) is not in the stable logic list; test through a stable function, or through tests/support/record-writes.ts or import-statements.ts`,
							dep.line,
						)
				}
			}
		}
	},

	groups() {
		const ci = ".github/workflows/ci.yml"
		const workflow = YAML.parse(read(ci)) as {
			jobs: Record<string, { strategy?: { matrix?: { include?: { group: string; files: string }[] } } }>
		}
		// Every browser file runs its plain tests in one core group. A file with @motion tests also
		// runs them, one at a time, in one animations group; a file without any has nothing to run
		// there, and Playwright fails a group that selects no test.
		const motionFiles = new Set(NEW_TESTS.filter(t => effectiveTags(t).includes("@motion")).map(t => t.file))
		const tiers = {
			"core-group": BROWSER,
			"animations-group": BROWSER.filter(file => motionFiles.has(file)),
		}
		for (const [job, expected] of Object.entries(tiers)) {
			const owners = new Map<string, string[]>()
			for (const { group, files: filters } of workflow.jobs[job]?.strategy?.matrix?.include ?? []) {
				for (const filter of filters.split(/\s+/).filter(Boolean)) {
					const pattern = new RegExp(filter)
					const matched = BROWSER.filter(file => pattern.test(file))
					if (!matched.length) report(ci, `${job} group ${group}: ${filter} matches no test file`)
					for (const file of matched) {
						if (!expected.includes(file))
							report(ci, `${job} group ${group}: ${filter} matches ${file}, which has no @motion test to run in an animations group`)
						owners.set(file, [...(owners.get(file) ?? []), group])
					}
				}
			}
			for (const file of expected) {
				const groups = owners.get(file) ?? []
				if (groups.length !== 1)
					report(ci, `${file} runs in ${groups.length ? `${job} groups ${groups.join(" and ")}` : `no ${job} group`}; list it in exactly one`)
			}
		}
	},

	proofs() {
		const register = read("docs/decisions.md")
		// <id>, then kebab-case words naming what the patch breaks; a last word "control" marks a
		// patch the guard must survive. "behaviour" proofs have no id, so they need the words.
		const name = /^(?:(D-\d{3}|B[BD]-\d{3})(-[a-z0-9]+)*|behaviour(-[a-z0-9]+)+)\.diff$/
		for (const file of files("tests/proofs/*")) {
			const base = file.slice("tests/proofs/".length)
			const match = base.match(name)
			if (!match) {
				report(
					file,
					"name a proof <id>.diff, <id>-<what it breaks>.diff or <id>-control.diff, with a decision id (D-NNN), a behaviour id (BB-NNN, BD-NNN) or behaviour-<what it breaks>.diff; words are lowercase and joined by hyphens",
				)
				continue
			}
			const id = match[1]
			if (id?.startsWith("D-") && !register.includes(`**${id}**`))
				report(file, `${id} is not in docs/decisions.md; rename the proof or drop it`)
			const paths = [...read(file).matchAll(/^(?:---|\+\+\+) [ab]\/(\S+)/gm)].map(([, path]) => path ?? "")
			if (!paths.length) report(file, "this is not a patch; write it with git diff")
			for (const path of new Set(paths))
				if (path.startsWith("tests/")) report(file, `the patch changes ${path}; a proof breaks app code, never the tests`)
			if (!paths.length) continue
			// A proof the code has outgrown proves nothing: prove-red could not apply it.
			const apply = Bun.spawnSync(["git", "apply", "--check", file], { cwd: ROOT, stdout: "ignore", stderr: "pipe" })
			if (apply.exitCode !== 0)
				report(file, `the patch no longer applies to the working tree; rebuild it against today's code (git apply --check: ${apply.stderr.toString().trim().replaceAll("\n", " | ")})`)
		}
	},

	pages() {
		// The static content pages stay server components; every other route is interactive.
		const SERVER_PAGES = new Set(["app/privacy/page.tsx", "app/terms/page.tsx"])
		for (const file of files("app/**/page.tsx")) {
			const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
			// A directive is a string statement in the prologue: the statements before the first import.
			const prologue = []
			for (const statement of source.statements) {
				if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
				prologue.push(statement.expression.text)
			}
			const directive = prologue.includes("use client")
			if (SERVER_PAGES.has(file) && directive)
				report(file, 'a static content page is a server component: remove "use client"', 1)
			else if (!SERVER_PAGES.has(file) && !directive)
				report(file, 'an interactive page starts with "use client" (AGENTS.md: static content pages are the only server components)', 1)

			// The default export, found as a declaration, an expression, or an identifier declared here.
			const hasDefault = (node: ts.Node) =>
				ts.canHaveModifiers(node) &&
				(ts.getModifiers(node) ?? []).some(m => m.kind === ts.SyntaxKind.DefaultKeyword)
			const declared = (name: string): ts.FunctionLikeDeclaration | undefined => {
				for (const statement of source.statements) {
					if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement
					if (!ts.isVariableStatement(statement)) continue
					for (const d of statement.declarationList.declarations) {
						const init = d.initializer
						if (ts.isIdentifier(d.name) && d.name.text === name && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return init
					}
				}
				return undefined
			}
			let page: ts.FunctionLikeDeclaration | undefined
			for (const statement of source.statements) {
				if (ts.isFunctionDeclaration(statement) && hasDefault(statement)) page = statement
				else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
					const e = statement.expression
					if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) page = e
					else if (ts.isIdentifier(e)) page = declared(e.text)
				}
			}
			if (!page) {
				report(file, "the default export is not a function this check can read; export the page as `export default function Name() {}`", 1)
				continue
			}
			const line = source.getLineAndCharacterOfPosition(page.getStart(source)).line + 1
			const [first, ...rest] = page.parameters
			// `{ params }` (or `{ params: renamed }`) and nothing else: pages take no data props.
			const onlyParams =
				first &&
				!rest.length &&
				ts.isObjectBindingPattern(first.name) &&
				first.name.elements.length === 1 &&
				!first.name.elements[0]?.dotDotDotToken &&
				(first.name.elements[0]?.propertyName ?? first.name.elements[0]?.name)?.getText(source) === "params"
			if (first && !onlyParams)
				report(file, "a page takes no props except a dynamic route's `{ params }`; read filters and pagination from the URL search params", line)
		}
	},

	modals() {
		const owners = [...files("src/**/*.tsx"), ...files("app/**/*.tsx")].filter(
			file => !file.startsWith("src/components/ui/") && /<(?:Dialog|Sheet|AlertDialog)\b/.test(read(file)),
		)
		const covered = new Set<string>()
		for (const t of NEW_TESTS.filter(t => t.file.startsWith("tests/features/"))) {
			const m = mod(t.file) as Mod
			for (const { type, description: source } of t.annotations) {
				if (type !== "modal") continue
				if (!source || !owners.includes(source)) {
					report(t.file, `${source} renders no Dialog, Sheet or AlertDialog; fix the modal annotation`, t.line)
					continue
				}
				// An awaited call that is itself a statement of the test body, so it runs whenever the
				// test does: not in a callback, a branch, a loop or a helper.
				const body = t.body.body
				const statements = body && ts.isBlock(body) ? body.statements : []
				const awaited = statements.some(
					statement =>
						ts.isExpressionStatement(statement) &&
						ts.isAwaitExpression(statement.expression) &&
						ts.isCallExpression(statement.expression.expression) &&
						resolveCallee(m, statement.expression.expression.expression) === MODAL_MOTION,
				)
				if (!running(t)) report(t.file, `a skipped test does not cover ${source}`, t.line)
				else if (!effectiveTags(t).includes("@motion")) report(t.file, `the test covering ${source} must be tagged @motion`, t.line)
				else if (!awaited)
					report(t.file, `the test annotated as covering ${source} must await expectModalMotion from tests/support/modal-motion as a statement of its own body, outside any branch, loop or callback`, t.line)
				else covered.add(source)
			}
		}
		for (const source of owners.filter(source => !covered.has(source)))
			report(
				source,
				`no test opens and closes this modal with and without motion; add one in tests/features tagged @motion, annotated { type: "modal", description: "${source}" }, that awaits expectModalMotion`,
			)
	},
}

// The logic functions Phase 3 keeps (research architecture-v2 §4, ruling D10). tests/logic
// imports only these from src/logic, plus db and the backup functions from src/data.
const STABLE = new Set(
	`listRecords getRecord deleteRecord recordCompletions parseRecordFilters ConflictError enrichRecords
	resolveRecordChoices pendingStatementIds tallyAllocations isIncompleteRecord incompleteBadges inferRecordDatetime
	listStatements getStatement parseStatementFilters createPendingStatement updatePendingStatement
	deletePendingStatement replacePendingStatement replacementCandidates suggestedReplacementCounts
	replacementReview tallyStatementAllocations hasAllocable enrichStatement compareStatements maskDescription
	unmaskDescription replacementReason replacementComparison ensureCanReplace
	duplicateGroups duplicateStatementIds dismissedDuplicatePairs dismissDuplicatePair restoreDuplicatePair
	duplicateReview fixDuplicates allocationOutcome pairKey
	listAccounts getAccount updateAccount ensureAccount
	listBudgets getBudget createBudget updateBudget deleteBudget attachBudgetRecords detachBudgetRecords
	budgetProgress budgetSpent budgetCategorySpending
	listMonthlyBudgets upsertMonthlyBudget getMonthlyBudgetAmountSource defaultAmountFor
	getDashboardView getMonthlyRecords parseMonthlyFilters monthStart BREAKDOWN_MONTHS contribution summarize
	compareRecords
	listCategories createCategory updateCategory deleteCategory listCategoryIconNames listLocationTree
	loadLocations getSettings updateSettings
	listStatementRules saveStatementRule setStatementRuleEnabled deleteStatementRule previewStatementRule
	statementRecommendations recommendationAutofill matchesStatement conditionPattern
	prepareSuggestions recordSuggestions similarStatements suggestedStatementRules suggestionAccuracy
	DEFAULT_WEIGHTS descriptionSimilarity descriptionTokens SAME_ACTIVITY
	syncDrive pushDrive pullDrive disconnectDriveSync driveStatus getSyncSnapshot subscribeSync
	takePendingDriveRedirect isAuthRedirect driveVaultProven
	subscribeSyncEvents syncPresentation runManualDrive setSyncPaused startAutoSync resetSyncDisplay importWorkspace
	clearWorkspace loadDemoWorkspace countWorkspaceRows hasWorkspaceActivity
	paginateItems parsePage parsePageSize PAGE_SIZES MAX_PAGE_SIZE parseFilters rawParams presentParams
	clearParams countFilters RECORD_FILTERS STATEMENT_FILTERS ALLOCATOR_FILTERS MONTHLY_FILTERS
	ValidationError deleteFailureMessage`.split(/\s+/),
)

const selected = only.length ? only : Object.keys(checks)
for (const name of selected) {
	const check = checks[name]
	if (!check) {
		console.error(`No check named ${name}. Checks: ${Object.keys(checks).join(", ")}`)
		process.exit(2)
	}
	check()
}

const show = (p: Problem) => `${p.file}${p.line ? `:${p.line}` : ""}: ${p.message}`
for (const p of problems) console.error(show(p))
console.log(
	problems.length
		? `\n${problems.length} problem(s) in ${selected.join(", ")}.`
		: `${selected.join(", ")}: ok (${NEW_TESTS.length} tests, ${BROWSER.length} browser files).`,
)
process.exit(problems.length ? 1 : 0)
