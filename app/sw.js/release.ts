import { execFileSync } from "node:child_process"

const day = new Intl.DateTimeFormat("en-GB", {
	timeZone: "Asia/Singapore",
	day: "2-digit",
	month: "2-digit",
	year: "2-digit",
})

/**
 * The version people see: `DDMMYY.<Day Version>` on production (the Nth change to land on `main`
 * that day in Singapore) and `DDMMYY.<Day Version>.<Preview Version>` on previews (based on the
 * branch's merge-base on `main`, plus the branch's first-parent commits since it). Comes from git
 * at build time, so no file holds a number to keep up to date. Null when git cannot answer.
 */
export function releaseName(
	cwd: string,
	env: Record<string, string | undefined>,
	source = `https://github.com/${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}`,
) {
	if (!env.VERCEL_ENV) return "dev"
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", timeout: 30_000 }).trim()
	const tryGit = (...args: string[]) => {
		try {
			return git(...args)
		} catch {
			return null
		}
	}
	const isShallow = () => tryGit("rev-parse", "--is-shallow-repository") === "true"
	// First parents only, so a merged pull request counts once however many commits it holds.
	const landed = (ref: string) =>
		git("log", "--first-parent", "--format=%ct", ref)
			.split("\n")
			.map(seconds => day.format(Number(seconds) * 1000).replaceAll("/", ""))

	const dayVersion = (ref: string, fetchRef: string) => {
		let days = landed(ref)
		const today = days[0]
		// Vercel clones ten commits deep. When all of them are from today, earlier ones may be missing.
		const cutOff = () => days.every(date => date === today) && isShallow()
		if (cutOff()) {
			tryGit("fetch", "--no-tags", "--deepen=100", source, fetchRef)
			days = landed(ref)
		}
		// The date alone is better than a count that is too low.
		return { date: today, count: cutOff() ? null : days.filter(date => date === today).length }
	}

	try {
		const head = git("rev-parse", "HEAD")
		if (env.VERCEL_ENV === "production") {
			const { date, count } = dayVersion("HEAD", head)
			return count === null ? date : `${date}.${count}`
		}

		let main =
			tryGit("rev-parse", "--verify", "refs/heads/main") ??
			tryGit("rev-parse", "--verify", "refs/remotes/origin/main")
		if (!main && tryGit("fetch", "--no-tags", "--depth=10", source, "refs/heads/main") !== null)
			main = tryGit("rev-parse", "FETCH_HEAD")

		let base = main ? tryGit("merge-base", "HEAD", main) : null
		if (main && !base && isShallow()) {
			tryGit("fetch", "--no-tags", "--deepen=100", source, head)
			if (tryGit("fetch", "--no-tags", "--deepen=100", source, "refs/heads/main") !== null)
				main = tryGit("rev-parse", "FETCH_HEAD") ?? main
			base = tryGit("merge-base", "HEAD", main)
		}

		if (!base) {
			const { date, count } = dayVersion("HEAD", head)
			return count === null ? date : `${date}.${count}`
		}

		const { date, count } = dayVersion(base, "refs/heads/main")
		if (count === null) return date
		const preview = Number(git("rev-list", "--first-parent", "--count", `${base}..HEAD`))
		return `${date}.${count}.${preview}`
	} catch {
		return null
	}
}
