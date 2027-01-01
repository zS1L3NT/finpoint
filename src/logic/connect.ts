// Owns: the consent page's two questions to Finpoint's server: which AI app a sign-in link is from, and
// where to go once the user has answered.
// Invariants: it sends the link and the answer only, never anything of the user's; a failure is an Error
// whose message is written for the user.

export type AppRequest = {
	/** What the app calls itself: its own claim. */
	name: string
	/** Where the user is sent back to, with the access. */
	host: string
	/** The site whose document names the app and that address. */
	described_by: string
	is_on_device: boolean
	/** Names this request when the user answers it. */
	ticket: string
}

async function ask<Answer>(question: object): Promise<Answer> {
	const response = await fetch("/api/mcp/connect", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(question),
	}).catch(() => null)
	const answer = await response?.json().catch(() => null)
	if (response?.ok && answer) return answer
	throw new Error(
		answer?.error ??
			"Finpoint could not be reached. Check your connection, then start again from your AI app.",
	)
}

export const readAppRequest = (link: string) => ask<AppRequest>({ link })

/** The address to go to next: Google's sign-in, or back to the app when the user does not agree. */
export const answerAppRequest = async (ticket: string, agrees: boolean) =>
	(await ask<{ url: string }>({ ticket, agrees })).url
