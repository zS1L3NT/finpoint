import { execFileSync } from "node:child_process"

const day = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Asia/Singapore",
	day: "2-digit",
	month: "2-digit",
	year: "2-digit",
})

/**
 * The version people see: `DDMMYY.N`, the Nth change to land on `main` that day in Singapore.
 * It comes from git at build time, so no file holds a number to keep up to date. Null when git
 * cannot answer.
 */
export function releaseName(
	cwd: string,
	env: Record<string, string | undefined>,
	source = `https://github.com/${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}`,
) {
	if (!env.VERCEL_ENV) return "dev"
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", timeout: 30_000 }).trim()
	// First parents only, so a merged pull request counts once however many commits it holds.
	const landed = () =>
		git("log", "--first-parent", "--format=%ct")
			.split("\n")
			.map(seconds => day.format(Number(seconds) * 1000).replaceAll("/", ""))

	try {
		let days = landed()
		const today = days[0]
		// Vercel clones ten commits deep. When all of them are from today, earlier ones may be missing.
		const cutOff = () =>
			days.every(date => date === today) &&
			git("rev-parse", "--is-shallow-repository") === "true"
		if (cutOff()) {
			try {
				git("fetch", "--deepen=100", source, git("rev-parse", "HEAD"))
				days = landed()
			} catch {
				// Still cut off, so the name below is the date alone.
			}
		}
		// The date alone is better than a count that is too low.
		const name = cutOff() ? today : `${today}.${days.filter(date => date === today).length}`
		return env.VERCEL_ENV === "production" ? name : `${name}-preview`
	} catch {
		return null
	}
}
