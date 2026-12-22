"use client"

import { useState } from "react"
import { UiIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { useStandalone } from "@/hooks/use-app-update"
import type { AppUpdateSnapshot } from "@/lib/app-update"
import { cn } from "@/lib/utils"
import type { SyncPresentation } from "@/logic/sync-presentation"

const IS_DEV = process.env.NODE_ENV !== "production"

const TONES = {
	good: { ring: "", tile: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
	update: {
		ring: "border-sky-500/30",
		tile: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
	},
	offline: {
		ring: "border-amber-500/40 bg-amber-500/5",
		tile: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
	},
	neutral: { ring: "", tile: "bg-muted text-muted-foreground" },
}

type Status = { tone: keyof typeof TONES; icon: string; title: string; detail: string }
type LocalStatus = SyncPresentation["banner"] | null

function offlineStatus(
	update: AppUpdateSnapshot,
	online: boolean,
	local: LocalStatus,
	syncs: boolean,
	standalone: boolean,
): Status {
	if (!online)
		return {
			tone: "offline",
			icon: "lucide:wifi-off",
			title: "You're offline - Finpoint is running locally",
			detail: syncs
				? "Changes are saved on this device and sync to Google Drive when you reconnect."
				: "Changes are saved on this device.",
		}
	if (update.updateReady)
		return {
			tone: "update",
			icon: "lucide:download",
			title: "Update ready",
			detail: "Applies the next time you open Finpoint, or reload into it now.",
		}
	if (update.offlineReady && local)
		return {
			tone: "good",
			icon: "lucide:circle-check",
			title: "Saved in this browser, ready offline",
			detail: `Opens without a connection, even on a flight. ${local.detail}`,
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
	if (local) return { ...local, tone: "neutral" }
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
	local,
	syncs,
	checking,
	disabled,
	onCheckUpdate,
	onApplyUpdate,
}: {
	update: AppUpdateSnapshot
	online: boolean
	/** Where the data is kept, when Drive is not available and this row is the only status. */
	local: LocalStatus
	syncs: boolean
	checking: boolean
	disabled: boolean
	onCheckUpdate: () => void
	onApplyUpdate: () => void
}) {
	const standalone = useStandalone()
	const [updating, setUpdating] = useState(false)

	if (online && !update.settled) return null
	const { tone, icon, title, detail } = offlineStatus(update, online, local, syncs, standalone)

	return (
		<section
			aria-label="Finpoint on this device"
			className={cn(
				"flex flex-col gap-3 rounded-xl border bg-card px-4 py-3 transition-colors duration-200 ease-out sm:flex-row sm:items-center sm:justify-between",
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
					<UiIcon icon={icon} className="size-4" />
				</span>
				<div
					key={title}
					className="min-w-0 animate-in duration-200 ease-out fade-in-0 motion-reduce:animate-none"
				>
					<h3 className="text-sm font-semibold">{title}</h3>
					<p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
				</div>
			</div>
			{update.supported && (online || update.updateReady) ? (
				<div className="flex shrink-0 items-center justify-between gap-3 pl-12 sm:pl-0">
					{update.release ? (
						<span className="text-[0.6875rem] text-muted-foreground">
							Version{" "}
							<span className="font-mono" title={`Build ${update.version}`}>
								{update.release}
							</span>
						</span>
					) : null}
					{update.updateReady ? (
						<Button
							type="button"
							disabled={updating}
							onClick={() => {
								setUpdating(true)
								onApplyUpdate()
							}}
						>
							{updating ? "Updating…" : "Update now"}
						</Button>
					) : (
						<Button
							type="button"
							variant="outline"
							disabled={disabled || checking}
							onClick={onCheckUpdate}
						>
							{checking ? "Checking…" : "Check for updates"}
						</Button>
					)}
				</div>
			) : null}
		</section>
	)
}
