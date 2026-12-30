import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { pathConnect } from "@/routes"
import { releaseName } from "./release"

// Prerendered once per build, after compilation and before the pages are generated, so it reads
// what the build has already written: the build id, the client chunks and the route list.
export const dynamic = "force-static"

const root = process.cwd()
const build = join(root, ".next")

export function GET() {
	const files = (dir: string) =>
		existsSync(dir)
			? readdirSync(dir, { recursive: true, withFileTypes: true })
					.filter(entry => entry.isFile() && !entry.name.endsWith(".map"))
					.map(entry => join(entry.parentPath, entry.name))
			: []

	const chunks = files(join(build, "static"))
	const url = (base: string, path: string) =>
		`${base}/${relative(base === "" ? join(root, "public") : join(build, "static"), path).replaceAll("\\", "/")}`
	const routes = existsSync(join(build, "app-path-routes-manifest.json"))
		? Object.entries<string>(
				JSON.parse(readFileSync(join(build, "app-path-routes-manifest.json"), "utf8")),
			)
				.filter(([key, route]) => key.endsWith("/page") && !route.startsWith("/_"))
				.map(([, route]) => route)
		: []
	const publicFiles = files(join(root, "public")).filter(path => !path.endsWith("robots.txt"))
	const worker = readFileSync(join(root, "app", "sw.js", "worker.js"), "utf8")

	// One version per build: cached HTML carries its build id, and Next turns every client
	// navigation into a full reload when that id differs from the server's, so a worker must never
	// outlive its build. Unchanged chunks still come from the previous cache (worker.js precache).
	const buildId = existsSync(join(build, "BUILD_ID"))
		? readFileSync(join(build, "BUILD_ID"), "utf8")
		: "dev"
	const version = createHash("sha256").update(`${buildId}\n${worker}`).digest("hex").slice(0, 12)

	const manifest = {
		version,
		release: releaseName(root, process.env) ?? version.slice(0, 7),
		assets: [
			...chunks.map(path => url("/_next/static", path)),
			...publicFiles.map(path => url("", path)),
		],
		// The consent page answers 404 while the MCP server is off, which would fail the whole install.
		pages: routes.filter(route => !route.includes("[") && route !== pathConnect()),
		dynamic: routes.filter(route => route.includes("[")),
	}

	return new Response(`const MANIFEST = ${JSON.stringify(manifest)}\n\n${worker}`, {
		headers: {
			"Content-Type": "application/javascript; charset=utf-8",
			"Cache-Control": "no-cache",
		},
	})
}
