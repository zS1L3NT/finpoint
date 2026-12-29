// Counts the work a logic function asks of the database, for tests/logic guards on repeated requests.
// Dexie takes a middleware only while it opens, so the database is reopened around the call.
import type { DBCore, DBCoreTable, Middleware } from "dexie"
import { db } from "@/data/db"

const NAME = "database-work"

/** Runs `run` and returns its result, how many requests it made, and the rows read per store. */
export async function databaseWork<T>(run: () => Promise<T>) {
	let requests = 0
	const rows: Record<string, number> = {}
	const counted = (table: DBCoreTable): DBCoreTable => {
		const read = (count: number) => {
			rows[table.name] = (rows[table.name] ?? 0) + count
		}
		return {
			...table,
			mutate: request => {
				requests++
				return table.mutate(request)
			},
			get: async request => {
				requests++
				read(1)
				return table.get(request)
			},
			getMany: request => {
				requests++
				read(request.keys.length)
				return table.getMany(request)
			},
			query: request => {
				requests++
				return table.query(request).then(response => {
					read(response.result.length)
					return response
				})
			},
			count: request => {
				requests++
				return table.count(request)
			},
			openCursor: () => {
				throw new Error(`databaseWork does not count cursors (${table.name}).`)
			},
		}
	}
	const middleware: Middleware<DBCore> = {
		stack: "dbcore",
		name: NAME,
		create: core => ({ ...core, table: name => counted(core.table(name)) }),
	}
	const reopen = async () => {
		db.close()
		await db.open()
	}

	db.use(middleware)
	try {
		await reopen()
		requests = 0
		for (const store of Object.keys(rows)) delete rows[store]
		const result = await run()
		return { result, requests, rows: { ...rows } }
	} finally {
		db.unuse({ stack: "dbcore", name: NAME })
		await reopen()
	}
}
