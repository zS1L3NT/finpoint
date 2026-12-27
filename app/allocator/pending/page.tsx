"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { AnimatePresence, motion } from "framer-motion"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import StatementDialog from "@/components/dialogs/statement"
import StatementReplacementReviewDialog, {
	dateDifferenceLabel,
} from "@/components/dialogs/statement-replacement-review"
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import WorkflowTabs from "@/components/workflow-tabs"
import { useDefaultPageSize } from "@/hooks/use-settings"
import { useUrlParams } from "@/hooks/use-url-params"
import { cardEnter, SPRING, TRANSITION } from "@/lib/motion"
import {
	classForCurrency,
	cn,
	formatCurrency,
	formatDatetime,
	pluralize,
	round2,
	selectableAccounts,
} from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { restoreDuplicatePair } from "@/logic/duplicates"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import {
	replacementCandidates,
	separateBankCopy,
	suggestedReplacementCounts,
} from "@/logic/replacements"
import { SAME_ACTIVITY } from "@/logic/similarity"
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
	// The params are optimistic, so the inputs and every change below build on what the user
	// sees, never on a navigation that has not committed yet.
	const queueQuery = params.get("query") ?? ""
	const candidateQuery = params.get("candidate_query") ?? ""
	const accountId = params.get("account_id") ?? "all"
	const candidateScope = params.get("candidate_scope") ?? "suggested"
	const candidatePage = parsePage(params.get("candidate_page"))
	const pendingStatementId = params.get("pending_statement_id")
	const [reviewStatement, setReviewStatement] = useState<Statement | null>(null)

	const refinesQueueSearch = (url: URLSearchParams) =>
		!!url.get("query") && !url.get("pending_statement_id")
	const handleQueueQuery = (value: string) =>
		setParams(
			{
				query: value || null,
				page: null,
				pending_statement_id: null,
				candidate_page: null,
				candidate_query: null,
			},
			{ replace: refinesQueueSearch },
		)

	const handleCandidateQuery = (value: string) =>
		setParams(
			{ candidate_query: value || null, candidate_page: null },
			{ replace: url => !!url.get("candidate_query") },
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
				(a, b) => a.datetime.localeCompare(b.datetime) || a.id.localeCompare(b.id),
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
						query: candidateQuery || undefined,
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
		[selectedPendingStatement?.id, candidateQuery, candidateScope, candidatePage],
	)
	const candidates =
		candidateResult?.pendingId === selectedPendingStatement?.id ? candidateResult : undefined

	const selectPending = (statement: PendingReplacementStatement | null) => {
		setReviewStatement(null)
		setParams({
			page: null,
			pending_statement_id: statement?.id ?? null,
			candidate_page: null,
			candidate_query: null,
		})
	}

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
			candidate_query: null,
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

				<div className="grid min-w-0 gap-4 @4xl/page:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
					<section
						className={cn(
							"relative min-w-0 flex-col gap-4",
							selectedPendingStatement ? "hidden @4xl/page:flex" : "flex",
						)}
						aria-label="Pending Statements"
					>
						<div className="flex flex-col gap-2">
							<Input
								placeholder="Search descriptions..."
								value={queueQuery}
								onChange={event => handleQueueQuery(event.target.value)}
							/>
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
											candidate_query: null,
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
							<div className="flex flex-col gap-2">
								<AnimatePresence mode="popLayout">
									{pendingStatements.data.map((statement, index) => (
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
											<PendingCard
												statement={statement}
												selected={
													statement.id === selectedPendingStatement?.id
												}
												onSelect={() => selectPending(statement)}
											/>
										</motion.div>
									))}
								</AnimatePresence>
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
										className="w-fit @4xl/page:hidden"
										onClick={() => selectPending(null)}
									>
										<IconifyIcon
											icon="lucide:arrow-left"
											data-icon="inline-start"
										/>
										Back to Pending Statements
									</Button>
									<div className="flex flex-col gap-2">
										<div className="grid gap-1.5 rounded-xl border bg-muted/20 p-3">
											<div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
												<p className="flex items-center gap-1.5 font-medium">
													<IconifyIcon
														icon="lucide:circle-dashed"
														className="size-3.5"
													/>
													<span>Replacing Pending Statement</span>
												</p>
												<p>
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
												</p>
											</div>
											<div className="flex items-baseline justify-between gap-3">
												<p
													className="min-w-0 truncate text-sm font-semibold"
													title={selectedPendingStatement.description}
												>
													{selectedPendingStatement.description}
												</p>
												<span
													className={cn(
														"shrink-0 text-lg leading-6 font-semibold tracking-tight tabular-nums",
														classForCurrency(
															selectedPendingStatement.amount,
														),
													)}
												>
													{formatCurrency(
														selectedPendingStatement.amount,
													)}
												</span>
											</div>
											<div className="flex justify-between gap-3 text-xs text-muted-foreground">
												<span className="min-w-0 truncate">
													{selectedPendingStatement.account.name}
												</span>
												<span className="shrink-0 tabular-nums">
													{formatDatetime(
														selectedPendingStatement.datetime,
													)}
												</span>
											</div>
										</div>
										<h3
											id="candidate-title"
											className="font-heading text-sm font-semibold"
										>
											Imported Statements it could become
										</h3>
										<div className="relative">
											<IconifyIcon
												icon="lucide:search"
												className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
											/>
											<Input
												placeholder="Search descriptions..."
												className={cn(
													"pl-8",
													filterControlClass(!!candidateQuery),
												)}
												value={candidateQuery}
												onChange={event =>
													handleCandidateQuery(event.target.value)
												}
											/>
										</div>
										<FilterBar>
											<div data-filter-view>
												<Select
													value={candidateScope}
													onValueChange={value =>
														setParams({
															candidate_scope:
																value === "suggested"
																	? null
																	: value,
															candidate_page: null,
														})
													}
												>
													<SelectTrigger
														className={cn(
															"w-full",
															FILTER_CONTROL_CLASS,
														)}
													>
														<IconifyIcon icon="lucide:list-filter" />
														<SelectValue className="flex-1 text-left" />
													</SelectTrigger>
													<SelectContent align="start" variant="filter">
														<SelectGroup>
															<SelectItem value="suggested">
																Suggested replacements
															</SelectItem>
															<SelectItem value="all">
																All unallocated imports
															</SelectItem>
														</SelectGroup>
													</SelectContent>
												</Select>
											</div>
											{candidateScope === "suggested" ? (
												<span
													data-filter-view
													className="col-span-2 self-center text-xs/relaxed text-muted-foreground"
												>
													Similar description or same amount
												</span>
											) : null}
										</FilterBar>
									</div>

									<CandidateResults
										data={candidates?.data ?? null}
										error={candidates?.error ?? null}
										scope={candidateScope}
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

