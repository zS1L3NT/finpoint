// Preloaded by `bun test` (bunfig.toml) before every test file.
//
// Every test starts on a fresh database, so no test sees rows an earlier test left behind.
// Bun abandons a test that times out but cannot stop its body: a write it makes while the
// database is deleted fails with DatabaseClosedError, but one it makes after the next test
// reopens the database lands there. The timeout has already failed the run, so this can only
// blur which later test looks broken, never turn a run green.
import { beforeEach, mock } from "bun:test"
import Dexie from "dexie"
import { IDBKeyRange, indexedDB } from "fake-indexeddb"

// Next resolves `server-only` to an empty module on the server; Bun would load the one that throws.
mock.module("server-only", () => ({}))

// Before `db` is built, which captures the IndexedDB it runs on.
Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
const { db } = await import("../../src/data/db")

beforeEach(async () => {
	await db.delete()
	await db.open()
})
