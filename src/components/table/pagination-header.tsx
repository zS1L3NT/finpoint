import UrlSearchInput from "@/components/form/url-search-input"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { filterControlClass } from "@/components/table/filter-bar"
import { cn } from "@/lib/utils"

export default function PaginationHeader({
	query,
	onQueryChange,
	searchPlaceholder,
	filters,
	actions,
	className,
}: {
	query: string
	onQueryChange: (value: string) => void
	searchPlaceholder: string
	filters?: React.ReactNode
	actions?: React.ReactNode
	className?: string
}) {
	return (
		<div className={cn("flex flex-col gap-4", className)}>
			<div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center md:justify-between">
				<div className="relative w-full md:w-sm">
					<IconifyIcon
						icon="lucide:search"
						className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
					/>
					<UrlSearchInput
						type="search"
						data-search-input
						aria-label={searchPlaceholder.replace(/\.+$/, "")}
						className={cn("pl-8", filterControlClass(!!query))}
						placeholder={searchPlaceholder}
						value={query}
						onChange={e => onQueryChange(e.target.value)}
					/>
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
