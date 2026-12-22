"use client"

import { useSearchParams } from "next/navigation"
import DateRange from "@/components/form/date-range"
import { UiIcon as IconifyIcon } from "@/components/icon"
import AmountFilter from "@/components/table/amount-filter"
import {
	ClearFiltersButton,
	FilterBar,
	FilterField,
	FilterSelect,
	filterControlClass,
} from "@/components/table/filter-bar"
import { Button } from "@/components/ui/button"
import { SelectItem } from "@/components/ui/select"
import { useUrlParams } from "@/hooks/use-url-params"
import { cn, selectableAccounts } from "@/lib/utils"
import { clearParams, countFilters, type FilterSpec } from "@/logic/filter-params"
import type { Account } from "@/types"

export default function StatementFilterBar({
	spec,
	accounts,
	dateRangeId,
}: {
	spec: FilterSpec
	accounts: Account[]
	dateRangeId: string
}) {
	const searchParams = useSearchParams()
	const { setParams } = useUrlParams()
	const accountId = searchParams.get("account_id")
	const isPending = searchParams.get("is_pending")
	const isUnallocated = searchParams.get("is_unallocated")
	const startDate = searchParams.get("start_date")
	const endDate = searchParams.get("end_date")
	const minAmount = searchParams.get("min_amount")
	const maxAmount = searchParams.get("max_amount")
	const includeClosed = searchParams.get("include_closed") === "true"
	const updateFilters = (changes: { [key: string]: string | null }) =>
		setParams({ ...changes, page: null })

	return (
		<FilterBar>
			<FilterSelect
				name="Account"
				icon="lucide:landmark"
				value={accountId === "all" ? null : accountId}
				onValueChange={value => updateFilters({ account_id: value })}
			>
				<SelectItem value="all">All Accounts</SelectItem>
				{selectableAccounts(accounts, accountId).map(account => (
					<SelectItem key={account.id} value={account.id}>
						{account.name}
					</SelectItem>
				))}
			</FilterSelect>
			<FilterSelect
				name="status"
				icon="lucide:circle-check-big"
				value={isPending}
				onValueChange={value => updateFilters({ is_pending: value })}
			>
				<SelectItem value="all">Any status</SelectItem>
				<SelectItem value="true">Pending</SelectItem>
				<SelectItem value="false">Confirmed</SelectItem>
			</FilterSelect>
			{"is_unallocated" in spec.params ? (
				<FilterSelect
					name="Allocation"
					icon="lucide:circle-check-big"
					value={isUnallocated}
					onValueChange={value => updateFilters({ is_unallocated: value })}
				>
					<SelectItem value="all">Any allocation</SelectItem>
					<SelectItem value="true">Unallocated</SelectItem>
					<SelectItem value="false">Allocated</SelectItem>
				</FilterSelect>
			) : null}
			<FilterField
				name="date"
				active={!!(startDate ?? endDate)}
				onClear={() => updateFilters({ start_date: null, end_date: null })}
			>
				<DateRange
					id={dateRangeId}
					value={{ start: startDate, end: endDate }}
					triggerClassName={filterControlClass(!!(startDate ?? endDate))}
					onChange={range =>
						updateFilters({ start_date: range.start, end_date: range.end })
					}
				/>
			</FilterField>
			<AmountFilter
				value={{ min: minAmount, max: maxAmount }}
				onChange={value => updateFilters({ min_amount: value.min, max_amount: value.max })}
			/>
			{"include_closed" in spec.params &&
			(includeClosed || accounts.some(account => account.closed_at)) ? (
				<Button
					type="button"
					variant="outline"
					className={cn("justify-start", filterControlClass(includeClosed))}
					aria-pressed={includeClosed}
					onClick={() => updateFilters({ include_closed: includeClosed ? null : "true" })}
				>
					<IconifyIcon icon="lucide:archive" /> Closed Accounts
				</Button>
			) : null}
			<ClearFiltersButton
				count={countFilters(spec, searchParams)}
				onClear={() => setParams(clearParams(spec))}
			/>
		</FilterBar>
	)
}
