"use client"

import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import DriveOverwriteConfirmation from "@/components/dialogs/drive-overwrite-confirmation"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import OfflineAppCard from "@/components/offline-app-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useAppUpdate, useOnline } from "@/hooks/use-app-update"
import { useSyncStatus } from "@/hooks/use-sync-status"
import { applyUpdate, checkForUpdate } from "@/lib/app-update"
import { cn } from "@/lib/utils"
import {
	resetSyncDisplay,
	runManualDrive,
	type SyncActivity,
	setSyncPaused,
} from "@/logic/auto-sync"
import {
	type DriveSyncResult,
	disconnectDriveSync,
	driveVaultProven,
	isAuthRedirect,
	pullDrive,
	pushDrive,
	syncDrive,
	takePendingDriveRedirect,
} from "@/logic/drive-sync"
import { formatRelativeTime } from "@/logic/shared"
import { type SyncTone, syncPresentation } from "@/logic/sync-presentation"
import {
	clearWorkspace,
	countWorkspaceRows,
	exportWorkspace,
	importWorkspace,
	loadDemoWorkspace,
} from "@/logic/workspace"
import { pathPrivacy, pathTerms } from "@/routes"

const COUNT_ROWS = [
	["accounts", "Accounts", "lucide:landmark"],
	["statements", "Statements", "lucide:credit-card"],
	["records", "Records", "lucide:receipt-text"],
	["categories", "Categories", "lucide:tag"],
	["budgets", "Budgets", "lucide:piggy-bank"],
	["monthly_budgets", "Monthly Budgets", "lucide:wallet-cards"],
] as const

type BusyKey =
	| "export"
	| "import"
	| "clear"
	| "demo"
	| "drive"
	| "drive-push"
	| "drive-pull"
	| "drive-pause"
	| "drive-disconnect"
	| "app-update"

type Op<T = void> = {
	busy: BusyKey
	run: () => Promise<T>
	done: (result: T) => void
	fail: string
	/** Show the error's own message, with `fail` for an error that has none. */
	cause?: boolean
	/** A first click arms it; it stays armed while it runs and is disarmed when it ends. */
	confirm?: boolean
}

const op = <T = void>(row: Op<T>) => row

type DriveActivity = Exclude<SyncActivity, null>

const DRIVE_BUSY = {
	checking: "drive",
	pushing: "drive-push",
	pulling: "drive-pull",
} as const satisfies Record<DriveActivity, BusyKey>

function warnIfVaultUnproven() {
	if (driveVaultProven() === false) {
		toast.warning("Connected for now, but lasting sign-in didn't stick.", {
			description:
				"Background sync will stop within the hour. Check cookies for this site, then reconnect.",
		})
	}
}

function toastSyncResult(result: DriveSyncResult) {
	if (result.outcome === "up-to-date") toast.success("Already in sync with Google Drive.")
	else if (result.outcome === "pushed") {
		toast.success("Saved data to your Drive.")
		warnIfVaultUnproven()
	} else if (result.outcome === "pulled") {
		toast.success("Restored data from your Drive.")
		warnIfVaultUnproven()
	} else if (result.outcome === "conflict") {
		toast.warning("Both sides changed - choose which to keep.")
	} else toast.info("Nothing to sync yet.")
}

const STATUS_TONES: Record<SyncTone, { tile: string; ring: string }> = {
	good: {
		tile: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
		ring: "border-emerald-500/30",
	},
	busy: { tile: "bg-sky-500/10 text-sky-600 dark:text-sky-400", ring: "border-sky-500/30" },
	warning: {
		tile: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
		ring: "border-amber-500/40 bg-amber-500/5",
	},
	danger: { tile: "bg-red-500/10 text-red-600 dark:text-red-400", ring: "border-red-500/40" },
	neutral: { tile: "bg-muted text-muted-foreground", ring: "" },
}

function MethodHeader({
	icon,
	title,
	description,
	badge,
	active,
}: {
	icon: string
	title: string
	description: string
	badge?: string
	active?: boolean
}) {
	return (
		<CardHeader className="flex flex-row items-start gap-3 border-b py-4">
			<span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
				<IconifyIcon icon={icon} className="size-4" />
			</span>
			<div className="grid min-w-0 flex-1 gap-1">
				<CardTitle className="flex items-center gap-2">
					{title}
					{badge ? (
						<Badge variant={active ? "default" : "secondary"}>{badge}</Badge>
					) : null}
				</CardTitle>
				<CardDescription>{description}</CardDescription>
			</div>
		</CardHeader>
	)
}