function PendingCard({
	statement,
	selected,
	onSelect,
}: {
	statement: PendingReplacementStatement
	selected: boolean
	onSelect: () => void
}) {
	const allocated = round2(statement.amount - statement.allocable_amount)
	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={selected}
			className={cn(
				"flex w-full cursor-pointer items-center gap-2 rounded-lg border bg-card py-2.5 pr-2 pl-3 text-left transition-colors duration-150 ease-out hover:bg-muted/50",
				selected && "border-primary bg-muted ring-1 ring-primary/50",
			)}
		>
			<span className="grid min-w-0 flex-1 gap-0.5 text-xs text-muted-foreground">
				<span className="flex items-baseline justify-between gap-3 text-sm">
					<span className="min-w-0 truncate font-medium text-foreground">
						{statement.description}
					</span>
					<span
						className={cn(
							"shrink-0 font-semibold tabular-nums",
							classForCurrency(statement.amount),
						)}
					>
						{formatCurrency(statement.amount)}
					</span>
				</span>
				<span className="flex justify-between gap-3">
					<span className="min-w-0 truncate">{statement.account.name}</span>
					<span className="shrink-0 tabular-nums">
						{formatDatetime(statement.datetime)}
					</span>
				</span>
				<span className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-[0.6875rem]">
					<span className="tabular-nums">
						{pluralize(statement.allocation_count, "Allocation")}
						{statement.allocation_count ? ` (${formatCurrency(allocated)})` : null}
					</span>
					<span
						className={cn(
							"flex items-center gap-1",
							(statement.pending_pair || !!statement.suggestion_count) &&
								"font-medium text-foreground",
						)}
					>
						{statement.pending_pair ? (
							<IconifyIcon
								icon="lucide:landmark"
								className="size-3 text-emerald-700 dark:text-emerald-400"
							/>
						) : null}
						{statement.pending_pair
							? "Bank copy found"
							: statement.suggestion_count
								? `${statement.suggestion_count} suggested match${statement.suggestion_count === 1 ? "" : "es"}`
								: "No suggested match"}
					</span>
				</span>
			</span>
			<IconifyIcon
				icon="lucide:chevron-right"
				className={cn(
					"size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out",
					selected && "translate-x-0.5 text-foreground",
				)}
			/>
		</button>
	)
}

