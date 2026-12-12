import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Every checkout on a machine tests against its own pair of servers. The ports derive
// from the checkout's path, so parallel worktrees never share one; FINPOINT_TEST_PORT
// overrides the base when two paths happen to hash to the same block. Dev servers send
// x-finpoint-checkout, and global-setup.ts refuses any reused server whose header names
// another checkout. Production runs never reuse a server. `npm run dev` keeps 5173 for
// the Google OAuth origin; the suite runs signed out and never needs it.
export const CHECKOUT = realpathSync(fileURLToPath(new URL("../..", import.meta.url)))
export const CHECKOUT_HEADER = "x-finpoint-checkout"
export const PRODUCTION = process.env.PLAYWRIGHT_SERVER === "production"

// Each checkout owns four ports: dev app and harness, then production app and harness.
// 20000–47999 stays below macOS's ephemeral range (49152+). Exported so a tool serving
// another checkout (the equivalence harness's base worktree) derives its block the same way.
export const portBase = (checkout: string) => {
	const hash = [...checkout].reduce(
		(h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619),
		2166136261,
	)
	return 20000 + 4 * ((hash >>> 0) % 7000)
}
export const productionPort = (base: number) => base + 2

// Ports other tools on this machine own: \`npm run dev\` and the Google OAuth origin (5173,
// 5174) and the old fixed test ports (5273, 5274). No test server may ever bind one.
export const RESERVED_PORTS = [5173, 5174, 5273, 5274]

/** The base of a four-port block, refused when it is not a usable block or holds a reserved port. */
export function checkPortBase(base: number, source = "the port base") {
	if (!Number.isInteger(base) || base < 1024 || base + 3 > 65535)
		throw new Error(`${source} (${base}) must be a whole number from 1024 to 65532.`)
	const reserved = RESERVED_PORTS.filter(port => port >= base && port <= base + 3)
	if (reserved.length)
		throw new Error(
			`${source} (${base}) would use reserved port ${reserved.join(" and ")}; pick a block of four that avoids ${RESERVED_PORTS.join(", ")}.`,
		)
	return base
}

export const PORT_BASE = process.env.FINPOINT_TEST_PORT
	? checkPortBase(Number(process.env.FINPOINT_TEST_PORT), "FINPOINT_TEST_PORT")
	: checkPortBase(portBase(CHECKOUT))
const appPort = PRODUCTION ? productionPort(PORT_BASE) : PORT_BASE
const harnessPort = appPort + 1

export const APP_URL = `http://127.0.0.1:${appPort}`
export const HARNESS_URL = `http://127.0.0.1:${harnessPort}`

// The port flags live here, not in the configs, so the one base above decides them. Both
// servers bind 127.0.0.1 only: a process holding the port on another address of
// `localhost` could otherwise answer the identity check while the browser reaches it.
// Each command is an argument list for `bun`, never a shell string, so it starts the same
// under sh and cmd.exe (scripts/test-servers.ts spawns it).
const harness = ["x", "vite", "--config", "tests/harness/vite.config.ts"]
export const SERVERS = [
	{
		name: "app",
		port: appPort,
		url: APP_URL,
		args: [
			...(PRODUCTION ? ["run", "start"] : ["x", "next", "dev"]),
			"--hostname",
			"127.0.0.1",
			"--port",
			`${appPort}`,
		],
	},
	{
		name: "harness",
		port: harnessPort,
		url: HARNESS_URL,
		args: [...harness, ...(PRODUCTION ? ["preview"] : []), "--port", `${harnessPort}`],
	},
]

export const portAdvice = (port: number) =>
	`Port ${port} is taken by something other than this checkout's test server (${CHECKOUT}). ` +
	`Stop it (\`lsof -i :${port}\`, or \`netstat -ano | findstr :${port}\` on Windows, names the process), or set FINPOINT_TEST_PORT to a free ` +
	`base port; the run uses that port and the next three.`
