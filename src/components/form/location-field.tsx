import { useState } from "react"
import { AUTOPOPULATED_BORDER, type FieldErrorItem, FormField } from "@/components/form/field"
import { UiIcon } from "@/components/icon"
import {
	Combobox,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
} from "@/components/ui/combobox"
import { Field, FieldLabel } from "@/components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
	expandKnownLocations,
	LOCATION_TYPE_ICONS,
	type LocationPart,
	locationInputSuggestions,
	locationParts,
} from "@/lib/locations"
import { cn } from "@/lib/utils"

export type LocationInput = { location: string; to_location: string; split_location: boolean }

/** A known Location as typed, with its parts so a suggestion can show its type. */
export type LocationOption = { text: string; parts: LocationPart[] }

/** One place, or where the Record went from and to; both modes stay named on screen. */
export default function LocationField({
	id,
	label,
	value,
	placeholder,
	places,
	suggestions,
	autopopulated,
	errors,
	onChange,
}: {
	id: string
	label?: string
	value: LocationInput
	placeholder?: string
	places: LocationOption[]
	/** Location text in the order to offer it. */
	suggestions: string[]
	autopopulated?: string
	errors: { location: FieldErrorItem[]; to_location: FieldErrorItem[] }
	onChange: (value: LocationInput) => void
}) {
	const known = expandKnownLocations(suggestions)
	const types = new Map(
		places.map(place => [place.text.toLowerCase(), place.parts[0]?.type ?? "place"]),
	)
	// Switching keeps both typed values, so a flip back and forth loses nothing.
	const mode = (
		<ToggleGroup
			type="single"
			aria-label="Location format"
			value={value.split_location ? "split" : "single"}
			className="p-0.5"
			onValueChange={next => {
				if (next) onChange({ ...value, split_location: next === "split" })
			}}
		>
			<ToggleGroupItem value="single" className="h-5 px-2 text-[0.6875rem] max-sm:h-7">
				One place
			</ToggleGroupItem>
			<ToggleGroupItem
				value="split"
				aria-label="From and to"
				className="h-5 px-2 text-[0.6875rem] max-sm:h-7"
			>
				From
				<UiIcon icon="lucide:arrow-right" aria-hidden className="mx-1 size-3" />
				to
			</ToggleGroupItem>
		</ToggleGroup>
	)

	return (
		<Field>
			{label ? (
				<div className="flex items-center justify-between gap-2">
					<FieldLabel htmlFor={id}>{label}</FieldLabel>
					{mode}
				</div>
			) : (
				// Field stretches its children; this row keeps the toggle compact and as tall as an
				// input, so a side label lines up with it.
				<div className="flex min-h-8 items-center">{mode}</div>
			)}
			{value.split_location ? (
				// A move reads like its preview: a start ring joined by a dotted line to an end pin.
				<div className="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2 gap-y-2">
					<span
						aria-hidden="true"
						className="relative flex h-7 items-center justify-center self-stretch"
					>
						<span className="size-2.5 rounded-full border-2 border-muted-foreground" />
						<span className="absolute top-[1.375rem] -bottom-3 border-l-2 border-dotted border-muted-foreground/50" />
					</span>
					<PlaceInput
						id={id}
						placeholder="From"
						ariaLabel="From location"
						autopopulated={autopopulated}
						value={value.location}
						known={known}
						types={types}
						errors={errors.location}
						onChange={location => onChange({ ...value, location })}
					/>
					<span aria-hidden="true" className="flex h-7 items-center justify-center">
						<UiIcon icon="lucide:map-pin" className="size-4 text-foreground/75" />
					</span>
					<PlaceInput
						id={`${id}-to`}
						placeholder="To"
						ariaLabel="To location"
						value={value.to_location}
						known={known}
						types={types}
						errors={errors.to_location}
						onChange={to_location => onChange({ ...value, to_location })}
					/>
				</div>
			) : (
				<PlaceInput
					id={id}
					placeholder={placeholder}
					autopopulated={autopopulated}
					value={value.location}
					known={known}
					types={types}
					errors={errors.location}
					onChange={location => onChange({ ...value, location })}
				/>
			)}
		</Field>
	)
}

