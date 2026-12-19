// The baseline for `syncPresentation` (L05). Run `bun tests/support/sync-presentation-baseline.ts`
// at the base commit (a3b43bf9) to write `tests/logic/sync-presentation.base.json`, or after the
// refactor with `--rev a3b43bf9` to read the old sources from git. `--check` regenerates in memory
// and fails when the committed file differs.
//
// It lifts the four presentation chains out of `src/components/layout/app-sidebar.tsx` and
// `app/sync/page.tsx` as written, strips their types with `typescript.transpileModule`, and
// evaluates them over every combination of the inputs the chains read. The output is the old
// behaviour, recorded; the domain test holds `syncPresentation` to it row for row.
//
// The chains format dates and relative times with the default locale and time zone, so both are
// pinned here, in code, and `pinLocale` gives the test the same pin.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import type { SyncSnapshot } from "../../src/logic/auto-sync"
import { formatRelativeTime } from "../../src/logic/shared"

export const BASE_FILE = "tests/logic/sync-presentation.base.json"
export const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)

const KINDS = [
	"unconfigured",
	"never-synced",
	"up-to-date",
	"local-changes",
	"conflict",
	"needs-auth",
	"offline",
	"error",
] as const
const ACTIVITIES = [null, "checking", "pushing", "pulling"] as const
const SET = {
	activityStartedAt: NOW - 7_400,
	remoteModifiedTime: "2026-12-16T09:00:00.000Z",
	lastSyncAt: new Date(NOW - 3 * 60_000).toISOString(),
	conflictAt: "2026-12-15T22:45:30.000Z",
	error: "Quota exceeded",
}
const FIELDS = [
	"configured",
	"kind",
	"activity",
	"activityStartedAt",
	"paused",
	"localDirty",
	"remoteModifiedTime",
	"lastSyncAt",
	"conflictAt",
	"error",
] as const

type Tone = "neutral" | "busy" | "good" | "warning" | "danger"
export type Presentation = {
	sidebar: { tone: Tone; title: string; busy: boolean } | null
	driveCopy: { tone: Tone; label: string }
	link: { tone: Tone; icon: string; label: string }
	banner: { tone: Tone; icon: string; title: string; detail: string }
}

/** One input per row: booleans as 0/1, nullable fields as 0 (null) or 1 (the value in `set`). */
type Row = [
	configured: number,
	kind: SyncSnapshot["kind"],
	activity: SyncSnapshot["activity"],
	activityStartedAt: number,
	paused: number,
	localDirty: number,
	remoteModifiedTime: number,
	lastSyncAt: number,
	conflictAt: number,
	error: number,
	output: number,
]
export type Baseline = {
	now: number
	fields: readonly string[]
	set: typeof SET
	outputs: Presentation[]
	rows: Row[]
}

export function decode(row: Row, set: typeof SET = SET): SyncSnapshot {
	return {
		configured: row[0] === 1,
		kind: row[1],
		activity: row[2],
		activityStartedAt: row[3] ? set.activityStartedAt : null,
		lastSyncAt: row[7] ? set.lastSyncAt : null,
		remoteModifiedTime: row[6] ? set.remoteModifiedTime : null,
		lastCheckAt: null,
		localDirty: row[5] === 1,
		paused: row[4] === 1,
		conflictAt: row[8] ? set.conflictAt : null,
		error: row[9] ? set.error : null,
	}
}

/** Fails unless the rows cover the cases the chains branch on. */
export function assertCoverage(base: Baseline): void {
	const inputs = base.rows.map(row => decode(row, base.set))
	const outputs = base.rows.map(row => base.outputs[row[10]])
	const missing: string[] = []
	for (const kind of KINDS) if (!inputs.some(s => s.kind === kind)) missing.push(`kind ${kind}`)
	for (const activity of ACTIVITIES)
		if (!inputs.some(s => s.activity === activity)) missing.push(`activity ${activity}`)
	for (const paused of [false, true])
		for (const localDirty of [false, true])
			if (!inputs.some(s => s.paused === paused && s.localDirty === localDirty))
				missing.push(`paused ${paused} with localDirty ${localDirty}`)
	if (!inputs.some(s => s.conflictAt)) missing.push("a set conflictAt")
	if (!inputs.some(s => s.error)) missing.push("a set error")
	if (!outputs.some(o => o?.sidebar === null)) missing.push("sidebar null")
	if (missing.length) throw new Error(`The baseline lacks rows for: ${missing.join(", ")}.`)
	const expected = 2 * KINDS.length * ACTIVITIES.length * 2 ** 7
	if (base.rows.length !== expected)
		throw new Error(`The baseline has ${base.rows.length} rows, not ${expected}.`)
}

/**
 * Pins what the chains read from the machine: the zone and the locale of `toLocaleString` and
 * `Intl.RelativeTimeFormat`. Returns the undo. Setting `TZ` alone is not enough, since the
 * runtime fixes its zone at the first date it formats.
 */
