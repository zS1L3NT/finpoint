"use client"

import { useEffect, useId, useRef, useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { FilterSection, filterTriggerClass } from "@/components/table/filter-controls"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useIsMobile } from "@/hooks/use-mobile"
import { baseCurrency, currencySymbol } from "@/lib/currencies"
import { cn, formatCurrency } from "@/lib/utils"

type AmountRange = { min: string | null; max: string | null }
type Draft = {
	direction: "paid" | "received" | "both"
	comparison: "least" | "most" | "exact" | "between"
	from: string
	to: string
}

const COMPARISONS: { value: Draft["comparison"]; label: string }[] = [
	{ value: "least", label: "At least" },
	{ value: "most", label: "At most" },
	{ value: "exact", label: "Exactly" },
	{ value: "between", label: "Between" },
]

function readRange(value: AmountRange): Draft {
	const min = value.min === null ? null : Number(value.min)
	const max = value.max === null ? null : Number(value.max)
	if (min === null && max === null) {
		return { direction: "paid", comparison: "least", from: "", to: "" }
	}
	if (min === 0 && max === 0) {
		return { direction: "paid", comparison: "exact", from: "0", to: "" }
	}
	if ((max !== null && max < 0) || (min !== null && min > 0)) {
		const paid = max !== null && max < 0
		const from = Math.abs(Number(paid ? max : min))
		const upper = paid ? min : max
		const to = upper === null ? null : Math.abs(upper)
		return {
			direction: paid ? "paid" : "received",
			comparison:
				from === to ? "exact" : to === null ? "least" : from === 0.01 ? "most" : "between",
			from: `${from === 0.01 && to !== null && from !== to ? to : from}`,
			to: to === null ? "" : `${to}`,
		}
	}
	return {
		direction: "both",
		comparison: "between",
		from: min === null ? "" : `${Math.abs(min)}`,
		to: max === null ? "" : `${Math.abs(max)}`,
	}
}

function upperBound(draft: Draft) {
	if (draft.comparison === "least") return null
	return Number(draft.comparison === "between" ? draft.to : draft.from)
}

/** The chosen amounts in words, such as "Paid ≥ $50.00"; null when none are. */
export function describeAmounts(value: AmountRange) {
	if (value.min === null && value.max === null) return null
	const draft = readRange(value)
	if (draft.direction !== "both" && upperBound(draft) === 0) return `Exactly ${formatCurrency(0)}`
	const from = formatCurrency(Number(draft.from))
	const to = formatCurrency(Number(draft.to))
	if (draft.direction === "both") {
		return `Paid${draft.from ? ` ≤ ${from}` : ""} · Received${draft.to ? ` ≤ ${to}` : ""}`
	}
	const direction = draft.direction === "paid" ? "Paid" : "Received"
	return `${direction} ${draft.comparison === "between" ? `${from} - ${to}` : `${{ least: "≥", most: "≤", exact: "=" }[draft.comparison]} ${from}`}`
}