function PlaceInput({
	id,
	placeholder,
	ariaLabel,
	autopopulated,
	value,
	known,
	types,
	errors,
	onChange,
}: {
	id: string
	placeholder?: string
	ariaLabel?: string
	autopopulated?: string
	value: string
	known: string[]
	types: Map<string, keyof typeof LOCATION_TYPE_ICONS>
	errors: FieldErrorItem[]
	onChange: (value: string) => void
}) {
	const invalid = !!errors.length
	const hinted = !!autopopulated && !invalid
	// Mirrors SuggestedInput in text-field.tsx: opening on an existing place browses all known
	// places until typed into, and picking freezes the list while the popup exits.
	const [browsing, setBrowsing] = useState(false)
	const [frozenQuery, setFrozenQuery] = useState<string | null>(null)

	const typed = value.trim()
	const selected = known.find(s => s === value) ?? null
	const activeInput = frozenQuery ?? (browsing && selected ? "" : value)
	const activeQuery = activeInput.trim()
	const matched = locationInputSuggestions(activeInput, known)
	const isNew = (query: string, list: string[]) =>
		!!query && !query.endsWith(",") && !list.some(s => s.toLowerCase() === query.toLowerCase())
	const activeIsNew = isNew(activeQuery, matched)
	// Known matches and outer-place continuations lead so Enter completes them; a brand-new place
	// is offered last as Use “…” (matching TextField).
	const filteredItems = [...matched, ...(activeIsNew ? [activeQuery] : [])]
	const items = [...new Set([...known, ...filteredItems, ...(typed ? [typed] : [])])]

	return (
		<FormField id={id} autopopulated={autopopulated} errors={errors}>
			<Combobox<string>
				items={items}
				filteredItems={filteredItems}
				value={selected}
				inputValue={value}
				onValueChange={(next, details) => {
					if (details.reason === "item-press" && next !== null) {
						setFrozenQuery(activeInput)
						onChange(next)
					}
				}}
				onInputValueChange={(next, details) => {
					if (details.reason === "input-change") {
						setFrozenQuery(null)
						setBrowsing(false)
						onChange(next)
					}
				}}
				onOpenChange={(open, details) => {
					if (open) {
						setFrozenQuery(null)
						setBrowsing(details.reason !== "input-change")
					}
				}}
				autoHighlight
			>
				<ComboboxInput
					id={id}
					name={id}
					type="text"
					placeholder={placeholder}
					aria-label={ariaLabel}
					aria-invalid={invalid}
					aria-describedby={hinted ? `${id}-autopopulated` : undefined}
					className={hinted ? AUTOPOPULATED_BORDER : undefined}
					showTrigger={false}
				/>
				<ComboboxContent className="w-(--anchor-width) min-w-0 data-empty:hidden">
					<ComboboxList>
						{(suggestion: string) => {
							const isCreate = activeIsNew && suggestion === activeQuery
							const [name, ...outer] = locationParts(suggestion)
							return (
								<ComboboxItem
									key={suggestion}
									value={suggestion}
									className={cn(!isCreate && "pr-7")}
								>
									<UiIcon
										icon={
											isCreate
												? "lucide:plus"
												: LOCATION_TYPE_ICONS[
														types.get(suggestion.toLowerCase()) ??
															"place"
													]
										}
										aria-hidden
										className="text-muted-foreground"
									/>
									<span className="min-w-0 truncate">
										{isCreate ? (
											`Use “${suggestion}”`
										) : (
											<>
												{name}
												{outer.length ? (
													<span className="text-muted-foreground">
														, {outer.join(", ")}
													</span>
												) : null}
											</>
										)}
									</span>
								</ComboboxItem>
							)
						}}
					</ComboboxList>
				</ComboboxContent>
			</Combobox>
		</FormField>
	)
}
