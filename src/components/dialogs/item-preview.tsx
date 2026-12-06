import { UiIcon as IconifyIcon } from "@/components/icon"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { classForCurrency, cn, formatCurrency } from "@/lib/utils"

// The parts a Record and a Statement modal share, so both read as one design in either mode.

/**
 * The item's media, name and status, with its amount as the headline figure across from them.
 * Everything else about the item sits in the body, as icon-led facts. Sits above either mode.
 */
export function PreviewHeader({
	media,
	label,
	title,
	badge,
	amount,
	children,
}: {
	media: React.ReactNode
	/** Names the dialog, as a small label over the item's own title. */
	label: string
	title: string
	badge?: React.ReactNode
	/** The headline figure, across from the title. */
	amount: React.ReactNode
	children?: React.ReactNode
}) {
	return (
		<DialogHeader className="-mx-4 gap-4 border-b px-4 pr-12 pb-4">
			<div className="flex min-w-0 items-center gap-3">
				{media}
				<div className="grid min-w-0 flex-1 gap-0.5">
					<DialogTitle className="text-xs font-medium text-muted-foreground">
						{label}
					</DialogTitle>
					<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-base leading-snug font-semibold text-foreground">
						<span className="min-w-0 break-words">{title}</span>
						{badge}
					</span>
				</div>
				{/* The description repeats the figure, so screen readers hear what opened. */}
				<DialogDescription
					render={<div />}
					className="shrink-0 text-right text-xl leading-none font-semibold tracking-tight text-foreground tabular-nums sm:text-2xl"
				>
					{amount}
				</DialogDescription>
			</div>
			{children}
		</DialogHeader>
	)
}

/** A section's title, with an optional muted line under it and an action beside it. */
export function PreviewSection({
	title,
	description,
	action,
	className,
	children,
}: {
	title: string
	description?: React.ReactNode
	action?: React.ReactNode
	className?: string
	children: React.ReactNode
}) {
	return (
		<section className={cn("flex min-w-0 flex-col gap-4", className)}>
			<div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
				<div className="grid gap-0.5">
					<h3 className="text-sm font-semibold">{title}</h3>
					{description ? (
						<p className="text-xs text-muted-foreground tabular-nums">{description}</p>
					) : null}
				</div>
				{action}
			</div>
			{children}
		</section>
	)
}

/** "X of Y allocated", the line under both modes' allocations heading. */
export function allocatedOf(allocated: number, amount: number) {
	return `${formatCurrency(allocated)} of ${formatCurrency(amount)} allocated`
}

/**
 * One fact about the item: its icon in a tile, then its label over its value. The label and
 * value stay a `dt` and `dd` side by side, so a list of facts reads as one description list.
 */
export function PreviewItem({
	icon,
	label,
	className,
	children,
}: {
	icon: string
	label: string
	className?: string
	children: React.ReactNode
}) {
	return (
		<div className={cn("flex min-w-0 items-start gap-3", className)}>
			<span
				aria-hidden="true"
				className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"
			>
				<IconifyIcon icon={icon} className="size-4" />
			</span>
			<div className="grid min-w-0 flex-1 gap-0.5">
				<dt className="text-xs text-muted-foreground">{label}</dt>
				<dd className="min-w-0 text-sm break-words">
					{children || <span className="text-muted-foreground">—</span>}
				</dd>
			</div>
		</div>
	)
}

/** A light rule that names the facts under it, in place of a boxed section. */
export function PreviewDivider({ title }: { title: string }) {
	return (
		<div className="flex items-center gap-3">
			<h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
			<span aria-hidden="true" className="h-px flex-1 bg-border" />
		</div>
	)
}

/**
 * Where the item happened. One place is a single pin; a move reads as a trip, a start dot and an
 * end pin joined by a dotted line, each with its place beside it.
 */
