import type { Metadata } from "next"
import Link from "next/link"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ASSISTANTS_ADDRESS } from "@/lib/assistants"
import { pathTerms } from "@/routes"

const ASSISTANTS = {
	heading: "AI assistants (optional)",
	body: [
		"AI assistants stay off until you turn them on in Settings and connect an AI app with your Google account. They need Google Drive sync.",
		"What our server does: for each request, our server downloads your Drive backup, computes the answer in memory, sends it to the AI app, and discards the backup. Nothing is saved on our server.",
		"What the AI company receives: answers that can include your Records, Statements, Accounts, Categories, Budgets, and Monthly Budgets. Account and card numbers are masked except for the last four digits. The company running the AI app handles that data under its own terms and privacy policy.",
		"What assistants can change: assistants can add, change, or delete data. Each change waits as a small file in your Drive app folder until Finpoint syncs, then is deleted. Another small file records your agreement, its time, your time zone, and a random connection number.",
		"How an AI app stays connected: it holds encrypted keys only our server can open, containing Google's grant for the app's Drive folder. We keep no copy. They stop working 30 days after you agree, or when you turn off AI assistants in Settings.",
	],
}

const SECTIONS: { heading: string; body: string[] }[] = [
	{
		heading: "Overview",
		body: [
			ASSISTANTS_ADDRESS
				? "Finpoint is a local-first personal finance tracker. Your financial data stays in this browser unless you back it up to your own Google Drive or a file. It passes through Finpoint's server only if you turn on AI assistants, and is not kept there."
				: "Finpoint is a local-first personal finance tracker. Your financial data stays in this browser unless you back it up to your own Google Drive or a file. It is never sent to Finpoint's server.",
			ASSISTANTS_ADDRESS
				? "We store none of your financial data. Technical data processed to deliver the app is described below."
				: "We collect, receive, and store none of your financial data. What little technical data is processed to deliver the app is described below.",
		],
	},
	{
		heading: "Financial data stays on your device",
		body: [
			ASSISTANTS_ADDRESS
				? "Accounts, Statements, Records, Allocations, Budgets, Categories, and Monthly Budgets are saved in this browser on this device. You can back them up to your own Google Drive or a file. Unless you turn on AI assistants, your financial data never passes through Finpoint's server."
				: "Accounts, Statements, Records, Allocations, Budgets, Categories, and Monthly Budgets are saved in this browser on this device. You can back them up to your own Google Drive or a file. Your financial data never passes through Finpoint's server.",
			"Clearing your browser's site data deletes this data. Uninstalling or resetting the browser does the same. Keep a backup if the data matters to you.",
		],
	},
	{
		heading: "Backups you control",
		body: [
			"Backup file (download / restore): the file you download contains everything above in plain JSON. It goes wherever you put it - your disk, your cloud, your messages. Whoever holds the file can read it, so treat it like a bank statement.",
			"Google Drive sync (optional): if you connect it, the app writes the same plain-JSON backup to a hidden app folder in your own Google Drive and reads it back on your other devices. The file is not encrypted beyond what Google Drive itself provides, so Google - like anyone with access to your Drive - could read it. It is your Drive, under your Google account and Google's Privacy Policy.",
			"Our sign-in endpoint exchanges and refreshes Google tokens. The browser uses the access token to read and write the app's backup folder in your Drive. Your financial data does not pass through the sign-in endpoint.",
		],
	},
	...(ASSISTANTS_ADDRESS ? [ASSISTANTS] : []),
	{
		heading: "Staying signed in to Drive (optional)",
		body: [
			"To spare you from re-approving Google every hour, connecting offers an optional lasting sign-in. Your browser sends a one-time code to our small auth endpoint, which exchanges it with Google and returns the lasting grant sealed inside an encrypted, httpOnly cookie (about 30 days) that JavaScript cannot read.",
			ASSISTANTS_ADDRESS
				? "What the server holds: nothing. The sealed grant lives in a browser cookie, with no account database. Financial data does not pass through this sign-in, and the grant covers only the app's Drive folder."
				: "What the server holds: nothing but that sealed grant, inside a cookie that lives in your browser - there is no account database, and your financial data never passes through our server at all. The grant covers only the app's own Drive folder.",
			ASSISTANTS_ADDRESS
				? "Disconnect on the Data page deletes the cookie and tells Google to invalidate the grant. You can also revoke Finpoint in your Google account's third-party access page. Either ends AI assistants' access too."
				: "Logging out (Disconnect on the Data page, or revoking Finpoint in your Google account's third-party access page) deletes the cookie and tells Google to invalidate the grant.",
		],
	},
	{
		heading: "Technical data processed to run the app",
		body: [
			"Hosting: the app is served as static files. Our hosting provider necessarily processes standard connection data (such as IP address) to deliver the page, per its own privacy policy.",
			...(ASSISTANTS_ADDRESS
				? [
						"Hosting logs: our hosting provider logs server requests (time, path, and IP address) for a limited time. Finpoint's own AI assistant logs record only the error type and status code, never your data.",
						"Request limits: to prevent misuse, our server counts AI assistant requests by connection and sign-ins by IP address in memory for up to a minute, using a one-way hash instead of the address.",
					]
				: []),
			"Usage telemetry: the app includes Vercel Analytics and Speed Insights, which collect aggregate, privacy-friendly telemetry such as pages visited and page-load performance. They do not receive your financial data. See Vercel's Privacy Policy for details.",
			"Google scripts: connecting Drive sync loads Google's sign-in library from Google's servers; Google may process technical data per its policies at that point.",
			ASSISTANTS_ADDRESS
				? "We use cookies for appearance, sidebar preferences, and optional Google Drive sign-in. Connecting an AI app adds __Host-finpoint_connect and __Host-finpoint_connect_state to bind the sign-in to your browser for 10 minutes. We set no tracking cookies, run no ads, and sell no data."
				: "We use cookies for appearance, sidebar preferences, and optional Google Drive sign-in. We set no tracking cookies, run no ads, and sell no data.",
		],
	},
	{
		heading: "Your control",
		body: [
			ASSISTANTS_ADDRESS
				? "Access and delete everything locally at any time: use Clear all data on the Data page, clear the browser's site data, disconnect Google Drive, or delete the backup file from your Drive's app folder. Turn off AI assistants in Settings to stop connected apps. Ask the AI app's company to delete anything it already read."
				: "Access and delete everything locally at any time: use Clear all data on the Data page, clear the browser's site data, disconnect Google Drive, or delete the backup file from your Drive's app folder.",
			"Because we hold no copy of your data, there is nothing for us to export or erase on request - that is the point of the design.",
		],
	},
	{
		heading: "Security and its limits",
		body: [
			"Traffic is encrypted in transit (HTTPS). Beyond that, your data's safety rests on your device and accounts: use your operating system's screen lock, keep your browser and Google account secure, and back up before switching devices.",
			"Sync replaces the whole dataset, not individual edits - see the Terms of Service. Review what sync will do before confirming.",
		],
	},
	{
		heading: "Children",
		body: [
			"Finpoint is a general personal-finance tool not directed at children. If you are under the age required to consent to data processing where you live, please have a parent or guardian review this policy with you.",
		],
	},
	{
		heading: "Changes",
		body: [
			"If this policy changes materially, we will update the date below and note it in the app. Continued use after a change means you accept the updated policy.",
		],
	},
	{
		heading: "Contact",
		body: [
			"Questions about this policy: contact the person or repository that provided you this copy of Finpoint. These documents are templates, not legal advice - have them reviewed by a lawyer before relying on them for a public release.",
		],
	},
]

