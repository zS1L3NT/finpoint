"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import Link from "next/link"
import { useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import DuplicateReviewDialog from "@/components/dialogs/duplicate-review"
import UrlSearchInput from "@/components/form/url-search-input"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import {
	ClearFiltersButton,
	FILTER_CONTROL_CLASS,
	FilterBar,
	FilterSelect,
	filterControlClass,
} from "@/components/table/filter-bar"
import PaginationFooter from "@/components/table/pagination-footer"
import { formatRowTime } from "@/components/table/record-columns"
import { dayLabel } from "@/components/table/row-groups"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import WorkflowTabs from "@/components/workflow-tabs"
import { useDefaultPageSize } from "@/hooks/use-settings"
import { useUrlParams } from "@/hooks/use-url-params"
import { useVirtualScrollMargin } from "@/hooks/use-virtual-scroll-margin"
import { cardEnter, SPRING, TRANSITION } from "@/lib/motion"
import { classForCurrency, cn, formatCurrency, pluralize, selectableAccounts } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import {
	type DuplicateGroup,
	type DuplicateStatement,
	dismissDuplicatePair,
	dismissedDuplicatePairs,
	duplicateGroups,
	type FixDuplicatesInput,
	pairKey,
	restoreDuplicatePair,
} from "@/logic/duplicates"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import { pathStatement } from "@/routes"

const GROUP_GAP_PX = 16
const STATEMENT_GAP_PX = 8
const GROUP_OVERSCAN = 2
const STATEMENT_OVERSCAN = 6
const GROUP_VIRTUAL_THRESHOLD = 6
const STATEMENT_VIRTUAL_THRESHOLD = 16

const VIEWS = {
	suggested: {
		label: "Suggested duplicates",
		hint: "similar description",
		icon: "lucide:copy-check",
		emptyTitle: "No duplicates found",
		emptyDescription: "Switch to All same-day Statements to check by hand.",
	},
	all: {
		label: "All same-day Statements",
		hint: "any description",
		icon: "lucide:calendar-search",
		emptyTitle: "No same-day Statements",
		emptyDescription: "No two Statements share an Account, day and amount.",
	},
	dismissed: {
		label: "Marked separate",
		hint: "marked not duplicates",
		icon: "lucide:split",
		emptyTitle: "Nothing marked separate",
		emptyDescription: "Pairs you mark as not duplicates appear here.",
	},
} as const

type GroupSelection = { kept: string; deleted: string[] }

const EMPTY_SELECTION: GroupSelection = { kept: "", deleted: [] }

function groupKey(view: string, group: DuplicateGroup) {
	return `${view}-${group.statements.map(s => s.id).join(",")}-${group.pairs.map(p => pairKey(...p)).join(",")}`
}

type DismissedPair = Awaited<ReturnType<typeof dismissedDuplicatePairs>>[number]

function dismissedPairKey(pair: DismissedPair) {
	return `dismissed-${pairKey(pair.statements[0].id, pair.statements[1].id)}`
}

export default function FixDuplicatesPage() {
	const { params, setParams } = useUrlParams()
	const viewParam = params.get("view")
	const view = viewParam === "all" || viewParam === "dismissed" ? viewParam : "suggested"
	const query = params.get("query") ?? ""
	const accountId = params.get("account_id") ?? ""
	const accounts = useLiveQuery(
		async () => (await listAccounts()).filter(account => account.origin !== "manual"),
		[],
	)
	const groups = useLiveQuery(
		async () => (view === "dismissed" ? [] : duplicateGroups(view === "all")),
		[view],
	)
	const dismissals = useLiveQuery(
		async () => (view === "dismissed" ? dismissedDuplicatePairs() : []),
		[view],
	)
	const dismissedHighlights = useMemo(
		() =>
			new Map(
				dismissals?.map(pair => [
					pair,
					highlightDescriptions(pair.statements.map(s => s.description)),
				]),
			),
		[dismissals],
	)
	const accountNames = useMemo(
		() => new Map(accounts?.map(account => [account.id, account.name])),
		[accounts],
	)
	const [review, setReview] = useState<FixDuplicatesInput | null>(null)
	const [busy, setBusy] = useState(false)
	const [selections, setSelections] = useState<Record<string, GroupSelection>>({})

	const updateParams = (changes: Record<string, string>) => setParams({ ...changes, page: null })
	const updateQuery = (value: string) =>
		setParams({ query: value, page: null }, { replace: url => !!url.get("query") })
	const action = async (operation: () => Promise<unknown>) => {
		setBusy(true)
		try {
			await operation()
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Unable to update these Statements.",
			)
		} finally {
			setBusy(false)
		}
	}
	const matches = (statements: DuplicateStatement[]) =>
		(!accountId || statements[0]?.account_id === accountId) &&
		(!query || statements.some(s => s.description.toLowerCase().includes(query.toLowerCase())))
	const pageNumber = parsePage(params.get("page"))
	const defaultPageSize = useDefaultPageSize()
	const pageSize = parsePageSize(params.get("per_page"), defaultPageSize)
	const page =
		view === "dismissed"
			? {
					kind: "pairs" as const,
					...paginateItems(
						(dismissals ?? []).filter(p => matches(p.statements)),
						pageNumber,
						pageSize,
					),
				}
			: {
					kind: "groups" as const,
					...paginateItems(
						(groups ?? []).filter(g => matches(g.statements)),
						pageNumber,
						pageSize,
					),
				}
	const filterCount = [query, accountId].filter(Boolean).length
	const accountName = (statement?: DuplicateStatement) =>
		(statement?.account_id ? accountNames.get(statement.account_id) : undefined) ?? "Account"
	const listKey = `${view}:${page.current_page}:${page.per_page}:${query}:${accountId}`

	return (
		<PageContent>
			<PageHeader
				title="Workflows"
				subtitle="Allocate Statements, fix duplicates and replace Pending Statements."
			/>
			<WorkflowTabs active="duplicates" />
			<div className="flex flex-col gap-2">
				<div className="relative w-full md:w-sm">
					<IconifyIcon
						icon="lucide:search"
						className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<UrlSearchInput
						aria-label="Search Statement descriptions"
						className={cn("pl-8", filterControlClass(!!query))}
						placeholder="Search descriptions..."
						value={query}
						onChange={event => updateQuery(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
					<FilterBar>
						<div data-filter-view>
							<Select
								value={view}
								onValueChange={value =>
									updateParams({ view: value === "suggested" ? "" : value })
								}
							>
								<SelectTrigger
									aria-label="Duplicate view"
									className={cn("w-full", FILTER_CONTROL_CLASS)}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent align="start" variant="filter">
									{Object.entries(VIEWS).map(([value, v]) => (
										<SelectItem key={value} value={value}>
											{v.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<FilterSelect
							name="Account"
							icon="lucide:landmark"
							label="Filter Account"
							value={accountId || null}
							onValueChange={value => updateParams({ account_id: value ?? "" })}
						>
							<SelectItem value="all">All Accounts</SelectItem>
							{selectableAccounts(accounts ?? [], accountId).map(a => (
								<SelectItem key={a.id} value={a.id}>
									{a.name}
								</SelectItem>
							))}
						</FilterSelect>
						<ClearFiltersButton
							count={filterCount}
							onClear={() => updateParams({ query: "", account_id: "" })}
						/>
					</FilterBar>
					<p className="text-xs/relaxed text-muted-foreground lg:shrink-0 lg:whitespace-nowrap">
						Same Account · same day · same amount · {VIEWS[view].hint}
					</p>
				</div>
			</div>
			{groups === undefined ||
			dismissals === undefined ||
			accounts === undefined ||
			defaultPageSize === undefined ? null : (
				<motion.div
					initial={{ opacity: 0, y: 6 }}
					animate={{ opacity: 1, y: 0 }}
					transition={TRANSITION.base}
					className="grid gap-4"
				>
					{page.kind === "pairs" ? (
						page.data.length ? (
							<VirtualizedDuplicateList
								items={page.data}
								listKey={listKey}
								getKey={dismissedPairKey}
								estimateSize={() => 156}
								renderItem={(pair, index, itemProps) => (
									<motion.section
										key={dismissedPairKey(pair)}
										{...cardEnter(index)}
										layout="position"
										exit={{
											opacity: 0,
											scale: 0.97,
											transition: TRANSITION.fast,
										}}
										transition={{
											...cardEnter(index).transition,
											layout: SPRING.snappy,
										}}
										{...itemProps}
										data-slot="duplicate-group-item"
										className={cn(
											"grid gap-3 rounded-xl border bg-card p-4",
											itemProps.className,
										)}
									>
										<GroupHeader
											accountName={accountName(pair.statements[0])}
											statement={pair.statements[0]}
										/>
										{pair.statements.map((s, statementIndex) => (
											<Link
												key={s.id}
												href={pathStatement(s.id)}
												className="min-w-0 break-words text-sm font-medium underline-offset-4 hover:underline"
											>
												{dismissedHighlights.get(pair)?.[statementIndex]}
											</Link>
										))}
										<Button
											variant="ghost"
											size="sm"
											className="w-fit justify-self-end"
											disabled={busy}
											onClick={() =>
												action(() =>
													restoreDuplicatePair(
														pair.statements[0].id,
														pair.statements[1].id,
													),
												)
											}
										>
											<IconifyIcon
												icon="lucide:undo-2"
												data-icon="inline-start"
											/>
											Restore suggestion
										</Button>
									</motion.section>
								)}
							/>
						) : null
					) : page.data.length ? (
						<VirtualizedDuplicateList
							items={page.data}
							listKey={listKey}
							getKey={group => groupKey(view, group)}
							estimateSize={group => 124 + group.statements.length * 82}
							renderItem={(group, index, itemProps) => {
								const key = groupKey(view, group)
								const selection = selections[key] ?? EMPTY_SELECTION
								return (
									<motion.div
										key={key}
										{...cardEnter(index)}
										{...itemProps}
										layout="position"
										exit={{
											opacity: 0,
											scale: 0.97,
											transition: TRANSITION.fast,
										}}
										transition={{
											...cardEnter(index).transition,
											layout: SPRING.snappy,
										}}
										data-slot="duplicate-group-item"
									>
										<DuplicateGroupCard
											group={group}
											ignoreDescriptions={view === "all"}
											accountName={accountName(group.statements[0])}
											busy={busy}
											kept={selection.kept}
											deleted={selection.deleted}
											onSelectionChange={next =>
												setSelections(prev => ({ ...prev, [key]: next }))
											}
											onReview={setReview}
											onDismiss={(a, b) =>
												action(() => dismissDuplicatePair(a, b))
											}
										/>
									</motion.div>
								)
							}}
						/>
					) : null}
					{!page.total ? (
						<Empty className="border">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<IconifyIcon icon={VIEWS[view].icon} />
								</EmptyMedia>
								<EmptyTitle>{VIEWS[view].emptyTitle}</EmptyTitle>
								<EmptyDescription>
									{filterCount
										? "No groups match these filters."
										: VIEWS[view].emptyDescription}
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : null}
					<PaginationFooter
						summary={`Showing ${page.data.length} of ${page.total} ${page.kind}`}
						page={page.current_page}
						lastPage={page.last_page}
					/>
				</motion.div>
			)}
			<DuplicateReviewDialog
				input={review}
				isOpen={review !== null}
				setIsOpen={open => {
					if (!open) setReview(null)
				}}
				onFixed={() => setReview(null)}
			/>
		</PageContent>
	)
}

type VirtualItemProps = {
	initial?: false
	ref: (node: HTMLElement | null) => void
	"data-index": number
	role?: string
	"aria-setsize"?: number
	"aria-posinset"?: number
	className?: string
	style?: React.CSSProperties
}

function VirtualizedDuplicateList<T>({
	items,
	listKey,
	getKey,
	estimateSize,
	renderItem,
}: {
	items: T[]
	listKey: string
	getKey: (item: T) => string
	estimateSize: (item: T) => number
	renderItem: (item: T, index: number, props: VirtualItemProps) => React.ReactNode
}) {
	if (items.length <= GROUP_VIRTUAL_THRESHOLD) {
		return (
			<div className="grid gap-4">
				<AnimatePresence mode="popLayout">
					{items.map((item, index) =>
						renderItem(item, index, {
							ref: () => undefined,
							"data-index": index,
						}),
					)}
				</AnimatePresence>
			</div>
		)
	}
	return (
		<WindowedDuplicateList
			items={items}
			listKey={listKey}
			getKey={getKey}
			estimateSize={estimateSize}
			renderItem={renderItem}
		/>
	)
}

function WindowedDuplicateList<T>({
	items,
	listKey,
	getKey,
	estimateSize,
	renderItem,
}: {
	items: T[]
	listKey: string
	getKey: (item: T) => string
	estimateSize: (item: T) => number
	renderItem: (item: T, index: number, props: VirtualItemProps) => React.ReactNode
}) {
	"use no memo"
	const listRef = useRef<HTMLDivElement>(null)
	const scrollMargin = useVirtualScrollMargin(listRef)
	const virtualizer = useWindowVirtualizer({
		count: items.length,
		getItemKey: index => {
			const item = items[index]
			return item ? getKey(item) : index
		},
		estimateSize: index => {
			const item = items[index]
			return item ? estimateSize(item) : 220
		},
		gap: GROUP_GAP_PX,
		overscan: GROUP_OVERSCAN,
		scrollMargin,
		useFlushSync: false,
		initialRect: {
			width: typeof window !== "undefined" ? window.innerWidth : 1280,
			height: typeof window !== "undefined" ? window.innerHeight : 900,
		},
	})

	const mountRef = useRef<{
		listKey: string
		scrolled: boolean
		mountedKeys: Set<string>
	} | null>(null)
	if (!mountRef.current || mountRef.current.listKey !== listKey) {
		mountRef.current = { listKey, scrolled: false, mountedKeys: new Set() }
	}
	const mount = mountRef.current
	if ((virtualizer.scrollOffset ?? 0) > 0) mount.scrolled = true

	const virtualItems = virtualizer.getVirtualItems()
	const first = virtualItems[0]
	const last = virtualItems.at(-1)
	const totalSize = virtualizer.getTotalSize()
	const topPad =
		first && first.index > 0 ? Math.max(0, first.start - scrollMargin - GROUP_GAP_PX) : 0
	const bottomPad =
		last && last.index < items.length - 1
			? Math.max(0, totalSize - (last.end - scrollMargin) - GROUP_GAP_PX)
			: 0
	const isWindowed = virtualItems.length < items.length
	const prevMounted = mount.mountedKeys
	const nextMounted = new Set<string>()

	const rendered = (
		<div ref={listRef} role={isWindowed ? "list" : undefined} className="grid gap-4">
			{topPad > 0 ? <div aria-hidden="true" style={{ height: topPad }} /> : null}
			<AnimatePresence mode="popLayout">
				{virtualItems.map(vItem => {
					const item = items[vItem.index]
					if (!item) return null
					const key = getKey(item)
					nextMounted.add(key)
					const skipEnter = mount.scrolled && !prevMounted.has(key)

					return renderItem(item, vItem.index, {
						ref: virtualizer.measureElement,
						"data-index": vItem.index,
						role: isWindowed ? "listitem" : undefined,
						"aria-setsize": isWindowed ? items.length : undefined,
						"aria-posinset": isWindowed ? vItem.index + 1 : undefined,
						...(skipEnter ? { initial: false as const } : {}),
					})
				})}
			</AnimatePresence>
			{bottomPad > 0 ? <div aria-hidden="true" style={{ height: bottomPad }} /> : null}
		</div>
	)
	mount.mountedKeys = nextMounted
	return rendered
}

function GroupHeader({
	accountName,
	statement,
	children,
}: {
	accountName: string
	statement?: DuplicateStatement
	children?: React.ReactNode
}) {
	return (
		<div className="flex items-start justify-between gap-3 text-sm">
			<div className="flex flex-wrap items-center gap-2">
				<h2 className="font-medium">
					{accountName} · {dayLabel((statement?.datetime ?? "").slice(0, 10))}
				</h2>
				{children}
			</div>
			<span
				className={cn(
					"shrink-0 font-semibold tabular-nums",
					classForCurrency(statement?.amount ?? 0),
				)}
			>
				{formatCurrency(statement?.amount ?? 0)}
			</span>
		</div>
	)
}

function DuplicateGroupCard({
	group,
	ignoreDescriptions,
	accountName,
	busy,
	kept,
	deleted,
	onSelectionChange,
	onReview,
	onDismiss,
}: {
	group: DuplicateGroup
	ignoreDescriptions: boolean
	accountName: string
	busy: boolean
	kept: string
	deleted: string[]
	onSelectionChange: (next: GroupSelection) => void
	onReview: (input: FixDuplicatesInput) => void
	onDismiss: (a: string, b: string) => void
}) {
	const highlights = useMemo(
		() => highlightDescriptions(group.statements.map(s => s.description)),
		[group.statements],
	)
	const neighbours = useMemo(() => {
		const result = new Map<string, Set<string>>()
		for (const [a, b] of group.pairs) {
			if (!result.has(a)) result.set(a, new Set())
			if (!result.has(b)) result.set(b, new Set())
			result.get(a)?.add(b)
			result.get(b)?.add(a)
		}
		return result
	}, [group.pairs])
	const canDelete = (keepId: string, id: string) =>
		keepId !== id && (ignoreDescriptions || neighbours.get(keepId)?.has(id) === true)

	const renderStatement = (
		s: DuplicateStatement,
		index: number,
		extra?: {
			ref?: (node: HTMLElement | null) => void
			"data-index"?: number
			role?: string
			"aria-setsize"?: number
			"aria-posinset"?: number
		},
	) => (
		<div
			key={s.id}
			{...extra}
			className={cn(
				"grid min-w-0 gap-3 rounded-lg border p-3 transition-colors duration-150 ease-out sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start",
				kept === s.id && "border-emerald-500/40 bg-emerald-500/5",
				deleted.includes(s.id) && "border-destructive/40 bg-destructive/5",
				kept && kept !== s.id && !canDelete(kept, s.id) && "opacity-60",
			)}
		>
			<div className="min-w-0">
				<Link
					href={pathStatement(s.id)}
					className={cn(
						"break-words whitespace-pre-wrap text-sm font-medium underline-offset-4 hover:underline",
						deleted.includes(s.id) &&
							"text-muted-foreground line-through decoration-destructive/40",
					)}
				>
					{highlights[index]}
				</Link>
				<p className="mt-1 text-xs text-muted-foreground">
					{formatRowTime(s.datetime, true) && `${formatRowTime(s.datetime, true)} · `}
					{group.allocationCounts[s.id]
						? pluralize(group.allocationCounts[s.id] ?? 0, "Allocation")
						: "No Allocations"}
				</p>
				{kept && kept !== s.id && !canDelete(kept, s.id) ? (
					<p className="mt-1.5 text-xs text-muted-foreground">
						Not suggested as a duplicate of the kept Statement
					</p>
				) : null}
			</div>
			<div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
				<ToggleGroup
					type="single"
					aria-label={`Action for ${s.description}`}
					value={kept === s.id ? "keep" : deleted.includes(s.id) ? "delete" : ""}
					disabled={busy}
					className="border bg-transparent"
					onValueChange={value => {
						if (value === "keep") {
							onSelectionChange({
								kept: s.id,
								deleted: deleted.filter(id => canDelete(s.id, id)),
							})
						} else if (kept === s.id) {
							onSelectionChange(EMPTY_SELECTION)
						} else {
							onSelectionChange({
								kept,
								deleted:
									value === "delete"
										? [...deleted, s.id]
										: deleted.filter(id => id !== s.id),
							})
						}
					}}
				>
					<ToggleGroupItem value="keep" aria-label={`Keep ${s.description}`}>
						Keep
					</ToggleGroupItem>
					<ToggleGroupItem
						value="delete"
						aria-label={`Delete ${s.description}`}
						disabled={!kept || !canDelete(kept, s.id)}
					>
						Delete
					</ToggleGroupItem>
				</ToggleGroup>
				{!ignoreDescriptions && kept && canDelete(kept, s.id) ? (
					<Button
						variant="ghost"
						size="sm"
						disabled={busy}
						onClick={() => onDismiss(kept, s.id)}
					>
						<IconifyIcon icon="lucide:split" data-icon="inline-start" />
						Not a duplicate
					</Button>
				) : null}
			</div>
		</div>
	)

	return (
		<section className="grid gap-4 rounded-xl border bg-card p-4">
			<GroupHeader accountName={accountName} statement={group.statements[0]}>
				{group.statements.length > 2 ? (
					<Badge variant="outline">{group.statements.length} Statements</Badge>
				) : null}
			</GroupHeader>
			{group.statements.length > STATEMENT_VIRTUAL_THRESHOLD ? (
				<VirtualizedGroupStatements
					statements={group.statements}
					renderStatement={renderStatement}
				/>
			) : (
				<div className="grid gap-2">
					{group.statements.map((s, index) => renderStatement(s, index))}
				</div>
			)}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<p className="text-xs text-muted-foreground">
						{kept
							? `Keep 1 · delete ${deleted.length}`
							: "Choose the Statement to keep"}
					</p>
					{!ignoreDescriptions && !kept && group.statements.length === 2 ? (
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => {
								const [a, b] = group.statements
								if (a && b) onDismiss(a.id, b.id)
							}}
						>
							<IconifyIcon icon="lucide:split" data-icon="inline-start" />
							Not duplicates
						</Button>
					) : null}
				</div>
				<Button
					className="ml-auto"
					disabled={busy || !kept || !deleted.length}
					onClick={() => onReview({ keep_id: kept, delete_ids: deleted })}
				>
					<IconifyIcon icon="lucide:trash-2" data-icon="inline-start" />
					Review deletion
				</Button>
			</div>
		</section>
	)
}

function VirtualizedGroupStatements({
	statements,
	renderStatement,
}: {
	statements: DuplicateStatement[]
	renderStatement: (
		statement: DuplicateStatement,
		index: number,
		extra?: {
			ref?: (node: HTMLElement | null) => void
			"data-index"?: number
			role?: string
			"aria-setsize"?: number
			"aria-posinset"?: number
		},
	) => React.ReactNode
}) {
	"use no memo"
	const listRef = useRef<HTMLDivElement>(null)
	const scrollMargin = useVirtualScrollMargin(listRef)
	const virtualizer = useWindowVirtualizer({
		count: statements.length,
		getItemKey: index => statements[index]?.id ?? index,
		estimateSize: () => 82,
		gap: STATEMENT_GAP_PX,
		overscan: STATEMENT_OVERSCAN,
		scrollMargin,
		useFlushSync: false,
		initialRect: {
			width: typeof window !== "undefined" ? window.innerWidth : 1280,
			height: typeof window !== "undefined" ? window.innerHeight : 900,
		},
	})
	const virtualItems = virtualizer.getVirtualItems()
	const first = virtualItems[0]
	const last = virtualItems.at(-1)
	const totalSize = virtualizer.getTotalSize()
	const topPad =
		first && first.index > 0 ? Math.max(0, first.start - scrollMargin - STATEMENT_GAP_PX) : 0
	const bottomPad =
		last && last.index < statements.length - 1
			? Math.max(0, totalSize - (last.end - scrollMargin) - STATEMENT_GAP_PX)
			: 0
	const isWindowed = virtualItems.length < statements.length

	return (
		<div ref={listRef} role={isWindowed ? "list" : undefined} className="grid gap-2">
			{topPad > 0 ? <div aria-hidden="true" style={{ height: topPad }} /> : null}
			{virtualItems.map(vItem => {
				const statement = statements[vItem.index]
				if (!statement) return null
				return renderStatement(statement, vItem.index, {
					ref: virtualizer.measureElement,
					"data-index": vItem.index,
					role: isWindowed ? "listitem" : undefined,
					"aria-setsize": isWindowed ? statements.length : undefined,
					"aria-posinset": isWindowed ? vItem.index + 1 : undefined,
				})
			})}
			{bottomPad > 0 ? <div aria-hidden="true" style={{ height: bottomPad }} /> : null}
		</div>
	)
}

function highlightDescriptions(descriptions: string[]) {
	const words = descriptions.map(text => new Set(text.toLowerCase().split(/\s+/)))
	const common = new Set(
		[...(words[0] ?? [])].filter(word => words.every(words => words.has(word))),
	)
	return descriptions.map(description =>
		description.split(/(\s+)/).map((word, index) =>
			word.trim() && !common.has(word.toLowerCase()) ? (
				<span
					key={`${index}-${word}`}
					className="rounded-sm bg-amber-500/15 px-0.5 text-amber-800 dark:text-amber-300"
				>
					{word}
				</span>
			) : (
				word
			),
		),
	)
}