export function pinLocale(): () => void {
	const dateToLocale = Date.prototype.toLocaleString
	const RelativeTimeFormat = Intl.RelativeTimeFormat
	Date.prototype.toLocaleString = function (this: Date) {
		return dateToLocale.call(this, "en-US", { timeZone: "UTC" })
	}
	const set = (value: typeof Intl.RelativeTimeFormat) =>
		Object.defineProperty(Intl, "RelativeTimeFormat", {
			value,
			configurable: true,
			writable: true,
		})
	set(
		class extends RelativeTimeFormat {
			constructor(_locales?: Intl.LocalesArgument, options?: Intl.RelativeTimeFormatOptions) {
				super("en-US", options)
			}
		},
	)
	return () => {
		Date.prototype.toLocaleString = dateToLocale
		set(RelativeTimeFormat)
	}
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const SIDEBAR = "src/components/layout/app-sidebar.tsx"
const PAGE = "app/sync/page.tsx"
const PAGE_CHAINS = [
	"driveUnconfigured",
	"driveConnected",
	"driveTeaser",
	"syncConflict",
	"driveState",
	"activityLabel",
	"link",
	"status",
]
// The sidebar dot's classes, back to the tone each stands for.
const SIDEBAR_TONES: Record<string, Tone> = {
	"bg-sky-500": "busy",
	"bg-amber-500": "warning",
	"bg-zinc-400": "neutral",
	"bg-red-500": "danger",
	"bg-emerald-500": "good",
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

/** `useSyncIndicator` from the sidebar, with `useSyncStatus` returning whatever `sync` holds. */
function sidebarChain(file: ts.SourceFile) {
	const fn = file.statements.find(
		(s): s is ts.FunctionDeclaration =>
			ts.isFunctionDeclaration(s) && s.name?.text === "useSyncIndicator",
	)
	if (!fn) throw new Error(`useSyncIndicator is not in ${SIDEBAR}.`)
	let sync: SyncSnapshot
	const useSyncIndicator = run<() => { tone: string; title: string; busy: boolean } | null>(
		`${fn.getText()}\nreturn useSyncIndicator`,
		["useSyncStatus", () => sync],
	)
	return (snapshot: SyncSnapshot): Presentation["sidebar"] => {
		sync = snapshot
		const result = useSyncIndicator()
		if (!result) return null
		const tone = SIDEBAR_TONES[result.tone]
		if (!tone) throw new Error(`Unknown sidebar tone ${result.tone}.`)
		return { ...result, tone }
	}
}

/** The statements in the page that build `driveState`, `link` and `status`, in source order. */
function pageChain(file: ts.SourceFile) {
	const found = new Map<string, string>()
	const visit = (node: ts.Node) => {
		if (ts.isVariableStatement(node)) {
			const name = node.declarationList.declarations[0]?.name.getText()
			if (name && PAGE_CHAINS.includes(name) && ts.isBlock(node.parent)) {
				if (found.has(name)) throw new Error(`${name} is declared twice in ${PAGE}.`)
				found.set(name, node.getText())
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	const missing = PAGE_CHAINS.filter(name => !found.has(name))
	if (missing.length) throw new Error(`${PAGE} lacks ${missing.join(", ")}.`)
	const chains = run<
		(
			sync: SyncSnapshot,
			now: number,
			relative: typeof formatRelativeTime,
		) => {
			driveState: { tone: Tone; label: string }
			link: Presentation["link"]
			status: Presentation["banner"]
		}
	>(
		`const chains = (sync, now, formatRelativeTime) => {\n${PAGE_CHAINS.map(n => found.get(n)).join("\n")}\nreturn { driveState, link, status }\n}\nreturn chains`,
	)
	return (sync: SyncSnapshot) => chains(sync, NOW, formatRelativeTime)
}

export function generate(rev?: string): Baseline {
	for (const pkg of ["typescript"]) {
		const path = createRequire(join(ROOT, "package.json")).resolve(pkg)
		if (!path.startsWith(join(ROOT, "node_modules")))
			throw new Error(`${pkg} loads from ${path}.`)
	}
	const unpin = pinLocale()
	try {
		const sidebar = sidebarChain(read(SIDEBAR, rev))
		const page = pageChain(read(PAGE, rev))
		const outputs: Presentation[] = []
		const seen = new Map<string, number>()
		const rows: Row[] = []
		const flags = [0, 1] as const
		for (const configured of flags)
			for (const kind of KINDS)
				for (const activity of ACTIVITIES)
					for (const activityStartedAt of flags)
						for (const paused of flags)
							for (const localDirty of flags)
								for (const remoteModifiedTime of flags)
									for (const lastSyncAt of flags)
										for (const conflictAt of flags)
											for (const error of flags) {
												const row: Row = [
													configured,
													kind,
													activity,
													activityStartedAt,
													paused,
													localDirty,
													remoteModifiedTime,
													lastSyncAt,
													conflictAt,
													error,
													0,
												]
												const sync = decode(row)
												const { driveState, link, status } = page(sync)
												const output: Presentation = {
													sidebar: sidebar(sync),
													driveCopy: driveState,
													link,
													banner: status,
												}
												const key = JSON.stringify(output)
												if (!seen.has(key))
													seen.set(key, outputs.push(output) - 1)
												row[10] = seen.get(key) as number
												rows.push(row)
											}
		const base: Baseline = { now: NOW, fields: FIELDS, set: SET, outputs, rows }
		assertCoverage(base)
		return base
	} finally {
		unpin()
	}
}

/** One line per output and per row, so a change to either reads as a small diff. */
export function serialize(base: Baseline): string {
	const lines = (items: unknown[]) => items.map(item => `\t\t${JSON.stringify(item)}`).join(",\n")
	return `{\n\t"now": ${base.now},\n\t"fields": ${JSON.stringify(base.fields)},\n\t"set": ${JSON.stringify(base.set)},\n\t"outputs": [\n${lines(base.outputs)}\n\t],\n\t"rows": [\n${lines(base.rows)}\n\t]\n}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	process.env.TZ = "UTC"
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
	console.log(`${base.rows.length} rows, ${base.outputs.length} distinct outputs`)
}
