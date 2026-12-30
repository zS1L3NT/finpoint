"use client"

import { Unplug } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"
import AssistantsNotice from "@/components/assistants-notice"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { assistantsWork } from "@/logic/assistants"
import { type AppRequest, answerAppRequest, readAppRequest } from "@/logic/connect"
import { pathDashboard, pathSettings } from "@/routes"

const messageOf = (cause: unknown) =>
	cause instanceof Error ? cause.message : "Something went wrong. Start again from your AI app."

function Problem({ message }: { message: string }) {
	return (
		<div className="reveal grid justify-items-center gap-5 text-center">
			<span className="grid size-12 place-items-center rounded-xl border bg-card text-muted-foreground shadow-xs">
				<Unplug className="size-5" />
			</span>
			<div className="grid gap-2">
				<h1 className="text-xl font-semibold tracking-tight md:text-2xl">
					Nothing was connected
				</h1>
				<p role="alert" className="text-xs text-muted-foreground">
					{message}
				</p>
			</div>
			<Button variant="outline" asChild>
				<Link href={pathDashboard()}>Go to Finpoint</Link>
			</Button>
		</div>
	)
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="grid gap-0.5">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="min-w-0 break-words">{children}</dd>
		</div>
	)
}

function Question({
	app,
	isOff,
	isLeaving,
	answer,
}: {
	app: AppRequest
	/** Whether assistants are off in the Google account this browser syncs with. */
	isOff: boolean
	isLeaving: boolean
	answer: (agrees: boolean) => void
}) {
	const host = app.is_on_device ? `${app.host} (this device)` : app.host
	return (
		<div className="reveal grid gap-5">
			<div className="grid gap-1">
				<h1 className="text-xl font-semibold tracking-tight md:text-2xl">
					Connect an AI app to Finpoint?
				</h1>
				<p className="text-xs text-muted-foreground">
					Continue only if you started this yourself, just now, from that app.
				</p>
			</div>

			<Card>
				<CardContent>
					<dl className="grid gap-3">
						<Detail label="Access goes to">
							<strong className="text-lg font-semibold tracking-tight break-all">
								{host}
							</strong>
						</Detail>
						<Detail label="The app calls itself">
							<bdi>“{app.name}”</bdi>
						</Detail>
						{app.described_by !== app.host ? (
							<Detail label="Described by">
								<span className="break-all">{app.described_by}</span>
							</Detail>
						) : null}
					</dl>
				</CardContent>
				<CardFooter className="border-t text-muted-foreground">
					{app.is_on_device
						? "Any program on this device can use this name, and Finpoint cannot tell which one is asking."
						: "An app can choose any name. The address is what counts, so check that you know it."}
				</CardFooter>
			</Card>

			<section aria-label="What you agree to" className="grid gap-3 text-xs/relaxed">
				<AssistantsNotice />
				<p className="text-muted-foreground">
					<span
						role="status"
						className={cn(isOff && "font-medium text-amber-600 dark:text-amber-400")}
					>
						{isOff
							? "AI assistants are off in the Google account this browser syncs with. Turn them on in "
							: "AI assistants must also be turned on in "}
						<Link
							href={pathSettings()}
							className="text-foreground underline underline-offset-3"
						>
							Settings
						</Link>
						{isOff ? " first, or the app is refused." : ", or the app is refused."}
					</span>{" "}
					Next, Google asks for access to Finpoint's own hidden folder in your Drive, and
					nothing else there.
				</p>
			</section>

			<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<Button
					size="lg"
					variant="outline"
					disabled={isLeaving}
					onClick={() => answer(false)}
				>
					Cancel
				</Button>
				<Button size="lg" disabled={isLeaving} onClick={() => answer(true)}>
					Agree and continue
				</Button>
			</div>
		</div>
	)
}

export default function ConnectPage() {
	const link = useSearchParams().toString()
	const [app, setApp] = useState<AppRequest | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const [isOff, setIsOff] = useState(false)
	const [isLeaving, setIsLeaving] = useState(false)

	useEffect(() => {
		let isStale = false
		readAppRequest(link).then(
			request => !isStale && setApp(request),
			cause => !isStale && setProblem(messageOf(cause)),
		)
		return () => {
			isStale = true
		}
	}, [link])

	useEffect(() => {
		const check = () => void assistantsWork().then(works => setIsOff(works === false))
		check()
		window.addEventListener("focus", check)
		return () => window.removeEventListener("focus", check)
	}, [])

	// The browser may bring this page back as it was left, with its buttons still off.
	useEffect(() => {
		const enable = (event: PageTransitionEvent) => event.persisted && setIsLeaving(false)
		window.addEventListener("pageshow", enable)
		return () => window.removeEventListener("pageshow", enable)
	}, [])

	const answer = (agrees: boolean) => {
		setIsLeaving(true)
		answerAppRequest(app?.ticket ?? "", agrees).then(
			url => window.location.assign(url),
			cause => setProblem(messageOf(cause)),
		)
	}

	return (
		<main className="mx-auto flex min-h-svh w-full max-w-lg flex-col justify-center gap-6 px-4 py-8">
			<div className="flex items-center gap-2 text-sm font-semibold">
				<img src="/favicon.svg" alt="" className="size-6" />
				Finpoint
			</div>
			{problem ? (
				<Problem message={problem} />
			) : app ? (
				<Question app={app} isOff={isOff} isLeaving={isLeaving} answer={answer} />
			) : null}
		</main>
	)
}
