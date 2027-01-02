"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import {
	ClearFiltersButton,
	FilterCount,
	filterControlClass,
	filterLabel,
} from "@/components/table/filter-controls"
import { Button } from "@/components/ui/button"
import { PortalContainer } from "@/components/ui/portal-container"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"

// Matches Tailwind's @6xl/page container query (--container-6xl: 72rem).
const DOCKED_REM = 72
const STORAGE_KEY = "filter-sidebar"

export type ListFilters = {
	count: number
	/** The active filters in words, one for each that `count` counts. */
	active: { name: string; value: string; onReset: () => void }[]
	controls: React.ReactNode
	onClear: () => void
}

/** Keeps the filters that hold a value, in the order given. */
export const shownFilters = (
	filters: { name: string; value: string | null; onReset: () => void }[],
): ListFilters["active"] =>
	filters.flatMap(({ name, value, onReset }) => (value ? [{ name, value, onReset }] : []))

function useFilterSidebar() {
	const layout = useRef<HTMLDivElement>(null)
	// Null until measured: the server's HTML leaves the choice to the container query.
	const [docked, setDocked] = useState<boolean | null>(null)
	const [isRailOpen, setIsRailOpen] = useState(true)
	const [isSheetOpen, setIsSheetOpen] = useState(false)

	useLayoutEffect(() => {
		const element = layout.current
		if (!element) return
		setIsRailOpen(localStorage.getItem(STORAGE_KEY) !== "closed")
		const measure = () => {
			const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
			const fits = element.clientWidth >= DOCKED_REM * (root || 16)
			setDocked(fits)
			if (fits) setIsSheetOpen(false)
		}
		measure()
		const observer = new ResizeObserver(measure)
		observer.observe(element)
		return () => observer.disconnect()
	}, [])

	const setIsOpen = (isOpen: boolean) => {
		if (!docked) return setIsSheetOpen(isOpen)
		setIsRailOpen(isOpen)
		localStorage.setItem(STORAGE_KEY, isOpen ? "open" : "closed")
	}

	return {
		layout,
		docked,
		isOpen: docked === false ? isSheetOpen : isRailOpen,
		setIsOpen,
	}
}

/** A list with its filters in a rail on its right, or in a sheet where the rail has no room. */
export default function FilterSidebar({
	filters: { count, active, controls, onClear },
	toolbar,
	children,
}: {
	filters: ListFilters
	toolbar: (filtersButton: React.ReactNode) => React.ReactNode
	children: React.ReactNode
}) {
	const isMobile = useIsMobile()
	const { layout, docked, isOpen, setIsOpen } = useFilterSidebar()
	const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
	const button = useRef<HTMLButtonElement>(null)

	const header = (title: React.ReactNode, close: () => void) => (
		<div className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4">
			{title}
			<FilterCount count={count} />
			<div className="ml-auto flex items-center gap-1">
				<ClearFiltersButton disabled={!count} onClear={onClear} />
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="max-md:size-9"
					aria-label="Close filters"
					onClick={close}
				>
					<IconifyIcon icon="lucide:x" />
				</Button>
			</div>
		</div>
	)
	const body = (
		<div
			data-filter-panel
			tabIndex={-1}
			className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] outline-none"
		>
			{controls}
		</div>
	)

	return (
		<div ref={layout} className="flex min-w-0 flex-col gap-4">
			{toolbar(
				<Button
					ref={button}
					type="button"
					variant="outline"
					className={filterControlClass(count > 0)}
					aria-expanded={isOpen}
					onClick={() => setIsOpen(!isOpen)}
				>
					<IconifyIcon icon="lucide:list-filter" /> Filters
					<FilterCount count={count} />
				</Button>,
			)}
			<div className="flex min-w-0 items-start gap-6">
				<div className="flex min-w-0 flex-1 flex-col gap-4">
					{active.length && (docked === false || (docked && !isOpen)) ? (
						<ActiveFilters
							active={active}
							onClear={onClear}
							onEmpty={() => button.current?.focus()}
						/>
					) : null}
					{children}
				</div>
				{docked !== false && isOpen ? (
					<aside
						aria-label="Filters"
						className="sticky top-4 hidden max-h-[calc(100svh-2rem)] w-68 shrink-0 flex-col overflow-hidden rounded-xl border bg-card @6xl/page:flex"
					>
						{header(<h3 className="text-sm font-medium">Filters</h3>, () => {
							button.current?.focus()
							setIsOpen(false)
						})}
						{body}
					</aside>
				) : null}
			</div>

			<Sheet open={docked === false && isOpen} onOpenChange={setIsOpen}>
				<SheetContent
					ref={setSheet}
					side={isMobile ? "bottom" : "right"}
					showCloseButton={false}
					overlayClassName="supports-backdrop-filter:backdrop-blur-xs"
					className="data-[side=bottom]:max-h-[85svh] data-[side=bottom]:rounded-t-xl md:data-[side=right]:w-80"
					aria-describedby={undefined}
					onEscapeKeyDown={event => {
						if (
							sheet?.querySelector(
								'[data-slot="popover-content"][data-open], [data-slot="select-content"][data-open]',
							)
						)
							event.preventDefault()
					}}
					onCloseAutoFocus={event => {
						event.preventDefault()
						button.current?.focus()
					}}
				>
					<PortalContainer value={sheet}>
						{header(<SheetTitle>Filters</SheetTitle>, () => setIsOpen(false))}
						{body}
					</PortalContainer>
				</SheetContent>
			</Sheet>
		</div>
	)
}

function ActiveFilters({
	active,
	onClear,
	onEmpty,
}: {
	active: ListFilters["active"]
	onClear: () => void
	onEmpty: () => void
}) {
	const list = useRef<HTMLUListElement>(null)

	return (
		<div className="flex flex-wrap items-center gap-1.5">
			<ul ref={list} aria-label="Active filters" className="contents">
				{active.map(({ name, value, onReset }, index) => (
					<li
						key={`${name} ${value}`}
						className={cn(
							"flex h-7 max-w-full min-w-0 items-center gap-1 rounded-full border pr-1 pl-2.5 text-xs",
							filterControlClass(true),
						)}
					>
						<span className="max-w-64 truncate" title={value}>
							<span className="font-normal text-muted-foreground">
								{filterLabel(name)}:
							</span>{" "}
							{value}
						</span>
						<button
							type="button"
							aria-label={`Reset ${name} filter`}
							className="relative grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors duration-150 ease-out after:absolute after:-inset-2 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={() => {
								const buttons = list.current?.querySelectorAll("button")
								const next = buttons?.[index + 1] ?? buttons?.[index - 1]
								if (next) next.focus()
								else onEmpty()
								onReset()
							}}
						>
							<IconifyIcon icon="lucide:x" className="size-3.5" />
						</button>
					</li>
				))}
			</ul>
			<ClearFiltersButton
				onClear={() => {
					onEmpty()
					onClear()
				}}
			/>
		</div>
	)
}
