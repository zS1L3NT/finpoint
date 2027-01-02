import { describeDates } from "@/components/form/date-range"
import AmountFilter, { describeAmounts } from "@/components/table/amount-filter"
import DateFilter from "@/components/table/date-filter"
import { FilterSection, FilterSelect, FilterToggle } from "@/components/table/filter-controls"
import { type ListFilters, shownFilters } from "@/components/table/filter-sidebar"
import { SelectItem } from "@/components/ui/select"
import { useUrlParams } from "@/hooks/use-url-params"
import { selectableAccounts } from "@/lib/utils"
import { clearParams, countPanelFilters, type FilterSpec } from "@/logic/filter-params"
import type { Account } from "@/types"

const STATUSES = [
	{ value: "true", label: "Pending" },
	{ value: "false", label: "Confirmed" },
]
const ALLOCATIONS = [
	{ value: "true", label: "Unallocated" },
	{ value: "false", label: "Allocated" },
]

export function useStatementFilters(
	spec: FilterSpec,
	accounts: Account[],
	dateRangeId: string,
): ListFilters {
	const { params, setParams } = useUrlParams()
	const accountId = params.get("account_id") === "all" ? null : params.get("account_id")
	const isPending = params.get("is_pending")
	const hasAllocation = "is_unallocated" in spec.params
	const isUnallocated = hasAllocation ? params.get("is_unallocated") : null
	const dates = { start: params.get("start_date"), end: params.get("end_date") }
	const amounts = { min: params.get("min_amount"), max: params.get("max_amount") }

	const update = (changes: { [key: string]: string | null }) =>
		setParams({ ...changes, page: null })
	const setAccount = (value: string | null) => update({ account_id: value })
	const setPending = (value: string | null) => update({ is_pending: value })
	const setUnallocated = (value: string | null) => update({ is_unallocated: value })
	const setDates = ({ start, end }: typeof dates) => update({ start_date: start, end_date: end })
	const setAmounts = ({ min, max }: typeof amounts) =>
		update({ min_amount: min, max_amount: max })

	return {
		count: countPanelFilters(spec, params),
		active: shownFilters([
			{
				name: "Account",
				value: accountId && (accounts.find(({ id }) => id === accountId)?.name ?? "-"),
				onReset: () => setAccount(null),
			},
			{
				name: "status",
				value:
					isPending &&
					(STATUSES.find(({ value }) => value === isPending)?.label ?? isPending),
				onReset: () => setPending(null),
			},
			{
				name: "Allocation",
				value:
					isUnallocated &&
					(ALLOCATIONS.find(({ value }) => value === isUnallocated)?.label ??
						isUnallocated),
				onReset: () => setUnallocated(null),
			},
			{
				name: "date",
				value: describeDates(dates),
				onReset: () => setDates({ start: null, end: null }),
			},
			{
				name: "amount",
				value: describeAmounts(amounts),
				onReset: () => setAmounts({ min: null, max: null }),
			},
		]),
		controls: (
			<>
				<FilterSection
					name="Account"
					active={accountId !== null}
					onReset={() => setAccount(null)}
				>
					<FilterSelect
						icon="lucide:landmark"
						label="Account"
						value={accountId}
						onValueChange={setAccount}
					>
						<SelectItem value="all">All Accounts</SelectItem>
						{selectableAccounts(accounts, accountId).map(account => (
							<SelectItem key={account.id} value={account.id}>
								{account.name}
							</SelectItem>
						))}
					</FilterSelect>
				</FilterSection>
				<FilterSection
					name="status"
					active={isPending !== null}
					onReset={() => setPending(null)}
				>
					<FilterToggle
						label="Status"
						value={isPending}
						options={STATUSES}
						onValueChange={setPending}
					/>
				</FilterSection>
				{hasAllocation ? (
					<FilterSection
						name="Allocation"
						active={isUnallocated !== null}
						onReset={() => setUnallocated(null)}
					>
						<FilterToggle
							label="Allocation"
							value={isUnallocated}
							options={ALLOCATIONS}
							onValueChange={setUnallocated}
						/>
					</FilterSection>
				) : null}
				<DateFilter id={dateRangeId} value={dates} onChange={setDates} />
				<AmountFilter value={amounts} onChange={setAmounts} />
			</>
		),
		onClear: () => setParams(clearParams(spec)),
	}
}
