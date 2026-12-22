// Owns: what the sync status looks like: copy, icon and tone for the sidebar dot, the Data page's
// Drive card: its status (`banner`) and the link between the two copies. Pure: components own classes.
// Invariants: each of the three has its own precedence, so one snapshot can read differently in each
// (offline with changes waiting warns in the sidebar but stays neutral on the card).

import type { SyncActivity, SyncSnapshot } from "@/logic/auto-sync"
import { formatRelativeTime } from "@/logic/shared"

export type SyncTone = "good" | "busy" | "warning" | "danger" | "neutral"

export type SyncPresentation = {
	sidebar: { tone: SyncTone; title: string; busy: boolean } | null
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
			detail: "",
		}
	if (sync.kind === "never-synced")
		return {
			tone: "neutral",
			icon: "lucide:cloud-off",
			title: "Sync across devices",
			detail: "Keep a copy in your Google Drive.",
		}
	if (sync.kind === "conflict")
		return {
			tone: "warning",
			icon: "lucide:git-compare-arrows",
			title: "Both copies changed",
			detail: "Overwrite this browser to keep the Drive copy, or Drive to keep this one.",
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
			title: "Sign-in expired",
			detail: "Reconnect to resume syncing.",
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
		title: "In sync",
		detail: sync.lastSyncAt
			? `Last synced ${formatRelativeTime(sync.lastSyncAt, now)}`
			: "Everything is backed up.",
	}
}

export function syncPresentation(sync: SyncSnapshot, now: number): SyncPresentation {
	return {
		sidebar: syncSidebar(sync),
		link: linkOf(sync),
		banner: bannerOf(sync, now),
	}
}
