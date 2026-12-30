"use client"

import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import AssistantsAgreement from "@/components/dialogs/assistants-agreement"
import AssistantsOffConfirmation from "@/components/dialogs/assistants-off-confirmation"
import { FormField } from "@/components/form/field"
import { UiIcon } from "@/components/icon"
import SectionHeader from "@/components/layout/section-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useOnline } from "@/hooks/use-app-update"
import { pluralize } from "@/lib/utils"
import {
	type AssistantsState,
	changeLabel,
	readAssistants,
	turnOffAssistants,
	turnOnAssistants,
} from "@/logic/assistants"
import { driveStatus } from "@/logic/drive-sync"
import { formatRelativeTime } from "@/logic/shared"
import { pathDataSettings } from "@/routes"

type Shown =
	| AssistantsState
	| { kind: "disconnected" | "offline" }
	| { kind: "failed"; message: string }

const messageOf = (cause: unknown) =>
	cause instanceof Error ? cause.message : "Google Drive request failed."

/** What Drive says about assistants, read again when the page is returned to and after each sync check. */
function useAssistants() {
	const drive = useLiveQuery(() => driveStatus(), [])
	const online = useOnline()
	const [read, setRead] = useState<Shown | null>(null)
	const latest = useRef(0)

	const isConnected = drive && drive.configured && drive.lastSyncAt !== null
	const isReadable = isConnected && online

	const refresh = useCallback(async () => {
		const turn = ++latest.current
		const next = await readAssistants().catch(
			(cause): Shown => ({ kind: "failed", message: messageOf(cause) }),
		)
		if (turn === latest.current) setRead(next)
	}, [])

	useEffect(() => {
		if (!isReadable) return
		const readAgain = () => void refresh()
		readAgain()
		window.addEventListener("focus", readAgain)
		return () => {
			window.removeEventListener("focus", readAgain)
			latest.current++
			setRead(null)
		}
	}, [isReadable, refresh])

	const checkedAt = drive?.lastCheckAt
	const seenCheck = useRef(checkedAt)
	useEffect(() => {
		if (seenCheck.current && checkedAt !== seenCheck.current && isReadable) void refresh()
		seenCheck.current = checkedAt
	}, [checkedAt, isReadable, refresh])

	const shown: Shown | null = !drive
		? null
		: !isConnected
			? { kind: "disconnected" }
			: !online
				? { kind: "offline" }
				: read
	return { shown, refresh }
}

function DataLink() {
	return (
		<Link href={pathDataSettings()} className="text-foreground underline underline-offset-2">
			Data
		</Link>
	)
}

function Line({ text, children }: { text: React.ReactNode; children?: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<p className="text-sm text-muted-foreground">{text}</p>
			{children}
		</div>
	)
}

function Connected({
	address,
	state: { waiting, refused },
}: {
	address: string
	state: Extract<AssistantsState, { kind: "on" }>
}) {
	const copy = () =>
		navigator.clipboard.writeText(address).then(
			() => toast.success("Address copied."),
			() => toast.error("Could not copy the address."),
		)

	return (
		<>
			<FormField
				id="assistants_address"
				label="Address for your AI app"
				description="Add it there as a custom connector or MCP server."
			>
				<div className="flex gap-2">
					<Input
						id="assistants_address"
						readOnly
						className="min-w-0 flex-1 font-mono"
						value={address}
						onFocus={event => event.target.select()}
					/>
					<Button type="button" variant="outline" onClick={() => void copy()}>
						<UiIcon icon="lucide:copy" />
						Copy address
					</Button>
				</div>
			</FormField>
			<p className="text-sm text-muted-foreground">
				{waiting ? (
					<>
						<span className="font-medium text-foreground tabular-nums">
							{pluralize(waiting, "AI change")}
						</span>{" "}
						waiting. Finpoint applies them when it syncs.
					</>
				) : (
					"No AI changes waiting."
				)}
			</p>
			{refused.length ? (
				<section aria-labelledby="refused_changes" className="grid gap-2">
					<h3 id="refused_changes" className="text-sm font-medium">
						Latest changes not made
					</h3>
					<ul className="grid gap-2">
						{refused.map(({ id, operation, message, refused_at }) => (
							<li
								key={id}
								className="grid gap-0.5 rounded-lg border bg-muted/20 px-3 py-2.5 text-xs"
							>
								<div className="flex items-baseline justify-between gap-3">
									<span className="font-medium">{changeLabel(operation)}</span>
									<span className="shrink-0 text-muted-foreground tabular-nums">
										{formatRelativeTime(refused_at)}
									</span>
								</div>
								<p className="break-words text-muted-foreground">{message}</p>
							</li>
						))}
					</ul>
				</section>
			) : null}
		</>
	)
}

