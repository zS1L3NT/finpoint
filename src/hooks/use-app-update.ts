import { useEffect, useSyncExternalStore } from "react"
import { toast } from "sonner"
import {
	type AppUpdateSnapshot,
	applyUpdate,
	getAppUpdateSnapshot,
	subscribeAppUpdate,
} from "@/lib/app-update"

export function useAppUpdate(): AppUpdateSnapshot {
	return useSyncExternalStore(subscribeAppUpdate, getAppUpdateSnapshot, getAppUpdateSnapshot)
}

const subscribeOnline = (listener: () => void) => {
	window.addEventListener("online", listener)
	window.addEventListener("offline", listener)
	return () => {
		window.removeEventListener("online", listener)
		window.removeEventListener("offline", listener)
	}
}

/** The browser's connection state; true during server rendering. */
export function useOnline(): boolean {
	return useSyncExternalStore(
		subscribeOnline,
		() => navigator.onLine,
		() => true,
	)
}

const standaloneQuery = () => window.matchMedia("(display-mode: standalone)")

const subscribeStandalone = (listener: () => void) => {
	const media = standaloneQuery()
	media.addEventListener("change", listener)
	return () => media.removeEventListener("change", listener)
}

const getStandaloneSnapshot = () =>
	standaloneQuery().matches ||
	(navigator as Navigator & { standalone?: boolean }).standalone === true

/** Whether Finpoint is running as an installed app; false during server rendering. */
export function useStandalone(): boolean {
	return useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false)
}

export function useAppUpdateToast(): void {
	const { updateReady } = useAppUpdate()
	useEffect(() => {
		if (!updateReady) return
		const id = toast.info("Update Finpoint", {
			id: "app-update",
			description: "Reload now, or wait until your next launch.",
			duration: Number.POSITIVE_INFINITY,
			classNames: { description: "text-muted-foreground!" },
			action: { label: "Update now", onClick: applyUpdate },
			cancel: { label: "Later", onClick: () => undefined },
		})
		return () => void toast.dismiss(id)
	}, [updateReady])
}
