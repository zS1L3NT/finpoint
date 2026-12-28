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
	FilterBar,
	FilterSelect,
	filterControlClass,
} from "@/components/table/filter-bar"
import PaginationFooter from "@/components/table/pagination-footer"
import { formatRowTime } from "@/components/table/record-columns"
import { dayLabel } from "@/components/table/row-groups"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty"
import { SelectItem } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import WorkflowTabs from "@/components/workflow-tabs"
import { useDefaultPageSize } from "@/hooks/use-settings"
import { useUrlParams } from "@/hooks/use-url-params"
import { useVirtualScrollMargin } from "@/hooks/use-virtual-scroll-margin"
import { cardEnter, SPRING, TRANSITION } from "@/lib/motion"
import { cn, formatCurrency, pluralize, selectableAccounts } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import {
	type DuplicateGroup,
	type DuplicateStatement,
	dismissDuplicatePair,
	dismissedDuplicatePairs,
	duplicateGroups,
	type FixDuplicatesInput,
	restoreDuplicatePair,
} from "@/logic/duplicates"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import { pairKey } from "@/logic/shared"
import { pathStatement } from "@/routes"

const STATEMENT_HEIGHT_PX = 69
const STACKED_STATEMENT_HEIGHT_PX = 115
const STATEMENT_OVERSCAN = 6
const STATEMENT_VIRTUAL_THRESHOLD = 16
const STATEMENT_LIST_CLASS = "divide-y overflow-hidden rounded-xl border bg-card"

const statementHeight = () =>
	window.innerWidth < 640 ? STACKED_STATEMENT_HEIGHT_PX : STATEMENT_HEIGHT_PX

const VIEWS = {
	suggested: {
		label: "Suggested",
		icon: "lucide:copy-check",
		emptyTitle: "No duplicates found",
		emptyDescription: null,
	},
	all: {
		label: "All same-day",
		icon: "lucide:calendar-search",
		emptyTitle: "No same-day Statements",
		emptyDescription: "No two Statements share an Account, day and amount.",
	},
	dismissed: {
		label: "Marked separate",
		icon: "lucide:split",
		emptyTitle: "Nothing marked separate",
		emptyDescription: "Pairs you mark as not duplicates appear here.",
	},
} as const

type DismissedPair = { statements: [DuplicateStatement, DuplicateStatement] }

const groupId = (statements: DuplicateStatement[]) => statements.map(s => s.id).join(",")
const pairId = (pair: DismissedPair) => pairKey(pair.statements[0].id, pair.statements[1].id)

