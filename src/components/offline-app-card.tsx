"use client"

import { useState } from "react"
import { UiIcon } from "@/components/icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useStandalone } from "@/hooks/use-app-update"
import type { AppUpdateSnapshot } from "@/lib/app-update"
import { cn } from "@/lib/utils"

const IS_DEV = process.env.NODE_ENV !== "production"
const PREVIEW_RELEASE = /^\d{6}\.\d+\.\d+$/

const TONES = {
	good: { ring: "", tile: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
	update: {
		ring: "ring-sky-500/40",
		tile: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
	},
	offline: {
		ring: "ring-amber-500/40 bg-amber-500/5",
		tile: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
	},
	neutral: { ring: "", tile: "bg-muted text-muted-foreground" },
}

type Status = {
	tone: keyof typeof TONES
	icon: string
	spin?: boolean
	title: string
	detail: string
}

function offlineStatus(update: AppUpdateSnapshot, online: boolean, standalone: boolean): Status {
	if (!online)
		return {
			tone: "offline",
			icon: "lucide:wifi-off",
			title: "You're offline - Finpoint is running locally",
			detail: "Changes are saved on this device.",
		}
	if (update.updateReady)
		return {
			tone: "update",
			icon: "lucide:download",
			title: "Update ready",
			detail: "Applies the next time you open Finpoint, or reload into it now.",
		}
	if (update.installing)
		return {
			tone: "update",
			icon: "lucide:loader-circle",
			spin: true,
			title: "Installing update…",
			detail: "Downloading the latest version in the background.",
		}
	if (update.offlineReady)
		return {
			tone: "good",
			icon: "lucide:circle-check",
			title: "Ready for offline use",
			detail: standalone
				? "Opens without a connection, even on a flight."
				: "Opens without a connection, even on a flight. Install it from your browser menu to use it as an app.",
		}
	if (update.supported)
		return {
			tone: "neutral",
			icon: "lucide:circle-dashed",
			title: "Saving for offline use…",
			detail: "Keep Finpoint open until this finishes.",
		}
	return {
		tone: "neutral",
		icon: "lucide:info",
		title: "Offline use unavailable",
		detail: IS_DEV
			? "Runs in production builds only."
			: "This browser does not allow it, as in private browsing. Your data still stays in this browser.",
	}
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
	disabled?: boolean
	onCheckUpdate: () => void
	onApplyUpdate: () => void
}) {
	const standalone = useStandalone()
	const [updating, setUpdating] = useState(false)

	if (online && !update.settled) return null
	const { tone, icon, spin, title, detail } = offlineStatus(update, online, standalone)
	const showAction = update.supported && (update.updateReady || (online && !update.installing))
	const showFooter = Boolean(update.release) || showAction
	const isPreview = update.release ? PREVIEW_RELEASE.test(update.release) : false

	return (
		<section
			aria-label="Finpoint on this device"
			className={cn(
				"flex flex-col gap-3 rounded-lg bg-card px-4 py-3.5 ring-1 ring-foreground/10 transition-colors duration-200 ease-out sm:flex-row sm:items-center sm:justify-between",
				TONES[tone].ring,
			)}
		>
			<div role="status" className="flex min-w-0 items-center gap-3">
				<span
					className={cn(
						"grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-200 ease-out",
						TONES[tone].tile,
					)}
				>
					<UiIcon
						icon={icon}
						className={cn(
							"size-4",
							spin &&
								"animate-spin [animation-duration:2s] motion-reduce:animate-none",
						)}
					/>
				</span>
				<div
					key={title}
					className="min-w-0 animate-in duration-200 ease-out fade-in-0 motion-reduce:animate-none"
				>
					<h3 className="text-sm font-semibold">{title}</h3>
					<p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
				</div>
			</div>
			{showFooter ? (
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t pt-3 sm:border-t-0 sm:pt-0">
					{update.release ? (
						<div className="flex items-center gap-1.5">
							<span className="text-xs text-muted-foreground">
								Version{" "}
								<span
									className="font-mono font-medium text-foreground tabular-nums"
									title={update.version ? `Build ${update.version}` : undefined}
								>
									{update.release}
								</span>
							</span>
							{isPreview ? <Badge variant="secondary">Preview</Badge> : null}
						</div>
					) : null}
					{showAction ? (
						update.updateReady ? (
							<Button
								type="button"
								disabled={updating}
								onClick={() => {
									setUpdating(true)
									onApplyUpdate()
								}}
							>
								<UiIcon icon="lucide:download" />
								{updating ? "Updating…" : "Update now"}
							</Button>
						) : (
							<Button
								type="button"
								variant="outline"
								disabled={disabled || checking}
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
						)
					) : null}
				</div>
			) : null}
		</section>
	)
}
