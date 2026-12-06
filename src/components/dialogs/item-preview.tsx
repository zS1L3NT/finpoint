import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { classForCurrency, cn, formatCurrency, pluralize, round2 } from "@/lib/utils"

// The parts a Record and a Statement modal share, so both read as one design in either mode.

/** What an empty fact shows. */
const EMPTY = <span className="text-muted-foreground">-</span>

/**
 * The item's media, name, status and amount. Phones centre them like a receipt, the amount under
 * the title; wider screens set them in one row with the amount at its end, so the header spends
 * little height. Everything else sits in the body. Sits above either mode.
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
	/** The headline figure, under the title. */
	amount: React.ReactNode
	children?: React.ReactNode
}) {
	return (
		<DialogHeader className="-mx-4 items-center gap-3 border-b px-10 pb-5 text-center sm:items-stretch sm:px-4 sm:pr-14 sm:pb-4 sm:text-left">
			<div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:gap-4">
				<div className="flex min-w-0 flex-col items-center gap-3 sm:flex-1 sm:flex-row sm:gap-3.5">
					{media}
					<div className="grid min-w-0 max-w-full justify-items-center gap-0.5 sm:justify-items-start">
						<DialogTitle className="text-xs font-medium text-muted-foreground">
							{label}
						</DialogTitle>
						<span className="flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 text-base leading-snug font-semibold text-foreground sm:justify-start">
							<span className="min-w-0 break-words">{title}</span>
							{badge}
						</span>
					</div>
				</div>
				{/* The description repeats the figure, so screen readers hear what opened. */}
				<DialogDescription
					render={<div />}
					className="mt-1 shrink-0 text-3xl leading-none font-semibold tracking-tight whitespace-nowrap text-foreground tabular-nums sm:mt-0 sm:text-right sm:text-2xl"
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
				<div className="grid min-w-0 flex-1 gap-0.5">
					<h3 className="text-sm font-semibold">{title}</h3>
					{description ? (
						<div className="text-sm text-muted-foreground tabular-nums">
							{description}
						</div>
					) : null}
				</div>
				{action}
			</div>
			{children}
		</section>
	)
}

/**
 * What sits under both modes' allocations heading. A whole allocation needs no words, since the
 * header has no Pending badge and every card shows its share, so it is only read out to screen
 * readers. An incomplete one is drawn: the allocated amount against the total, a bar that fills
 * toward the total and runs red past it, and a pill naming what is left or over.
 */
export function allocatedOf(allocated: number, amount: number, count: number, noun: string) {
	const total = Math.abs(amount)
	const done = Math.abs(allocated)
	const left = round2(total - done)
	if (!count) return <span className="sr-only">Nothing allocated yet</span>
	if (left === 0)
		return <span className="sr-only">Fully allocated across {pluralize(count, noun)}</span>
	const over = left < 0
	// The bar spans the larger of the two, so an over-allocation shows where the total ends.
	const span = Math.max(total, done) || 1
	return (
		<span className="mt-1 grid gap-2">
			<span className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<span>
					<span className="font-medium text-foreground">{formatCurrency(done)}</span> of{" "}
					{formatCurrency(total)} allocated
				</span>
				<span className="sr-only"> · </span>
				<span
					className={cn(
						"rounded-full px-2 py-0.5 text-xs font-medium",
						over
							? "bg-destructive/10 text-destructive"
							: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
					)}
				>
					{formatCurrency(Math.abs(left))} {over ? "over" : "left"}
				</span>
			</span>
			<span
				aria-hidden="true"
				className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted-foreground/20"
			>
				<span
					className="h-full rounded-full bg-foreground/70"
					style={{ width: `${(Math.min(done, total) / span) * 100}%` }}
				/>
				{over ? (
					<span
						className="h-full flex-1 rounded-full bg-destructive"
						style={{ width: `${((done - total) / span) * 100}%` }}
					/>
				) : null}
			</span>
		</span>
	)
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
		<div className={cn("flex min-w-0 items-start gap-2", className)}>
			<span
				aria-hidden="true"
				className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"
			>
				<IconifyIcon icon={icon} className="size-4" />
			</span>
			{/* The label and the value's first line are exactly the tile's 36px; more lines hang below. */}
			<div className="grid min-w-0 flex-1 gap-1">
				<dt className="text-xs leading-none text-muted-foreground">{label}</dt>
				<dd className="min-w-0 text-sm break-words">{children || EMPTY}</dd>
			</div>
		</div>
	)
}

/**
 * How much of a whole an Allocation takes: a full-width track with the share filled from the
 * left, and the share as a percentage at its end, so rows compare at a glance and a tiny share
 * still reads as a number.
 */
