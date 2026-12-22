// Owns: what the sync status looks like: copy, icon and tone for the sidebar dot, the Data page's
// Drive card: its status (`banner`), Drive state line and the link between the two copies. Pure: components own classes.
// Invariants: each of the four has its own precedence, so one snapshot can read differently in each
// (pushing while up to date and pushing in conflict share a link but not a Drive state).

import type { SyncActivity, SyncSnapshot } from "@/logic/auto-sync"
import { formatRelativeTime } from "@/logic/shared"

export type SyncTone = "good" | "busy" | "warning" | "danger" | "neutral"

export type SyncPresentation = {
	sidebar: { tone: SyncTone; title: string; busy: boolean } | null
	driveCopy: { tone: SyncTone; label: string }
	link: { tone: SyncTone; icon: string; label: string }
	banner: { tone: SyncTone; icon: string; title: string; detail: string }
}

const ACTIVITY_LABELS: Record<NonNullable<SyncActivity>, string> = {
	checking: "Checking Drive",
	pushing: "Writing to Drive",
	pulling: "Reading from Drive",
}

type SyncState = { tone: SyncTone; title: string }

function sidebarState(sync: SyncSnapshot): SyncState {
	if (sync.activity) return { tone: "busy", title: `${ACTIVITY_LABELS[sync.activity]}…` }
	if (sync.kind === "conflict") return { tone: "warning", title: "Needs your decision" }
	if (sync.paused) return { tone: "neutral", title: "Sync paused" }
	if (sync.kind === "needs-auth") return { tone: "danger", title: "Reconnect Google Drive" }
	if (sync.kind === "offline")
		return { tone: sync.localDirty ? "warning" : "neutral", title: "Offline" }
	if (sync.kind === "local-changes") return { tone: "busy", title: "Changes waiting to sync" }
	if (sync.kind === "never-synced") return { tone: "busy", title: "Not connected yet" }
	if (sync.kind === "error") return { tone: "danger", title: sync.error ?? "Sync failed" }
	return { tone: "good", title: "In sync" }
}

export function syncSidebar(sync: SyncSnapshot): SyncPresentation["sidebar"] {
	if (!sync.configured) return null
	return { ...sidebarState(sync), busy: sync.activity != null }
}

function driveCopyOf(sync: SyncSnapshot): SyncPresentation["driveCopy"] {
	if (sync.kind === "conflict") return { tone: "warning", label: "Needs your decision" }
	if (sync.paused) return { tone: "neutral", label: "Paused" }
	if (sync.kind === "needs-auth") return { tone: "danger", label: "Reconnect needed" }
	if (sync.kind === "offline") return { tone: "neutral", label: "Offline" }
	if (sync.kind === "error") return { tone: "danger", label: "Sync failed" }
	if (!sync.remoteModifiedTime) return { tone: "neutral", label: "No copy yet" }
	if (sync.localDirty) return { tone: "neutral", label: "Behind this browser" }
	return { tone: "good", label: "Up to date" }
}

function linkOf(sync: SyncSnapshot): SyncPresentation["link"] {
	if (sync.activity)
		return { tone: "busy", icon: "lucide:refresh-cw", label: ACTIVITY_LABELS[sync.activity] }
	if (sync.kind === "conflict")
		return { tone: "warning", icon: "lucide:git-compare-arrows", label: "Both sides changed" }
	if (sync.paused) return { tone: "neutral", icon: "lucide:pause", label: "Sync paused" }
	if (sync.kind === "needs-auth")
		return { tone: "danger", icon: "lucide:unlink", label: "Sign-in expired" }
	if (sync.kind === "error")
		return { tone: "danger", icon: "lucide:triangle-alert", label: "Sync failed" }
	if (sync.kind === "offline")
		return { tone: "neutral", icon: "lucide:wifi-off", label: "Offline" }
	if (sync.localDirty)
		return { tone: "busy", icon: "lucide:arrow-right", label: "Changes waiting to sync" }
	return { tone: "good", icon: "lucide:check", label: "In sync" }
}

function bannerOf(sync: SyncSnapshot, now: number): SyncPresentation["banner"] {
	if (!sync.configured)
		return {
			tone: "neutral",
			icon: "lucide:hard-drive",
			title: "Saved in this browser only",
			detail: "Download a backup file below to keep a copy somewhere safe.",
		}
	if (sync.activity)
		return {
			tone: "busy",
			icon: "lucide:refresh-cw",
			title: `${ACTIVITY_LABELS[sync.activity]}…`,
			detail:
				sync.activityStartedAt != null
					? `Started ${Math.max(0, Math.round((now - sync.activityStartedAt) / 1000))}s ago`
					: "Just started",
		}
	if (sync.kind === "never-synced")
		return {
			tone: "neutral",
			icon: "lucide:cloud-off",
			title: "Not backed up yet",
			detail: "Connect your own Google Drive to keep every device in sync.",
		}
	if (sync.kind === "conflict")
		return {
			tone: "warning",
			icon: "lucide:git-compare-arrows",
			title: "Needs your decision",
			detail: `This browser and Google Drive both changed${sync.conflictAt ? ` (Drive copy from ${new Date(sync.conflictAt).toLocaleString()})` : ""}. Keep one; the other is replaced.`,
		}
	if (sync.paused)
		return {
			tone: "neutral",
			icon: "lucide:circle-pause",
			title: "Sync paused",
			detail: sync.localDirty
				? "Changes stay in this browser until you resume."
				: "Nothing leaves or reaches this browser until you resume.",
		}
	if (sync.kind === "needs-auth")
		return {
			tone: "danger",
			icon: "lucide:key-round",
			title: "Reconnect Google Drive",
			detail: "Sign-in expired, so background sync has paused.",
		}
	if (sync.kind === "error")
		return {
			tone: "danger",
			icon: "lucide:triangle-alert",
			title: "Sync failed",
			detail: sync.error ?? "Try again in a moment.",
		}
	if (sync.kind === "offline")
		return {
			tone: "neutral",
			icon: "lucide:wifi-off",
			title: "Offline",
			detail: sync.localDirty
				? "Your changes will sync when you're back online."
				: "Nothing waiting to sync.",
		}
	if (sync.localDirty)
		return {
			tone: "busy",
			icon: "lucide:cloud-upload",
			title: "Changes waiting to sync",
			detail: "They're saved here and will reach Drive shortly.",
		}
	return {
		tone: "good",
		icon: "lucide:cloud-check",
		title: "In sync with Google Drive",
		detail: sync.lastSyncAt
			? `Last synced ${formatRelativeTime(sync.lastSyncAt, now)}`
			: "Everything is backed up.",
	}
}

export function syncPresentation(sync: SyncSnapshot, now: number): SyncPresentation {
	return {
		sidebar: syncSidebar(sync),
		driveCopy: driveCopyOf(sync),
		link: linkOf(sync),
		banner: bannerOf(sync, now),
	}
}
