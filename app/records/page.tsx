"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useState } from "react"
import RecordCreatorDialog from "@/components/dialogs/record-creator"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import DateRange from "@/components/form/date-range"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import AmountFilter from "@/components/table/amount-filter"
import CategoryFilter from "@/components/table/category-filter"
import {
	ClearFiltersButton,
	FilterBar,
	FilterField,
	FilterSelect,
	filterControlClass,
} from "@/components/table/filter-bar"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import { useRecordColumns, useRecordMobileRow } from "@/components/table/record-columns"
import { byDay } from "@/components/table/row-groups"
import { Button } from "@/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { TREATMENTS } from "@/lib/analytics"
import {
	type LocationListItem,
	type LocationTreeItem,
	locationName,
	locationParts,
} from "@/lib/locations"
import { themeColor } from "@/lib/palette"
import { cn, pluralize, selectableMonthlyBudgets } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import { listLocationFilterOptions, listRecords, parseRecordFilters } from "@/logic/records"
import type { CategoryWithChildren, MonthlyBudget, Record } from "@/types"

export default function RecordsPage() {
	const searchParams = useSearchParams()
	const startDate = searchParams.get("start_date")
	const endDate = searchParams.get("end_date")
	const minAmount = searchParams.get("min_amount")
	const maxAmount = searchParams.get("max_amount")
	const isAllocated = searchParams.get("is_allocated")
	const monthlyBudgetId = searchParams.get("monthly_budget_id")
	const treatment = searchParams.get("treatment")
	const location = searchParams.get("location")
	const categoryIdsParam = searchParams.get("category_ids") ?? ""
	const filters = parseRecordFilters(searchParams)
	const showUnbudgeted = !!filters.show_unbudgeted
	const categoryIds = filters.category_ids ?? []

	const categories = useLiveQuery(() => listCategories(), []) ?? []
	const monthlyBudgets = useLiveQuery(() => listMonthlyBudgets(), []) ?? []
	const locationOptions = useLiveQuery(() => listLocationFilterOptions(), []) ?? {
		tree: [],
		all: [],
	}
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()
	const { query, page, pageSize, handleQueryChange, handlePageSizeChange, setParams } =
		usePaginatedTableState()

	// `?record=` opens one over the list: the links that once led to a Record's own page.
	const linked = searchParams.get("record")
	useEffect(() => {
		if (linked) void handleEdit({ id: linked })
	}, [linked, handleEdit])
	const closeRecord = () => {
		setEditingRecord(null)
		if (linked) setParams({ record: null }, { replace: true })
	}

	const updateFilters = useCallback(
		(changes: { [key: string]: string | null }) => {
			setParams({ ...changes, page: null })
		},
		[setParams],
	)
	const clearFilters = useCallback(
		() =>
			setParams({
				query: null,
				location: null,
				start_date: null,
				end_date: null,
				min_amount: null,
				max_amount: null,
				is_allocated: null,
				category_ids: null,
				monthly_budget_id: null,
				show_unbudgeted: null,
				treatment: null,
				effective_income: null,
				effective_spending: null,
				effective_contributions: null,
				effective_withdrawals: null,
				page: null,
			}),
		[setParams],
	)
	const activeFilterCount = [
		searchParams.get("query"),
		location,
		startDate ?? endDate,
		minAmount ?? maxAmount,
		isAllocated,
		categoryIds.length ? "categories" : null,
		monthlyBudgetId ?? (showUnbudgeted ? "unbudgeted" : null),
		treatment,
		filters.effective_income ? "income" : null,
		filters.effective_spending ? "spending" : null,
		filters.effective_contributions ? "contributions" : null,
		filters.effective_withdrawals ? "withdrawals" : null,
	].filter(Boolean).length

	const recordsQuery = useLiveQuery(
		() => listRecords({ ...filters, query: query || null }),
		[
			query,
			location,
			startDate,
			endDate,
			minAmount,
			maxAmount,
			isAllocated,
			categoryIdsParam,
			monthlyBudgetId,
			showUnbudgeted,
			treatment,
			filters.effective_income,
			filters.effective_spending,
			filters.effective_contributions,
			filters.effective_withdrawals,
		],
	)
	const records = recordsQuery ?? []
	const paginated = useMemo(
		() => paginateItems(records, parsePage(page), parsePageSize(pageSize ?? null)),
		[records, page, pageSize],
	)
	const columns = useRecordColumns<Record>({ onOpen: handleEdit, grouped: true })
	const mobileRow = useRecordMobileRow<Record>({ onOpen: handleEdit, grouped: true })
	const tableHeader = useMemo(
		() => ({
			query,
			onQueryChange: handleQueryChange,
			pageSize,
			onPageSizeChange: handlePageSizeChange,
			searchPlaceholder: "Search title, people, location, description...",
			filters: (
				<RecordFilters
					categories={categories}
					categoryIds={categoryIds}
					locationOptions={locationOptions}
					location={location}
					monthlyBudgets={monthlyBudgets}
					startDate={startDate}
					endDate={endDate}
					minAmount={minAmount}
					maxAmount={maxAmount}
					isAllocated={isAllocated}
					monthlyBudgetId={monthlyBudgetId}
					showUnbudgeted={showUnbudgeted}
					treatment={treatment}
					activeFilterCount={activeFilterCount}
					onChange={updateFilters}
					onClear={clearFilters}
				/>
			),
			actions: <RecordCreatorHost categories={categories} />,
		}),
		[
			query,
			handleQueryChange,
			pageSize,
			handlePageSizeChange,
			categories,
			categoryIds,
			locationOptions,
			location,
			monthlyBudgets,
			startDate,
			endDate,
			minAmount,
			maxAmount,
			isAllocated,
			monthlyBudgetId,
			showUnbudgeted,
			treatment,
			activeFilterCount,
			updateFilters,
			clearFilters,
		],
	)
	const tableFooter = useMemo(
		() => ({
			summary: `Showing ${paginated.data.length} of ${pluralize(paginated.total, "record")}.`,
		}),
		[paginated],
	)

	if (recordsQuery === undefined || pageSize === undefined) return null

	return (
		<>
			<PageContent>
				<PageHeader
					title="Records"
					subtitle="Browse and manage your financial records."
					description="Ledger view"
					icon="lucide:receipt-text"
				/>
				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					header={tableHeader}
					footer={tableFooter}
					mobileRow={mobileRow}
					groupBy={byDay<Record>("Record")}
					onRowClick={handleEdit}
					emptyMessage="No records found."
					loading={recordsQuery === undefined || pageSize === undefined}
				/>
			</PageContent>

			{editingRecord ? (
				<RecordEditorDialog
					record={editingRecord}
					statements={editingRecord.statements}
					categories={categories}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) closeRecord()
					}}
					onNavigate={() => setEditingRecord(null)}
				/>
			) : null}
		</>
	)
}

