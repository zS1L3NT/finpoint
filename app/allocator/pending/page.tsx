"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import StatementDialog from "@/components/dialogs/statement"
import StatementReplacementReviewDialog, {
	dateDifferenceLabel,
} from "@/components/dialogs/statement-replacement-review"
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { cardEnter, SPRING, TRANSITION } from "@/lib/motion"
import { cn, formatCurrency, formatDatetime, pluralize, selectableAccounts } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { restoreDuplicatePair } from "@/logic/duplicates"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import {
	replacementCandidates,
	separateBankCopy,
	suggestedReplacementCounts,
} from "@/logic/replacements"
import { listStatements } from "@/logic/statements"
import type {
	Paginated,
	PendingReplacementStatement,
	Statement,
	StatementReplacementCandidate,
} from "@/types"

type CandidatePage = Paginated<StatementReplacementCandidate>

export default function AllocatorPendingPage() {
	const { params, setParams } = useUrlParams()
	const queueQuery = params.get("query") ?? ""
	const accountId = params.get("account_id") ?? "all"
	const candidateScope = params.get("candidate_scope") ?? "suggested"
	const candidatePage = parsePage(params.get("candidate_page"))
	const pendingStatementId = params.get("pending_statement_id")
	const [reviewStatement, setReviewStatement] = useState<Statement | null>(null)
	const panesRef = useRef<HTMLDivElement>(null)

	const refinesQueueSearch = (url: URLSearchParams) =>
		!!url.get("query") && !url.get("pending_statement_id")
	const handleQueueQuery = (value: string) =>
		setParams(
			{
				query: value || null,
				page: null,
				pending_statement_id: null,
				candidate_page: null,
			},
			{ replace: refinesQueueSearch },
		)

	const accounts =
		useLiveQuery(
			async () => (await listAccounts()).filter(account => account.origin !== "manual"),
			[],
		) ?? []
	const pendingQuery = useLiveQuery(
		() =>
			listStatements({
				query: queueQuery || null,
				account_id: accountId === "all" ? null : accountId,
				is_pending: true,
			}),
		[queueQuery, accountId],
	)
	const pending = pendingQuery ?? []
	const allPending = useLiveQuery(() => listStatements({ is_pending: true }), [])
	const sortedPending = useMemo(
		() =>
			[...pending].sort(
				(a, b) =>
					Number(Boolean(b.pending_pair)) - Number(Boolean(a.pending_pair)) ||
					a.datetime.localeCompare(b.datetime) ||
					a.id.localeCompare(b.id),
			),
		[pending],
	)
	const queuePage = parsePage(params.get("page"))
	const defaultPageSize = useDefaultPageSize()
	const queuePageSize = parsePageSize(params.get("per_page"), defaultPageSize)
	const pendingPage = useMemo(
		() => paginateItems(sortedPending, queuePage, queuePageSize),
		[sortedPending, queuePage, queuePageSize],
	)
	const pageIds = pendingPage.data.map(statement => statement.id)
	const suggestionCounts =
		useLiveQuery(() => suggestedReplacementCounts(pageIds), [pageIds.join(",")]) ?? {}
	const pendingStatements: Paginated<PendingReplacementStatement> = {
		...pendingPage,
		data: pendingPage.data.map(statement => ({
			...statement,
			suggestion_count: suggestionCounts[statement.id] ?? 0,
		})),
	}

	const bankCopies = pendingStatements.data.filter(statement => statement.pending_pair)
	const otherPending = pendingStatements.data.filter(statement => !statement.pending_pair)

	const selectedPendingStatement = pendingStatementId
		? (allPending?.find(statement => statement.id === pendingStatementId) ?? null)
		: null
	const selectionMissing =
		!!pendingStatementId && allPending !== undefined && !selectedPendingStatement

	// A live query keeps its last result while the next one loads, so each result names its
	// pending Statement: a newly selected one never flashes the previous one's imports.
	const candidateResult = useLiveQuery(
		(): Promise<{ pendingId?: string; data: CandidatePage | null; error: string | null }> =>
			selectedPendingStatement
				? replacementCandidates(selectedPendingStatement.id, {
						scope: candidateScope === "all" ? "all" : "suggested",
						page: candidatePage,
						per_page: 25,
					}).then(
						data => ({ pendingId: selectedPendingStatement.id, data, error: null }),
						cause => ({
							pendingId: selectedPendingStatement.id,
							data: null,
							error:
								cause instanceof Error ? cause.message : "Unable to load imports.",
						}),
					)
				: Promise.resolve({ data: null, error: null }),
		[selectedPendingStatement?.id, candidateScope, candidatePage],
	)
	const candidates =
		candidateResult?.pendingId === selectedPendingStatement?.id ? candidateResult : undefined

	const selectPending = (statement: PendingReplacementStatement | null) => {
		setReviewStatement(null)
		setParams(
			{
				page: null,
				pending_statement_id: statement?.id ?? null,
				candidate_page: null,
			},
			// A narrow screen swaps the panes, so the swap renders with its address. Side by side,
			// the click paints first.
			{
				urgent: Array.from(panesRef.current?.children ?? []).some(
					pane => !pane.getClientRects().length,
				),
			},
		)
	}

	const setCandidateScope = (scope: "suggested" | "all") =>
		setParams({
			candidate_scope: scope === "suggested" ? null : scope,
			candidate_page: null,
		})

	const copyHasAllocations = !!candidates?.data?.data.some(c => c.removes_allocations)

	const separate = async (operation: () => Promise<void>) => {
		try {
			await operation()
		} catch (cause) {
			toast.error(
				cause instanceof Error ? cause.message : "Unable to update these Statements.",
			)
		}
	}

	const clearQueueFilters = () =>
		setParams(Object.fromEntries([...params.keys()].map(key => [key, null])))
	const activeFilterCount = [queueQuery, accountId === "all" ? "" : accountId].filter(
		Boolean,
	).length
	const afterReplacement = () => {
		const selectedIndex = pendingStatements.data.findIndex(
			s => s.id === selectedPendingStatement?.id,
		)
		const next =
			pendingStatements.data[selectedIndex + 1] ?? pendingStatements.data[selectedIndex - 1]
		setReviewStatement(null)
		setParams({
			candidate_page: null,
			pending_statement_id: next?.id ?? null,
			...(!next && pendingStatements.current_page > 1
				? { page: String(pendingStatements.current_page - 1) }
				: {}),
		})
	}

	return (
		<>
			<PageContent>
				<PageHeader
					title="Workflows"
					subtitle="Allocate Statements, fix duplicates and replace Pending Statements."
				/>
				<WorkflowTabs active="replace" />

				{selectionMissing ? (
					<Alert>
						<IconifyIcon icon="lucide:info" />
						<AlertTitle>Pending Statement unavailable</AlertTitle>
						<AlertDescription>
							This Pending Statement was replaced or deleted.
						</AlertDescription>
					</Alert>
				) : null}

				<div
					ref={panesRef}
					className="grid min-w-0 gap-6 @4xl/page:grid-cols-[minmax(19rem,2fr)_minmax(0,3fr)]"
				>
					<section
						className={cn(
							"relative min-w-0 flex-col gap-4",
							selectedPendingStatement ? "hidden @4xl/page:flex" : "flex",
						)}
						aria-label="Pending Statements"
					>
						<div className="flex flex-col gap-2">
							<div className="relative">
								<IconifyIcon
									icon="lucide:search"
									className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
								/>
								<UrlSearchInput
									placeholder="Search descriptions..."
									className={cn("pl-8", filterControlClass(!!queueQuery))}
									value={queueQuery}
									onChange={event => handleQueueQuery(event.target.value)}
								/>
							</div>
							<FilterBar>
								<FilterSelect
									name="Account"
									icon="lucide:landmark"
									value={accountId === "all" ? null : accountId}
									onValueChange={value =>
										setParams({
											account_id: value,
											page: null,
											pending_statement_id: null,
											candidate_page: null,
										})
									}
								>
									<SelectItem value="all">All Accounts</SelectItem>
									{selectableAccounts(accounts, accountId).map(account => (
										<SelectItem key={account.id} value={account.id}>
											{account.name}
										</SelectItem>
									))}
								</FilterSelect>
								<ClearFiltersButton
									count={activeFilterCount}
									onClear={clearQueueFilters}
								/>
							</FilterBar>
						</div>

						{defaultPageSize !== undefined && pendingStatements.data.length ? (
							<div className="flex flex-col gap-4">
								{bankCopies.length ? (
									<PendingGroup
										heading="Bank copy found"
										emphasize
										statements={bankCopies}
										selectedId={selectedPendingStatement?.id ?? null}
										onSelect={selectPending}
									/>
								) : null}
								{otherPending.length ? (
									<PendingGroup
										heading={bankCopies.length ? "No bank copy yet" : undefined}
										statements={otherPending}
										selectedId={selectedPendingStatement?.id ?? null}
										onSelect={selectPending}
									/>
								) : null}
							</div>
						) : pendingQuery === undefined || defaultPageSize === undefined ? null : (
							<Empty className="border">
								<EmptyHeader>
									<EmptyMedia variant="icon">
										<IconifyIcon icon="lucide:inbox" />
									</EmptyMedia>
									<EmptyTitle>No Pending Statements</EmptyTitle>
									{activeFilterCount ? (
										<EmptyDescription>
											No Pending Statements match these filters.
										</EmptyDescription>
									) : null}
								</EmptyHeader>
							</Empty>
						)}

						{pendingQuery !== undefined && defaultPageSize !== undefined && (
							<PaginationFooter
								summary={`Showing ${pendingStatements.data.length} of ${pluralize(pendingStatements.total, "Pending Statement")}.`}
								page={pendingStatements.current_page}
								lastPage={pendingStatements.last_page}
							/>
						)}
					</section>

					<section
						className={cn(
							"min-w-0 flex-col gap-4",
							selectedPendingStatement ? "flex" : "hidden @4xl/page:flex",
						)}
						aria-labelledby="candidate-title"
					>
						{/* popLayout crossfades in place: working down the queue never waits on an exit. */}
						<AnimatePresence mode="popLayout" initial={false}>
							{selectedPendingStatement ? (
								<motion.div
									key={selectedPendingStatement.id}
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
										onClick={() => selectPending(null)}
									>
										<IconifyIcon
											icon="lucide:arrow-left"
											data-icon="inline-start"
										/>
										Back to Pending Statements
									</Button>

									<div className="flex flex-col gap-1 border-b pb-4">
										<div className="flex items-baseline justify-between gap-4">
											<h2
												className="min-w-0 break-words text-lg leading-snug font-semibold tracking-tight text-foreground"
												title={selectedPendingStatement.description}
											>
												{selectedPendingStatement.description}
											</h2>
											<span className="shrink-0 text-lg leading-snug font-semibold tracking-tight tabular-nums">
												{formatCurrency(selectedPendingStatement.amount)}
											</span>
										</div>
										<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
											<span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
												<span>{selectedPendingStatement.account.name}</span>
												<span className="tabular-nums">
													{formatDatetime(
														selectedPendingStatement.datetime,
													)}
												</span>
											</span>
											{selectedPendingStatement.allocation_count > 0 ? (
												<span>
													{pluralize(
														selectedPendingStatement.allocation_count,
														"Allocation",
													)}
													{copyHasAllocations
														? null
														: selectedPendingStatement.allocation_count ===
																1
															? " carries over"
															: " carry over"}
												</span>
											) : null}
										</div>
									</div>

									<div className="flex flex-wrap items-center justify-between gap-2">
										<h3
											id="candidate-title"
											className="text-sm font-medium text-foreground"
										>
											Replacements
										</h3>
										<ToggleGroup
											type="single"
											aria-label="Replacement view"
											value={candidateScope === "all" ? "all" : "suggested"}
											onValueChange={value => {
												if (value === "suggested" || value === "all")
													setCandidateScope(value)
											}}
										>
											<ToggleGroupItem value="suggested">
												Suggested
											</ToggleGroupItem>
											<ToggleGroupItem value="all">
												All unallocated
											</ToggleGroupItem>
										</ToggleGroup>
									</div>

									<CandidateResults
										data={candidates?.data ?? null}
										error={candidates?.error ?? null}
										scope={candidateScope}
										onShowAll={() => setCandidateScope("all")}
										onReview={setReviewStatement}
										onSeparate={copy =>
											separate(() =>
												separateBankCopy(
													selectedPendingStatement.id,
													copy.id,
												),
											)
										}
										onRestore={copy =>
											separate(() =>
												restoreDuplicatePair(
													selectedPendingStatement.id,
													copy.id,
												),
											)
										}
										onPage={page =>
											setParams({
												candidate_page: page === 1 ? null : String(page),
											})
										}
									/>
								</motion.div>
							) : (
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
												<IconifyIcon icon="lucide:replace" />
											</EmptyMedia>
											<EmptyTitle>Select a Pending Statement</EmptyTitle>
											<EmptyDescription>
												Allocations carry over to the imported Statement you
												pick.
											</EmptyDescription>
										</EmptyHeader>
									</Empty>
								</motion.div>
							)}
						</AnimatePresence>
					</section>
				</div>
			</PageContent>

			<StatementReplacementReviewDialog
				statement={reviewStatement}
				pendingStatement={selectedPendingStatement}
				isOpen={!!reviewStatement}
				setIsOpen={open => {
					if (!open) setReviewStatement(null)
				}}
				onConfirmed={afterReplacement}
			/>
		</>
	)
}

