import { useRef } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"

export const FILTER_CONTROL_CLASS =
	"border-border bg-input/20 text-foreground hover:bg-muted dark:bg-input/30 dark:hover:bg-muted"

const ACTIVE_FILTER_CLASS =
	"border-primary bg-primary/10 font-medium hover:bg-primary/15 dark:bg-primary/15 dark:hover:bg-primary/20"

export const filterControlClass = (active: boolean) =>
	cn(FILTER_CONTROL_CLASS, active && ACTIVE_FILTER_CLASS)

/** "status" reads Status on its section and its chip, and "Reset status filter" on its button. */
export const filterLabel = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`

export const filterTriggerClass = (active: boolean) =>
	cn(
		"grid w-full grid-cols-[1rem_minmax(0,1fr)_1rem] items-center font-normal max-md:h-9",
		filterControlClass(active),
	)

/** Resetting a filter can remove the focused button, so a control that stays takes the focus. */
const focusKept = (scope: HTMLElement | null) =>
	(
		scope?.querySelector<HTMLElement>("button:not([data-linked])") ??
		scope?.closest<HTMLElement>("[data-filter-panel]")
	)?.focus()

export function FilterSection({
	name,
	active,
	onReset,
	children,
}: {
	name: string
	active: boolean
	onReset: () => void
	children: React.ReactNode
}) {
	const controls = useRef<HTMLDivElement>(null)

	return (
		<div role="group" aria-label={filterLabel(name)} className="flex min-w-0 flex-col gap-2">
			<div className="flex h-5 items-center justify-between gap-2 text-xs">
				<span className="font-medium">{filterLabel(name)}</span>
				{active ? (
					<Button
						type="button"
						variant="ghost"
						size="xs"
						className="text-xs text-muted-foreground"
						aria-label={`Reset ${name} filter`}
						onClick={() => {
							focusKept(controls.current)
							onReset()
						}}
					>
						Reset
					</Button>
				) : null}
			</div>
			<div ref={controls} className="flex min-w-0 flex-col gap-2">
				{children}
			</div>
		</div>
	)
}

export type FilterPill = {
	value: string
	label: string
	colour?: string
	/** Offered only while a link has it on, so its pill goes once it is cleared. */
	linked?: boolean
}

export function FilterPills({
	label,
	value,
	options,
	onValueChange,
}: {
	label: string
	value: string | null
	options: FilterPill[]
	onValueChange: (value: string | null) => void
}) {
	const pills = useRef<HTMLDivElement>(null)

	return (
		<ToggleGroup
			ref={pills}
			type="single"
			aria-label={label}
			className="flex w-full flex-wrap gap-1.5 rounded-none bg-transparent p-0"
			value={value ?? ""}
			onValueChange={next => {
				if (!next && options.find(option => option.value === value)?.linked)
					focusKept(pills.current)
				onValueChange(next || null)
			}}
		>
			{options.map(option => (
				<ToggleGroupItem
					key={option.value}
					value={option.value}
					data-linked={option.linked || undefined}
					className={cn(
						"max-w-full gap-1.5 rounded-full border max-md:h-9 max-md:px-3.5",
						filterControlClass(option.value === value),
						"data-[state=on]:bg-primary/10 data-[state=on]:shadow-none dark:data-[state=on]:bg-primary/15",
					)}
				>
					{option.colour ? (
						<span
							aria-hidden="true"
							className="size-2 shrink-0 rounded-full"
							style={{ backgroundColor: option.colour }}
						/>
					) : null}
					<span className="truncate">{option.label}</span>
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	)
}

export function FilterToggle({
	label,
	value,
	options,
	onValueChange,
}: {
	label: string
	value: string | null
	options: { value: string; label: string }[]
	onValueChange: (value: string | null) => void
}) {
	return (
		<ToggleGroup
			type="single"
			aria-label={label}
			className="grid w-full grid-cols-3"
			value={value ?? "any"}
			onValueChange={next => {
				if (next) onValueChange(next === "any" ? null : next)
			}}
		>
			{[{ value: "any", label: "Any" }, ...options].map(option => (
				<ToggleGroupItem
					key={option.value}
					value={option.value}
					className={cn(
						"border border-transparent px-1 max-md:h-9",
						option.value === value && "border-primary",
					)}
				>
					{option.label}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	)
}

export function FilterSelect({
	icon,
	label,
	value,
	onValueChange,
	children,
}: {
	icon: string
	label?: string
	value: string | null
	onValueChange: (value: string | null) => void
	children: React.ReactNode
}) {
	return (
		<Select
			value={value ?? "all"}
			onValueChange={next => onValueChange(next === "all" ? null : next)}
		>
			<SelectTrigger
				aria-label={label}
				className={cn(
					"w-full in-data-filter-panel:max-md:data-[size=default]:h-9",
					filterControlClass(value !== null),
				)}
			>
				<IconifyIcon icon={icon} />
				<SelectValue className="flex-1 text-left" />
			</SelectTrigger>
			<SelectContent align="start" variant="filter">
				<SelectGroup>{children}</SelectGroup>
			</SelectContent>
		</Select>
	)
}

export function ClearFiltersButton({
	disabled,
	onClear,
}: {
	disabled?: boolean
	onClear: () => void
}) {
	return (
		<Button
			type="button"
			variant="ghost"
			data-filter-clear
			className="text-muted-foreground hover:text-foreground aria-disabled:pointer-events-none aria-disabled:opacity-50"
			aria-disabled={disabled}
			onClick={() => {
				if (!disabled) onClear()
			}}
		>
			<IconifyIcon icon="lucide:list-filter-x" /> Clear
		</Button>
	)
}

export function FilterCount({ count }: { count: number }) {
	return count ? (
		<Badge variant="secondary" className="tabular-nums">
			{count}
		</Badge>
	) : null
}
