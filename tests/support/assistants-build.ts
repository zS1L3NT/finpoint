// The production bundle as it is built where MCP_TOKEN_KEY is set, which shows what the site as it ships
// hides. It is built from a copy of the app inside `.next`, once for each state of the app's files.
import { execFile } from "node:child_process"
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { SITE_KEY } from "./mcp-site"
import { CHECKOUT, staleBuildInput } from "./servers"

const COPY = join(CHECKOUT, ".next", "assistants-site")
const LOCK = join(CHECKOUT, ".next", "assistants-site-lock")
const DONE = join(COPY, "done")
const ABANDONED_MS = 180_000
const INPUTS = [
	"app",
	"src",
	"public",
	"next.config.ts",
	"proxy.ts",
	"postcss.config.mjs",
	"tsconfig.json",
	"package.json",
]

const isCurrent = () => existsSync(DONE) && !staleBuildInput(CHECKOUT, DONE)

/** Takes the lock, or says that another worker holds it. */
function isFirst() {
	const isAbandoned = existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs > ABANDONED_MS
	if (isAbandoned) rmSync(LOCK, { recursive: true, force: true })
	try {
		mkdirSync(LOCK)
		return true
	} catch {
		return false
	}
}

/** The folder to serve it from. */
export async function assistantsBuild() {
	while (!isCurrent()) {
		if (!isFirst()) {
			await new Promise(resolve => setTimeout(resolve, 250))
			continue
		}
		try {
			if (isCurrent()) break
			rmSync(COPY, { recursive: true, force: true })
			for (const input of INPUTS)
				cpSync(join(CHECKOUT, input), join(COPY, input), { recursive: true })
			await promisify(execFile)(
				process.execPath,
				[join(CHECKOUT, "node_modules/next/dist/bin/next"), "build"],
				{ cwd: COPY, env: { ...process.env, MCP_TOKEN_KEY: SITE_KEY } },
			)
			writeFileSync(DONE, "")
		} finally {
			rmSync(LOCK, { recursive: true, force: true })
		}
	}
	return COPY
}
