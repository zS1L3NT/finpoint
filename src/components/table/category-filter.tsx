import { memo, useCallback, useMemo, useRef } from "react"
import Icon, { UiIcon as IconifyIcon } from "@/components/icon"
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
import { cn } from "@/lib/utils"
import type { CategoryWithChildren } from "@/types"

export default function CategoryFilter({
	categories,
	selectedIds,
	onChange,
}: {
	categories: CategoryWithChildren[]
	selectedIds: string[]
	onChange: (ids: string[]) => void
}) {
	const categoriesFlat = useMemo(
		() => categories.flatMap(category => [category, ...category.children]),
		[categories],
	)
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
	const latestRef = useRef({ selectedIds, onChange })
	latestRef.current = { selectedIds, onChange }

	const toggle = useCallback((id: string) => {
		const { selectedIds: current, onChange: update } = latestRef.current
		update(
			current.includes(id)
				? current.filter(selectedId => selectedId !== id)
				: [...current, id],
		)
	}, [])

	return (
		<FilterField name="Category" active={!!selectedIds.length} onClear={() => onChange([])}>
			<Popover>
				<PopoverTrigger
					render={
						<Button
							type="button"
							variant="outline"
							className={cn(
								"grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] items-center",
								filterControlClass(!!selectedIds.length),
							)}
						/>
					}
				>
					<IconifyIcon icon="lucide:tags" className="justify-self-start" />
					<span className="truncate text-left">
						{selectedIds.length
							? `${selectedIds.length} ${selectedIds.length === 1 ? "Category" : "Categories"}`
							: "Any Category"}
					</span>
					<IconifyIcon
						icon="lucide:chevron-down"
						data-filter-chevron
						className="justify-self-end"
					/>
				</PopoverTrigger>
				{/* Fixed, as comboboxes are: the list scrolls its first option into view as it mounts,
				    which scrolls the page too while the popup is still unplaced in the document. */}
				<PopoverContent
					align="start"
					positionMethod="fixed"
					variant="filter"
					className="w-[calc(100vw-2rem)] overflow-hidden sm:w-72"
				>
					<Command
						filter={(value, search) =>
							value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
						}
					>
						<div className="relative">
							<CommandInput
								placeholder="Search Categories..."
								className={selectedIds.length ? "pr-6" : undefined}
							/>
							{selectedIds.length ? (
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									className="absolute top-2.5 right-2.5 z-10 pointer-coarse:top-3"
									aria-label="Clear Categories"
									onClick={() => onChange([])}
								>
									<IconifyIcon icon="lucide:x" />
								</Button>
							) : null}
						</div>
						<CommandList>
							<CommandEmpty>No Categories found.</CommandEmpty>
							<CommandGroup>
								{categoriesFlat.map(category => (
									<CategoryFilterItem
										key={category.id}
										category={category}
										checked={selectedSet.has(category.id)}
										onToggle={toggle}
									/>
								))}
							</CommandGroup>
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</FilterField>
	)
}

const CategoryFilterItem = memo(function CategoryFilterItem({
	category,
	checked,
	onToggle,
}: {
	category: CategoryWithChildren["children"][number] | CategoryWithChildren
	checked: boolean
	onToggle: (id: string) => void
}) {
	return (
		<CommandItem
			value={category.name}
			data-checked={checked}
			variant="filter"
			onSelect={() => onToggle(category.id)}
		>
			<div
				className={cn(
					"flex min-w-0 items-center gap-1",
					category.parent_category_id ? "pl-2" : null,
				)}
			>
				<Icon {...category} size={10} />
				<span className="truncate">{category.name}</span>
			</div>
		</CommandItem>
	)
})
