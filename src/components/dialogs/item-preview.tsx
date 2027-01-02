import { UiIcon as IconifyIcon } from "@/components/icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { bankMeta } from "@/lib/banks"
import { formatMoney, formatNative, type Money } from "@/lib/currencies"
import { headlineParts, type LocationPart, partsText } from "@/lib/locations"
import { themeColor } from "@/lib/palette"
import { classForCurrency, cn, formatCurrency, pluralize, round2 } from "@/lib/utils"
import { comparedMoney, negativeMoney, positiveMoney, subtractMoney } from "@/logic/record-currency"
import { isOverAllocated } from "@/logic/statement-enrichment"
import type { Statement } from "@/types"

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

/** The amount in the Statement's own currency, after the other details of a Statement. */
export function NativeAmount({ statement }: { statement: Statement }) {
	const amount = formatNative(statement)
	return amount ? (
		<>
			{" "}
			· <span className="whitespace-nowrap tabular-nums">{amount}</span>
		</>
	) : null
}

/** A preview's figure: its own currency leads, with the base value under it. */
export function PreviewAmount({ money, unknown }: { money: Money; unknown?: boolean }) {
	return (
		<span className="grid gap-1.5 tabular-nums">
			{unknown ? (
				<span className="text-muted-foreground">-</span>
			) : (
				<span className={classForCurrency(money.amount)}>{formatMoney(money)}</span>
			)}
			{money.currency ? (
				<span className="text-sm leading-none font-medium tracking-normal text-muted-foreground">
					{formatCurrency(money.amount)}
				</span>
			) : null}
		</span>
	)
}

const EMPTY = <span className="text-muted-foreground">-</span>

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
	label: string
	title: string
	badge?: React.ReactNode
	amount: React.ReactNode
	compact?: boolean
	children?: React.ReactNode
}) {
	return (
		<DialogHeader
			className={cn(
				// biome-ignore lint/plugin: a header bleeding out of the dialog's px-4 so its border spans the dialog, not a field gap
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
						compact && "max-sm:mt-[1.125rem] max-sm:text-right max-sm:text-xl",
					)}
				>
					{amount}
				</DialogDescription>
			</div>
			{children}
		</DialogHeader>
	)
}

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
						<div className="text-sm text-muted-foreground tabular-nums has-[>.sr-only:only-child]:absolute">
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

function sharePercent(share: number) {
	const percent = Math.max(share, 0) * 100
	if (percent > 0 && percent < 0.1) return "<0.1%"
	if (percent >= 99.95 && percent < 100) return "99.9%"
	return `${Math.round(percent * 10) / 10}%`
}

/** Both as seen from a whole of `amount`, so money out reads as a plain amount. */
const facing = (amount: number, ...money: [Money, Money]): [Money, Money] =>
	amount < 0 ? [negativeMoney(money[0]), negativeMoney(money[1])] : money

export function allocatedOf(allocated: Money, whole: Money, count: number, noun: string) {
	const [done, total] = comparedMoney(...facing(whole.amount, allocated, whole))
	const left = subtractMoney(whole, allocated)
	if (!count) return <span className="sr-only">Nothing allocated yet</span>
	if (left.amount === 0)
		return <span className="sr-only">Fully allocated across {pluralize(count, noun)}</span>
	return (
		<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
			<span>
				<span className="font-medium text-foreground">{done}</span> of {total} allocated
			</span>
			<span className="sr-only"> · </span>
			<span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning dark:bg-warning/20">
				{formatMoney(positiveMoney(left))}{" "}
				{isOverAllocated(whole.amount, left.amount) ? "over" : "left"}
			</span>
		</span>
	)
}

export function NettedBadge({ statement, allocated }: { statement: Statement; allocated: number }) {
	return allocated * statement.amount < 0 ? (
		<Badge variant="outline" className="shrink-0 text-muted-foreground">
			Netted
		</Badge>
	) : null
}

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

export function PreviewRoute({ from, to }: { from: LocationPart[]; to: LocationPart[] }) {
	const stops = to.length ? [from, to] : from.length ? [from] : []
	if (!stops.length) return null
	if (stops.length === 1) return <PreviewStop parts={stops[0] ?? []} />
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
						{last ? null : (
							<span
								aria-hidden="true"
								className="absolute top-[1.125rem] -bottom-2 left-[0.4375rem] border-l-2 border-dotted border-muted-foreground/50"
							/>
						)}
						<span className="sr-only">{last ? "To " : "From "}</span>
						<span className="min-w-0 break-words">
							{stop.length ? <PreviewStop parts={stop} /> : EMPTY}
						</span>
					</span>
				)
			})}
		</span>
	)
}

function PreviewStop({ parts }: { parts: LocationPart[] }) {
	const near = headlineParts(parts)
	const outer = parts.slice(near.length)
	return (
		<span className="grid min-w-0">
			<span className="min-w-0 break-words">{partsText(near)}</span>
			{outer.length ? (
				<span className="min-w-0 text-xs break-words text-muted-foreground">
					{partsText(outer)}
				</span>
			) : null}
		</span>
	)
}

export function AllocationList<TItem extends { id: string }>({
	items,
	noun,
	empty,
	render,
	onOpen,
}: {
	items: TItem[]
	noun: string
	empty: string
	render: (item: TItem) => {
		media?: React.ReactNode
		title: string
		badge?: React.ReactNode
		details: React.ReactNode
		allocated: Money
		whole: Money
	}
	onOpen?: (item: TItem) => void
}) {
	if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>

	return (
		<ul className="divide-y divide-border overflow-hidden rounded-lg border bg-muted/40">
			{items.map(item => {
				const row = render(item)
				const full = round2(row.allocated.amount) === round2(row.whole.amount)
				const share = row.whole.amount === 0 ? 0 : row.allocated.amount / row.whole.amount
				const foreign = !!row.allocated.currency
				const portion = full
					? `Full ${noun}`
					: `${share > 0 ? `${sharePercent(share)} ` : ""}of ${formatMoney(row.allocated.currency === row.whole.currency ? row.whole : { amount: row.whole.amount })}`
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
								{foreign && !full ? (
									<>
										{" "}
										· <span className="whitespace-nowrap">{portion}</span>
									</>
								) : null}
							</span>
						</span>
						<span className="grid shrink-0 justify-items-end gap-0.5 text-right tabular-nums">
							<span
								className={cn(
									"text-sm leading-5 font-medium whitespace-nowrap",
									classForCurrency(row.allocated.amount),
								)}
							>
								{formatMoney(row.allocated)}
							</span>
							<span className="text-xs whitespace-nowrap text-muted-foreground">
								{foreign ? formatCurrency(row.allocated.amount) : portion}
								{foreign && full ? (
									<span className="sr-only"> Full {noun}</span>
								) : null}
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
	badge?: React.ReactNode
	details: React.ReactNode
	invalid?: boolean
	removeLabel?: string
	onRemove?: () => void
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
						// biome-ignore lint/plugin: pins the remove action's icon to the card's corner (5b93e3c1), not a field gap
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