function PendingGroup({
	heading,
	emphasize = false,
	statements,
	selectedId,
	onSelect,
}: {
	heading?: string
	emphasize?: boolean
	statements: PendingReplacementStatement[]
	selectedId: string | null
	onSelect: (statement: PendingReplacementStatement) => void
}) {
	return (
		<div className="flex flex-col gap-1.5">
			{heading ? (
				<div className="flex items-center justify-between px-0.5 text-xs">
					<h2
						className={cn(
							"flex items-center gap-1.5 font-medium",
							emphasize ? "text-foreground" : "text-muted-foreground",
						)}
					>
						{emphasize ? (
							<span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
						) : null}
						{heading}
					</h2>
					<span className="text-muted-foreground tabular-nums">{statements.length}</span>
				</div>
			) : null}
			<div
				className={cn(
					"divide-y overflow-hidden rounded-xl border bg-card",
					emphasize && "border-foreground/25",
				)}
			>
				<AnimatePresence mode="popLayout">
					{statements.map((statement, index) => (
						<motion.div
							layout="position"
							key={statement.id}
							{...cardEnter(index)}
							data-slot="pending-queue-item"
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
							<PendingRow
								statement={statement}
								selected={statement.id === selectedId}
								onSelect={() => onSelect(statement)}
							/>
						</motion.div>
					))}
				</AnimatePresence>
			</div>
		</div>
	)
}

