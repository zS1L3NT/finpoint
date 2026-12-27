"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import Link from "next/link"
import { useState } from "react"
import { toast } from "sonner"
import DuplicateReviewDialog from "@/components/dialogs/duplicate-review"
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
import { Input } from "@/components/ui/input"
import { SelectItem } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import WorkflowTabs from "@/components/workflow-tabs"
import { useDefaultPageSize } from "@/hooks/use-settings"
import { useUrlParams } from "@/hooks/use-url-params"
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

const CARD_MOTION = {
	layout: "position",
	exit: { opacity: 0, scale: 0.97, transition: TRANSITION.fast },
} as const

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
	const statementId = params.get("statement_id") ?? ""
	const focused = !!groups?.some(g => g.statements.some(s => s.id === statementId))
	const [review, setReview] = useState<FixDuplicatesInput | null>(null)
	const [busy, setBusy] = useState(false)

	const updateParams = (changes: Record<string, string>) =>
		setParams({ ...changes, statement_id: null, page: null })
	const updateQuery = (value: string) =>
		setParams(
			{ query: value, statement_id: null, page: null },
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
		(!focused || statements.some(s => s.id === statementId)) &&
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
	const filterCount = [query, accountId, focused].filter(Boolean).length
	const accountName = (statement?: DuplicateStatement) =>
		accounts?.find(a => a.id === statement?.account_id)?.name ?? "Account"

	return (
		<PageContent>
			<PageHeader
				title="Workflows"
				subtitle="Allocate Statements, fix duplicates and replace Pending Statements."
			/>
			<WorkflowTabs active="duplicates" />
			<div className="flex flex-col gap-2">
				<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
					<div className="relative w-full sm:max-w-xs">
						<IconifyIcon
							icon="lucide:search"
							className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							aria-label="Search Statement descriptions"
							className={cn("pl-8", filterControlClass(!!query))}
							placeholder="Search descriptions..."
							value={query}
							onChange={event => updateQuery(event.target.value)}
						/>
					</div>
					<ToggleGroup
						type="single"
						aria-label="Duplicate view"
						value={view}
						onValueChange={value => {
							if (value === "suggested" || value === "all" || value === "dismissed")
								updateParams({ view: value === "suggested" ? "" : value })
						}}
					>
						{Object.entries(VIEWS).map(([value, v]) => (
							<ToggleGroupItem key={value} value={value}>
								{v.label}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				</div>
				<FilterBar>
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
					<AnimatePresence mode="popLayout">
						{page.kind === "pairs"
							? page.data.map((pair, index) => (
									<motion.section
										key={`dismissed-${pairKey(pair.statements[0].id, pair.statements[1].id)}`}
										{...CARD_MOTION}
										{...cardEnter(index)}
										data-slot="duplicate-group-item"
										transition={{
											...cardEnter(index).transition,
											layout: SPRING.snappy,
										}}
										className="overflow-hidden rounded-xl border bg-card"
									>
										<GroupHeader
											accountName={accountName(pair.statements[0])}
											statement={pair.statements[0]}
										/>
										<div className="divide-y">
											{pair.statements.map(s => {
												const time = formatRowTime(s.datetime, true)
												return (
													<div key={s.id} className="px-4 py-3">
														<Link
															href={pathStatement(s.id)}
															className="block min-w-0 break-words text-sm font-medium underline-offset-4 hover:underline"
														>
															{highlightDifferences(
																s.description,
																pair.statements.map(
																	p => p.description,
																),
															)}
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
										<div className="flex justify-end border-t px-4 py-2.5">
											<Button
												variant="ghost"
												size="sm"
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
												Restore suggestion
											</Button>
										</div>
									</motion.section>
								))
							: page.data.map((group, index) => (
									<motion.div
										key={`${view}-${group.statements.map(s => s.id).join(",")}-${group.pairs.map(p => pairKey(...p)).join(",")}`}
										{...CARD_MOTION}
										{...cardEnter(index)}
										data-slot="duplicate-group-item"
										transition={{
											...cardEnter(index).transition,
											layout: SPRING.snappy,
										}}
									>
										<DuplicateGroupCard
											group={group}
											ignoreDescriptions={view === "all"}
											accountName={accountName(group.statements[0])}
											busy={busy}
											onReview={setReview}
											onDismiss={(a, b) =>
												action(() => dismissDuplicatePair(a, b))
											}
										/>
									</motion.div>
								))}
					</AnimatePresence>
					{!page.total ? (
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
		<div className="flex items-baseline justify-between gap-4 border-b bg-muted/20 px-4 py-2.5">
			<div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
				<h2 className="text-sm font-medium text-foreground">{accountName}</h2>
				<span className="text-xs text-muted-foreground">
					{dayLabel((statement?.datetime ?? "").slice(0, 10))}
				</span>
				{children}
			</div>
			<span className="shrink-0 text-sm font-semibold text-foreground tabular-nums">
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
	const canDelete = (keepId: string, id: string) =>
		keepId !== id &&
		(ignoreDescriptions || group.pairs.some(p => pairKey(...p) === pairKey(keepId, id)))
	return (
		<section className="overflow-hidden rounded-xl border bg-card">
			<GroupHeader accountName={accountName} statement={group.statements[0]}>
				{group.statements.length > 2 ? (
					<Badge variant="secondary">{group.statements.length} Statements</Badge>
				) : null}
			</GroupHeader>
			<div className="divide-y">
				{group.statements.map(s => {
					const time = formatRowTime(s.datetime, true)
					const allocCount = group.allocationCounts[s.id] ?? 0
					return (
						<div
							key={s.id}
							className={cn(
								"relative flex flex-col gap-2.5 px-4 py-3 transition-colors duration-150 ease-out sm:flex-row sm:items-center sm:justify-between sm:gap-4",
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
										deleted.includes(s.id) &&
											"text-muted-foreground line-through",
									)}
								>
									{highlightDifferences(
										s.description,
										group.statements.map(row => row.description),
									)}
								</Link>
								{time || allocCount ? (
									<p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
										{time ? <span className="tabular-nums">{time}</span> : null}
										{allocCount ? (
											<span>{pluralize(allocCount, "Allocation")}</span>
										) : null}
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
									value={
										kept === s.id
											? "keep"
											: deleted.includes(s.id)
												? "delete"
												: ""
									}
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
									<ToggleGroupItem
										value="keep"
										aria-label={`Keep ${s.description}`}
									>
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
				})}
			</div>
			<div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5">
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
		</section>
	)
}

function highlightDifferences(description: string, descriptions: string[]) {
	const words = descriptions.map(text => new Set(text.toLowerCase().split(/\s+/)))
	return description.split(/(\s+)/).map((word, index) =>
		word.trim() && !words.every(wordSet => wordSet.has(word.toLowerCase())) ? (
			<span key={`${index}-${word}`} className="rounded-sm bg-muted px-1 text-foreground">
				{word}
			</span>
		) : (
			word
		),
	)
}
