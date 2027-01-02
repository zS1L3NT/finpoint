import { useLiveQuery } from "dexie-react-hooks"
import { describeDates } from "@/components/form/date-range"
import AmountFilter, { describeAmounts } from "@/components/table/amount-filter"
import CategoryFilter from "@/components/table/category-filter"
import DateFilter from "@/components/table/date-filter"
import {
	type FilterPill,
	FilterPills,
	FilterSection,
	FilterSelect,
} from "@/components/table/filter-controls"
import { type ListFilters, shownFilters } from "@/components/table/filter-sidebar"
import LocationFilter from "@/components/table/location-filter"
import { SelectItem } from "@/components/ui/select"
import { useUrlParams } from "@/hooks/use-url-params"
import { TREATMENTS, treatmentLabel } from "@/lib/analytics"
import { themeColor } from "@/lib/palette"
import { selectableMonthlyBudgets } from "@/lib/utils"
import { clearParams, countPanelFilters, rawParams } from "@/logic/filter-params"
import { listLocationTree } from "@/logic/locations"
import { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { parseRecordFilters, RECORD_FILTERS } from "@/logic/records"
import type { CategoryWithChildren } from "@/types"

const MAX_BUDGET_PILLS = 6

const STATUSES: FilterPill[] = [
	{ value: "complete", label: "Complete" },
	{ value: "mismatch", label: "Mismatch", colour: "var(--warning)" },
	{ value: "pending", label: "Pending", colour: "var(--pending)" },
	{ value: "expected", label: "Expected", colour: "var(--creative)" },
]
const INCOMPLETE: FilterPill = { value: "incomplete", label: "Incomplete", linked: true }

const SETTABLE_TREATMENTS: FilterPill[] = TREATMENTS.filter(({ value }) => value !== "automatic")
const AUTOMATIC: FilterPill = {
	value: "automatic",
	label: treatmentLabel("automatic"),
	linked: true,
}

const TOTALS = [
	{ value: "effective_income", label: "Income", linked: true },
	{ value: "effective_spending", label: "Spending", linked: true },
	{ value: "effective_contributions", label: "Contributions", linked: true },
	{ value: "effective_withdrawals", label: "Withdrawals", linked: true },
] as const

export function useRecordFilters(categories: CategoryWithChildren[]): ListFilters {
	const { params, setParams } = useUrlParams()
	const raw = rawParams(RECORD_FILTERS, params)
	const filters = parseRecordFilters(params)
	const monthlyBudgets = useLiveQuery(() => listMonthlyBudgets(), []) ?? []
	const locationTree = useLiveQuery(() => listLocationTree(), []) ?? {
		nodes: [],
		home: { country: null, city: null },
	}

	const categoryIds = filters.category_ids ?? []
	const allocated =
		filters.is_allocated === undefined
			? raw.is_allocated
			: filters.is_allocated
				? "complete"
				: "incomplete"
	const status = allocated ?? raw.status
	const statuses = status === "incomplete" ? [...STATUSES, INCOMPLETE] : STATUSES
	const treatments =
		raw.treatment === "automatic" ? [...SETTABLE_TREATMENTS, AUTOMATIC] : SETTABLE_TREATMENTS
	const selectableBudgets = selectableMonthlyBudgets(monthlyBudgets, raw.monthly_budget_id)
	const budget = filters.show_unbudgeted ? "unbudgeted" : raw.monthly_budget_id
	const budgets: FilterPill[] = [
		...selectableBudgets.map(({ id, name, color }) => ({
			value: id,
			label: name,
			colour: themeColor(color),
		})),
		{ value: "unbudgeted", label: "Unbudgeted", colour: "var(--muted-foreground)" },
	]
	const dates = { start: raw.start_date, end: raw.end_date }
	const amounts = { min: raw.min_amount, max: raw.max_amount }
	const totals = TOTALS.filter(({ value }) => filters[value])

	const update = (changes: { [key: string]: string | null }) =>
		setParams({ ...changes, page: null })
	const setCategories = (ids: string[]) => update({ category_ids: ids.join(",") || null })
	const setLocation = (location: string | null) => update({ location })
	const setTreatment = (treatment: string | null) => update({ treatment })
	const setDates = ({ start, end }: typeof dates) => update({ start_date: start, end_date: end })
	const setAmounts = ({ min, max }: typeof amounts) =>
		update({ min_amount: min, max_amount: max })
	const setStatus = (value: string | null) =>
		update({
			is_allocated: value === "complete" ? "true" : null,
			status: value === "complete" ? null : value,
		})
	const setBudget = (value: string | null) =>
		update({
			monthly_budget_id: value === "unbudgeted" ? null : value,
			show_unbudgeted: value === "unbudgeted" ? "1" : null,
		})
	const clearTotals = () => update(Object.fromEntries(TOTALS.map(({ value }) => [value, null])))

	return {
		count: countPanelFilters(RECORD_FILTERS, params),
		active: shownFilters([
			{
				name: "date",
				value: describeDates(dates),
				onReset: () => setDates({ start: null, end: null }),
			},
			{
				name: "status",
				value: status && (statuses.find(({ value }) => value === status)?.label ?? status),
				onReset: () => setStatus(null),
			},
			{
				name: "Monthly Budget",
				value: budget && (budgets.find(({ value }) => value === budget)?.label ?? "-"),
				onReset: () => setBudget(null),
			},
			{
				name: "Treatment",
				value:
					raw.treatment &&
					(TREATMENTS.find(({ value }) => value === raw.treatment)?.label ??
						raw.treatment),
				onReset: () => setTreatment(null),
			},
			...totals.map(({ value, label }) => ({
				name: "Counted as",
				value: label,
				onReset: () => update({ [value]: null }),
			})),
			{
				name: "Category",
				value:
					categoryIds.length > 0
						? categories
								.flatMap(category => [category, ...category.children])
								.filter(({ id }) => categoryIds.includes(id))
								.map(({ name }) => name)
								.join(", ") || "-"
						: null,
				onReset: () => setCategories([]),
			},
			{
				name: "Location",
				value:
					raw.location &&
					(locationTree.nodes.find(({ id }) => id === raw.location)?.name ?? "-"),
				onReset: () => setLocation(null),
			},
			{
				name: "amount",
				value: describeAmounts(amounts),
				onReset: () => setAmounts({ min: null, max: null }),
			},
		]),
		controls: (
			<>
				<DateFilter id="records_date_range" value={dates} onChange={setDates} />
				<FilterSection
					name="status"
					active={status !== null}
					onReset={() => setStatus(null)}
				>
					<FilterPills
						label="Status"
						value={status}
						options={statuses}
						onValueChange={setStatus}
					/>
				</FilterSection>
				<FilterSection
					name="Monthly Budget"
					active={budget !== null}
					onReset={() => setBudget(null)}
				>
					{selectableBudgets.length > MAX_BUDGET_PILLS ? (
						<FilterSelect
							icon="lucide:wallet-cards"
							label="Monthly Budget"
							value={budget}
							onValueChange={setBudget}
						>
							<SelectItem value="all">
								<span className="size-2 rounded-full bg-foreground" />
								All budgets
							</SelectItem>
							{budgets.map(({ value, label, colour }) => (
								<SelectItem key={value} value={value}>
									<span
										className="size-2 rounded-full"
										style={{ backgroundColor: colour }}
									/>
									{label}
								</SelectItem>
							))}
						</FilterSelect>
					) : (
						<FilterPills
							label="Monthly Budget"
							value={budget}
							options={budgets}
							onValueChange={setBudget}
						/>
					)}
				</FilterSection>
				<FilterSection
					name="Treatment"
					active={raw.treatment !== null}
					onReset={() => setTreatment(null)}
				>
					<FilterPills
						label="Treatment"
						value={raw.treatment}
						options={treatments}
						onValueChange={setTreatment}
					/>
				</FilterSection>
				{totals.length ? (
					<FilterSection name="Counted as" active onReset={clearTotals}>
						{totals.map(total => (
							<FilterPills
								key={total.value}
								label={total.label}
								value={total.value}
								options={[total]}
								onValueChange={() => update({ [total.value]: null })}
							/>
						))}
					</FilterSection>
				) : null}
				<CategoryFilter
					categories={categories}
					selectedIds={categoryIds}
					onChange={setCategories}
				/>
				<LocationFilter
					tree={locationTree}
					selected={raw.location}
					onChange={setLocation}
				/>
				<AmountFilter value={amounts} onChange={setAmounts} />
			</>
		),
		onClear: () => setParams(clearParams(RECORD_FILTERS)),
	}
}