// Chip tints are background images, so the badge keeps its opaque card colour over the line.
const LINK_TONES: Record<SyncTone, { chip: string; line: string; dot: string }> = {
	good: {
		chip: "border-emerald-500/40 bg-linear-to-r from-emerald-500/10 to-emerald-500/10 text-emerald-600 dark:text-emerald-400",
		line: "border-emerald-500/40",
		dot: "bg-emerald-500",
	},
	busy: {
		chip: "border-sky-500/40 bg-linear-to-r from-sky-500/10 to-sky-500/10 text-sky-600 dark:text-sky-400",
		line: "border-dashed border-sky-500/40",
		dot: "bg-sky-500",
	},
	warning: {
		chip: "border-amber-500/40 bg-linear-to-r from-amber-500/10 to-amber-500/10 text-amber-600 dark:text-amber-400",
		line: "border-dashed border-amber-500/40",
		dot: "bg-amber-500",
	},
	danger: {
		chip: "border-red-500/40 bg-linear-to-r from-red-500/10 to-red-500/10 text-red-600 dark:text-red-400",
		line: "border-dashed border-red-500/40",
		dot: "bg-red-500",
	},
	neutral: {
		chip: "border-border bg-muted text-muted-foreground",
		line: "border-dashed border-border",
		dot: "bg-zinc-400",
	},
}

function SyncEndpoint({
	icon,
	label,
	tone,
	value,
}: {
	icon: string
	label: string
	tone: SyncTone
	value: string
}) {
	return (
		<div className="grid min-w-0 justify-items-center gap-1.5 text-center">
			<span className="grid size-10 place-items-center rounded-xl border bg-background">
				<IconifyIcon icon={icon} className="size-4.5" />
			</span>
			<dt className="text-xs font-medium">{label}</dt>
			<dd className="flex items-center gap-1.5 text-xs text-muted-foreground">
				<span
					className={cn(
						"size-1.5 shrink-0 rounded-full transition-colors duration-200 ease-out",
						LINK_TONES[tone].dot,
					)}
				/>
				{value}
			</dd>
		</div>
	)
}

function WorkspaceRow({
	icon,
	title,
	description,
	destructive,
	children,
}: {
	icon: string
	title: string
	description: string
	destructive?: boolean
	children: React.ReactNode
}) {
	return (
		<div className="flex flex-col gap-3 border-b px-4 py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between md:px-6">
			<div className="flex items-start gap-3">
				<span
					className={cn(
						"grid size-9 shrink-0 place-items-center rounded-lg border bg-background",
						destructive && "border-destructive/30 text-destructive",
					)}
				>
					<IconifyIcon icon={icon} className="size-4" />
				</span>
				<div className="min-w-0">
					<p className={cn("text-sm font-semibold", destructive && "text-destructive")}>
						{title}
					</p>
					<p className="mt-0.5 max-w-xl text-xs text-muted-foreground">{description}</p>
				</div>
			</div>
			<div className="flex shrink-0 gap-2 sm:justify-end">{children}</div>
		</div>
	)
}