function CandidateResults({
	data,
	error,
	scope,
	onReview,
	onSeparate,
	onRestore,
	onPage,
}: {
	data: CandidatePage | null
	error: string | null
	scope: string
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
							<IconifyIcon icon="lucide:search-x" />
						</EmptyMedia>
						<EmptyTitle>
							{scope === "suggested"
								? "No suggested replacements"
								: "No unallocated imports"}
						</EmptyTitle>
						<EmptyDescription>
							{scope === "suggested"
								? "Try All unallocated imports."
								: "No imported Statements match this search."}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			</motion.div>
		)

	const lastPage = Math.max(1, Math.ceil(data.total / data.per_page))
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
						<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground @xl:grid-cols-[minmax(0,1fr)_auto_auto]">
							<div className="col-span-full flex justify-between gap-3 @xl:contents">
								<p
									className="line-clamp-2 text-sm font-medium text-foreground [overflow-wrap:anywhere]"
									title={statement.description}
								>
									{statement.description}
								</p>
								<span
									className={cn(
										"shrink-0 text-sm font-semibold tabular-nums @xl:row-span-2",
										classForCurrency(statement.amount),
									)}
								>
									{formatCurrency(statement.amount)}
								</span>
							</div>
							<div className="flex flex-wrap items-center gap-x-1.5 @xl:col-start-1">
								<Hint
									label={dateDifferenceLabel(statement.day_difference)}
									className="tabular-nums underline decoration-muted-foreground/50 decoration-dotted underline-offset-4"
								>
									{formatDatetime(statement.datetime)}
								</Hint>
								<span className="flex">
									<Hint
										icon={
											statement.is_exact_amount
												? "lucide:equal"
												: "lucide:equal-not"
										}
										label={
											statement.is_exact_amount
												? "Same amount"
												: `${formatCurrency(statement.amount_difference)} difference`
										}
									/>
									{statement.similarity >= SAME_ACTIVITY ? (
										<Hint
											icon="lucide:case-sensitive"
											label="Similar description"
										/>
									) : null}
									{statement.is_bank_copy ? (
										<Hint
											icon="lucide:landmark"
											label="Likely bank copy"
											className="text-emerald-700 dark:text-emerald-400"
										/>
									) : null}
									{statement.is_separate ? (
										<Hint icon="lucide:unlink" label="Marked not a match" />
									) : null}
									{statement.removes_allocations ? (
										<Hint
											icon="lucide:triangle-alert"
											label="Has its own Allocations, so the Pending Statement's are removed."
											className="text-amber-700 dark:text-amber-400"
										/>
									) : null}
								</span>
							</div>
							<div className="flex items-center justify-end gap-1 text-foreground @xl:col-start-3 @xl:row-span-2 @xl:row-start-1 @xl:min-w-34">
								{statement.is_bank_copy ? (
									<ActionIcon
										icon="lucide:split"
										label="Not a match"
										onClick={() => onSeparate(statement)}
									/>
								) : statement.is_separate ? (
									<ActionIcon
										icon="lucide:undo-2"
										label="Suggest again"
										onClick={() => onRestore(statement)}
									/>
								) : null}
								<ActionIcon
									icon="lucide:eye"
									label="Open Statement"
									onClick={() => setOpenStatement(statement)}
								/>
								<Button
									size="sm"
									disabled={!statement.can_replace}
									onClick={() => onReview(statement)}
								>
									<IconifyIcon icon="lucide:replace" data-icon="inline-start" />
									Replace
								</Button>
							</div>
							{statement.disabled_reason ? (
								<p className="col-span-full mt-1 flex gap-1.5">
									<IconifyIcon
										icon="lucide:circle-alert"
										className="mt-px size-3.5 shrink-0 text-destructive"
									/>
									{statement.disabled_reason}
								</p>
							) : null}
						</div>
					</motion.div>
				))}
			</div>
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

function ActionIcon({
	icon,
	label,
	onClick,
}: {
	icon: string
	label: string
	onClick: () => void
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
					<IconifyIcon icon={icon} />
				</Button>
			</TooltipTrigger>
			<TooltipContent collisionPadding={8}>{label}</TooltipContent>
		</Tooltip>
	)
}

function Hint({
	icon,
	label,
	className,
	children,
}: {
	icon?: string
	label: string
	className?: string
	children?: string
}) {
	const [isOpen, setIsOpen] = useState(false)
	return (
		<Tooltip open={isOpen} onOpenChange={setIsOpen}>
			<TooltipTrigger
				type="button"
				aria-label={children ? `${children}, ${label}` : label}
				className={cn(
					"flex h-6 min-w-6 cursor-default items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
					className,
				)}
				// Radix opens on hover and focus only and closes on a click, so a tap would show nothing.
				onClick={event => {
					event.preventDefault()
					setIsOpen(true)
				}}
			>
				{children ?? <IconifyIcon icon={icon} className="size-3.5" />}
			</TooltipTrigger>
			<TooltipContent collisionPadding={8}>{label}</TooltipContent>
		</Tooltip>
	)
}
