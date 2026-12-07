import { classForCurrency, cn, formatCurrency } from "@/lib/utils"

export default function AllocateBar({
	title,
	value,
	total,
}: {
	title: string
	value: number
	total: number
}) {
	const percent = total === 0 ? 0 : (value / total) * 100
	return (
		<div className="flex flex-col gap-2 tabular-nums">
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<span>{title}</span>
				<div className="flex flex-wrap gap-x-1">
					<span
						className={cn(
							"text-muted-foreground whitespace-nowrap",
							classForCurrency(value),
						)}
					>
						{formatCurrency(value)}
					</span>
					<span>/</span>
					<span className={cn("font-bold whitespace-nowrap", classForCurrency(total))}>
						{formatCurrency(total)}
					</span>
				</div>
			</div>
			<div
				role="progressbar"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.round(Math.min(Math.max(percent, 0), 100))}
				className="relative h-1 w-full overflow-hidden rounded-md bg-muted"
			>
				<div
					className="h-full origin-left bg-current transition-transform duration-300 ease-out motion-reduce:transition-none"
					style={{ transform: `scaleX(${Math.min(Math.max(percent, 0), 100) / 100})` }}
				/>
				{percent > 100 ? (
					<div
						className="absolute inset-0 origin-left bg-destructive transition-transform duration-300 ease-out motion-reduce:transition-none"
						style={{ transform: `scaleX(${Math.min(percent - 100, 100) / 100})` }}
					/>
				) : null}
			</div>
		</div>
	)
}

/**
 * Whether a Record's amount matches its Allocations, as one line that always sits under the
 * Amount field: Pending in amber with the allocated total and the one-step fix, or Allocated in
 * green once they match (muted while both are zero with nothing allocated). It never mounts or unmounts, so typing never changes the form's height.
 */
export function AllocationStatus({
	amount,
	allocated,
	count,
	onUseAllocated,
}: {
	amount: number
	allocated: number
	/** How many Statements are allocated. */
	count: number
	onUseAllocated: () => void
}) {
	const matched = allocated === amount
	return (
		<p
			role="status"
			className="flex min-h-5 flex-wrap items-baseline gap-x-1.5 text-xs/5 tabular-nums"
		>
			{matched && count === 0 ? (
				// A zero amount with nothing to allocate is not Pending, and needs no colour.
				<span className="text-muted-foreground">No Statements allocated</span>
			) : matched ? (
				<>
					<span className="font-medium text-emerald-700 dark:text-emerald-400">
						Allocated
					</span>
					<span className="sr-only">: this Record's amount equals its Allocations.</span>
				</>
			) : (
				<>
					<span className="font-medium text-amber-700 dark:text-amber-400">Pending</span>
					<span aria-hidden className="text-muted-foreground">
						·
					</span>
					<span className="text-muted-foreground">
						{count === 0
							? "No Statements allocated"
							: `Allocated ${formatCurrency(allocated)}`}
					</span>
					<span className="sr-only">
						This Record stays Pending until its amount equals its Allocations.
					</span>
					{count > 0 && allocated !== 0 ? (
						<button
							type="button"
							aria-label={`Use total ${formatCurrency(allocated)}`}
							className="cursor-pointer rounded-sm font-medium text-foreground underline decoration-current/40 underline-offset-2 transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={onUseAllocated}
						>
							Use total
						</button>
					) : null}
				</>
			)}
		</p>
	)
}
