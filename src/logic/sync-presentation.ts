// Owns: what the sync status looks like: copy, icon and tone for the sidebar dot, the Data page's
// banner, its Drive state line and the link between the two copies. Pure: components own classes.
// Entry points: syncPresentation, syncSidebar.
// Invariants: each of the four has its own precedence, so one snapshot can read differently in each
// (pushing while up to date and pushing in conflict share a link but not a Drive state).

import type { SyncSnapshot } from "@/logic/auto-sync"
import { formatRelativeTime } from "@/logic/shared"

export type SyncTone = "good" | "busy" | "warning" | "danger" | "neutral"

export type SyncPresentation = {
	sidebar: { tone: SyncTone; title: string; busy: boolean } | null
	driveCopy: { tone: SyncTone; label: string }
	link: { tone: SyncTone; icon: string; label: string }
	banner: { tone: SyncTone; icon: string; title: string; detail: string }
}

/** The sidebar dot; `null` until Drive is set up. */
export function syncSidebar(sync: SyncSnapshot): SyncPresentation["sidebar"] {
	if (!sync.configured) return null
	const busy = sync.activity != null
	const tone: SyncTone =
		sync.activity != null
			? "busy"
			: sync.kind === "conflict"
				? "warning"
				: sync.paused
					? "neutral"
					: sync.kind === "needs-auth" || sync.kind === "error"
						? "danger"
						: sync.kind === "offline"
							? sync.localDirty
								? "warning"
								: "neutral"
							: sync.kind === "local-changes" || sync.kind === "never-synced"
								? "busy"
								: "good"
	const title =
		sync.activity === "checking"
			? "Checking Drive…"
			: sync.activity === "pushing"
				? "Writing to Drive…"
				: sync.activity === "pulling"
					? "Reading from Drive…"
					: sync.kind === "conflict"
						? "Needs your decision"
						: sync.paused
							? "Sync paused"
							: sync.kind === "needs-auth"
								? "Reconnect Google Drive"
								: sync.kind === "offline"
									? "Offline"
									: sync.kind === "local-changes"
										? "Changes waiting to sync"
										: sync.kind === "never-synced"
											? "Not connected yet"
											: sync.kind === "error"
												? (sync.error ?? "Sync failed")
												: "In sync"
	return { tone, title, busy }
}

export function syncPresentation(sync: SyncSnapshot, now: number): SyncPresentation {
	const driveCopy: SyncPresentation["driveCopy"] =
		sync.kind === "conflict"
			? { tone: "warning", label: "Needs your decision" }
			: sync.paused
				? { tone: "neutral", label: "Paused" }
				: sync.kind === "needs-auth"
					? { tone: "danger", label: "Reconnect needed" }
					: sync.kind === "offline"
						? { tone: "neutral", label: "Offline" }
						: sync.kind === "error"
							? { tone: "danger", label: "Sync failed" }
							: !sync.remoteModifiedTime
								? { tone: "neutral", label: "No copy yet" }
								: sync.localDirty
									? { tone: "neutral", label: "Behind this browser" }
									: { tone: "good", label: "Up to date" }
	const activityLabel =
		sync.activity === "checking"
			? "Checking Drive"
			: sync.activity === "pushing"
				? "Writing to Drive"
				: "Reading from Drive"
	// The line between the two copies: what is moving, or what stops them matching. Waiting
	// changes share the banner's and the sidebar's blue.
	const link: SyncPresentation["link"] = sync.activity
		? { tone: "busy", icon: "lucide:refresh-cw", label: activityLabel }
		: sync.kind === "conflict"
			? { tone: "warning", icon: "lucide:git-compare-arrows", label: "Both sides changed" }
			: sync.paused
				? { tone: "neutral", icon: "lucide:pause", label: "Sync paused" }
				: sync.kind === "needs-auth"
					? { tone: "danger", icon: "lucide:unlink", label: "Sign-in expired" }
					: sync.kind === "error"
						? { tone: "danger", icon: "lucide:triangle-alert", label: "Sync failed" }
						: sync.kind === "offline"
							? { tone: "neutral", icon: "lucide:wifi-off", label: "Offline" }
							: sync.localDirty
								? {
										tone: "busy",
										icon: "lucide:arrow-right",
										label: "Changes waiting to sync",
									}
								: { tone: "good", icon: "lucide:check", label: "In sync" }
	const banner: SyncPresentation["banner"] = !sync.configured
		? {
				tone: "neutral",
				icon: "lucide:hard-drive",
				title: "Saved in this browser only",
				detail: "Download a backup file below to keep a copy somewhere safe.",
			}
		: sync.activity
			? {
					tone: "busy",
					icon: "lucide:refresh-cw",
					title: `${activityLabel}…`,
					detail:
						sync.activityStartedAt != null
							? `Started ${Math.max(0, Math.round((now - sync.activityStartedAt) / 1000))}s ago`
							: "Just started",
				}
			: sync.kind === "never-synced"
				? {
						tone: "neutral",
						icon: "lucide:cloud-off",
						title: "Not backed up yet",
						detail: "Connect your own Google Drive to keep every device in sync.",
					}
				: sync.kind === "conflict"
					? {
							tone: "warning",
							icon: "lucide:git-compare-arrows",
							title: "Needs your decision",
							detail: `This browser and Google Drive both changed${sync.conflictAt ? ` (Drive copy from ${new Date(sync.conflictAt).toLocaleString()})` : ""}. Keep one; the other is replaced.`,
						}
					: sync.paused
						? {
								tone: "neutral",
								icon: "lucide:circle-pause",
								title: "Sync paused",
								detail: sync.localDirty
									? "Changes stay in this browser until you resume."
									: "Nothing leaves or reaches this browser until you resume.",
							}
						: sync.kind === "needs-auth"
							? {
									tone: "danger",
									icon: "lucide:key-round",
									title: "Reconnect Google Drive",
									detail: "Sign-in expired, so background sync has paused.",
								}
							: sync.kind === "error"
								? {
										tone: "danger",
										icon: "lucide:triangle-alert",
										title: "Sync failed",
										detail: sync.error ?? "Try again in a moment.",
									}
								: sync.kind === "offline"
									? {
											tone: "neutral",
											icon: "lucide:wifi-off",
											title: "Offline",
											detail: sync.localDirty
												? "Your changes will sync when you're back online."
												: "Nothing waiting to sync.",
										}
									: sync.localDirty
										? {
												tone: "busy",
												icon: "lucide:cloud-upload",
												title: "Changes waiting to sync",
												detail: "They're saved here and will reach Drive shortly.",
											}
										: {
												tone: "good",
												icon: "lucide:cloud-check",
												title: "In sync with Google Drive",
												detail: sync.lastSyncAt
													? `Last synced ${formatRelativeTime(sync.lastSyncAt, now)}`
													: "Everything is backed up.",
											}
	return { sidebar: syncSidebar(sync), driveCopy, link, banner }
}