export const metadata: Metadata = {
	description: ASSISTANTS_ADDRESS
		? "How Finpoint handles your data: it stays in your browser unless you choose otherwise."
		: "How Finpoint handles your data: it stays in your browser.",
}

export default function PrivacyPage() {
	return (
		<>
			<PageContent>
				<PageHeader
					title="Privacy Policy"
					subtitle="Your money stays in your browser. This page explains the little that leaves it, and why."
				/>

				<div className="grid max-w-5xl gap-6">
					<Card>
						<CardHeader className="border-b">
							<CardTitle>
								{ASSISTANTS_ADDRESS
									? "Last updated December 31, 2026"
									: "Last updated September 15, 2026"}
							</CardTitle>
						</CardHeader>
						<CardContent className="space-y-6">
							{SECTIONS.map(section => (
								<section key={section.heading} className="space-y-2">
									<h2 className="text-sm font-semibold">{section.heading}</h2>
									{section.body.map(paragraph => (
										<p
											key={paragraph.slice(0, 32)}
											className="text-sm text-muted-foreground"
										>
											{paragraph}
										</p>
									))}
								</section>
							))}
							<p className="border-t pt-4 text-sm text-muted-foreground">
								Related:{" "}
								<Link href={pathTerms()} className="underline">
									Terms of Service
								</Link>
							</p>
						</CardContent>
					</Card>
				</div>
			</PageContent>
		</>
	)
}