export default function DataSettingsPage() {
	const [busy, setBusy] = useState<BusyKey | null>(null)
	const [importFile, setImportFile] = useState<File | null>(null)
	const [armed, setArmed] = useState<BusyKey | null>(null)
	const [confirmingPush, setConfirmingPush] = useState(false)
	const [now, setNow] = useState(() => Date.now())
	const [dragging, setDragging] = useState(false)
	const sync = useSyncStatus()
	const appUpdate = useAppUpdate()
	const online = useOnline()
	const fileInputRef = useRef<HTMLInputElement>(null)
	const counts = useLiveQuery(() => countWorkspaceRows(), []) ?? null

	const total = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : 0

	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1000)
		return () => window.clearInterval(timer)
	}, [])

	const clearImportFile = () => {
		setImportFile(null)
		if (fileInputRef.current) fileInputRef.current.value = ""
	}

	const clearDrivePrompts = () => {
		setConfirmingPush(false)
		setArmed(null)
	}

	const driveOp = (activity: DriveActivity, work: () => Promise<DriveSyncResult>, fail: string) =>
		op({
			busy: DRIVE_BUSY[activity],
			run: () => runManualDrive(activity, work),
			done: result => {
				clearDrivePrompts()
				toastSyncResult(result)
			},
			fail,
			cause: true,
		})

	const ops = {
		export: op({
			busy: "export",
			run: exportWorkspace,
			done: () => toast.success("Backup file downloaded."),
			fail: "Couldn't save backup file.",
		}),
		restore: (file: File) =>
			op({
				busy: "import",
				run: async () => importWorkspace(await file.text()),
				done: () => {
					toast.success("Backup file restored.")
					clearImportFile()
				},
				fail: "Import failed.",
				cause: true,
			}),
		clear: op({
			busy: "clear",
			run: clearWorkspace,
			done: () => toast.success("Workspace cleared."),
			fail: "Could not clear data.",
			confirm: true,
		}),
		demo: op({
			busy: "demo",
			run: loadDemoWorkspace,
			done: () => toast.success("Demo workspace loaded."),
			fail: "Could not load demo data.",
			confirm: true,
		}),
		sync: driveOp("checking", syncDrive, "Drive sync failed."),
		push: driveOp(
			"pushing",
			async () => {
				await pushDrive()
				return { outcome: "pushed" }
			},
			"Could not write to Drive.",
		),
		pull: {
			...driveOp(
				"pulling",
				async () => {
					await pullDrive()
					return { outcome: "pulled" }
				},
				"Could not read from Drive.",
			),
			confirm: true,
		},
		pause: op({
			busy: "drive-pause",
			run: () => setSyncPaused(true),
			done: () => toast.success("Sync paused in this browser."),
			fail: "Could not pause sync.",
		}),
		resume: op({
			busy: "drive-pause",
			run: () => setSyncPaused(false),
			done: () => toast.success("Sync resumed."),
			fail: "Could not resume sync.",
		}),
		disconnect: op({
			busy: "drive-disconnect",
			run: async () => {
				await disconnectDriveSync()
				await resetSyncDisplay()
			},
			done: () => {
				clearDrivePrompts()
				toast.success("Google Drive disconnected on this device.")
			},
			fail: "Could not disconnect.",
		}),
		checkUpdate: op({
			busy: "app-update",
			run: checkForUpdate,
			done: hasUpdate => {
				if (!hasUpdate) toast.success("Finpoint is up to date.")
			},
			fail: "Could not check for updates.",
		}),
	}

	const perform = async <T,>(row: Op<T>) => {
		setArmed(a => (row.confirm && a === row.busy ? a : null))
		setBusy(row.busy)
		try {
			row.done(await row.run())
		} catch (cause) {
			if (isAuthRedirect(cause)) return
			toast.error(row.cause && cause instanceof Error ? cause.message : row.fail)
		} finally {
			if (row.confirm) setArmed(null)
			setBusy(null)
		}
	}

	const arm = <T,>(row: Op<T>) => (armed === row.busy ? perform(row) : setArmed(row.busy))

	// Resume a same-window OAuth redirect (installed PWAs and popup-blocked browsers).
	useEffect(() => {
		const pending = takePendingDriveRedirect()
		if (!pending) return
		if ("error" in pending) toast.error(pending.error)
		else void perform(driveOp(pending.activity, pending.resume, "Drive sync failed."))
	}, [])

	const driveUnconfigured = !sync.configured
	const driveConnected = sync.lastSyncAt != null
	const driveTeaser = sync.configured && sync.kind === "never-synced"
	const syncConflict = sync.kind === "conflict"
	const { driveCopy, link, banner } = syncPresentation(sync, now)

	return (
		<>
			<PageContent>
				<PageHeader
					title="Data"
					subtitle="Stored in this browser. Back up to Google Drive or a file."
				/>

				<div className="grid max-w-5xl gap-6">
					<section
						aria-live="polite"
						className={cn(
							"grid gap-5 rounded-xl border bg-card p-5 transition-colors duration-200 ease-out md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:p-6",
							STATUS_TONES[banner.tone].ring,
						)}
					>
						<div className="flex items-start gap-4">
							<span
								className={cn(
									"grid size-12 shrink-0 place-items-center rounded-xl transition-colors duration-200 ease-out",
									STATUS_TONES[banner.tone].tile,
								)}
							>
								<IconifyIcon
									icon={banner.icon}
									className={cn(
										"size-6",
										sync.activity &&
											"animate-spin [animation-duration:2s] motion-reduce:animate-none",
									)}
								/>
							</span>
							<div
								key={banner.title}
								className="min-w-0 animate-in duration-200 ease-out fade-in-0 slide-in-from-bottom-1"
							>
								<h3 className="text-sm font-semibold">{banner.title}</h3>
								<p className="mt-0.5 text-xs text-muted-foreground">
									{banner.detail}
								</p>
							</div>
						</div>
						{driveUnconfigured ? null : (
							<div className="flex flex-wrap gap-2 md:justify-end">
								{syncConflict ? (
									<>
										<Button
											type="button"
											variant="outline"
											disabled={busy !== null || sync.activity !== null}
											onClick={() => void perform(ops.pull)}
										>
											<IconifyIcon icon="lucide:cloud-download" />
											{busy === "drive-pull" ? "Reading…" : "Keep Drive copy"}
										</Button>
										<Button
											type="button"
											disabled={busy !== null || sync.activity !== null}
											onClick={() => setConfirmingPush(true)}
										>
											<IconifyIcon icon="lucide:monitor-check" />
											{busy === "drive-push"
												? "Writing…"
												: "Keep this browser"}
										</Button>
									</>
								) : (
									<>
										{/* Pausing means nothing while sign-in has expired: sync has stopped already. */}
										{driveConnected &&
										(sync.paused || sync.kind !== "needs-auth") ? (
											<Button
												type="button"
												variant={sync.paused ? "default" : "outline"}
												size="lg"
												disabled={busy !== null || sync.activity !== null}
												onClick={() =>
													void perform(
														sync.paused ? ops.resume : ops.pause,
													)
												}
											>
												<IconifyIcon
													icon={
														sync.paused ? "lucide:play" : "lucide:pause"
													}
												/>
												{sync.paused ? "Resume sync" : "Pause"}
											</Button>
										) : null}
										<Button
											type="button"
											variant={sync.paused ? "outline" : "default"}
											size="lg"
											disabled={busy !== null || sync.activity !== null}
											onClick={() => void perform(ops.sync)}
										>
											<IconifyIcon
												icon={
													driveTeaser
														? "lucide:link"
														: "lucide:refresh-cw"
												}
											/>
											{busy === "drive"
												? "Syncing…"
												: driveTeaser
													? "Connect Google Drive"
													: sync.kind === "needs-auth"
														? "Reconnect"
														: sync.paused
															? "Sync once"
															: "Sync now"}
										</Button>
									</>
								)}
							</div>
						)}
					</section>

					<section
						aria-label="Data in this browser"
						className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-6"
					>
						{COUNT_ROWS.map(([key, label, icon]) => (
							<div key={key} className="grid gap-1 bg-card px-4 py-3">
								<span className="flex items-center gap-1.5 text-xs text-muted-foreground">
									<IconifyIcon icon={icon} className="size-3.5" />
									{label}
								</span>
								{counts ? (
									<span className="text-lg font-semibold tracking-tight tabular-nums">
										{(counts[key] ?? 0).toLocaleString()}
									</span>
								) : (
									<span className="invisible text-lg font-semibold tracking-tight">
										0
									</span>
								)}
							</div>
						))}
					</section>

					<OfflineAppCard
						update={appUpdate}
						online={online}
						syncs={driveConnected && !sync.paused}
						checking={appUpdate.checking || busy === "app-update"}
						disabled={busy !== null}
						onCheckUpdate={() => void perform(ops.checkUpdate)}
						onApplyUpdate={applyUpdate}
					/>

					<div className="grid gap-6 lg:grid-cols-2">
						<Card className="gap-0 py-0">
							<MethodHeader
								icon="lucide:cloud"
								title="Google Drive"
								description="Stored in a hidden app folder in your Drive. Financial data never touches Finpoint's server."
								badge={
									driveUnconfigured
										? "Not available"
										: driveTeaser
											? "Not connected"
											: "Connected"
								}
								active={!driveUnconfigured && !driveTeaser}
							/>
							{driveTeaser ? null : (
								<CardContent className="grid flex-1 content-start gap-3 py-4 text-xs">
									{driveUnconfigured ? (
										process.env.NODE_ENV === "development" ? (
											<ol className="grid list-decimal gap-2 pl-5 text-muted-foreground">
												<li>
													Create a Web OAuth client in Google Cloud
													Console.
												</li>
												<li>
													Add this site as an authorised JavaScript
													origin, and <code>/sync</code> on it as an
													authorised redirect URI.
												</li>
												<li>
													Set <code>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> in{" "}
													<code>.env</code> and restart.
												</li>
											</ol>
										) : (
											<p className="text-muted-foreground">
												Drive sync isn't enabled on this deployment. Backup
												files work regardless.
											</p>
										)
									) : (
										<div className="grid gap-4">
											<dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(2.5rem,1fr)_minmax(6.5rem,auto)] items-start gap-2 px-2 pt-1 sm:px-6">
												<SyncEndpoint
													icon="lucide:monitor"
													label="This browser"
													tone={sync.localDirty ? "busy" : "good"}
													value={
														sync.localDirty
															? "Changes waiting to sync"
															: "Saved locally"
													}
												/>
												<div
													className="relative flex h-10 items-center"
													title={link.label}
												>
													<span
														className={cn(
															"w-full border-t transition-colors duration-200 ease-out",
															LINK_TONES[link.tone].line,
														)}
													/>
													<span
														className={cn(
															"absolute inset-0 m-auto grid size-6 place-items-center rounded-full border bg-card transition-colors duration-200 ease-out",
															LINK_TONES[link.tone].chip,
														)}
													>
														<IconifyIcon
															icon={link.icon}
															aria-label={link.label}
															className={cn(
																"size-3.5",
																sync.activity &&
																	"animate-spin [animation-duration:2s] motion-reduce:animate-none",
															)}
														/>
													</span>
												</div>
												<SyncEndpoint
													icon="lucide:cloud"
													label="Google Drive"
													tone={driveCopy.tone}
													value={driveCopy.label}
												/>
											</dl>
											{/* When the two copies last matched, and when the Drive copy last changed. */}
											<dl className="grid grid-cols-2 divide-x rounded-lg border bg-background/60 text-center">
												{[
													["Last synced", sync.lastSyncAt],
													["Last Drive change", sync.remoteModifiedTime],
												].map(([label, at]) => (
													<div
														key={label}
														className="grid gap-0.5 px-2 py-2"
													>
														<dt className="text-[0.6875rem] text-muted-foreground">
															{label}
														</dt>
														<dd
															className="font-medium tabular-nums"
															title={
																at
																	? new Date(at).toLocaleString()
																	: undefined
															}
														>
															{at
																? formatRelativeTime(at, now)
																: "Never"}
														</dd>
													</div>
												))}
											</dl>
										</div>
									)}
								</CardContent>
							)}
							{driveUnconfigured || driveTeaser ? null : (
								<CardFooter className="flex flex-wrap gap-2 border-t py-3">
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={
											busy !== null ||
											sync.activity !== null ||
											!driveConnected
										}
										onClick={() => setConfirmingPush(true)}
									>
										<IconifyIcon icon="lucide:cloud-upload" />
										{busy === "drive-push" ? "Writing…" : "Overwrite Drive"}
									</Button>
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={
											busy !== null ||
											sync.activity !== null ||
											!driveConnected
										}
										onClick={() => void arm(ops.pull)}
									>
										<IconifyIcon icon="lucide:cloud-download" />
										{busy === "drive-pull"
											? "Reading…"
											: armed === "drive-pull"
												? "Click again to replace this browser"
												: "Restore from Drive"}
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										className="sm:ml-auto"
										disabled={
											busy !== null ||
											sync.activity !== null ||
											!driveConnected
										}
										onClick={() => void perform(ops.disconnect)}
									>
										{busy === "drive-disconnect"
											? "Disconnecting…"
											: "Disconnect"}
									</Button>
								</CardFooter>
							)}
						</Card>

						<Card className="gap-0 py-0">
							<MethodHeader
								icon="lucide:file-json"
								title="Backup file"
								description="Plain JSON backup you keep and restore on any device."
							/>
							<CardContent className="flex flex-1 flex-col gap-4 py-4">
								<Button
									type="button"
									className="w-full"
									disabled={busy !== null || total === 0}
									onClick={() => void perform(ops.export)}
								>
									<IconifyIcon icon="lucide:download" />
									{busy === "export" ? "Downloading…" : "Download backup"}
								</Button>
								<Input
									ref={fileInputRef}
									type="file"
									accept=".json,application/json"
									aria-label="Finpoint backup file"
									className="hidden"
									onChange={event =>
										setImportFile(event.currentTarget.files?.[0] ?? null)
									}
								/>
								<button
									type="button"
									disabled={busy !== null}
									onClick={() => fileInputRef.current?.click()}
									onDragOver={event => {
										event.preventDefault()
										setDragging(true)
									}}
									onDragLeave={() => setDragging(false)}
									onDrop={event => {
										event.preventDefault()
										setDragging(false)
										const file = event.dataTransfer.files?.[0]
										if (file) setImportFile(file)
									}}
									className={cn(
										"grid flex-1 cursor-pointer place-content-center place-items-center gap-1.5 rounded-lg border border-dashed px-4 py-6 text-center text-sm transition-[background-color,border-color,transform] duration-150 ease-out hover:bg-muted/50 active:scale-[0.99] motion-reduce:transition-none motion-reduce:scale-100 motion-reduce:active:scale-100 disabled:active:scale-100",
										dragging && "scale-[1.01] border-foreground bg-muted/60",
									)}
								>
									<IconifyIcon
										icon={importFile ? "lucide:file-check" : "lucide:upload"}
										className={cn(
											"size-5 text-muted-foreground transition-[transform,color] duration-150 ease-out",
											dragging && "-translate-y-1 text-foreground",
										)}
									/>
									{importFile ? (
										<>
											<span className="max-w-full truncate font-medium">
												{importFile.name}
											</span>
											<span className="text-xs text-muted-foreground">
												{(importFile.size / 1024).toFixed(1)} KB · choose
												another
											</span>
										</>
									) : (
										<>
											<span className="font-medium">
												Restore from a backup file
											</span>
											<span className="text-xs text-muted-foreground">
												Drop a JSON file or browse
											</span>
										</>
									)}
								</button>
								{importFile ? (
									<div className="flex animate-in flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs duration-200 ease-out fade-in-0 slide-in-from-top-1">
										<span>Restoring replaces everything in this browser.</span>
										<span className="flex gap-1.5">
											<Button
												type="button"
												variant="ghost"
												size="sm"
												onClick={clearImportFile}
											>
												Cancel
											</Button>
											<Button
												type="button"
												size="sm"
												disabled={busy !== null}
												onClick={() =>
													void perform(ops.restore(importFile))
												}
											>
												{busy === "import" ? "Restoring…" : "Restore"}
											</Button>
										</span>
									</div>
								) : null}
							</CardContent>
						</Card>
					</div>

					<Card className="gap-0 py-0">
						<CardHeader className="border-b py-4">
							<CardTitle>Workspace</CardTitle>
						</CardHeader>
						<WorkspaceRow
							icon="lucide:sparkles"
							title="Try demo data"
							description="Replaces everything in this browser with 5 months of sample Accounts, Statements, Records, Budgets and Monthly Budgets."
						>
							{armed === "demo" && busy !== "demo" ? (
								<Button
									type="button"
									variant="ghost"
									className="animate-in duration-150 ease-out fade-in-0"
									onClick={() => setArmed(null)}
								>
									Cancel
								</Button>
							) : null}
							<Button
								type="button"
								variant={armed === "demo" ? "default" : "outline"}
								disabled={busy !== null}
								onClick={() => void arm(ops.demo)}
							>
								{busy === "demo"
									? "Loading…"
									: armed === "demo"
										? "Replace with demo data"
										: "Load demo data"}
							</Button>
						</WorkspaceRow>
						<WorkspaceRow
							icon="lucide:trash-2"
							title="Clear all data"
							description="Deletes everything in this browser and restores default Categories and Monthly Budgets. Settings are kept."
							destructive
						>
							{armed === "clear" && busy !== "clear" ? (
								<Button
									type="button"
									variant="ghost"
									className="animate-in duration-150 ease-out fade-in-0"
									onClick={() => setArmed(null)}
								>
									Cancel
								</Button>
							) : null}
							<Button
								type="button"
								variant="destructive"
								disabled={busy !== null}
								onClick={() => void arm(ops.clear)}
							>
								{busy === "clear"
									? "Clearing…"
									: armed === "clear"
										? "Yes, clear everything"
										: "Clear all data"}
							</Button>
						</WorkspaceRow>
					</Card>

					<p className="text-center text-xs text-muted-foreground">
						<Link href={pathPrivacy()} className="underline">
							Privacy Policy
						</Link>{" "}
						·{" "}
						<Link href={pathTerms()} className="underline">
							Terms of Service
						</Link>
					</p>
				</div>
			</PageContent>

			<DriveOverwriteConfirmation
				isOpen={confirmingPush}
				setIsOpen={setConfirmingPush}
				onConfirm={() => void perform(ops.push)}
			/>
		</>
	)
}
