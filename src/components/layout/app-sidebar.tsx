"use client"

import { motion } from "framer-motion"
import { MonitorIcon, MoonIcon, SunIcon, XIcon } from "lucide-react"
import { DateTime } from "luxon"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "@/components/ui/sidebar"
import { useHistory } from "@/history"
import { useOnline } from "@/hooks/use-app-update"
import { type Appearance, useAppearance } from "@/hooks/use-appearance"
import { useSettings } from "@/hooks/use-settings"
import { useSyncStatus } from "@/hooks/use-sync-status"
import { SPRING } from "@/lib/motion"
import { type SyncTone, syncSidebar } from "@/logic/sync-presentation"
import {
	pathAccounts,
	pathAllocator,
	pathBudgets,
	pathCategories,
	pathDashboard,
	pathDataSettings,
	pathImporter,
	pathRecords,
	pathSettings,
	pathStatementRules,
	pathStatements,
} from "@/routes"

const SYNC_DOT: Record<SyncTone, string> = {
	busy: "bg-sky-500",
	warning: "bg-amber-500",
	neutral: "bg-zinc-400",
	danger: "bg-red-500",
	good: "bg-emerald-500",
}

function SyncDot() {
	const indicator = syncSidebar(useSyncStatus())
	if (!indicator) return null
	return (
		<span
			title={indicator.title}
			className={`relative ml-auto size-2 shrink-0 rounded-full transition-colors duration-300 ease-out group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-1 group-data-[collapsible=icon]:right-1 group-data-[collapsible=icon]:size-1.5 ${SYNC_DOT[indicator.tone]}`}
		>
			{indicator.busy ? (
				<span className="absolute inset-0 animate-ping rounded-full bg-sky-500/60 motion-reduce:hidden" />
			) : null}
		</span>
	)
}

function OfflineNotice({ onNavigate }: { onNavigate: () => void }) {
	const online = useOnline()
	if (online) return null
	return (
		<>
			<Link
				href={pathDataSettings()}
				onClick={onNavigate}
				className="flex animate-in items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 transition-colors duration-150 ease-out fade-in-0 hover:bg-amber-500/15 dark:text-amber-400 group-data-[collapsible=icon]:hidden"
			>
				<IconifyIcon icon="lucide:wifi-off" className="size-3.5 shrink-0" />
				<span className="font-medium">Offline</span>
				<span className="ml-auto text-[0.6875rem] text-amber-700/80 dark:text-amber-400/80">
					Saved locally
				</span>
			</Link>
			<SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
				<SidebarMenuItem>
					<SidebarMenuButton asChild tooltip="Offline - saved on this device">
						<Link href={pathDataSettings()} onClick={onNavigate}>
							<IconifyIcon
								icon="lucide:wifi-off"
								className="text-amber-600 dark:text-amber-400"
							/>
							<span>Offline</span>
						</Link>
					</SidebarMenuButton>
				</SidebarMenuItem>
			</SidebarMenu>
		</>
	)
}

type AppearanceOption = { value: Appearance; label: string; icon: typeof SunIcon }

const SYSTEM_APPEARANCE: AppearanceOption = { value: "system", label: "System", icon: MonitorIcon }
const APPEARANCES: AppearanceOption[] = [
	{ value: "light", label: "Light", icon: SunIcon },
	{ value: "dark", label: "Dark", icon: MoonIcon },
	SYSTEM_APPEARANCE,
]

function AppearanceSwitch() {
	const { appearance, updateAppearance } = useAppearance()
	const index = APPEARANCES.findIndex(item => item.value === appearance)
	const current = APPEARANCES[index] ?? SYSTEM_APPEARANCE
	const next = APPEARANCES[(index + 1) % APPEARANCES.length] ?? SYSTEM_APPEARANCE
	const Current = current.icon
	return (
		<>
			<div
				role="radiogroup"
				aria-label="Appearance"
				className="grid grid-cols-3 gap-0.5 rounded-lg bg-sidebar-accent p-0.5 group-data-[collapsible=icon]:hidden"
			>
				{APPEARANCES.map(item => (
					<button
						key={item.value}
						type="button"
						role="radio"
						aria-checked={appearance === item.value}
						title={item.label}
						onClick={() => updateAppearance(item.value)}
						className="relative isolate flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs text-sidebar-foreground/70 transition-colors duration-150 ease-out hover:text-sidebar-foreground aria-checked:text-sidebar-foreground"
					>
						{appearance === item.value ? (
							<motion.span
								layoutId="appearance-thumb"
								transition={SPRING.snappy}
								className="absolute inset-0 -z-10 rounded-md bg-sidebar shadow-xs"
							/>
						) : null}
						<item.icon className="size-3.5" />
						<span className="sr-only sm:not-sr-only">{item.label}</span>
					</button>
				))}
			</div>
			<SidebarMenu className="hidden group-data-[collapsible=icon]:flex">
				<SidebarMenuItem>
					<SidebarMenuButton
						tooltip={`Appearance: ${current.label}`}
						onClick={() => updateAppearance(next.value)}
					>
						<Current />
						<span>Appearance</span>
					</SidebarMenuButton>
				</SidebarMenuItem>
			</SidebarMenu>
		</>
	)
}