export function ShareMeter({ share, className }: { share: number; className?: string }) {
	const percent = Math.max(share, 0) * 100
	const label =
		percent > 0 && percent < 0.1
			? "<0.1%"
			: `${percent >= 99.95 && percent < 100 ? 99.9 : Math.round(percent * 10) / 10}%`
	return (
		<span className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-3">
			<span
				aria-hidden="true"
				className="h-1.5 overflow-hidden rounded-full bg-muted-foreground/20"
			>
				<span
					className={cn(
						"block h-full rounded-full transition-[width,background-color] duration-150 ease-out",
						className,
					)}
					style={{ width: `${Math.min(Math.max(share, 0), 1) * 100}%` }}
				/>
			</span>
			<span className="text-right text-xs font-medium text-foreground/80 tabular-nums">
				{label}
			</span>
		</span>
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
 * Where the item happened, set flush with Description rather than tiled: a plain dash when
 * empty, a muted pin beside one place, or for a move a start ring and an end pin joined by a
 * dotted line.
 */
export function PreviewRoute({ from, to }: { from: string | null; to: string | null }) {
	const stops = to ? [from, to] : from ? [from] : []
	const move = stops.length > 1
	return (
		<div className="grid min-w-0 gap-1.5">
			<dt className="text-xs text-muted-foreground">Location</dt>
			{stops.length ? (
				<dd className="relative grid min-w-0 gap-2.5">
					{stops.map((stop, index) => {
						const last = index === stops.length - 1
						return (
							<span key={index} className="relative flex min-w-0 items-start gap-2">
								<span
									aria-hidden="true"
									className="flex h-5 w-4 shrink-0 items-center justify-center"
								>
									{last ? (
										<IconifyIcon
											icon="lucide:map-pin"
											className={cn(
												"size-4",
												move ? null : "text-muted-foreground",
											)}
										/>
									) : (
										<span className="size-2.5 rounded-full border-2 border-muted-foreground" />
									)}
								</span>
								{/* From the start ring down to the next stop's pin. */}
								{last ? null : (
									<span
										aria-hidden="true"
										className="absolute top-4 -bottom-2 left-2 -ml-px border-l-2 border-dotted border-muted-foreground/50"
									/>
								)}
								<span className="min-w-0 text-sm break-words">{stop || EMPTY}</span>
							</span>
						)
					})}
				</dd>
			) : (
				<dd className="min-w-0 text-sm">{EMPTY}</dd>
			)}
		</div>
	)
}

/**
 * Free text about the item, set apart from the tiled facts as a quoted note under its label, so
 * the facts above do not repeat one shape all the way down.
 */
export function PreviewNote({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="grid min-w-0 gap-1.5">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd
				className={cn(
					"min-w-0 text-sm break-words whitespace-pre-wrap",
					children ? "border-l-2 pl-3" : null,
				)}
			>
				{children || EMPTY}
			</dd>
		</div>
	)
}

/**
 * The other side of each Allocation: a card per item, drawn like that item's row in its own list,
 * opening it when `onOpen` is given. Every card ends in the same share meter, so
 * partial ones stand out against whole ones and shares compare down the list.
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
		<ul className="grid gap-2">
			{items.map(item => {
				const row = render(item)
				const whole = round2(row.allocated) === round2(row.amount)
				const share =
					row.amount === 0 ? 0 : Math.min(Math.max(row.allocated / row.amount, 0), 1)
				const content = (
					<>
						<span className="flex min-w-0 items-center gap-3">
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
							<span className="grid shrink-0 justify-items-end gap-0.5 text-right tabular-nums">
								<span
									className={cn("font-medium", classForCurrency(row.allocated))}
								>
									{formatCurrency(row.allocated)}
								</span>
								<span className="text-xs text-muted-foreground">
									{whole ? "In full" : `of ${formatCurrency(row.amount)}`}
								</span>
							</span>
						</span>
						{/* Whole shares stay quiet, so the partial ones carry the colour. */}
						<ShareMeter
							share={share}
							className={
								whole
									? "bg-muted-foreground/50"
									: cn("bg-current", classForCurrency(row.allocated))
							}
						/>
					</>
				)
				const card =
					"grid w-full min-w-0 gap-2.5 rounded-lg border bg-muted/40 px-3 py-2.5 text-left"
				return (
					<li key={item.id}>
						{onOpen ? (
							<button
								type="button"
								aria-label={`Open ${row.title}`}
								className={cn(
									card,
									"cursor-pointer outline-none transition-colors duration-150 ease-out hover:border-foreground/20 hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-muted",
								)}
								onClick={() => onOpen(item)}
							>
								{content}
							</button>
						) : (
							<div className={card}>{content}</div>
						)}
					</li>
				)
			})}
		</ul>
	)
}

/**
 * One Allocation being edited: the same tinted card as a preview's allocation row, with the
 * amount field under its title and the same share meter under it, red past the whole amount.
 */
export function AllocationEditCard({
	title,
	details,
	share,
	invalid,
	removeLabel,
	onRemove,
	children,
}: {
	title: string
	/** The muted line under the title. */
	details: React.ReactNode
	/** Allocated over allocable: 1 is the whole amount. */
	share: number
	invalid?: boolean
	removeLabel?: string
	onRemove?: () => void
	/** The amount field. */
	children: React.ReactNode
}) {
	const over = share > 1
	return (
		<div
			data-slot="card"
			className={cn(
				"grid gap-3 rounded-lg border bg-muted/40 px-3 py-2.5",
				invalid && "border-destructive/50",
			)}
		>
			<div className="flex min-w-0 items-start gap-3">
				<div className="grid min-w-0 flex-1 gap-0.5">
					<span className="line-clamp-2 min-w-0 text-sm font-medium break-words">
						{title}
					</span>
					<span className="min-w-0 text-xs text-muted-foreground">{details}</span>
				</div>
				{onRemove ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={removeLabel}
						className="-mr-1 text-muted-foreground hover:text-destructive"
						onClick={onRemove}
					>
						<IconifyIcon icon="lucide:trash-2" />
					</Button>
				) : null}
			</div>
			{children}
			<ShareMeter
				share={share}
				className={
					over
						? "bg-destructive"
						: share >= 1
							? "bg-muted-foreground/50"
							: "bg-foreground/70"
				}
			/>
		</div>
	)
}
