// Owns: shared helpers for the logic layer: new ids and sync times, with core's money in integer
// cents and pair keys.

export { fromCents, toCents } from "@/core/currencies"
export { pairIds, pairKey } from "@/core/rows"

export function newId(): string {
	return crypto.randomUUID()
}

/** True when the Drive copy postdates the last sync. skewMs corrects a wrong
 * device clock using server-observed time (see getClockSkewMs): positive when
 * this device runs ahead. */
export function isRemoteNewer(
	remoteModifiedTime: string,
	lastSyncAt: string | null,
	skewMs = 0,
): boolean {
	if (!lastSyncAt) return true
	return new Date(remoteModifiedTime).getTime() > new Date(lastSyncAt).getTime() - skewMs
}

export function formatRelativeTime(iso: string, now: number = Date.now()): string {
	const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
	const abs = Math.abs(seconds)
	if (abs <= 1) return "now"
	const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "narrow" })
	if (abs < 60) return relative.format(seconds, "second")
	if (abs < 3600) return relative.format(Math.trunc(seconds / 60), "minute")
	if (abs < 86400) return relative.format(Math.trunc(seconds / 3600), "hour")
	return relative.format(Math.trunc(seconds / 86400), "day")
}