export default function AmountFilter({
	value,
	onChange,
}: {
	value: AmountRange
	onChange: (value: AmountRange) => void
}) {
	const id = useId()
	const isMobile = useIsMobile()
	const [open, setOpen] = useState(false)
	const [draft, setDraft] = useState(() => readRange(value))
	const text = describeAmounts(value)
	const trigger = useRef<HTMLButtonElement>(null)
	const inline = useRef<HTMLDivElement>(null)
	useEffect(() => {
		if (open) inline.current?.scrollIntoView({ block: "nearest" })
	}, [open])
	const both = draft.direction === "both"
	const range = both || draft.comparison === "between"
	const valid = [draft.from, ...(range ? [draft.to] : [])].every(
		amount =>
			(both && amount === "") ||
			(/^\d*(?:\.\d{1,2})?$/.test(amount) &&
				amount !== "" &&
				Number.isFinite(Number(amount))),
	)
	const reversed =
		!both && range && !!draft.from && !!draft.to && Number(draft.from) > Number(draft.to)

	const changeOpen = (next: boolean) => {
		if (next) setDraft(readRange(value))
		setOpen(next)
	}
	const changeAmount = (field: "from" | "to", amount: string) => {
		if (/^\d*(?:\.\d{0,2})?$/.test(amount)) setDraft({ ...draft, [field]: amount })
	}
	const close = () => {
		setOpen(false)
		trigger.current?.focus()
	}
	const apply = () => {
		if (!valid || reversed) return
		if (both) {
			onChange({
				min: draft.from ? `${-Number(draft.from)}` : null,
				max: draft.to ? `${Number(draft.to)}` : null,
			})
		} else if (upperBound(draft) === 0) {
			onChange({ min: "0", max: "0" })
		} else {
			const from = `${Math.max(0.01, Number(draft.from))}`
			const to = `${Number(draft.to)}`
			const min = draft.comparison === "most" ? "0.01" : from
			const max =
				draft.comparison === "least"
					? null
					: draft.comparison === "between"
						? to
						: `${Number(draft.from)}`
			onChange(
				draft.direction === "paid"
					? { min: max === null ? null : `${-Number(max)}`, max: `${-Number(min)}` }
					: { min, max },
			)
		}
		close()
	}
	const clear = () => {
		onChange({ min: null, max: null })
		close()
	}

	const triggerContent = (
		<>
			<IconifyIcon icon="lucide:dollar-sign" className="justify-self-start" />
			<span className="truncate text-left" title={text ?? undefined}>
				{text ?? "Any amount"}
			</span>
			<IconifyIcon
				icon="lucide:chevron-down"
				className="justify-self-end text-muted-foreground"
			/>
		</>
	)
	const form = (
		<form
			onSubmit={event => {
				event.preventDefault()
				apply()
			}}
		>
			<FieldGroup className="gap-3 px-3 py-3">
				<Field>
					<FieldLabel id={`${id}-direction`}>Money</FieldLabel>
					<ToggleGroup
						type="single"
						value={draft.direction}
						aria-labelledby={`${id}-direction`}
						className="w-full"
						onValueChange={direction => {
							if (direction === "paid" || direction === "received")
								setDraft({ ...draft, direction })
						}}
					>
						<ToggleGroupItem value="paid" className="flex-1">
							Paid
						</ToggleGroupItem>
						<ToggleGroupItem value="received" className="flex-1">
							Received
						</ToggleGroupItem>
						{both ? (
							<ToggleGroupItem value="both" className="flex-1">
								Both
							</ToggleGroupItem>
						) : null}
					</ToggleGroup>
				</Field>
				{!both ? (
					// Inline chips, not a nested dropdown: a second popup inside the
					// popover fought the on-screen keyboard on mobile.
					<Field>
						<FieldLabel id={`${id}-comparison`}>Amount</FieldLabel>
						<ToggleGroup
							type="single"
							value={draft.comparison}
							aria-labelledby={`${id}-comparison`}
							className="grid w-full grid-cols-4"
							onValueChange={comparison => {
								if (comparison)
									setDraft({
										...draft,
										comparison: comparison as Draft["comparison"],
									})
							}}
						>
							{COMPARISONS.map(item => (
								<ToggleGroupItem
									key={item.value}
									value={item.value}
									className="px-1 text-xs"
								>
									{item.label}
								</ToggleGroupItem>
							))}
						</ToggleGroup>
					</Field>
				) : null}
				<FieldGroup className={cn("gap-2.5", range && "grid grid-cols-2")}>
					{(range ? (["from", "to"] as const) : (["from"] as const)).map(field => (
						<Field key={field} data-invalid={reversed}>
							<FieldLabel htmlFor={`${id}-${field}`}>
								{both
									? field === "from"
										? "Paid up to"
										: "Received up to"
									: range
										? field === "from"
											? "From"
											: "To"
										: "Value"}
							</FieldLabel>
							<InputGroup>
								<InputGroupAddon>{currencySymbol(baseCurrency())}</InputGroupAddon>
								<InputGroupInput
									id={`${id}-${field}`}
									type="text"
									inputMode="decimal"
									placeholder={both ? "Any amount" : "50.00"}
									value={draft[field]}
									aria-invalid={reversed}
									aria-describedby={reversed ? `${id}-error` : undefined}
									onChange={event => changeAmount(field, event.target.value)}
								/>
							</InputGroup>
						</Field>
					))}
				</FieldGroup>
				{reversed ? (
					<p id={`${id}-error`} role="alert" className="text-xs text-destructive">
						The second amount must be at least the first.
					</p>
				) : both || upperBound(draft) === 0 ? (
					<p className="text-xs text-muted-foreground">
						{both
							? "Leave either blank for no limit."
							: `Shows only ${formatCurrency(0)} amounts.`}
					</p>
				) : null}
			</FieldGroup>
			<Separator />
			<div className="flex items-center justify-between gap-2 px-3 py-2">
				<Button type="button" variant="ghost" disabled={text === null} onClick={clear}>
					Clear
				</Button>
				<Button type="submit" disabled={!valid || reversed}>
					Apply
				</Button>
			</div>
		</form>
	)

	return (
		<FilterSection
			name="amount"
			active={text !== null}
			onReset={() => onChange({ min: null, max: null })}
		>
			{isMobile ? (
				// Inside the filter sheet, never a second sheet over it: an anchored popover jumps
				// around when the on-screen keyboard resizes the viewport.
				<div ref={inline} className="flex flex-col gap-2">
					<Button
						ref={trigger}
						type="button"
						variant="outline"
						className={filterTriggerClass(text !== null)}
						aria-expanded={open}
						onClick={() => changeOpen(!open)}
					>
						{triggerContent}
					</Button>
					{open ? <div className="rounded-xl border">{form}</div> : null}
				</div>
			) : (
				<Popover open={open} onOpenChange={changeOpen}>
					<PopoverTrigger
						ref={trigger}
						render={
							<Button
								type="button"
								variant="outline"
								className={filterTriggerClass(text !== null)}
							/>
						}
					>
						{triggerContent}
					</PopoverTrigger>
					<PopoverContent
						align="start"
						variant="filter"
						className="w-[min(20rem,calc(100vw-1rem))] overflow-hidden"
					>
						{form}
					</PopoverContent>
				</Popover>
			)}
		</FilterSection>
	)
}
