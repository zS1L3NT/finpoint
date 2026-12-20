// The baseline for the learned Record suggestions (perf 02). Run `bun tests/support/suggestions-baseline.ts
// --rev dfc4e416` to write `tests/logic/suggestions.base.json` from the sources at that commit, read
// from git. Without `--rev` it records this checkout, which is how a new answer is accepted on purpose.
// `--check` regenerates in memory and fails when the committed file differs.
//
// The old sources run unchanged in a scratch copy of the commit (`git archive`, with this checkout's
// node_modules linked in), asked by `suggestions-recorder.ts` the questions `suggestions-recording.ts`
// holds; the domain test asks the new code the same questions and holds it to each answer.
import { execFileSync, spawnSync } from "node:child_process"
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { ROOT } from "./baseline"
import { BASE_FILE } from "./suggestions-recording"

const SUPPORT = ["suggestions-recording.ts", "suggestions-recorder.ts"]

function fail(message: string): never {
	throw new Error(message)
}

/** The recording of the sources at `rev`, or of this checkout when there is none. */
export function generate(rev?: string): string {
	const scratch = mkdtempSync(join(tmpdir(), "finpoint-suggestions-"))
	try {
		if (rev) {
			const archive = execFileSync(
				"git",
				["archive", rev, "src", "tests/fixtures", "tsconfig.json", "package.json"],
				{ cwd: ROOT, maxBuffer: 1 << 28 },
			)
			execFileSync("tar", ["-x", "-C", scratch], { input: archive })
		} else {
			mkdirSync(join(scratch, "tests"))
			for (const path of ["src", "tests/fixtures", "tsconfig.json", "package.json"])
				execFileSync("cp", ["-R", join(ROOT, path), join(scratch, path)])
		}
		mkdirSync(join(scratch, "tests/support"), { recursive: true })
		for (const file of SUPPORT)
			copyFileSync(join(ROOT, "tests/support", file), join(scratch, "tests/support", file))
		symlinkSync(join(ROOT, "node_modules"), join(scratch, "node_modules"))
		const run = spawnSync("bun", ["tests/support/suggestions-recorder.ts"], {
			cwd: scratch,
			encoding: "utf8",
			maxBuffer: 1 << 28,
			env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "TZ")),
		})
		if (run.status !== 0) fail(`The recorder failed:\n${run.stderr || run.stdout}`)
		return run.stdout
	} finally {
		rmSync(scratch, { recursive: true, force: true })
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2)
	const rev = args.includes("--rev") ? args[args.indexOf("--rev") + 1] : undefined
	const recorded = generate(rev)
	const file = join(ROOT, BASE_FILE)
	if (args.includes("--check")) {
		if (!existsSync(file) || readFileSync(file, "utf8") !== recorded) {
			console.error(`${BASE_FILE} differs from a fresh baseline.`)
			process.exit(1)
		}
	} else writeFileSync(file, recorded)
	console.log(`${BASE_FILE}: ${recorded.length} bytes`)
}
