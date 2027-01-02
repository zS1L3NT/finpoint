import { themeColor } from "@/lib/palette"
import { cn } from "@/lib/utils"
import type { CalendarBudget, CalendarRecord } from "@/logic/dashboard-calendar"
import { UNBUDGETED } from "@/logic/dashboard-tables"

export const recordColor = (record: CalendarRecord) =>
	record.spending
		? themeColor(record.monthly_budget?.color ?? UNBUDGETED.color)
		: "var(--muted-foreground)"

export function BudgetDot({ color, className }: { color: string; className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn("size-2 shrink-0 rounded-full", className)}
			style={{ backgroundColor: color }}
		/>
	)
}

/** How much of `plan` is spent, and how much more is scheduled. */
export function PlanMeter({
	spent,
	scheduled,
	plan,
	color,
	className,
}: Pick<CalendarBudget, "spent" | "scheduled" | "color"> & {
	plan: number | null
	className?: string
}) {
	const total = plan || Math.max(spent + scheduled, 1)
	const share = (value: number) => `${Math.min(100, Math.max(0, (value / total) * 100))}%`
	return (
		<span
			aria-hidden="true"
			className={cn("flex h-1 overflow-hidden rounded-full", className)}
			style={{ backgroundColor: `color-mix(in oklab, ${color} 20%, transparent)` }}
		>
			<span
				className="transition-[width] duration-300 ease-out motion-reduce:transition-none"
				style={{ width: share(spent), backgroundColor: color }}
			/>
			<span
				className="opacity-40"
				style={{ width: share(scheduled), backgroundColor: color }}
			/>
		</span>
	)
}