export default function AssistantsCard({ address }: { address: string }) {
	const { shown, refresh } = useAssistants()
	const [asking, setAsking] = useState<"on" | "off" | null>(null)
	const [isBusy, setIsBusy] = useState(false)
	const buttonRef = useRef<HTMLButtonElement>(null)

	const perform = async (run: () => Promise<void>, done: string) => {
		setIsBusy(true)
		try {
			await run()
			toast.success(done)
		} catch (cause) {
			toast.error(messageOf(cause))
		}
		await refresh()
		setIsBusy(false)
	}

	const turnOn = (text: string, label: string) => (
		<Line text={text}>
			<Button
				ref={buttonRef}
				type="button"
				className="shrink-0 self-start sm:self-auto"
				disabled={isBusy}
				onClick={() => setAsking("on")}
			>
				{isBusy ? "Turning on…" : label}
			</Button>
		</Line>
	)

	const body = () => {
		switch (shown?.kind) {
			case undefined:
				return null
			case "disconnected":
				return (
					<Line
						text={
							<>
								Needs Google Drive sync. Connect it in <DataLink />.
							</>
						}
					/>
				)
			case "offline":
				return (
					<Line text="You're offline, so Finpoint cannot check whether assistants are on." />
				)
			case "signed-out":
				return (
					<Line
						text={
							<>
								Google sign-in has expired, so Finpoint cannot check whether
								assistants are on. Reconnect in <DataLink />.
							</>
						}
					/>
				)
			case "failed":
				return (
					<Line
						text={`Finpoint cannot check whether assistants are on. ${shown.message}`}
					>
						<Button
							type="button"
							variant="outline"
							className="shrink-0 self-start sm:self-auto"
							onClick={() => void refresh()}
						>
							Try again
						</Button>
					</Line>
				)
			case "off":
				return turnOn("No assistant can reach your data.", "Turn on")
			case "outdated":
				return turnOn(
					"What you agreed to has changed, so assistants have stopped.",
					"Review and turn on",
				)
			case "unreadable":
				return turnOn(
					"Finpoint cannot read this setting in your Drive, so assistants have stopped.",
					"Turn on again",
				)
			case "on":
				return <Connected address={address} state={shown} />
		}
	}

	return (
		<Card className="gap-0 py-0">
			<SectionHeader
				icon="lucide:bot"
				title="AI assistants"
				description="Ask Claude, ChatGPT and other AI apps about your finances, or have them make changes."
				badge={
					shown?.kind === "on" ? (
						<Badge>On</Badge>
					) : shown?.kind === "off" ? (
						<Badge variant="secondary">Off</Badge>
					) : null
				}
			/>
			<CardContent className="grid gap-4 py-4">{body()}</CardContent>
			{shown?.kind === "on" ? (
				<CardFooter className="justify-end border-t bg-muted/20 py-3 [.border-t]:pt-3">
					<Button
						ref={buttonRef}
						type="button"
						variant="outline"
						disabled={isBusy}
						onClick={() => setAsking("off")}
					>
						{isBusy ? "Turning off…" : "Turn off"}
					</Button>
				</CardFooter>
			) : null}
			<AssistantsAgreement
				isOpen={asking === "on"}
				setIsOpen={open => setAsking(open ? "on" : null)}
				onAgree={() => void perform(turnOnAssistants, "AI assistants turned on.")}
				onClosed={() => buttonRef.current?.focus()}
			/>
			<AssistantsOffConfirmation
				waiting={shown?.kind === "on" ? shown.waiting : 0}
				isOpen={asking === "off"}
				setIsOpen={open => setAsking(open ? "off" : null)}
				onConfirm={() => void perform(turnOffAssistants, "AI assistants turned off.")}
				onClosed={() => buttonRef.current?.focus()}
			/>
		</Card>
	)
}
