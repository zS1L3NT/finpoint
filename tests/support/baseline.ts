import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

export function read(path: string, rev?: string): ts.SourceFile {
	const text = rev
		? execFileSync("git", ["show", `${rev}:${path}`], { cwd: ROOT, encoding: "utf8" })
		: readFileSync(join(ROOT, path), "utf8")
	return ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)
}

export function js(code: string): string {
	return ts.transpileModule(code, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
	}).outputText
}

export function run<T>(code: string, ...args: [string, unknown][]): T {
	return new Function(...args.map(a => a[0]), js(code))(...args.map(a => a[1]))
}

export function assertLocalCompiler(): void {
	const path = createRequire(join(ROOT, "package.json")).resolve("typescript")
	if (!path.startsWith(join(ROOT, "node_modules")))
		throw new Error(`typescript loads from ${path}.`)
}
