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
import { LOCATION_TYPE_ICONS } from "@/lib/locations"
import { themeColor } from "@/lib/palette"
import { cn, pluralize, selectableMonthlyBudgets } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { type LocationTreeNode, listLocationTree } from "@/logic/locations"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import { listRecords, parseRecordFilters } from "@/logic/records"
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
	const locationTree = useLiveQuery(() => listLocationTree(), []) ?? {
		nodes: [],
		home: { country: null, city: null },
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
					locationTree={locationTree}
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
			locationTree,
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
	locationTree,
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
	locationTree: LocationTree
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
				tree={locationTree}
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

type LocationTree = Awaited<ReturnType<typeof listLocationTree>>

/** A row of the Location filter, as browsed or searched. */
type LocationRow = { node: LocationTreeNode; depth: number; branch: boolean; dim: boolean }

/**
 * Locations as one tree, every row shaped alike: the default country's places first (its name and
 * default city are hidden, as everywhere), then everywhere else. Searching keeps each match under
 * its parents and lists everything inside it; searching the default's own name lists its places.
 */
function LocationFilter({
	tree,
	selected,
	onChange,
}: {
	tree: LocationTree
	selected: string | null
	onChange: (location: string | null) => void
}) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
	const needle = search.trim().toLowerCase()
	const selectedNode = tree.nodes.find(node => node.id === selected)

	// Hidden levels lift their children into their place.
	const byParent = new Map<string | null, LocationTreeNode[]>()
	for (const node of tree.nodes)
		byParent.set(node.parent_id, [...(byParent.get(node.parent_id) ?? []), node])
	const shownChildren = (id: string | null): LocationTreeNode[] =>
		(byParent.get(id) ?? []).flatMap(node => (node.hidden ? shownChildren(node.id) : [node]))
	const homeNode = tree.nodes.find(node => node.id === (tree.home.country ?? tree.home.city))
	const homeRoots = homeNode ? shownChildren(homeNode.id) : []
	const otherRoots = shownChildren(null).filter(node => !homeRoots.includes(node))
	const sections = [
		...(homeNode ? [{ label: homeNode.name, roots: homeRoots, home: homeNode }] : []),
		{
			label: otherRoots.every(node => node.type === "country")
				? "Other countries"
				: "Elsewhere",
			roots: otherRoots,
			home: null,
		},
	].filter(section => section.roots.length || section.home)

	const matches = (node: LocationTreeNode) => node.name.toLowerCase().includes(needle)
	const hasMatch = (node: LocationTreeNode): boolean =>
		matches(node) || shownChildren(node.id).some(hasMatch)
	// Inside a match, every row shows: filtering by a place includes everything in it.
	const rowsOf = (roots: LocationTreeNode[], depth: number, within = false): LocationRow[] =>
		roots.flatMap(node => {
			const children = shownChildren(node.id)
			const found = within || (!!needle && matches(node))
			if (needle && !found && !hasMatch(node)) return []
			const expanded = needle ? found || children.some(hasMatch) : !collapsed.has(node.id)
			return [
				{ node, depth, branch: children.length > 0, dim: !!needle && !found },
				...(expanded ? rowsOf(children, depth + 1, found) : []),
			]
		})
	const sectionRows = sections.map(section => {
		// The default's own name finds it, with all of its places beneath.
		if (needle && section.home && matches(section.home))
			return {
				...section,
				rows: [
					{ node: section.home, depth: 0, branch: true, dim: false },
					...rowsOf(section.roots, 1, true),
				],
			}
		return { ...section, rows: rowsOf(section.roots, 0) }
	})
	const empty = sectionRows.every(section => !section.rows.length)

	const toggleBranch = (id: string) =>
		setCollapsed(current => {
			const next = new Set(current)
			if (next.has(id)) next.delete(id)
			else next.add(id)
			return next
		})
	const pick = (id: string | null) => {
		onChange(id === selected ? null : id)
		setOpen(false)
		setSearch("")
	}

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
					<IconifyIcon
						icon={
							selectedNode ? LOCATION_TYPE_ICONS[selectedNode.type] : "lucide:map-pin"
						}
						className="justify-self-start"
					/>
					<span className="truncate text-left" title={selectedNode?.text}>
						{selectedNode?.name ?? "Any location"}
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
									onClick={() => pick(null)}
								>
									<IconifyIcon icon="lucide:x" />
								</Button>
							) : null}
						</div>
						<CommandList>
							{empty ? (
								<CommandEmpty>No locations found.</CommandEmpty>
							) : (
								sectionRows.map(section =>
									section.rows.length ? (
										<CommandGroup key={section.label} heading={section.label}>
											{section.rows.map(row => (
												<LocationFilterRow
													key={row.node.id}
													row={row}
													checked={row.node.id === selected}
													collapsed={
														!needle && collapsed.has(row.node.id)
													}
													onToggle={needle ? undefined : toggleBranch}
													onSelect={() => pick(row.node.id)}
												/>
											))}
										</CommandGroup>
									) : null,
								)
							)}
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</FilterField>
	)
}

function LocationFilterRow({
	row: { node, depth, branch, dim },
	checked,
	collapsed,
	onToggle,
	onSelect,
}: {
	row: LocationRow
	checked: boolean
	collapsed: boolean
	/** Unset while searching, when every branch with a match stays open. */
	onToggle?: (id: string) => void
	onSelect: () => void
}) {
	return (
		<CommandItem value={node.id} data-checked={checked} variant="filter" onSelect={onSelect}>
			<span
				className="flex min-w-0 flex-1 items-center gap-1.5"
				style={{ paddingLeft: `${depth}rem` }}
				title={node.text}
			>
				{branch && onToggle ? (
					<button
						type="button"
						aria-label={`${collapsed ? "Expand" : "Collapse"} ${node.name}`}
						aria-expanded={!collapsed}
						className="grid size-4 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground transition-colors duration-150 ease-out hover:bg-muted hover:text-foreground"
						onPointerDown={event => event.stopPropagation()}
						onClick={event => {
							event.stopPropagation()
							onToggle(node.id)
						}}
					>
						<IconifyIcon
							icon="lucide:chevron-down"
							className={cn(
								"size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
								collapsed && "-rotate-90",
							)}
						/>
					</button>
				) : (
					<span aria-hidden="true" className="size-4 shrink-0" />
				)}
				<IconifyIcon
					icon={LOCATION_TYPE_ICONS[node.type]}
					aria-hidden="true"
					className="shrink-0 text-muted-foreground"
				/>
				<span className={cn("min-w-0 flex-1 truncate", dim && "text-muted-foreground")}>
					{node.name}
				</span>
				<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
					{node.count}
				</span>
			</span>
		</CommandItem>
	)
}