export default function FixDuplicatesPage() {
	const { params, setParams } = useUrlParams()
	const viewParam = params.get("view")
	const view = viewParam === "all" || viewParam === "dismissed" ? viewParam : "suggested"
	const query = params.get("query") ?? ""
	const accountId = params.get("account_id") ?? ""
	const selectedKey = params.get("group") ?? ""
	const statementId = params.get("statement_id") ?? ""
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
	const accountNames = useMemo(
		() => new Map(accounts?.map(account => [account.id, account.name])),
		[accounts],
	)
	const [review, setReview] = useState<FixDuplicatesInput | null>(null)
	const [busy, setBusy] = useState(false)

	const updateParams = (changes: Record<string, string | null>) =>
		setParams({ ...changes, statement_id: null, group: null, page: null })
	const updateQuery = (value: string) =>
		setParams(
			{ query: value || null, statement_id: null, group: null, page: null },
			{ replace: url => !!url.get("query") },
		)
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

	const filteredGroups = (groups ?? []).filter(g => matches(g.statements))
	const filteredDismissals = (dismissals ?? []).filter(p => matches(p.statements))
	const page =
		view === "dismissed"
			? {
					kind: "pairs" as const,
					...paginateItems(filteredDismissals, pageNumber, pageSize),
				}
			: {
					kind: "groups" as const,
					...paginateItems(filteredGroups, pageNumber, pageSize),
				}

	const explicitGroup =
		page.kind === "groups"
			? (filteredGroups.find(
					g =>
						(selectedKey && groupId(g.statements) === selectedKey) ||
						(statementId && g.statements.some(s => s.id === statementId)),
				) ?? null)
			: null
	const explicitPair =
		page.kind === "pairs"
			? (filteredDismissals.find(p => selectedKey && pairId(p) === selectedKey) ?? null)
			: null
	const activeGroup = page.kind === "groups" ? (explicitGroup ?? page.data[0] ?? null) : null
	const activePair = page.kind === "pairs" ? (explicitPair ?? page.data[0] ?? null) : null
	const explicitId = explicitGroup
		? groupId(explicitGroup.statements)
		: explicitPair
			? pairId(explicitPair)
			: null
	const activeId = activeGroup
		? groupId(activeGroup.statements)
		: activePair
			? pairId(activePair)
			: null
	const mobileDetailOpen = explicitId !== null
	const focused = !!statementId && !!explicitGroup

	const filterCount = [query, accountId, focused].filter(Boolean).length
	const accountName = (statement?: DuplicateStatement) =>
		(statement?.account_id ? accountNames.get(statement.account_id) : undefined) ?? "Account"

	const selectItem = (key: string | null) => setParams({ group: key, statement_id: null })

	const loaded =
		groups !== undefined &&
		dismissals !== undefined &&
		accounts !== undefined &&
		defaultPageSize !== undefined

	return (
		<PageContent>
			<PageHeader
				title="Workflows"
				subtitle="Allocate Statements, fix duplicates and replace Pending Statements."
			/>
			<WorkflowTabs active="duplicates" />

			<div className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(19rem,2fr)_minmax(0,3fr)]">
				<section
					className={cn(
						"relative min-w-0 flex-col gap-4",
						mobileDetailOpen ? "hidden @4xl/page:flex" : "flex",
					)}
					aria-label="Duplicate groups"
				>
					<div className="flex flex-col gap-2">
						<div className="relative">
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
						<FilterBar>
							<FilterSelect
								name="Account"
								icon="lucide:landmark"
								label="Filter Account"
								value={accountId || null}
								onValueChange={value => updateParams({ account_id: value })}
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
								onClear={() => updateParams({ query: null, account_id: null })}
							/>
						</FilterBar>
						<ToggleGroup
							type="single"
							aria-label="Duplicate view"
							className="grid w-full grid-cols-3"
							value={view}
							onValueChange={value => {
								if (
									value === "suggested" ||
									value === "all" ||
									value === "dismissed"
								)
									updateParams({ view: value === "suggested" ? null : value })
							}}
						>
							{Object.entries(VIEWS).map(([value, v]) => (
								<ToggleGroupItem key={value} value={value} className="px-2">
									{v.label}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
					</div>

					{!loaded ? null : page.total ? (
						<div className="divide-y overflow-hidden rounded-xl border bg-card">
							<AnimatePresence mode="popLayout">
								{page.kind === "pairs"
									? page.data.map((pair, index) => {
											const id = pairId(pair)
											return (
												<motion.div
													key={`dismissed-${id}`}
													layout="position"
													{...cardEnter(index)}
													data-slot="duplicate-group-item"
													exit={{
														opacity: 0,
														scale: 0.97,
														transition: TRANSITION.fast,
													}}
													transition={{
														...cardEnter(index).transition,
														layout: SPRING.snappy,
													}}
												>
													<QueueRow
														statement={pair.statements[0]}
														accountName={accountName(
															pair.statements[0],
														)}
														count={pair.statements.length}
														selected={id === activeId}
														desktopOnlySelection={explicitId === null}
														onSelect={() => selectItem(id)}
													/>
												</motion.div>
											)
										})
									: page.data.map((group, index) => {
											const id = groupId(group.statements)
											return (
												<motion.div
													key={`${view}-${id}-${group.pairs.map(p => pairKey(...p)).join(",")}`}
													layout="position"
													{...cardEnter(index)}
													data-slot="duplicate-group-item"
													exit={{
														opacity: 0,
														scale: 0.97,
														transition: TRANSITION.fast,
													}}
													transition={{
														...cardEnter(index).transition,
														layout: SPRING.snappy,
													}}
												>
													<QueueRow
														statement={group.statements[0]}
														accountName={accountName(
															group.statements[0],
														)}
														count={group.statements.length}
														selected={id === activeId}
														desktopOnlySelection={explicitId === null}
														onSelect={() => selectItem(id)}
													/>
												</motion.div>
											)
										})}
							</AnimatePresence>
						</div>
					) : (
						<Empty className="border">
							<EmptyHeader>
								<EmptyMedia variant="icon">
									<IconifyIcon icon={VIEWS[view].icon} />
								</EmptyMedia>
								<EmptyTitle>{VIEWS[view].emptyTitle}</EmptyTitle>
								{filterCount ? (
									<EmptyDescription>
										No groups match these filters.
									</EmptyDescription>
								) : VIEWS[view].emptyDescription ? (
									<EmptyDescription>
										{VIEWS[view].emptyDescription}
									</EmptyDescription>
								) : null}
							</EmptyHeader>
							{view === "suggested" && !filterCount ? (
								<EmptyContent>
									<Button
										variant="outline"
										size="sm"
										onClick={() => updateParams({ view: "all" })}
									>
										Show all same-day
									</Button>
								</EmptyContent>
							) : null}
						</Empty>
					)}

					{loaded ? (
						<PaginationFooter
							summary={`Showing ${page.data.length} of ${page.total} ${page.kind}`}
							page={page.current_page}
							lastPage={page.last_page}
						/>
					) : null}
				</section>

				<section
					className={cn(
						"min-w-0 flex-col gap-4",
						mobileDetailOpen ? "flex" : "hidden @4xl/page:flex",
					)}
					aria-label="Selected duplicate group"
				>
					<AnimatePresence mode="popLayout" initial={false}>
						{activeGroup ? (
							<motion.div
								key={`${view}-${groupId(activeGroup.statements)}-${activeGroup.pairs.map(p => pairKey(...p)).join(",")}`}
								initial={{ opacity: 0, x: 10 }}
								animate={{ opacity: 1, x: 0 }}
								exit={{ opacity: 0, x: -6, transition: TRANSITION.fast }}
								transition={TRANSITION.base}
								className="flex flex-col gap-4"
							>
								<Button
									variant="outline"
									size="sm"
									className="w-fit @4xl/page:hidden"
									onClick={() => selectItem(null)}
								>
									<IconifyIcon
										icon="lucide:arrow-left"
										data-icon="inline-start"
									/>
									Back to duplicates
								</Button>
								<DuplicateGroupDetail
									group={activeGroup}
									ignoreDescriptions={view === "all"}
									accountName={accountName(activeGroup.statements[0])}
									busy={busy}
									onReview={setReview}
									onDismiss={(a, b) =>
										action(async () => {
											await dismissDuplicatePair(a, b)
											selectItem(null)
										})
									}
								/>
							</motion.div>
						) : activePair ? (
							<motion.div
								key={`dismissed-${pairId(activePair)}`}
								initial={{ opacity: 0, x: 10 }}
								animate={{ opacity: 1, x: 0 }}
								exit={{ opacity: 0, x: -6, transition: TRANSITION.fast }}
								transition={TRANSITION.base}
								className="flex flex-col gap-4"
							>
								<Button
									variant="outline"
									size="sm"
									className="w-fit @4xl/page:hidden"
									onClick={() => selectItem(null)}
								>
									<IconifyIcon
										icon="lucide:arrow-left"
										data-icon="inline-start"
									/>
									Back to duplicates
								</Button>
								<SeparatePairDetail
									pair={activePair}
									accountName={accountName(activePair.statements[0])}
									busy={busy}
									onRestore={() =>
										action(async () => {
											await restoreDuplicatePair(
												activePair.statements[0].id,
												activePair.statements[1].id,
											)
											selectItem(null)
										})
									}
								/>
							</motion.div>
						) : loaded && page.total > 0 ? (
							<motion.div
								key="empty"
								initial={{ opacity: 0, y: 6 }}
								animate={{ opacity: 1, y: 0 }}
								exit={{ opacity: 0, y: -4, transition: TRANSITION.fast }}
								transition={TRANSITION.base}
							>
								<Empty className="border">
									<EmptyHeader>
										<EmptyMedia variant="icon">
											<IconifyIcon icon={VIEWS[view].icon} />
										</EmptyMedia>
										<EmptyTitle>Select a duplicate group</EmptyTitle>
										<EmptyDescription>
											Choose which Statement to keep and which to delete.
										</EmptyDescription>
									</EmptyHeader>
								</Empty>
							</motion.div>
						) : null}
					</AnimatePresence>
				</section>
			</div>

			<DuplicateReviewDialog
				input={review}
				isOpen={review !== null}
				setIsOpen={open => {
					if (!open) setReview(null)
				}}
				onFixed={() => {
					setReview(null)
					selectItem(null)
				}}
			/>
		</PageContent>
	)
}

function QueueRow({
	statement,
	accountName,
	count,
	selected,
	desktopOnlySelection,
	onSelect,
}: {
	statement?: DuplicateStatement
	accountName: string
	count: number
	selected: boolean
	desktopOnlySelection: boolean
	onSelect: () => void
}) {
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={selected && !desktopOnlySelection}
			className={cn(
				"relative flex w-full cursor-pointer flex-col gap-1 px-3.5 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
				selected &&
					(desktopOnlySelection
						? "@4xl/page:bg-muted/70 @4xl/page:before:absolute @4xl/page:before:inset-y-0 @4xl/page:before:left-0 @4xl/page:before:w-0.5 @4xl/page:before:bg-primary"
						: "bg-muted/70 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary"),
			)}
		>
			<span className="flex items-baseline justify-between gap-3 text-sm">
				<span className="min-w-0 truncate font-medium text-foreground">
					{statement?.description ?? ""}
				</span>
				<span className="shrink-0 font-semibold text-foreground tabular-nums">
					{formatCurrency(statement?.amount ?? 0)}
				</span>
			</span>
			<span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
				<span className="flex min-w-0 items-center gap-2">
					<span className="truncate">{accountName}</span>
					{count > 2 ? <Badge variant="secondary">{count} Statements</Badge> : null}
				</span>
				<span className="shrink-0 tabular-nums">
					{dayLabel((statement?.datetime ?? "").slice(0, 10))}
				</span>
			</span>
		</button>
	)
}

function DetailHeader({
	accountName,
	statement,
	count,
}: {
	accountName: string
	statement?: DuplicateStatement
	count: number
}) {
	return (
		<div className="flex flex-col gap-1 border-b pb-4">
			<div className="flex items-baseline justify-between gap-4">
				<h2 className="min-w-0 truncate text-lg leading-snug font-semibold tracking-tight text-foreground">
					{accountName}
				</h2>
				<span className="shrink-0 text-lg leading-snug font-semibold tracking-tight tabular-nums">
					{formatCurrency(statement?.amount ?? 0)}
				</span>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
				<span>{dayLabel((statement?.datetime ?? "").slice(0, 10))}</span>
				<span>{pluralize(count, "Statement")}</span>
			</div>
		</div>
	)
}

function DuplicateGroupDetail({
	group,
	ignoreDescriptions,
	accountName,
	busy,
	onReview,
	onDismiss,
}: {
	group: DuplicateGroup
	ignoreDescriptions: boolean
	accountName: string
	busy: boolean
	onReview: (input: FixDuplicatesInput) => void
	onDismiss: (a: string, b: string) => void
}) {
	const [kept, setKept] = useState("")
	const [deleted, setDeleted] = useState<string[]>([])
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

	const renderStatement = (s: DuplicateStatement, index: number, windowed?: WindowedRowProps) => {
		const time = formatRowTime(s.datetime, true)
		const allocCount = group.allocationCounts[s.id] ?? 0
		return (
			<div
				key={s.id}
				{...windowed}
				className={cn(
					"relative flex flex-col gap-2.5 px-3.5 py-3 transition-colors duration-150 ease-out @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
					kept === s.id &&
						"bg-muted/60 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary",
					deleted.includes(s.id) && "bg-muted/20",
					kept && kept !== s.id && !canDelete(kept, s.id) && "opacity-55",
				)}
			>
				<div className="min-w-0 flex-1">
					<Link
						href={pathStatement(s.id)}
						className={cn(
							"break-words whitespace-pre-wrap text-sm font-medium underline-offset-4 hover:underline",
							deleted.includes(s.id) && "text-muted-foreground line-through",
						)}
					>
						{highlights[index]}
					</Link>
					{time || allocCount ? (
						<p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
							{time ? <span className="tabular-nums">{time}</span> : null}
							{allocCount ? <span>{pluralize(allocCount, "Allocation")}</span> : null}
						</p>
					) : null}
					{kept && kept !== s.id && !canDelete(kept, s.id) ? (
						<p className="mt-1 text-xs text-muted-foreground">
							Not suggested as a duplicate of the kept Statement
						</p>
					) : null}
				</div>
				<div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
					{!ignoreDescriptions && kept && canDelete(kept, s.id) ? (
						<Button
							variant="ghost"
							size="sm"
							disabled={busy}
							onClick={() => onDismiss(kept, s.id)}
						>
							Not a duplicate
						</Button>
					) : null}
					<ToggleGroup
						type="single"
						aria-label={`Action for ${s.description}`}
						value={kept === s.id ? "keep" : deleted.includes(s.id) ? "delete" : ""}
						disabled={busy}
						onValueChange={value => {
							if (value === "keep") {
								setKept(s.id)
								setDeleted(deleted.filter(id => canDelete(s.id, id)))
							} else if (kept === s.id) {
								setKept("")
								setDeleted([])
							} else
								setDeleted(
									value === "delete"
										? [...deleted, s.id]
										: deleted.filter(id => id !== s.id),
								)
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
				</div>
			</div>
		)
	}

	return (
		<>
			<DetailHeader
				accountName={accountName}
				statement={group.statements[0]}
				count={group.statements.length}
			/>

			{group.statements.length > STATEMENT_VIRTUAL_THRESHOLD ? (
				<WindowedStatements
					statements={group.statements}
					renderStatement={renderStatement}
				/>
			) : (
				<div className={STATEMENT_LIST_CLASS}>
					{group.statements.map((s, index) => renderStatement(s, index))}
				</div>
			)}

			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-xs text-muted-foreground">
					{kept ? `Keeping 1, deleting ${deleted.length}` : "Choose one to keep"}
				</p>
				<div className="ml-auto flex items-center gap-2">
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
							Not duplicates
						</Button>
					) : null}
					<Button
						size="sm"
						disabled={busy || !kept || !deleted.length}
						onClick={() => onReview({ keep_id: kept, delete_ids: deleted })}
					>
						Review deletion
					</Button>
				</div>
			</div>
		</>
	)
}

type WindowedRowProps = {
	ref: (node: HTMLElement | null) => void
	"data-index": number
	role?: string
	"aria-setsize"?: number
	"aria-posinset"?: number
}

function WindowedStatements({
	statements,
	renderStatement,
}: {
	statements: DuplicateStatement[]
	renderStatement: (
		statement: DuplicateStatement,
		index: number,
		windowed: WindowedRowProps,
	) => React.ReactNode
}) {
	"use no memo"
	const listRef = useRef<HTMLDivElement>(null)
	const scrollMargin = useVirtualScrollMargin(listRef)
	const virtualizer = useWindowVirtualizer({
		count: statements.length,
		getItemKey: index => statements[index]?.id ?? index,
		estimateSize: statementHeight,
		// The pane is display: none on a narrow screen until a group is opened, and measures 0 there.
		measureElement: element => element.getBoundingClientRect().height || statementHeight(),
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
	const topPad = first ? Math.max(0, first.start - scrollMargin) : 0
	const bottomPad = last ? Math.max(0, virtualizer.getTotalSize() - (last.end - scrollMargin)) : 0
	const isWindowed = virtualItems.length < statements.length

	return (
		<div ref={listRef} role={isWindowed ? "list" : undefined} className={STATEMENT_LIST_CLASS}>
			{topPad > 0 ? (
				<div aria-hidden="true" className="border-0" style={{ height: topPad }} />
			) : null}
			{virtualItems.map(({ index }) => {
				const statement = statements[index]
				return statement
					? renderStatement(statement, index, {
							ref: virtualizer.measureElement,
							"data-index": index,
							role: isWindowed ? "listitem" : undefined,
							"aria-setsize": isWindowed ? statements.length : undefined,
							"aria-posinset": isWindowed ? index + 1 : undefined,
						})
					: null
			})}
			{bottomPad > 0 ? (
				<div aria-hidden="true" className="border-0" style={{ height: bottomPad }} />
			) : null}
		</div>
	)
}

function SeparatePairDetail({
	pair,
	accountName,
	busy,
	onRestore,
}: {
	pair: DismissedPair
	accountName: string
	busy: boolean
	onRestore: () => void
}) {
	const highlights = useMemo(
		() => highlightDescriptions(pair.statements.map(s => s.description)),
		[pair.statements],
	)

	return (
		<>
			<DetailHeader
				accountName={accountName}
				statement={pair.statements[0]}
				count={pair.statements.length}
			/>

			<div className={STATEMENT_LIST_CLASS}>
				{pair.statements.map((s, index) => {
					const time = formatRowTime(s.datetime, true)
					return (
						<div key={s.id} className="px-3.5 py-3">
							<Link
								href={pathStatement(s.id)}
								className="block min-w-0 break-words text-sm font-medium underline-offset-4 hover:underline"
							>
								{highlights[index]}
							</Link>
							{time ? (
								<p className="mt-1 text-xs text-muted-foreground tabular-nums">
									{time}
								</p>
							) : null}
						</div>
					)
				})}
			</div>

			<div className="flex justify-end">
				<Button variant="outline" size="sm" disabled={busy} onClick={onRestore}>
					Restore suggestion
				</Button>
			</div>
		</>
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
				<span key={`${index}-${word}`} className="rounded-sm bg-muted px-1 text-foreground">
					{word}
				</span>
			) : (
				word
			),
		),
	)
}
