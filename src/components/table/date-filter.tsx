import { DateTime } from "luxon"
import DateRange from "@/components/form/date-range"
import { FilterPills, FilterSection, filterControlClass } from "@/components/table/filter-controls"
import { cn } from "@/lib/utils"

type Dates = { start: string | null; end: string | null }

const NO_DATES: Dates = { start: null, end: null }

const range = (start: DateTime, end: DateTime): Dates => ({
	start: start.toFormat("yyyy-MM-dd"),
	end: end.toFormat("yyyy-MM-dd"),
})

export default function DateFilter({
	id,
	value,
	onChange,
}: {
	id: string
	value: Dates
	onChange: (value: Dates) => void
}) {
	const active = !!(value.start ?? value.end)
	const today = DateTime.now()
	const presets = [
		{
			value: "month",
			label: "This month",
			dates: range(today.startOf("month"), today.endOf("month")),
		},
		{ value: "30-days", label: "Last 30d", dates: range(today.minus({ days: 29 }), today) },
	]

	return (
		<FilterSection name="date" active={active} onReset={() => onChange(NO_DATES)}>
			<DateRange
				id={id}
				value={value}
				triggerClassName={cn("max-md:h-9", filterControlClass(active))}
				onChange={onChange}
			/>
			<FilterPills
				label="Quick dates"
				value={
					presets.find(
						({ dates }) => dates.start === value.start && dates.end === value.end,
					)?.value ?? null
				}
				options={presets}
				onValueChange={next =>
					onChange(presets.find(preset => preset.value === next)?.dates ?? NO_DATES)
				}
			/>
		</FilterSection>
	)
}
