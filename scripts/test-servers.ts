import { connect } from "node:net"
import { CHECKOUT, portAdvice, SERVERS } from "../tests/support/servers"

// Starts this checkout's test servers: the named one for Playwright's webServer, or all of
// them with no arguments to keep them warm between browser test runs (stop with Ctrl-C).
// When one exits, the rest stop with it, so a half-started pair never holds a port.
const names = process.argv.slice(2)
const servers = SERVERS.filter(s => !names.length || names.includes(s.name))
if (!servers.length) throw new Error(`No test server named ${names.join(", ")}`)
const children = servers.map(({ name, url, args }) => {
	console.log(`${name}: ${url}`)
	return Bun.spawn([process.execPath, ...args], { cwd: CHECKOUT, stdio: ["inherit", "inherit", "inherit"] })
})
// On Windows, killing the `bun x` wrapper leaves the server under it running, so stop the tree.
const stop = () => {
	for (const child of children) {
		if (process.platform === "win32") Bun.spawnSync(["taskkill", "/T", "/F", "/PID", `${child.pid}`])
		else child.kill()
	}
}
for (const signal of ["SIGINT", "SIGTERM"]) {
	process.on(signal, () => {
		stop()
		process.exit(0)
	})
}

const [code, index] = await Promise.race(children.map((child, i) => child.exited.then(code => [code, i] as const)))
stop()
await Promise.all(children.map(child => child.exited))
// A server that failed while something else holds its port says how to free it.
if (code && (await listening(servers[index].port))) console.error(portAdvice(servers[index].port))
process.exit(code)

function listening(port: number) {
	return new Promise<boolean>(resolve => {
		const socket = connect(port, "127.0.0.1")
		socket.once("connect", () => {
			socket.destroy()
			resolve(true)
		})
		socket.once("error", () => resolve(false))
	})
}