function RecordCreatorHost({ categories }: { categories: CategoryWithChildren[] }) {
	const [isOpen, setIsOpen] = useState(false)

	return (
		<RecordCreatorDialog
			statements={[]}
			categories={categories}
			isOpen={isOpen}
			setIsOpen={setIsOpen}
			trigger={
				<Button className="w-full sm:w-auto">
					<IconifyIcon icon="lucide:plus" /> Create Record
				</Button>
			}
		/>
	)
}

function RecordFilters({
	categories,
	categoryIds,
	locationOptions,
	location,
	monthlyBudgets,
	startDate,
	endDate,
	minAmount,
	maxAmount,
	isAllocated,
	monthlyBudgetId,
	showUnbudgeted,
	treatment,
	activeFilterCount,
	onChange,
	onClear,
}: {
	categories: CategoryWithChildren[]
	categoryIds: string[]
	locationOptions: { tree: LocationTreeItem[]; all: LocationListItem[] }
	location: string | null
	monthlyBudgets: MonthlyBudget[]
	startDate: string | null
	endDate: string | null
	minAmount: string | null
	maxAmount: string | null
	isAllocated: string | null
	monthlyBudgetId: string | null
	showUnbudgeted: boolean
	treatment: string | null
	activeFilterCount: number
	onChange: (changes: { [key: string]: string | null }) => void
	onClear: () => void
}) {
	const monthlyBudgetScope = showUnbudgeted
		? "unbudgeted"
		: monthlyBudgetId
			? `monthlyBudget:${monthlyBudgetId}`
			: "all"
	const shownMonthlyBudgets = selectableMonthlyBudgets(monthlyBudgets, monthlyBudgetId)

	const changeMonthlyBudgetScope = (scope: string) => {
		const changes: { [key: string]: string | null } = {
			monthly_budget_id: null,
			show_unbudgeted: null,
		}

		if (scope === "unbudgeted") changes.show_unbudgeted = "1"
		else if (scope.startsWith("monthlyBudget:"))
			changes.monthly_budget_id = scope.slice("monthlyBudget:".length)

		onChange(changes)
	}

	return (
		<FilterBar>
			<CategoryFilter
				categories={categories}
				selectedIds={categoryIds}
				onChange={ids => onChange({ category_ids: ids.join(",") || null })}
			/>

			<LocationFilter
				tree={locationOptions.tree}
				all={locationOptions.all}
				selected={location}
				onChange={next => onChange({ location: next })}
			/>

			<FilterField
				name="monthly budget"
				active={monthlyBudgetScope !== "all"}
				onClear={() => changeMonthlyBudgetScope("all")}
			>
				<Select value={monthlyBudgetScope} onValueChange={changeMonthlyBudgetScope}>
					<SelectTrigger
						className={cn("w-full", filterControlClass(monthlyBudgetScope !== "all"))}
					>
						<IconifyIcon icon="lucide:wallet-cards" />
						<SelectValue className="flex-1 text-left" />
					</SelectTrigger>
					<SelectContent align="start" variant="filter">
						<SelectGroup>
							<SelectItem value="all">
								<span className="size-2 rounded-full bg-foreground" />
								All budgets
							</SelectItem>
							{shownMonthlyBudgets.map(monthlyBudget => (
								<SelectItem
									key={monthlyBudget.id}
									value={`monthlyBudget:${monthlyBudget.id}`}
								>
									<span
										className="size-2 rounded-full"
										style={{ backgroundColor: themeColor(monthlyBudget.color) }}
									/>
									{monthlyBudget.name}
								</SelectItem>
							))}
							<SelectItem value="unbudgeted">
								<span className="size-2 rounded-full bg-muted-foreground" />
								Unbudgeted
							</SelectItem>
						</SelectGroup>
					</SelectContent>
				</Select>
			</FilterField>

			<FilterSelect
				name="treatment"
				icon="lucide:chart-no-axes-combined"
				value={treatment}
				onValueChange={value => onChange({ treatment: value })}
			>
				<SelectItem value="all">Any treatment</SelectItem>
				{TREATMENTS.map(item => (
					<SelectItem key={item.value} value={item.value}>
						{item.label}
					</SelectItem>
				))}
			</FilterSelect>

			<FilterSelect
				name="status"
				icon="lucide:circle-check-big"
				value={isAllocated}
				onValueChange={value => onChange({ is_allocated: value })}
			>
				<SelectItem value="all">Any status</SelectItem>
				<SelectItem value="true">Complete</SelectItem>
				<SelectItem value="false">Incomplete</SelectItem>
			</FilterSelect>

			<FilterField
				name="date"
				active={!!(startDate ?? endDate)}
				onClear={() => onChange({ start_date: null, end_date: null })}
			>
				<DateRange
					id="records_date_range"
					value={{ start: startDate, end: endDate }}
					triggerClassName={filterControlClass(!!(startDate ?? endDate))}
					onChange={value => onChange({ start_date: value.start, end_date: value.end })}
				/>
			</FilterField>

			<AmountFilter
				value={{ min: minAmount, max: maxAmount }}
				onChange={value => onChange({ min_amount: value.min, max_amount: value.max })}
			/>

			<ClearFiltersButton count={activeFilterCount} onClear={onClear} />
		</FilterBar>
	)
}

