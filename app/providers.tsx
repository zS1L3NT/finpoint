"use client"

import { Analytics } from "@vercel/analytics/react"
import { SpeedInsights } from "@vercel/speed-insights/next"
import { liveQuery, type Subscription } from "dexie"
import { MotionConfig } from "framer-motion"
import { usePathname } from "next/navigation"
import { Fragment, useEffect, useState } from "react"
import { preloadCategoryIcons } from "@/components/icon"
import AppSidebar from "@/components/layout/app-sidebar"
import ShellHeader from "@/components/layout/shell-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { db } from "@/data/db"
import { seedStarterDataOnce } from "@/data/seed"
import { HistoryProvider } from "@/history"
import { useAppUpdateToast } from "@/hooks/use-app-update"
import { initializeAppearance } from "@/hooks/use-appearance"
import { useSearchShortcut } from "@/hooks/use-search-shortcut"
import { useBaseCurrency } from "@/hooks/use-settings"
import { useSyncToasts } from "@/hooks/use-sync-toasts"
import { UrlParamsProvider } from "@/hooks/use-url-params"
import { registerAppWorker, saveOfflinePages } from "@/lib/app-update"
import { startAutoSync } from "@/logic/auto-sync"
import { listCategoryIconNames } from "@/logic/categories"
import { pathAccount, pathBudget, pathConnect } from "@/routes"

// iOS Safari zooms into focused fields under 16px and ignores maximum-scale=1 for manual
// pinch-to-zoom (iOS 10+). Next.js replaces the viewport meta on client navigations, so this
// keeps maximum-scale=1 on the single tag after hydration and across route changes while leaving
// Android pinch-to-zoom untouched.
function preventIosInputZoom() {
	const ua = navigator.userAgent || ""
	const ios =
		/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
	if (!ios) return
	const apply = () => {
		for (const meta of document.querySelectorAll('meta[name="viewport"]')) {
			const content = meta.getAttribute("content") ?? ""
			if (!/(?:^|,)\s*maximum-scale\s*=/.test(content))
				meta.setAttribute(
					"content",
					content
						? `${content}, maximum-scale=1`
						: "width=device-width, initial-scale=1, maximum-scale=1",
				)
		}
	}
	apply()
	const observer = new MutationObserver(apply)
	observer.observe(document.head, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["content"],
	})
	return () => observer.disconnect()
}

function Boot() {
	useSyncToasts()
	useAppUpdateToast()
	useSearchShortcut()
	const [failed, setFailed] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		let offlinePages: Subscription | undefined
		initializeAppearance("system")
		const stopViewportGuard = preventIosInputZoom()
		void registerAppWorker()
		db.open()
			.then(() => seedStarterDataOnce())
			.then(() => listCategoryIconNames())
			.then(preloadCategoryIcons)
			.then(() => {
				if (!cancelled) startAutoSync()
			})
			// Detail pages are rendered per id, so the worker saves each one as it appears.
			.then(() => {
				if (cancelled) return
				offlinePages = liveQuery(async () => [
					...(await db.accounts.toCollection().primaryKeys()).map(pathAccount),
					...(await db.budgets.toCollection().primaryKeys()).map(pathBudget),
				]).subscribe(saveOfflinePages)
			})
			.catch((cause: unknown) => {
				if (!cancelled) {
					setFailed(
						cause instanceof Error
							? cause.message
							: "Unable to open the local database.",
					)
				}
			})
		return () => {
			cancelled = true
			stopViewportGuard?.()
			offlinePages?.unsubscribe()
		}
	}, [])

	if (failed) {
		return (
			<div className="flex min-h-screen items-center justify-center p-8 text-xs text-muted-foreground">
				Finpoint could not start: {failed}
			</div>
		)
	}
	return null
}

function App({ children }: { children: React.ReactNode }) {
	const currency = useBaseCurrency()

	return (
		<MotionConfig reducedMotion="user">
			<UrlParamsProvider>
				<HistoryProvider>
					<TooltipProvider delayDuration={0}>
						<SidebarProvider
							defaultOpen
							style={
								{
									"--sidebar-width": "calc(var(--spacing) * 72)",
									"--header-height": "calc(var(--spacing) * 12)",
								} as React.CSSProperties
							}
						>
							<Toaster />
							<Boot />
							<Analytics />
							<SpeedInsights />
							<AppSidebar />
							<SidebarInset className="min-h-full">
								<ShellHeader />
								<Fragment key={currency}>{children}</Fragment>
							</SidebarInset>
						</SidebarProvider>
					</TooltipProvider>
				</HistoryProvider>
			</UrlParamsProvider>
		</MotionConfig>
	)
}

/**
 * The consent page stands alone: its address holds an AI app's sign-in request, which the navigation history
 * and the analytics would otherwise keep or send on.
 */
export default function Providers({ children }: { children: React.ReactNode }) {
	const isConsent = usePathname() === pathConnect()
	return isConsent ? (
		<MotionConfig reducedMotion="user">{children}</MotionConfig>
	) : (
		<App>{children}</App>
	)
}
