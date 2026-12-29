import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { filterControlClass } from "@/components/table/filter-bar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { cn } from "@/lib/utils"

const PAGE = 40

export default function SearchSheetShell<T extends { id: string }, F extends object>({
	title,
	description,
	searchLabel,
	placeholder,
	empty,
	isOpen,
	setIsOpen,
	filters,
	read,
	search,
	isMatch,
	hiddenIds,
	widen,
	renderRow,
	footer,
	trigger,
}: {
	title: string
	/** Receives how many rows exactly match the target amount; null when there is nothing to say. */
	description: (matches: number) => React.ReactNode
	searchLabel: string
	placeholder: string
	empty: string
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	filters: F
	read: (filters: F) => Promise<T[]>
	search: (rows: T[], query: string) => T[]
	isMatch: (row: T) => boolean
	hiddenIds?: string[]
	widen?: {
		icon: string
		label: string
		short: string
		empty: string
		pressed: boolean
		onToggle: () => void
	}
	renderRow: (row: T, match: boolean) => React.ReactNode
	footer?: React.ReactNode
	trigger?: React.ReactNode
}) {
	const [query, setQuery] = useState("")
	const deferredQuery = useDeferredList(query)
	const [limit, setLimit] = useState(PAGE)
	const [epoch, setEpoch] = useState(0)
	useEffect(() => {
		if (!isOpen) {
			setEpoch(value => value + 1)
			setQuery("")
			setLimit(PAGE)
		}
	}, [isOpen])
	const filtersKey = JSON.stringify(filters)
	const data = useLiveQuery(async () => {
		if (!isOpen) return null
		return { epoch, key: filtersKey, rows: await read(filters) }
	}, [isOpen, epoch, filtersKey])
	const ready =
		isOpen && data !== undefined && data !== null && data.epoch === epoch ? data : undefined
	const stale = ready !== undefined && (deferredQuery !== query || ready.key !== filtersKey)

	const remaining =
		ready && search(ready.rows, deferredQuery).filter(row => !hiddenIds?.includes(row.id))
	const sorted = remaining && [
		...remaining.filter(isMatch),
		...remaining.filter(row => !isMatch(row)),
	]
	const visible = sorted?.slice(0, limit) ?? []
	const matches = sorted?.filter(isMatch).length ?? 0
	const details = description(matches)

	return (
		<Sheet open={isOpen} onOpenChange={setIsOpen}>
			{trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
			<SheetContent
				side="right"
				className="gap-0 md:data-[side=right]:max-w-xl"
				{...(details ? {} : { "aria-describedby": undefined })}
			>
				<SheetHeader className="gap-1 border-b p-4 pr-12 md:px-6">
					<SheetTitle className="text-base">{title}</SheetTitle>
					{details ? <SheetDescription>{details}</SheetDescription> : null}
				</SheetHeader>

				<div className="flex items-center gap-2 border-b px-4 py-3 md:px-6">
					<div className="relative flex-1">
						<IconifyIcon
							icon="lucide:search"
							className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
						/>
						<Input
							type="search"
							data-search-input
							autoFocus
							aria-label={searchLabel}
							placeholder={placeholder}
							className="pl-8"
							value={query}
							onChange={event => {
								setQuery(event.target.value)
								setLimit(PAGE)
							}}
						/>
					</div>
					{widen ? (
						<Button
							type="button"
							variant="outline"
							className={cn("pointer-coarse:h-9", filterControlClass(widen.pressed))}
							aria-pressed={widen.pressed}
							onClick={widen.onToggle}
						>
							<IconifyIcon icon={widen.icon} data-icon="inline-start" />
							<span className="hidden sm:inline">{widen.label}</span>
							<span className="sm:hidden">{widen.short}</span>
						</Button>
					) : null}
				</div>

				<div
					className={cn(
						"flex-1 overflow-y-auto overscroll-contain transition-opacity duration-150 ease-out",
						stale && "opacity-70",
					)}
				>
					{sorted === undefined ? null : visible.length === 0 ? (
						<div className="grid place-items-center gap-2 px-6 py-16 text-center text-sm text-muted-foreground">
							<IconifyIcon icon="lucide:search-x" className="size-6" />
							{empty}
							{widen && !widen.pressed ? (
								<Button variant="link" size="sm" onClick={widen.onToggle}>
									{widen.empty}
								</Button>
							) : null}
						</div>
					) : (
						<ul className="grid gap-px p-2">
							{visible.map(row => (
								<li key={row.id}>{renderRow(row, isMatch(row))}</li>
							))}
							{sorted.length > visible.length ? (
								<li className="p-2">
									<Button
										variant="ghost"
										className="w-full"
										onClick={() => setLimit(value => value + PAGE)}
									>
										Show more ({sorted.length - visible.length} left)
									</Button>
								</li>
							) : null}
						</ul>
					)}
				</div>

				{footer}
			</SheetContent>
		</Sheet>
	)
}
