import Link from "next/link"
import { useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { bankMeta } from "@/lib/banks"
import { locationLevels, splitLocationDisplay } from "@/lib/locations"
import { themeColor } from "@/lib/palette"
import { classForCurrency, cn, formatCurrency, pluralize, round2 } from "@/lib/utils"
import { pathRecords } from "@/routes"

// The parts a Record and a Statement modal share, so both read as one design in either mode.

/**
 * Scrolls a dialog's body to a section. Only the body moves: scrollIntoView would also shift the
 * popup itself, pulling its header off screen.
 */
export function scrollToSection(section: HTMLElement | null) {
	const body = section?.closest("[data-radix-scroll-area-viewport]")
	if (!section || !body) return

	body.scrollTo({
		top:
			body.scrollTop +
			section.getBoundingClientRect().top -
			body.getBoundingClientRect().top -
			4,
		behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
	})
}

/** An account's bank mark, so Statement cards from different banks stop reading as one grey block. */
export function BankMark({ bank }: { bank: string }) {
	const meta = bankMeta(bank)
	return (
		<span
			aria-hidden="true"
			className="grid size-7 shrink-0 place-items-center rounded text-[0.5rem] font-bold text-white"
			style={{ backgroundColor: themeColor(meta.color) }}
		>
			{meta.short}
		</span>
	)
}

/** What an empty fact shows. */
const EMPTY = <span className="text-muted-foreground">-</span>

/**
 * The item's media, name, status and amount. Phones centre them like a receipt, the amount under
 * the title; wider screens set them in one row with the amount at its end, so the header spends
 * little height. `compact` keeps that one row on phones too, for an editor whose fields below
 * need the height. Everything else sits in the body. Sits above either mode.
 */
export function PreviewHeader({
	media,
	label,
	title,
	badge,
	amount,
	compact,
	children,
}: {
	media: React.ReactNode
	/** Names the dialog, as a small label over the item's own title. */
	label: string
	title: string
	badge?: React.ReactNode
	/** The headline figure, under the title. */
	amount: React.ReactNode
	compact?: boolean
	children?: React.ReactNode
}) {
	return (
		<DialogHeader
			className={cn(
				"-mx-4 items-center gap-3 border-b px-10 pb-3 text-center sm:items-stretch sm:px-4 sm:pr-14 sm:pb-4 sm:text-left",
				compact &&
					"max-sm:items-stretch max-sm:px-4 max-sm:pr-14 max-sm:pb-3 max-sm:text-left",
			)}
		>
			<div
				className={cn(
					"flex min-w-0 flex-col items-center gap-2 sm:flex-row sm:gap-4",
					compact && "max-sm:flex-row max-sm:items-start max-sm:gap-3",
				)}
			>
				<div
					className={cn(
						"flex min-w-0 flex-col items-center gap-2 sm:flex-1 sm:flex-row sm:gap-3",
						compact && "max-sm:flex-1 max-sm:flex-row max-sm:gap-3",
					)}
				>
					{media}
					<div
						className={cn(
							"grid min-w-0 max-w-full justify-items-center gap-0.5 sm:justify-items-start",
							compact && "max-sm:justify-items-start",
						)}
					>
						<DialogTitle className="text-xs font-medium text-muted-foreground">
							{label}
						</DialogTitle>
						<span
							className={cn(
								"flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 text-base leading-snug font-semibold text-foreground sm:justify-start",
								compact ? "max-sm:justify-start" : "max-sm:flex-col max-sm:gap-1.5",
							)}
						>
							<span className="min-w-0 break-words">{title}</span>
							{badge}
						</span>
					</div>
				</div>
				{/* The description repeats the figure, so screen readers hear what opened. */}
				<DialogDescription
					render={<div />}
					className={cn(
						"mt-1 shrink-0 text-3xl leading-none font-semibold tracking-tight whitespace-nowrap text-foreground sm:mt-0 sm:text-right sm:text-2xl",
						compact && "max-sm:mt-[1.125rem] max-sm:text-xl",
					)}
				>
					{amount}
				</DialogDescription>
			</div>
			{children}
		</DialogHeader>
	)
}

/**
 * A section of a preview or form: its title, with an optional muted line under it and an action
 * beside it. A preview stacks its sections in one column, split by hairlines (`PreviewSections`).
 */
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
			<div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
				<div className="grid min-w-0 flex-1 gap-1">
					<h3 className="text-sm leading-7 font-semibold">{title}</h3>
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

/** A preview's sections, one under another and split by hairlines, so it reads top to bottom. */
export function PreviewSections({
	className,
	children,
}: {
	className?: string
	children: React.ReactNode
}) {
	return (
		<div
			className={cn(
				"grid divide-y divide-border [&>section]:gap-3 [&>section]:py-4 [&>section:first-child]:pt-0 [&>section:last-child]:pb-0",
				className,
			)}
		>
			{children}
		</div>
	)
}

/** An Allocation's share of a whole as a percentage that never rounds to 0% or 100%. */
function sharePercent(share: number) {
	const percent = Math.max(share, 0) * 100
	if (percent > 0 && percent < 0.1) return "<0.1%"
	if (percent >= 99.95 && percent < 100) return "99.9%"
	return `${Math.round(percent * 10) / 10}%`
}

/**
 * What sits under a preview's allocations heading. A whole allocation needs no words, since the
 * header has no Pending badge, so it is only read out to screen readers. An incomplete one names
 * the allocated amount against the total and, in a pill, what is left or over. There is no bar:
 * a bar reads as work in progress, and a split is a normal state, not an unfinished one.
 */
export function allocatedOf(allocated: number, amount: number, count: number, noun: string) {
	const total = Math.abs(amount)
	const done = Math.abs(allocated)
	const left = round2(total - done)
	if (!count) return <span className="sr-only">Nothing allocated yet</span>
	if (left === 0)
		return <span className="sr-only">Fully allocated across {pluralize(count, noun)}</span>
	return (
		<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
			<span>
				<span className="font-medium text-foreground">{formatCurrency(done)}</span> of{" "}
				{formatCurrency(total)} allocated
			</span>
			<span className="sr-only"> · </span>
			<span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning dark:bg-warning/20">
				{formatCurrency(Math.abs(left))} {left < 0 ? "over" : "left"}
			</span>
		</span>
	)
}

/**
 * One fact about the item: a small muted icon and its label in a fixed column, and its value
 * beside it, like a receipt. Every fact has this one shape, so they read as one list. The label
 * lines up with the value's first line, and further lines (a time, a wrapped place) hang below.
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
		<div
			className={cn(
				"grid min-w-0 grid-cols-[8rem_minmax(0,1fr)] items-start gap-x-3",
				className,
			)}
		>
			<dt className="flex min-w-0 items-center gap-2 text-sm leading-5 text-muted-foreground">
				<IconifyIcon icon={icon} aria-hidden="true" className="size-3.5 shrink-0" />
				{label}
			</dt>
			<dd className="min-w-0 text-sm leading-5 break-words">{children || EMPTY}</dd>
		</div>
	)
}

/**
 * Where the item happened, as the Location fact's value: nothing when empty (the fact shows a
 * dash), one place, or for a move a start ring and an end pin joined by a dotted line that runs
 * the full height of the first place, however it wraps. Multi-part inner-to-outer places show
 * their first two parts and expand on demand to reveal the full hierarchy as Records links.
 */
export function PreviewRoute({
	from,
	to,
	onNavigate,
}: {
	from: string | null
	to: string | null
	onNavigate?: () => void
}) {
	const stops = to ? [from, to] : from ? [from] : []
	if (!stops.length) return null
	// One place is plain text: the label's pin already says it is a place.
	if (stops.length === 1)
		return <PreviewStop key={stops[0] ?? ""} stop={stops[0] ?? null} onNavigate={onNavigate} />
	return (
		<span className="grid min-w-0 gap-y-2.5">
			{stops.map((stop, index) => {
				const last = index === stops.length - 1
				return (
					<span
						key={index}
						className="relative grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2"
					>
						<span
							aria-hidden="true"
							className="flex h-5 w-4 items-center justify-center"
						>
							{last ? (
								<IconifyIcon
									icon="lucide:map-pin"
									className="size-4 text-foreground/75"
								/>
							) : (
								<span className="size-2.5 rounded-full border-2 border-muted-foreground" />
							)}
						</span>
						{/* From under the start ring down to just above the next stop's pin. */}
						{last ? null : (
							<span
								aria-hidden="true"
								className="absolute top-[1.125rem] -bottom-2 left-[0.4375rem] border-l-2 border-dotted border-muted-foreground/50"
							/>
						)}
						<span className="sr-only">{last ? "To " : "From "}</span>
						<span className="min-w-0 break-words">
							{stop ? (
								<PreviewStop key={stop} stop={stop} onNavigate={onNavigate} />
							) : (
								EMPTY
							)}
						</span>
					</span>
				)
			})}
		</span>
	)
}

function PreviewStop({ stop, onNavigate }: { stop: string | null; onNavigate?: () => void }) {
	const [expanded, setExpanded] = useState(false)
	const { short, full } = splitLocationDisplay(stop)
	const levels = locationLevels(stop)
	if (!levels.length) return EMPTY

	const renderLevels = (items: typeof levels) =>
		items.map((level, index) => (
			<span key={level.place}>
				{index > 0 ? ", " : null}
				<Link
					href={pathRecords({ location: level.place })}
					title={`Show Records at ${level.place}`}
					className="rounded-sm underline decoration-dotted decoration-muted-foreground/45 underline-offset-3 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-solid hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
					onClick={event => {
						if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
						onNavigate?.()
					}}
				>
					{level.label}
				</Link>
			</span>
		))

	const primary = levels.slice(0, 2)
	const outer = levels.slice(2)
	if (!outer.length) return <span className="min-w-0 break-words">{renderLevels(primary)}</span>

	return (
		<span className="grid min-w-0 gap-0.5">
			<span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
				<span className="min-w-0 break-words" title={full}>
					{renderLevels(primary)}
				</span>
				<button
					type="button"
					aria-expanded={expanded}
					aria-label={
						expanded
							? `Hide full location for ${short}`
							: `Show full location for ${short}`
					}
					title={expanded ? "Hide full location" : full}
					className="inline-grid h-5 w-5.5 cursor-pointer place-items-center rounded-full bg-muted text-muted-foreground transition-colors duration-150 ease-out hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:h-7 max-sm:w-7"
					onClick={() => setExpanded(value => !value)}
				>
					<IconifyIcon
						icon="lucide:chevron-down"
						aria-hidden="true"
						className={cn(
							"size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
							expanded && "rotate-180",
						)}
					/>
				</button>
			</span>
			{expanded ? (
				<span className="min-w-0 text-xs break-words text-muted-foreground">
					{renderLevels(outer)}
				</span>
			) : null}
		</span>
	)
}

/**
 * The other side of each Allocation, as one lightly tinted list split by hairlines, so its rows
 * read as things to open: a row per item,
 * drawn like that item's row in its own list, opening it when `onOpen` is given. The amount ends
 * each row, with plain words under it for its share of the item: no bar, which would read as
 * unfinished, and no pill, which would read as a status.
 */
export function AllocationList<TItem extends { id: string }>({
	items,
	noun,
	empty,
	render,
	onOpen,
}: {
	items: TItem[]
	/** What each item is, for its share line: "Full statement", "60% of -$100.00". */
	noun: string
	empty: string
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
	if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>

	return (
		<ul className="divide-y divide-border overflow-hidden rounded-lg border bg-muted/40">
			{items.map(item => {
				const row = render(item)
				const whole = round2(row.allocated) === round2(row.amount)
				const share = row.amount === 0 ? 0 : row.allocated / row.amount
				const content = (
					<>
						{row.media ? <span className="shrink-0">{row.media}</span> : null}
						<span className="grid min-w-0 flex-1 gap-0.5">
							<span className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-1">
								<span className="min-w-0 text-sm leading-5 font-medium break-words">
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
								className={cn(
									"text-sm leading-5 font-medium whitespace-nowrap",
									classForCurrency(row.allocated),
								)}
							>
								{formatCurrency(row.allocated)}
							</span>
							<span className="text-xs whitespace-nowrap text-muted-foreground">
								{whole
									? `Full ${noun}`
									: `${sharePercent(share)} of ${formatCurrency(row.amount)}`}
							</span>
						</span>
					</>
				)
				const rowClass = "flex w-full min-w-0 items-start gap-3 px-3.5 py-3 text-left"
				return (
					<li key={item.id}>
						{onOpen ? (
							<button
								type="button"
								aria-label={`Open ${row.title}`}
								className={cn(
									rowClass,
									"cursor-pointer outline-none transition-colors duration-150 ease-out hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted",
								)}
								onClick={() => onOpen(item)}
							>
								{content}
							</button>
						) : (
							<div className={rowClass}>{content}</div>
						)}
					</li>
				)
			})}
		</ul>
	)
}

/**
 * One Allocation being edited: a card with its Statement's title, the amount field under it and
 * a remove action. A card past its Statement's allocable amount takes a red border.
 */
export function AllocationEditCard({
	media,
	title,
	badge,
	details,
	invalid,
	removeLabel,
	onRemove,
	children,
}: {
	media?: React.ReactNode
	title: string
	/** Status beside the title, as in the preview's Allocation list. */
	badge?: React.ReactNode
	/** The muted line under the title. */
	details: React.ReactNode
	invalid?: boolean
	removeLabel?: string
	onRemove?: () => void
	/** The amount field. */
	children: React.ReactNode
}) {
	return (
		<div
			data-slot="card"
			className={cn(
				"grid gap-3 rounded-lg border bg-muted/40 px-3 py-2.5",
				invalid && "border-destructive/50",
			)}
		>
			{/* The remove action sits in the top-right corner, however the title wraps. */}
			<div className="flex min-w-0 items-start gap-3">
				{media}
				<div className="grid min-w-0 flex-1 gap-0.5">
					<span className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-1">
						<span className="line-clamp-2 min-w-0 text-sm font-medium break-words">
							{title}
						</span>
						{badge}
					</span>
					<span className="min-w-0 text-xs text-muted-foreground">{details}</span>
				</div>
				{onRemove ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={removeLabel}
						className="-mt-1 -mr-1.5 text-muted-foreground hover:text-destructive max-sm:size-9 [&_svg]:size-4"
						onClick={onRemove}
					>
						<IconifyIcon icon="lucide:x" />
					</Button>
				) : null}
			</div>
			{children}
		</div>
	)
}
