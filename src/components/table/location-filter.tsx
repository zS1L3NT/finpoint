import { useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { FilterField, filterControlClass } from "@/components/table/filter-bar"
import { Button } from "@/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { LOCATION_TYPE_ICONS } from "@/lib/locations"
import { cn } from "@/lib/utils"
import type { LocationTreeNode, listLocationTree } from "@/logic/locations"

export type LocationTree = Awaited<ReturnType<typeof listLocationTree>>

/** A row of the Location filter, as browsed or searched. */
type LocationRow = { node: LocationTreeNode; depth: number; branch: boolean; dim: boolean }

/**
 * Locations as one tree, every row shaped alike: the default country's places first (its name and
 * default city are hidden, as everywhere), then everywhere else. Searching keeps each match under
 * its parents and lists everything inside it; searching the default's own name lists its places.
 */
export default function LocationFilter({
	tree,
	selected,
	onChange,
}: {
	tree: LocationTree
	selected: string | null
	onChange: (location: string | null) => void
}) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
	const needle = search.trim().toLowerCase()
	const selectedNode = tree.nodes.find(node => node.id === selected)

	// Hidden levels lift their children into their place.
	const byParent = new Map<string | null, LocationTreeNode[]>()
	for (const node of tree.nodes)
		byParent.set(node.parent_id, [...(byParent.get(node.parent_id) ?? []), node])
	const shownChildren = (id: string | null): LocationTreeNode[] =>
		(byParent.get(id) ?? []).flatMap(node => (node.hidden ? shownChildren(node.id) : [node]))
	const homeNode = tree.nodes.find(node => node.id === (tree.home.country ?? tree.home.city))
	const homeRoots = homeNode ? shownChildren(homeNode.id) : []
	const otherRoots = shownChildren(null).filter(node => !homeRoots.includes(node))
	const sections = [
		...(homeNode ? [{ label: homeNode.name, roots: homeRoots, home: homeNode }] : []),
		{
			label: otherRoots.every(node => node.type === "country")
				? "Other countries"
				: "Elsewhere",
			roots: otherRoots,
			home: null,
		},
	].filter(section => section.roots.length || section.home)

	const matches = (node: LocationTreeNode) => node.name.toLowerCase().includes(needle)
	const hasMatch = (node: LocationTreeNode): boolean =>
		matches(node) || shownChildren(node.id).some(hasMatch)
	// Inside a match, every row shows: filtering by a place includes everything in it.
	const rowsOf = (roots: LocationTreeNode[], depth: number, within = false): LocationRow[] =>
		roots.flatMap(node => {
			const children = shownChildren(node.id)
			const found = within || (!!needle && matches(node))
			if (needle && !found && !hasMatch(node)) return []
			const expanded = needle ? found || children.some(hasMatch) : !collapsed.has(node.id)
			return [
				{ node, depth, branch: children.length > 0, dim: !!needle && !found },
				...(expanded ? rowsOf(children, depth + 1, found) : []),
			]
		})
	const sectionRows = sections.map(section => {
		// The default's own name finds it, with all of its places beneath.
		if (needle && section.home && matches(section.home))
			return {
				...section,
				rows: [
					{ node: section.home, depth: 0, branch: true, dim: false },
					...rowsOf(section.roots, 1, true),
				],
			}
		return { ...section, rows: rowsOf(section.roots, 0) }
	})
	const empty = sectionRows.every(section => !section.rows.length)

	const toggleBranch = (id: string) =>
		setCollapsed(current => {
			const next = new Set(current)
			if (next.has(id)) next.delete(id)
			else next.add(id)
			return next
		})
	const pick = (id: string | null) => {
		onChange(id === selected ? null : id)
		setOpen(false)
		setSearch("")
	}

	return (
		<FilterField name="Location" active={!!selected} onClear={() => onChange(null)}>
			<Popover
				open={open}
				onOpenChange={next => {
					setOpen(next)
					if (!next) setSearch("")
				}}
			>
				<PopoverTrigger
					render={
						<Button
							type="button"
							variant="outline"
							className={cn(
								"grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] items-center",
								filterControlClass(!!selected),
							)}
						/>
					}
				>
					<IconifyIcon
						icon={
							selectedNode ? LOCATION_TYPE_ICONS[selectedNode.type] : "lucide:map-pin"
						}
						className="justify-self-start"
					/>
					<span className="truncate text-left" title={selectedNode?.text}>
						{selectedNode?.name ?? "Any Location"}
					</span>
					<IconifyIcon
						icon="lucide:chevron-down"
						data-filter-chevron
						className="justify-self-end"
					/>
				</PopoverTrigger>
				<PopoverContent
					align="start"
					variant="filter"
					className="w-[calc(100vw-2rem)] overflow-hidden sm:w-80"
				>
					<Command shouldFilter={false}>
						<div className="relative">
							<CommandInput
								placeholder="Search Locations..."
								value={search}
								onValueChange={setSearch}
								className={selected ? "pr-6" : undefined}
							/>
							{selected ? (
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									className="absolute top-2.5 right-2.5 z-10"
									aria-label="Clear Location"
									onClick={() => pick(null)}
								>
									<IconifyIcon icon="lucide:x" />
								</Button>
							) : null}
						</div>
						<CommandList>
							{empty ? (
								<CommandEmpty>No Locations found.</CommandEmpty>
							) : (
								sectionRows.map(section =>
									section.rows.length ? (
										<CommandGroup key={section.label} heading={section.label}>
											{section.rows.map(row => (
												<LocationFilterRow
													key={row.node.id}
													row={row}
													checked={row.node.id === selected}
													collapsed={
														!needle && collapsed.has(row.node.id)
													}
													onToggle={needle ? undefined : toggleBranch}
													onSelect={() => pick(row.node.id)}
												/>
											))}
										</CommandGroup>
									) : null,
								)
							)}
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</FilterField>
	)
}

function LocationFilterRow({
	row: { node, depth, branch, dim },
	checked,
	collapsed,
	onToggle,
	onSelect,
}: {
	row: LocationRow
	checked: boolean
	collapsed: boolean
	/** Unset while searching, when every branch with a match stays open. */
	onToggle?: (id: string) => void
	onSelect: () => void
}) {
	return (
		<CommandItem value={node.id} data-checked={checked} variant="filter" onSelect={onSelect}>
			<span
				className="flex min-w-0 flex-1 items-center gap-1.5"
				style={{ paddingLeft: `${depth}rem` }}
				title={node.text}
			>
				{branch && onToggle ? (
					<button
						type="button"
						aria-label={`${collapsed ? "Expand" : "Collapse"} ${node.name}`}
						aria-expanded={!collapsed}
						className="grid size-4 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground transition-colors duration-150 ease-out hover:bg-muted hover:text-foreground"
						onPointerDown={event => event.stopPropagation()}
						onClick={event => {
							event.stopPropagation()
							onToggle(node.id)
						}}
					>
						<IconifyIcon
							icon="lucide:chevron-down"
							className={cn(
								"size-3 transition-transform duration-150 ease-out motion-reduce:transition-none",
								collapsed && "-rotate-90",
							)}
						/>
					</button>
				) : (
					<span aria-hidden="true" className="size-4 shrink-0" />
				)}
				<IconifyIcon
					icon={LOCATION_TYPE_ICONS[node.type]}
					aria-hidden="true"
					className="shrink-0 text-muted-foreground"
				/>
				<span className={cn("min-w-0 flex-1 truncate", dim && "text-muted-foreground")}>
					{node.name}
				</span>
				<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
					{node.count}
				</span>
			</span>
		</CommandItem>
	)
}
