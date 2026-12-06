import { UiIcon as IconifyIcon } from "@/components/icon"
import { filterControlClass } from "@/components/table/filter-bar"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export default function PaginationHeader({
	query,
	onQueryChange,
	pageSize,
	onPageSizeChange,
	searchPlaceholder,
	filters,
	tools,
	actions,
	className,
}: {
	query: string
	onQueryChange: (value: string) => void
	pageSize: string
	onPageSizeChange: (value: string) => void
	searchPlaceholder: string
	filters?: React.ReactNode
	/** Controls that act on the list itself, kept beside the search rather than with `actions`. */
	tools?: React.ReactNode
	actions?: React.ReactNode
	className?: string
}) {
	return (
		<div className={cn("flex flex-col gap-4", className)}>
			<div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center md:justify-between">
				<div className="flex w-full min-w-0 items-center gap-2 md:w-auto">
					<div className="relative w-full md:w-sm">
						<IconifyIcon
							icon="lucide:search"
							className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							type="search"
							aria-label={searchPlaceholder.replace(/\.+$/, "")}
							className={cn("pl-8", filterControlClass(!!query))}
							placeholder={searchPlaceholder}
							value={query}
							onChange={e => onQueryChange(e.target.value)}
						/>
					</div>
					{tools}
				</div>

				{actions ? (
					<div className="flex flex-col gap-2 sm:flex-row md:items-center md:justify-end">
						{actions}
					</div>
				) : null}
			</div>

			{filters ? <div className="min-w-0">{filters}</div> : null}
		</div>
	)
}
