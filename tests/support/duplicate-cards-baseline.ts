// Records the highlighted duplicate-card descriptions of main at 9dd240df.
// Run with --rev <sha> to read from git; --check compares bytes without rewriting the recording.
// It replays the descriptions already in the recording, so a new card is added there first.
// The committed recording keeps the domain test independent of git history: CI checkouts are shallow.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import React from "react"
import ts from "typescript"
import { assertLocalCompiler, ROOT, read } from "./baseline"

const FILE = "tests/logic/duplicate-cards.base.json"
export type Recording = { descriptions: string[]; output: unknown }[]

export const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

export function highlights(rev?: string): (descriptions: string[]) => unknown {
	const source = read("app/allocator/duplicates/page.tsx", rev)
	const name = rev ? "highlightDifferences" : "highlightDescriptions"
	const fn = source.statements.find(
		node => ts.isFunctionDeclaration(node) && node.name?.text === name,
	)
	if (!fn) throw new Error(`Missing ${name}`)
	const code = ts.transpileModule(fn.getText(source), {
		compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
	}).outputText
	const run = new Function("React", `${code}; return ${name}`)(React)
	return descriptions =>
		rev ? descriptions.map(description => run(description, descriptions)) : run(descriptions)
}

if (import.meta.main) {
	assertLocalCompiler()
	const args = process.argv.slice(2)
	const highlight = highlights(
		args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined,
	)
	const committed = readFileSync(join(ROOT, FILE), "utf8")
	const rows = (JSON.parse(committed) as Recording).map(({ descriptions }) =>
		JSON.stringify({ descriptions, output: plain(highlight(descriptions)) }),
	)
	const text = `[\n${rows.map(row => `\t${row}`).join(",\n")}\n]\n`
	if (!args.includes("--check")) writeFileSync(join(ROOT, FILE), text)
	else if (committed !== text) throw new Error("Duplicate cards baseline differs")
	console.log(`${rows.length} distinct cards`)
}
