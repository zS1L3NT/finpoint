import React from "react"
import ts from "typescript"
import { read } from "./baseline"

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
