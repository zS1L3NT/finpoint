import { formatMoney, type Money } from "@/lib/currencies"

/** Why a Record whose amount differs from its Allocations and Expected Payments has a Mismatch, and the one-step fix. */
export function AllocationMismatch({
	allocated,
	expected,
	total,
	canUseTotal,
	onUseTotal,
}: {
	allocated: Money
	/** Absent without Expected Payments. */
	expected?: Money
	/** What both add up to. */
	total: Money
	canUseTotal: boolean
	onUseTotal: () => void
}) {
	// One quiet line in the Amount field's note slot: the state, the total and the fix.
	return (
		<p
			role="status"
			className="flex flex-wrap items-baseline gap-x-1.5 text-xs/relaxed tabular-nums"
		>
			<span className="font-medium text-amber-700 dark:text-amber-400">Mismatch</span>
			<span aria-hidden className="text-muted-foreground">
				·
			</span>
			<span className="text-muted-foreground">
				{allocated.amount === 0
					? "No Statements allocated"
					: `Allocated ${formatMoney(allocated)}`}
				{expected ? ` · Expected ${formatMoney(expected)}` : null}
			</span>
			<span className="sr-only">
				This Record has a Mismatch until its amount equals its Allocations
				{expected ? " and Expected Payments" : null}.
			</span>
			{canUseTotal ? (
				<button
					type="button"
					aria-label={`Use total ${formatMoney(total)}`}
					className="cursor-pointer rounded-sm font-medium text-foreground underline decoration-current/40 underline-offset-2 transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onUseTotal}
				>
					Use total
				</button>
			) : null}
		</p>
	)
}