export default function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
	const { handleClear } = useHistory()
	const { isMobile, setOpenMobile } = useSidebar()
	const pathname = usePathname()
	const settings = useSettings()
	const defaultFilterStartDate = settings?.default_filter_start_date ?? null
	const defaultFilterEndDateToday = settings?.default_filter_end_date_today ?? false
	const defaultFilterEndDate = defaultFilterEndDateToday
		? DateTime.now().toFormat("yyyy-MM-dd")
		: undefined
	const handleSidebarLink = () => {
		handleClear()

		if (isMobile) {
			setOpenMobile(false)
		}
	}

	const groups = [
		{
			label: "Overview",
			items: [
				{
					to: pathDashboard(),
					icon: "lucide:chart-area",
					label: "Dashboard",
					active: pathname === pathDashboard(),
				},
			],
		},
		{
			label: "Manage",
			items: [
				{
					to: pathAllocator({
						start_date: defaultFilterStartDate ?? undefined,
						end_date: defaultFilterEndDate,
					}),
					icon: "lucide:link",
					label: "Workflows",
					active: pathname.startsWith(pathAllocator()),
				},
				{
					to: pathRecords(
						defaultFilterStartDate || defaultFilterEndDate
							? {
									start_date: defaultFilterStartDate ?? undefined,
									end_date: defaultFilterEndDate,
								}
							: undefined,
					),
					icon: "lucide:receipt-text",
					label: "Records",
					active: pathname.startsWith(pathRecords()),
				},
				{
					to: pathStatements(),
					icon: "lucide:credit-card",
					label: "Statements",
					active: pathname.startsWith(pathStatements()),
				},
				{
					to: pathAccounts(),
					icon: "lucide:landmark",
					label: "Accounts",
					active: pathname.startsWith(pathAccounts()),
				},
			],
		},
		{
			label: "Plan",
			items: [
				{
					to: pathBudgets(),
					icon: "lucide:piggy-bank",
					label: "Budgets",
					active: pathname.startsWith(pathBudgets()),
				},
				{
					to: pathCategories(),
					icon: "lucide:tag",
					label: "Categories",
					active: pathname.startsWith(pathCategories()),
				},
				{
					to: pathStatementRules(),
					icon: "lucide:wand-sparkles",
					label: "Statement Rules",
					active: pathname.startsWith(pathStatementRules()),
				},
			],
		},
		{
			label: "Data",
			items: [
				{
					to: pathImporter(),
					icon: "lucide:import",
					label: "Importer",
					active: pathname === pathImporter(),
				},
				{
					to: pathDataSettings(),
					icon: "lucide:database",
					label: "Data",
					active: pathname.startsWith(pathDataSettings()),
				},
				{
					to: pathSettings(),
					icon: "lucide:settings-2",
					label: "Settings",
					active: pathname.startsWith(pathSettings()),
				},
			],
		},
	]

	return (
		<Sidebar collapsible="icon" variant="floating" {...props}>
			<SidebarHeader className="flex-row items-center">
				<SidebarMenu className="min-w-0 flex-1">
					<SidebarMenuItem>
						<SidebarMenuButton
							asChild
							className="data-[slot=sidebar-menu-button]:h-auto! data-[slot=sidebar-menu-button]:py-1.5!"
						>
							<Link href={pathDashboard()} onClick={handleSidebarLink}>
								<span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-zinc-900 group-data-[collapsible=icon]:size-4 group-data-[collapsible=icon]:bg-transparent">
									<img src="/favicon.svg" alt="" className="size-5" />
								</span>
								<span className="grid leading-tight">
									<span className="text-base font-semibold">Finpoint</span>
									<span className="text-[0.6875rem] text-sidebar-foreground/60">
										Local-first finance
									</span>
								</span>
							</Link>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
				{isMobile ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						className="shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
						onClick={() => setOpenMobile(false)}
					>
						<XIcon />
						<span className="sr-only">Close menu</span>
					</Button>
				) : null}
			</SidebarHeader>
			<SidebarContent>
				{groups.map(group => (
					<SidebarGroup key={group.label}>
						{/* Collapsed labels fade out and slide up over the previous group's
						last item, so they must not swallow its hover and clicks. */}
						<SidebarGroupLabel className="group-data-[collapsible=icon]:pointer-events-none">
							{group.label}
						</SidebarGroupLabel>
						<SidebarMenu>
							{group.items.map(item => (
								<SidebarMenuItem key={item.label}>
									<SidebarMenuButton
										asChild
										isActive={item.active}
										tooltip={item.label}
									>
										<Link href={item.to} onClick={handleSidebarLink}>
											<IconifyIcon icon={item.icon} />
											<span>{item.label}</span>
											{item.to === pathDataSettings() ? <SyncDot /> : null}
										</Link>
									</SidebarMenuButton>
								</SidebarMenuItem>
							))}
						</SidebarMenu>
					</SidebarGroup>
				))}
			</SidebarContent>
			<SidebarFooter>
				<OfflineNotice onNavigate={handleSidebarLink} />
				<AppearanceSwitch />
				<p className="hidden px-2 text-[0.6875rem] text-sidebar-foreground/50 md:block group-data-[collapsible=icon]:hidden">
					<kbd className="font-sans">Ctrl/⌘ B</kbd> to collapse
				</p>
			</SidebarFooter>
		</Sidebar>
	)
}
