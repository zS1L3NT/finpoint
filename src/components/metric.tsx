import Link from "next/link"
import Sparkline from "@/components/charts/sparkline"
import { UiIcon as IconifyIcon } from "@/components/icon"
import ValueSwap from "@/components/value-swap"
import { cn } from "@/lib/utils"

export type Delta = { text: string; good: boolean }

/** Stat tiles shared by the dashboard and detail pages: hairline-separated cells. */
export function MetricGrid({
	className,
	children,
}: {
	className?: string
	children: React.ReactNode
}) {
	return (
		<div
			className={cn(
				"grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4",
				className,
			)}
		>
			{children}
		</div>
	)
}

export function Metric({
	icon,
	label,
	value,
	detail,
	tone = "neutral",
	delta,
	spark,
	sparkColor,
	sparkPeriod,
	href,
}: {
	icon: string
	label: string
	value: string
	detail?: string
	tone?: "positive" | "negative" | "neutral"
	delta?: Delta
	spark?: number[]
	sparkColor?: string
	/** What each sparkline point covers, when not the whole month (e.g. "days 1–8"). */
	sparkPeriod?: string
	/** Makes the whole tile a link, e.g. to the Records behind its value. */
	href?: string
}) {
	return (
		<div
			className={cn(
				"relative grid min-h-24 min-w-0 content-start bg-card p-3 sm:p-4",
				tone !== "neutral" &&
					"before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:content-['']",
				tone === "positive" && "before:bg-creative",
				tone === "negative" && "before:bg-red-500",
				// The grid's hairlines are its background showing through, so the tint stays opaque.
				href &&
					"transition-colors duration-150 ease-out has-[>a:hover]:bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))] has-[>a:active]:bg-muted",
			)}
		>
			{/* Stretched over the tile, so the whole tile opens it while its text stays plain. */}
			{href ? (
				<Link
					href={href}
					scroll={false}
					aria-label={`View ${label} Records`}
					className="absolute inset-0 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				/>
			) : null}
			{/* min-h matches the delta chip, so tiles with and without one keep values level. */}
			<div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-muted-foreground">
				<span className="hidden size-7 place-items-center rounded-lg border bg-background text-foreground shadow-xs sm:grid">
					<IconifyIcon icon={icon} className="size-3.5" />
				</span>
				{label}
				{delta ? (
					<span
						title={delta.good ? "Better than average" : "Worse than average"}
						className={cn(
							"ml-auto rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap tabular-nums",
							delta.good
								? "bg-creative/10 text-creative"
								: "bg-red-500/10 text-red-700 dark:text-red-400",
						)}
					>
						<ValueSwap value={delta.text} />
					</span>
				) : null}
			</div>
			<div className="mt-3 flex items-end justify-between gap-3">
				<div className="min-w-0">
					<p
						className={cn(
							"text-lg font-semibold tracking-tight tabular-nums sm:text-xl",
							tone === "positive" && "text-creative",
							tone === "negative" && "text-red-700 dark:text-red-400",
						)}
					>
						<ValueSwap value={value} />
					</p>
					{detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}
				</div>
				{spark && spark.length > 1 ? (
					<Sparkline
						values={spark}
						color={sparkColor}
						label={`${label}, ${sparkPeriod ? `${sparkPeriod} of each of ` : ""}the last ${spark.length} months`}
						className="mb-1 hidden shrink-0 text-muted-foreground xl:block"
					/>
				) : null}
			</div>
		</div>
	)
}