export function PreviewRoute({ from, to }: { from: string | null; to: string | null }) {
	const marker = "flex w-8 shrink-0 justify-center"
	const endPin = <IconifyIcon icon="lucide:map-pin" className="size-4 text-red-500" />
	if (!to)
		return (
			<div className="flex min-w-0 items-start gap-3">
				<span
					aria-hidden="true"
					className="grid size-8 shrink-0 place-items-center rounded-md bg-muted"
				>
					{endPin}
				</span>
				<div className="grid min-w-0 flex-1 gap-0.5">
					<dt className="text-xs text-muted-foreground">Location</dt>
					<dd className="min-w-0 text-sm break-words">
						{from || <span className="text-muted-foreground">—</span>}
					</dd>
				</div>
			</div>
		)
	return (
		<div className="min-w-0">
			<dt className="sr-only">Location</dt>
			<dd className="grid gap-3">
				<span className="relative flex min-w-0 items-start gap-3">
					<span aria-hidden="true" className={cn(marker, "pt-1")}>
						<span className="size-3 rounded-full border-[3px] border-sky-500 bg-background" />
					</span>
					{/* The dotted line runs from under the start dot to just above the end pin. */}
					<span
						aria-hidden="true"
						className="absolute top-5 -bottom-2.5 left-4 -ml-px border-l-2 border-dotted border-muted-foreground/50"
					/>
					<span className="grid min-w-0 gap-0.5">
						<span className="text-sm break-words">{from || "—"}</span>
						<span className="text-xs text-muted-foreground">From</span>
					</span>
				</span>
				<span className="flex min-w-0 items-start gap-3">
					<span aria-hidden="true" className={cn(marker, "pt-0.5")}>
						{endPin}
					</span>
					<span className="grid min-w-0 gap-0.5">
						<span className="text-sm break-words">{to}</span>
						<span className="text-xs text-muted-foreground">To</span>
					</span>
				</span>
			</dd>
		</div>
	)
}

/** How much of an item's amount this Allocation takes, as a short bar under the figure. */
function AllocatedShare({ allocated, amount }: { allocated: number; amount: number }) {
	const share = amount === 0 ? 0 : Math.min(Math.max(allocated / amount, 0), 1)
	return (
		<span className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
			<span
				aria-hidden="true"
				className={cn(
					"relative h-1 w-10 overflow-hidden rounded-full bg-muted",
					classForCurrency(allocated),
				)}
			>
				<span
					className="absolute inset-y-0 left-0 rounded-full bg-current"
					style={{ width: `${share * 100}%` }}
				/>
			</span>
			of {formatCurrency(amount)}
		</span>
	)
}

/**
 * The other side of each Allocation: a row per item, drawn like that item's row in its own list,
 * opening it when `onOpen` is given.
 */
export function AllocationList<TItem extends { id: string }>({
	items,
	empty,
	render,
	onOpen,
}: {
	items: TItem[]
	empty: { icon: string; title: string; description: string }
	render: (item: TItem) => {
		/** Leads the row, as the item's icon does in its list. */
		media?: React.ReactNode
		title: string
		/** Status beside the title, as in the item's list. */
		badge?: React.ReactNode
		/** The muted line under the title. */
		details: React.ReactNode
		allocated: number
		amount: number
	}
	onOpen?: (item: TItem) => void
}) {
	if (!items.length)
		return (
			<Empty className="rounded-lg border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<IconifyIcon icon={empty.icon} />
					</EmptyMedia>
					<EmptyTitle>{empty.title}</EmptyTitle>
					<EmptyDescription>{empty.description}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		)

	return (
		<ul className="divide-y overflow-hidden rounded-lg border">
			{items.map(item => {
				const row = render(item)
				const content = (
					<>
						{row.media}
						<span className="grid min-w-0 flex-1 gap-0.5">
							<span className="flex min-w-0 items-center gap-1.5">
								<span className="line-clamp-2 min-w-0 text-sm font-medium break-words">
									{row.title}
								</span>
								{row.badge}
							</span>
							<span className="min-w-0 text-xs text-muted-foreground">
								{row.details}
							</span>
						</span>
						<span className="grid shrink-0 justify-items-end gap-1 text-right tabular-nums">
							<span className={cn("font-medium", classForCurrency(row.allocated))}>
								{formatCurrency(row.allocated)}
							</span>
							<AllocatedShare allocated={row.allocated} amount={row.amount} />
						</span>
					</>
				)
				return (
					<li key={item.id}>
						{onOpen ? (
							<button
								type="button"
								aria-label={`Open ${row.title}`}
								className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-3 py-2.5 text-left outline-none transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted/60"
								onClick={() => onOpen(item)}
							>
								{content}
							</button>
						) : (
							<div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
								{content}
							</div>
						)}
					</li>
				)
			})}
		</ul>
	)
}
