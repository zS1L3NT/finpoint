// The app and the MCP server on one Drive folder, for the tests of tools that change something.
import { afterEach, beforeEach, setSystemTime } from "bun:test"
import type { Change } from "@/core/change-files"
import { setSyncPaused } from "@/logic/auto-sync"
import { pushDrive } from "@/logic/drive-sync"
import { NOW } from "./database"
import { type DriveUser, driveUser } from "./drive-server"
import { fakeDrive } from "./fake-drive"
import { mcpEndpoint } from "./mcp"

export function mcpWithApp() {
	const mcp = mcpEndpoint()
	const app = fakeDrive()
	/** The app's Drive folder, which the server reads over HTTP. */
	const folder = app as typeof app & DriveUser
	let clock = 0

	/** One background check of the app, a minute later. */
	const sync = () => {
		clock += 60_000
		setSystemTime(new Date(clock))
		return setSyncPaused(false)
	}

	beforeEach(async () => {
		clock = NOW.getTime()
		await app.install()
		folder.connection = driveUser("").connection
		await pushDrive()
		await sync()
		await pushDrive()
	})
	afterEach(() => {
		app.restore()
	})

	return {
		mcp,
		app,
		sync,
		/** A client on the app's folder: `ask` expects an answer, `refused` a refusal that leaves no change. */
		async connect() {
			const { call, client } = await mcp.connect("token", folder)
			return {
				call,
				client,
				async ask(name: string, input: object = {}) {
					const { isError, text, data } = await call(name, { ...input })
					if (isError) throw new Error(`${name}: ${text}`)
					return data
				},
				async refused(name: string, input: object = {}) {
					const before = app.changes.length
					const { isError, text } = await call(name, { ...input })
					if (!isError) throw new Error(`${name} was not refused.`)
					if (app.changes.length !== before) throw new Error(`${name} left a change.`)
					return text
				},
			}
		},
		changes: () => app.changes.map(file => JSON.parse(file.text) as Change),
	}
}
