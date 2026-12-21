"use client"

import { useState } from "react"
import { UiIcon } from "@/components/icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useStandalone } from "@/hooks/use-app-update"
import type { AppUpdateSnapshot } from "@/lib/app-update"
import { cn } from "@/lib/utils"

const IS_DEV = process.env.NODE_ENV !== "production"

function StatusRow({
	icon,
	iconClassName,
	title,
	badge,
	description,
	className,
	children,
}: {
	icon: string
	iconClassName?: string
	title: string
	badge?: React.ReactNode
	description: string
	className?: string
	children?: React.ReactNode
}) {
	return (
		<div
			className={cn(
				"flex flex-col gap-3 border-b px-4 py-4 transition-colors duration-200 ease-out last:border-b-0 sm:flex-row sm:items-center sm:justify-between md:px-6",
				className,
			)}
		>
			<div className="flex items-start gap-3">
				<span
					className={cn(
						"grid size-9 shrink-0 place-items-center rounded-lg border bg-background transition-colors duration-200 ease-out",
						iconClassName,
					)}
				>
					<UiIcon icon={icon} className="size-4" />
				</span>
				<div className="min-w-0">
					<div className="flex flex-wrap items-center gap-2">
						<p className="text-sm font-semibold">{title}</p>
						{badge}
					</div>
					<p className="mt-0.5 max-w-xl text-xs text-muted-foreground">{description}</p>
				</div>
			</div>
			{children ? <div className="flex shrink-0 gap-2 sm:justify-end">{children}</div> : null}
		</div>
	)
}

export default function OfflineAppCard({
	update,
	online,
	checking,
	disabled,
	onCheckUpdate,
	onApplyUpdate,
}: {
	update: AppUpdateSnapshot
	online: boolean
	checking: boolean
	disabled: boolean
	onCheckUpdate: () => void
	onApplyUpdate: () => void
}) {
	const standalone = useStandalone()
	const [updating, setUpdating] = useState(false)

	const handleApplyUpdate = () => {
		setUpdating(true)
		onApplyUpdate()
	}

	const versionChip = update.version ? (
		<code
			title="Running version"
			className="rounded-md border bg-background px-1.5 py-0.5 font-mono text-[0.6875rem] font-normal text-muted-foreground tabular-nums"
		>
			{update.version}
		</code>
	) : null

	return (
		<Card className="gap-0 py-0">
			<CardHeader className="flex flex-row items-start gap-3 border-b px-4 py-4 md:px-6">
				<span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
					<UiIcon icon="lucide:monitor-smartphone" className="size-4" />
				</span>
				<div className="grid min-w-0 flex-1 gap-1">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<CardTitle>Offline &amp; updates</CardTitle>
						<Badge
							variant="outline"
							className={cn(
								"gap-1.5 transition-colors duration-200 ease-out",
								online
									? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
									: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
							)}
						>
							{online ? (
								<span className="size-1.5 rounded-full bg-emerald-500" />
							) : (
								<UiIcon icon="lucide:wifi-off" className="size-3" />
							)}
							{online ? "Online" : "Offline"}
						</Badge>
					</div>
					<CardDescription>
						Runs directly on this device, with or without an internet connection.
					</CardDescription>
				</div>
			</CardHeader>

			{online ? null : (
				<div
					role="status"
					className="flex animate-in items-start gap-3 border-b bg-amber-500/[0.06] px-4 py-3.5 duration-200 ease-out fade-in-0 slide-in-from-top-1 md:px-6"
				>
					<span className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
						<UiIcon icon="lucide:wifi-off" className="size-4" />
					</span>
					<div className="min-w-0">
						<p className="text-sm font-semibold">
							You&apos;re offline - Finpoint is running locally
						</p>
						<p className="mt-0.5 max-w-xl text-xs text-muted-foreground">
							All your data is on this device. Edits are saved here and will sync to
							Google Drive when you reconnect.
						</p>
					</div>
				</div>
			)}

			{update.supported ? (
				<>
					<StatusRow
						icon={update.offlineReady ? "lucide:circle-check" : "lucide:circle-dashed"}
						iconClassName={
							update.offlineReady
								? "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
								: "text-muted-foreground"
						}
						title={
							update.offlineReady
								? "Ready for offline use"
								: "Not saved for offline use yet"
						}
						badge={
							update.offlineReady && standalone ? (
								<Badge variant="secondary">Installed</Badge>
							) : null
						}
						description={
							update.offlineReady
								? standalone
									? "Finpoint is saved on this device, so it opens and works without a connection, even on a flight."
									: "Finpoint is saved on this device, so it opens and works without a connection, even on a flight. Install it as an app or add it to your home screen from your browser menu."
								: "Keep this tab open briefly while Finpoint saves its files to this device."
						}
					/>

					{update.updateReady ? (
						<StatusRow
							icon="lucide:download"
							iconClassName="border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400"
							title="Update ready"
							badge={
								versionChip ? (
									<span className="inline-flex items-center gap-1.5 text-[0.6875rem] font-normal text-muted-foreground">
										Running {versionChip}
									</span>
								) : null
							}
							description="A new version of Finpoint is ready. Update now to reload, or leave it and it will apply next time you open Finpoint."
							className="bg-sky-500/[0.06]"
						>
							<Button type="button" disabled={updating} onClick={handleApplyUpdate}>
								<UiIcon
									icon={updating ? "lucide:refresh-cw" : "lucide:download"}
									className={cn(
										updating &&
											"animate-spin [animation-duration:2s] motion-reduce:animate-none",
									)}
								/>
								{updating ? "Updating…" : "Update now"}
							</Button>
						</StatusRow>
					) : (
						<StatusRow
							icon="lucide:refresh-cw"
							title="App version"
							badge={versionChip}
							description={
								online
									? "Finpoint checks for updates automatically and applies them on your next launch."
									: "Reconnect to check for updates."
							}
						>
							<Button
								type="button"
								variant="outline"
								disabled={disabled || checking || !online}
								onClick={onCheckUpdate}
							>
								<UiIcon
									icon="lucide:refresh-cw"
									className={cn(
										checking &&
											"animate-spin [animation-duration:2s] motion-reduce:animate-none",
									)}
								/>
								{checking ? "Checking…" : "Check for updates"}
							</Button>
						</StatusRow>
					)}
				</>
			) : update.settled ? (
				<StatusRow
					icon="lucide:info"
					iconClassName="text-muted-foreground"
					title={
						IS_DEV ? "Offline mode disabled in development" : "Offline app unavailable"
					}
					description={
						IS_DEV
							? "Offline caching and app updates run in production builds only. Your data still stays in this browser."
							: "This browser does not allow offline app storage, such as in private browsing. Your data still stays in this browser while this tab is open."
					}
				/>
			) : null}
		</Card>
	)
}
