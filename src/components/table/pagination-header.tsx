import UrlSearchInput from "@/components/form/url-search-input"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { filterControlClass } from "@/components/table/filter-controls"
import { cn } from "@/lib/utils"

export default function PaginationHeader({
	query,
	onQueryChange,
	searchPlaceholder,
	filtersButton,
	actions,
}: {
	query: string
	onQueryChange: (value: string) => void
	searchPlaceholder: string
	filtersButton?: React.ReactNode
	actions?: React.ReactNode
}) {
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-2 md:flex-nowrap md:justify-between">
			<div className="relative min-w-0 flex-1 md:max-w-sm">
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

			{filtersButton || actions ? (
				<div className="contents md:flex md:items-center md:gap-2">
					{filtersButton}
					{actions ? (
						<div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
							{actions}
						</div>
					) : null}
				</div>
			) : null}
		</div>
	)
}
