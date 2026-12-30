// Runs a read or write twice: by the app on IndexedDB, and by core on the exported JSON. Both must
// give the same answer, or the same refusal, and a write must leave the same workspace.
import { expect, spyOn } from "bun:test"
import { liveQuery } from "dexie"
import { parseImportFile } from "@/core/backup"
import { applyWrite, type Write, type WriteContext } from "@/core/changes"
import type { FinpointSettings, Tables } from "@/core/rows"
import { exportData } from "@/data/export-import"
import { baseCurrency } from "@/lib/currencies"

export type Workspace = Tables & { settings: FinpointSettings }

const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null))

const refusal = (error: unknown) => {
	const { name, message, errors } = error as Error & { errors?: Record<string, string[]> }
	return { name, message, errors }
}

function freeze<T>(value: T): T {
	if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze)
	return value
}

/** Every row of the stored workspace, as a backup of it holds them; core may not change them. */
export async function backupRows(): Promise<Workspace> {
	const { tables, settings } = parseImportFile(JSON.stringify(await exportData()), () => {
		throw new Error("A backup of this version needs no new id.")
	})
	return freeze({ ...tables, settings })
}

/** Reads both ways, expects one answer and returns core's. */
export async function bothRead<T>(app: () => Promise<unknown>, core: () => T): Promise<T> {
	const inApp = await app().catch(refusal)
	let inCore: T | ReturnType<typeof refusal>
	try {
		inCore = core()
	} catch (error) {
		inCore = refusal(error)
	}
	expect(plain(inCore)).toEqual(plain(inApp))
	return inCore as T
}

/** Starts from the stored workspace; each step's result is what the next step's core write is given. */
export async function writeParity() {
	let ids = 0
	const newId = () => `id-${String(++ids).padStart(3, "0")}`
	spyOn(crypto, "randomUUID").mockImplementation(newId as never)
	let rows = await backupRows()

	return {
		rows: () => rows,
		/** Writes both ways and returns the refusal, if any. */
		async step(
			app: () => Promise<unknown>,
			core: (rows: Workspace, context: WriteContext) => Write,
		) {
			const first = ids
			const inApp = await app().then(() => undefined, refusal)
			ids = first
			let inCore: ReturnType<typeof refusal> | undefined
			try {
				const now = new Date().toISOString()
				const write = core(rows, { base: baseCurrency(), now, newId })
				rows = freeze(plain(applyWrite(rows, write)))
			} catch (error) {
				inCore = refusal(error)
			}
			expect(inCore).toEqual(inApp)
			expect(rows).toEqual(await backupRows())
			return inApp
		},
	}
}

/** How many times a live query answers again while `write` runs. */
export async function redraws(query: () => Promise<unknown>, write: () => Promise<unknown>) {
	let answers = 0
	const settle = () => new Promise(resolve => setTimeout(resolve, 30))
	const live = liveQuery(query).subscribe(() => answers++)
	try {
		await settle()
		const before = answers
		await write()
		await settle()
		return answers - before
	} finally {
		live.unsubscribe()
	}
}