function LocationFilter({
	tree,
	all,
	selected,
	onChange,
}: {
	tree: LocationTreeItem[]
	all: LocationListItem[]
	selected: string | null
	onChange: (location: string | null) => void
}) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
	const selectedKey = selected?.toLowerCase() ?? null
	const needle = search.trim().toLowerCase()
	const searching = !!needle

	const toggleBranch = (place: string) =>
		setCollapsed(current => {
			const next = new Set(current)
			if (next.has(place)) next.delete(place)
			else next.add(place)
			return next
		})

	const pick = (place: string) => {
		onChange(place.toLowerCase() === selectedKey ? null : place)
		setOpen(false)
		setSearch("")
	}

	// Hide descendants of any collapsed branch while browsing.
	const visibleTree = (() => {
		const hidden = new Set<string>()
		const result: LocationTreeItem[] = []
		for (const item of tree) {
			if (
				item.parentPlace &&
				(collapsed.has(item.parentPlace) || hidden.has(item.parentPlace))
			) {
				hidden.add(item.place)
				continue
			}
			result.push(item)
		}
		return result
	})()

	// If the active selection was collapsed into a child (e.g. "Malaysia") or has 0 Records, keep
	// it visible at the top of browse mode so the user can see and clear it.
	const extraSelected: LocationListItem | null =
		selectedKey && !tree.some(item => item.place.toLowerCase() === selectedKey)
			? (all.find(item => item.place.toLowerCase() === selectedKey) ?? {
					place: selected as string,
					label: locationName(selected) ?? (selected as string),
					context:
						locationParts(selected).length > 1
							? locationParts(selected).slice(1).join(", ")
							: null,
					count: 0,
				})
			: null

	const hasAnyBranches = tree.some(item => item.hasChildren)

	const searchResults = searching
		? all
				.filter(item => item.place.toLowerCase().includes(needle))
				.sort((a, b) => {
					const aHead = a.label.toLowerCase().startsWith(needle) ? 0 : 1
					const bHead = b.label.toLowerCase().startsWith(needle) ? 0 : 1
					return aHead - bHead || b.count - a.count || a.label.localeCompare(b.label)
				})
		: []

	return (
		<FilterField name="location" active={!!selected} onClear={() => onChange(null)}>
			<Popover
				open={open}
				onOpenChange={next => {
					setOpen(next)
					if (!next) setSearch("")
				}}
			>
				<PopoverTrigger
					render={
						<Button
							type="button"
							variant="outline"
							className={cn(
								"grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] items-center",
								filterControlClass(!!selected),
							)}
						/>
					}
				>
					<IconifyIcon icon="lucide:map-pin" className="justify-self-start" />
					<span className="truncate text-left" title={selected ?? undefined}>
						{selected ? (locationName(selected) ?? selected) : "Any location"}
					</span>
					<IconifyIcon
						icon="lucide:chevron-down"
						data-filter-chevron
						className="justify-self-end"
					/>
				</PopoverTrigger>
				<PopoverContent
					align="start"
					variant="filter"
					className="w-[calc(100vw-2rem)] overflow-hidden sm:w-80"
				>
					<Command shouldFilter={false}>
						<div className="relative">
							<CommandInput
								placeholder="Search locations..."
								value={search}
								onValueChange={setSearch}
								className={selected ? "pr-6" : undefined}
							/>
							{selected ? (
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									className="absolute top-2.5 right-2.5 z-10"
									aria-label="Clear location"
									onClick={() => {
										onChange(null)
										setOpen(false)
										setSearch("")
									}}
								>
									<IconifyIcon icon="lucide:x" />
								</Button>
							) : null}
						</div>
						<CommandList>
							{searching ? (
								searchResults.length === 0 ? (
									<CommandEmpty>No locations found.</CommandEmpty>
								) : (
									<CommandGroup>
										<div className="flex items-center justify-between px-2.5 pt-1 pb-1 text-[0.6875rem] text-muted-foreground">
											<span>Matching places</span>
											<span>Records</span>
										</div>
										{searchResults.map(item => {
											const checked = item.place.toLowerCase() === selectedKey
											return (
												<CommandItem
													key={item.place}
													value={item.place}
													data-checked={checked}
													variant="filter"
													onSelect={() => pick(item.place)}
												>
													<span
														className="flex min-w-0 flex-1 items-center justify-between gap-2"
														title={item.place}
													>
														<span className="grid min-w-0">
															<span className="truncate">
																{item.label}
															</span>
															{item.context ? (
																<span className="truncate text-[0.6875rem] text-muted-foreground">
																	{item.context}
																</span>
															) : null}
														</span>
														<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
															{item.count}
														</span>
													</span>
												</CommandItem>
											)
										})}
									</CommandGroup>
								)
							) : visibleTree.length === 0 && !extraSelected ? (
								<CommandEmpty>No locations found.</CommandEmpty>
							) : (
								<CommandGroup>
									<div className="flex items-center justify-between px-2.5 pt-1 pb-1 text-[0.6875rem] text-muted-foreground">
										<span>Places</span>
										<span>Records</span>
									</div>
									{extraSelected ? (
										<CommandItem
											key={extraSelected.place}
											value={extraSelected.place}
											data-checked
											variant="filter"
											onSelect={() => pick(extraSelected.place)}
										>
											<span
												className="flex min-w-0 flex-1 items-center justify-between gap-2"
												title={extraSelected.place}
											>
												<span className="grid min-w-0">
													<span className="truncate">
														{extraSelected.label}
													</span>
													{extraSelected.context ? (
														<span className="truncate text-[0.6875rem] text-muted-foreground">
															{extraSelected.context}
														</span>
													) : null}
												</span>
												<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
													{extraSelected.count}
												</span>
											</span>
										</CommandItem>
									) : null}
									{visibleTree.map(item => {
										const checked = item.place.toLowerCase() === selectedKey
										const isCollapsed = collapsed.has(item.place)
										const showDirect =
											item.hasChildren && !isCollapsed && item.directCount > 0
										return (
											<div key={item.place}>
												<CommandItem
													value={item.place}
													data-checked={checked}
													variant="filter"
													onSelect={() => pick(item.place)}
												>
													<span
														className="flex min-w-0 flex-1 items-center justify-between gap-2"
														title={item.place}
													>
														<span className="flex min-w-0 flex-1 items-center gap-1.5">
															{item.depth > 0 ? (
																<TreeGuides
																	depth={item.depth}
																	isLast={item.isLast}
																	ancestorLast={item.ancestorLast}
																/>
															) : null}
															{item.hasChildren ? (
																<button
																	type="button"
																	aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${item.label}`}
																	aria-expanded={!isCollapsed}
																	className="-ml-0.5 grid size-4 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground transition-colors duration-150 ease-out hover:bg-muted hover:text-foreground"
																	onPointerDown={event =>
																		event.stopPropagation()
																	}
																	onClick={event => {
																		event.stopPropagation()
																		toggleBranch(item.place)
																	}}
																>
																	<IconifyIcon
																		icon="lucide:chevron-down"
																		className={cn(
																			"size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
																			isCollapsed &&
																				"-rotate-90",
																		)}
																	/>
																</button>
															) : item.depth === 0 &&
																hasAnyBranches ? (
																<span
																	aria-hidden="true"
																	className="size-4 shrink-0"
																/>
															) : null}
															<span className="grid min-w-0">
																<span className="truncate">
																	{item.label}
																</span>
																{item.context ? (
																	<span className="truncate text-[0.6875rem] text-muted-foreground">
																		{item.context}
																	</span>
																) : null}
															</span>
														</span>
														<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
															{item.count}
														</span>
													</span>
												</CommandItem>
												{showDirect ? (
													<div className="flex min-h-7 items-center justify-between gap-2 px-2.5 py-1 pr-7 text-[0.6875rem] text-muted-foreground select-none">
														<span className="flex min-w-0 items-center gap-1.5">
															<TreeGuides
																depth={item.depth + 1}
																isLast={false}
																ancestorLast={[
																	...item.ancestorLast,
																	item.isLast,
																]}
															/>
															<span className="truncate">
																Directly at {item.label}
															</span>
														</span>
														<span className="shrink-0 tabular-nums">
															{item.directCount}
														</span>
													</div>
												) : null}
											</div>
										)
									})}
								</CommandGroup>
							)}
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</FilterField>
	)
}

function TreeGuides({
	depth,
	isLast,
	ancestorLast,
}: {
	depth: number
	isLast: boolean
	ancestorLast: boolean[]
}) {
	const rails = Array.from({ length: Math.min(depth, 4) }, (_, index) => index)
	return (
		<span aria-hidden="true" className="flex shrink-0 items-stretch self-stretch">
			{rails.map(level => {
				const leafRail = level === rails.length - 1
				const stop = leafRail ? isLast : (ancestorLast[level] ?? false)
				return (
					<span key={level} className="relative w-3.5 shrink-0">
						{leafRail || !stop ? (
							<span
								className={cn(
									"absolute -top-2 left-1.5 border-l border-border",
									leafRail && stop ? "bottom-1/2" : "-bottom-2",
								)}
							/>
						) : null}
						{leafRail ? (
							<span className="absolute top-1/2 left-1.5 w-2 border-t border-border" />
						) : null}
					</span>
				)
			})}
		</span>
	)
}
