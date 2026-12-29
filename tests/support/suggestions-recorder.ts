// Runs in a child process at a checkout of the old sources: prints what the old code answered.
// A plain script, not a test, so it sets up the in-memory IndexedDB the bun:test preload gives
// tests/logic.
import Dexie from "dexie"
import { IDBKeyRange, indexedDB } from "fake-indexeddb"

Dexie.dependencies.indexedDB = indexedDB
Dexie.dependencies.IDBKeyRange = IDBKeyRange
const { record, serialize } = await import("./suggestions-recording")

const only = process.argv.slice(2)
process.stdout.write(serialize(await record(only.length ? only : undefined)))