function PendingRow({
	statement,
	selected,
	onSelect,
}: {
	statement: PendingReplacementStatement
	selected: boolean
	onSelect: () => void
}) {
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={selected}
			className={cn(
				"relative flex w-full cursor-pointer flex-col gap-1 px-3.5 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
				selected &&
					"bg-muted/70 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary",
			)}
		>
			<span className="flex items-baseline justify-between gap-3 text-sm">
				<span className="min-w-0 truncate font-medium text-foreground">
					{statement.description}
				</span>
				<span className="shrink-0 font-semibold text-foreground tabular-nums">
					{formatCurrency(statement.amount)}
				</span>
			</span>
			<span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
				<span className="flex min-w-0 items-center gap-2">
					<span className="truncate">{statement.account.name}</span>
					{!statement.pending_pair && statement.suggestion_count ? (
						<Badge variant="secondary">{statement.suggestion_count} suggested</Badge>
					) : null}
				</span>
				<span className="shrink-0 tabular-nums">{formatDatetime(statement.datetime)}</span>
			</span>
		</button>
	)
}

function CandidateResults({
	data,
	error,
	scope,
	onShowAll,
	onReview,
	onSeparate,
	onRestore,
	onPage,
}: {
	data: CandidatePage | null
	error: string | null
	scope: string
	onShowAll: () => void
	onReview: (statement: Statement) => void
	onSeparate: (statement: Statement) => void
	onRestore: (statement: Statement) => void
	onPage: (page: number) => void
}) {
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)
	const initial = { opacity: 0, y: 6 }
	const transition = TRANSITION.base
	if (error)
		return (
			<motion.div initial={initial} animate={{ opacity: 1, y: 0 }} transition={transition}>
				<Alert variant="destructive">
					<IconifyIcon icon="lucide:circle-alert" />
					<AlertTitle>Imports unavailable</AlertTitle>
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			</motion.div>
		)
	if (!data) return null
	if (!data.data.length)
		return (
			<motion.div initial={initial} animate={{ opacity: 1, y: 0 }} transition={transition}>
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<IconifyIcon icon="lucide:inbox" />
						</EmptyMedia>
						<EmptyTitle>
							{scope === "suggested"
								? "No suggested replacements"
								: "No unallocated imports"}
						</EmptyTitle>
						{scope === "all" ? (
							<EmptyDescription>
								No unallocated confirmed Statements on this Account.
							</EmptyDescription>
						) : null}
					</EmptyHeader>
					{scope === "suggested" ? (
						<EmptyContent>
							<Button variant="outline" size="sm" onClick={onShowAll}>
								Show all unallocated
							</Button>
						</EmptyContent>
					) : null}
				</Empty>
			</motion.div>
		)

	const lastPage = Math.max(1, Math.ceil(data.total / data.per_page))
	const hasBankCopy = data.data.some(statement => statement.is_bank_copy)
	return (
		<motion.div
			initial={initial}
			animate={{ opacity: 1, y: 0 }}
			transition={transition}
			className="flex flex-col gap-3"
		>
			<div className="flex flex-col gap-2">
				{data.data.map((statement, index) => (
					<motion.div
						key={statement.id}
						data-slot="pending-candidate-item"
						className="@container"
						layout="position"
						{...cardEnter(index)}
						transition={{ ...cardEnter(index).transition, layout: SPRING.snappy }}
					>
						{hasBankCopy && index < 2 ? (
							<h4
								className={cn(
									"mb-2 text-xs font-medium",
									index ? "mt-4 text-muted-foreground" : "text-foreground",
								)}
							>
								{index ? "Other imports" : "Likely bank copy"}
							</h4>
						) : null}
						<div
							className={cn(
								"grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-lg border bg-card px-3 py-2.5 text-xs text-muted-foreground @lg:grid-cols-[minmax(0,1fr)_auto_auto]",
								statement.is_bank_copy && "border-foreground/25",
							)}
						>
							<button
								type="button"
								className="group min-w-0 cursor-pointer rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
								title={statement.description}
								onClick={() => setOpenStatement(statement)}
							>
								<span className="block truncate text-sm font-medium text-foreground underline-offset-4 group-hover:underline">
									{statement.description}
								</span>
								<span className="block tabular-nums">
									{formatDatetime(statement.datetime)} (
									{dateDifferenceLabel(statement.day_difference)})
								</span>
							</button>
							<div className="self-start text-right tabular-nums @lg:self-center">
								<p className="text-sm font-semibold text-foreground">
									{formatCurrency(statement.amount)}
								</p>
								{statement.is_exact_amount ? null : (
									<p>{formatCurrency(statement.amount_difference)} difference</p>
								)}
							</div>
							{candidateNote(statement) ? (
								<p className="col-span-full @lg:order-last">
									{candidateNote(statement)}
								</p>
							) : null}
							<div className="col-span-full flex justify-end gap-1 text-foreground @lg:col-span-1">
								{statement.is_bank_copy ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => onSeparate(statement)}
									>
										Not a match
									</Button>
								) : statement.is_separate ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => onRestore(statement)}
									>
										Suggest again
									</Button>
								) : null}
								<Button
									variant={statement.is_bank_copy ? "default" : "outline"}
									size="sm"
									disabled={!statement.can_replace}
									onClick={() => onReview(statement)}
								>
									Replace
								</Button>
							</div>
						</div>
					</motion.div>
				))}
			</div>
			{lastPage > 1 ? (
				<div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
					<span>
						Showing {data.data.length} of {pluralize(data.total, "imported Statement")}.
					</span>
					<div className="flex gap-1.5">
						<Button
							variant="outline"
							size="sm"
							disabled={data.current_page <= 1}
							onClick={() => onPage(data.current_page - 1)}
						>
							<IconifyIcon icon="lucide:chevron-left" data-icon="inline-start" />
							Previous
						</Button>
						<Button
							variant="outline"
							size="sm"
							disabled={data.current_page >= lastPage}
							onClick={() => onPage(data.current_page + 1)}
						>
							Next
							<IconifyIcon icon="lucide:chevron-right" data-icon="inline-end" />
						</Button>
					</div>
				</div>
			) : null}

			{openStatement ? (
				<StatementDialog
					statement={openStatement}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) setOpenStatement(null)
					}}
				/>
			) : null}
		</motion.div>
	)
}

function candidateNote(statement: StatementReplacementCandidate) {
	if (statement.disabled_reason) return statement.disabled_reason
	if (statement.removes_allocations) return "Already allocated. Pending Allocations are removed."
	return statement.is_separate ? "Marked not a match." : null
}
