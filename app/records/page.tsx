"use client"

import { useLiveQuery } from "dexie-react-hooks"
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
import LocationFilter, { type LocationTree } from "@/components/table/location-filter"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import { useRecordColumns, useRecordMobileRow } from "@/components/table/record-columns"
import { byDay } from "@/components/table/row-groups"
import { Button } from "@/components/ui/button"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { useCloseWhenUnlinked } from "@/hooks/use-close-when-unlinked"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useUrlParams } from "@/hooks/use-url-params"
import { TREATMENTS } from "@/lib/analytics"
import { themeColor } from "@/lib/palette"
import { cn, pluralize, selectableMonthlyBudgets } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { clearParams, countFilters, rawParams } from "@/logic/filter-params"
import { listLocationTree } from "@/logic/locations"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { listRecords, parseRecordFilters, RECORD_FILTERS, searchRecords } from "@/logic/records"
import type { CategoryWithChildren, MonthlyBudget, Record } from "@/types"

export default function RecordsPage() {
	const { params: searchParams } = useUrlParams()
	const {
		start_date: startDate,
		end_date: endDate,
		min_amount: minAmount,
		max_amount: maxAmount,
		is_allocated: isAllocated,
		status: incompleteStatus,
		monthly_budget_id: monthlyBudgetId,
		treatment,
		location,
	} = rawParams(RECORD_FILTERS, searchParams)
	const filters = useMemo(() => parseRecordFilters(searchParams), [searchParams])
	const status = isAllocated ?? incompleteStatus
	const showUnbudgeted = !!filters.show_unbudgeted
	const categoryIds = filters.category_ids ?? []

	const categories = useLiveQuery(() => listCategories(), []) ?? []
	const monthlyBudgets = useLiveQuery(() => listMonthlyBudgets(), []) ?? []
	const locationTree = useLiveQuery(() => listLocationTree(), []) ?? {
		nodes: [],
		home: { country: null, city: null },
	}
	const { editingRecord, handleEdit, dropPendingEdit, setEditingRecord } = useRecordEditor()
	const { query, restored, pageSize, paginate, handleQueryChange, setParams } =
		usePaginatedTableState()

	// `?record=` opens one over the list: the links that once led to a Record's own page.
	const linked = searchParams.get("record")
	useEffect(() => {
		if (!linked) return
		void handleEdit({ id: linked })
		return dropPendingEdit
	}, [linked, handleEdit, dropPendingEdit])
	useCloseWhenUnlinked(linked, () => setEditingRecord(null))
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
	const clearFilters = useCallback(() => setParams(clearParams(RECORD_FILTERS)), [setParams])
	const activeFilterCount = countFilters(RECORD_FILTERS, searchParams)

	const recordsQuery = useLiveQuery(() => listRecords(filters), [JSON.stringify(filters)])
	const listInput = useDeferredList(
		useMemo(
			() => ({ recordsQuery, query, pageSize, paginate }),
			[recordsQuery, query, pageSize, paginate],
		),
		(shown, next) =>
			restored || (shown.recordsQuery === next.recordsQuery && shown.query === next.query),
	)
	const records = useMemo(
		() => searchRecords(listInput.recordsQuery ?? [], listInput.query),
		[listInput.recordsQuery, listInput.query],
	)
	const paginated = useMemo(
		() =>
			listInput.recordsQuery === undefined || listInput.pageSize === undefined
				? undefined
				: listInput.paginate(records),
		[listInput.recordsQuery, listInput.pageSize, listInput.paginate, records],
	)
	const columns = useRecordColumns<Record>({ onOpen: handleEdit, grouped: true })
	const mobileRow = useRecordMobileRow<Record>({ onOpen: handleEdit, grouped: true })
	const tableHeader = useMemo(
		() => ({
			query,
			onQueryChange: handleQueryChange,
			searchPlaceholder: "Search title, People, Location, description...",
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
					status={status}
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
			categories,
			categoryIds,
			locationTree,
			location,
			monthlyBudgets,
			startDate,
			endDate,
			minAmount,
			maxAmount,
			status,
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
			summary: paginated
				? `Showing ${paginated.data.length} of ${pluralize(paginated.total, "Record")}.`
				: null,
		}),
		[paginated],
	)

	if (recordsQuery === undefined || pageSize === undefined || paginated === undefined) return null

	return (
		<>
			<PageContent>
				<PageHeader
					title="Records"
					subtitle="The expenses, income and transfers behind your bank activity."
				/>
				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					header={tableHeader}
					footer={tableFooter}
					mobileRow={mobileRow}
					groupBy={byDay<Record>("Record")}
					onRowClick={handleEdit}
					emptyMessage="No Records found."
					loading={recordsQuery === undefined || pageSize === undefined}
				/>
			</PageContent>

			{editingRecord ? (
				<RecordEditorDialog
					key={editingRecord.id}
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
	status,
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
	status: string | null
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
				name="Monthly Budget"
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
				name="Treatment"
				icon="lucide:chart-no-axes-combined"
				value={treatment}
				onValueChange={value => onChange({ treatment: value })}
			>
				<SelectItem value="all">Any Treatment</SelectItem>
				{TREATMENTS.map(item => (
					<SelectItem key={item.value} value={item.value}>
						{item.label}
					</SelectItem>
				))}
			</FilterSelect>

			<FilterSelect
				name="status"
				icon="lucide:circle-check-big"
				value={status}
				onValueChange={value =>
					onChange(
						value === "mismatch" || value === "pending" || value === "expected"
							? { is_allocated: null, status: value }
							: { is_allocated: value, status: null },
					)
				}
			>
				<SelectItem value="all">Any status</SelectItem>
				<SelectItem value="true">Complete</SelectItem>
				<SelectItem value="mismatch">Mismatch</SelectItem>
				<SelectItem value="pending">Pending</SelectItem>
				<SelectItem value="expected">Expected</SelectItem>
				{status === "false" || status === "0" ? (
					<SelectItem value={status}>Incomplete</SelectItem>
				) : null}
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
