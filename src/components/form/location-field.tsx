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
	LOCATION_TYPE_LABELS,
	LOCATION_TYPES,
	type LocationDefaults,
	LocationIndex,
	type LocationNode,
	type LocationPart,
	locationInputSuggestions,
	locationParts,
} from "@/lib/locations"
import { cn } from "@/lib/utils"

export type LocationInput = { location: string; to_location: string; split_location: boolean }

/** A known Location as typed, with its parts so a suggestion can show its type. */
export type LocationOption = { text: string; parts: LocationPart[] }

/** Every Location and the hidden defaults, so the field can show where text would be stored. */
export type LocationTree = { rows: LocationNode[]; defaults: LocationDefaults }

/** One place, or where the Record went from and to; both modes stay named on screen. */
export default function LocationField({
	id,
	label,
	value,
	placeholder,
	places,
	tree,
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
	tree?: LocationTree
	/** Location text in the order to offer it. */
	suggestions: string[]
	autopopulated?: string
	errors: { location: FieldErrorItem[]; to_location: FieldErrorItem[] }
	onChange: (value: LocationInput) => void
}) {
	const known = expandKnownLocations(suggestions)
	const index = tree ? new LocationIndex(tree.rows, tree.defaults) : null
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
						index={index}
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
						index={index}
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
					index={index}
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
	index,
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
	index: LocationIndex | null
	errors: FieldErrorItem[]
	onChange: (value: string) => void
}) {
	const invalid = !!errors.length
	const hinted = !!autopopulated && !invalid
	// Mirrors SuggestedInput in text-field.tsx: opening on an existing place browses all known
	// places until typed into, and picking freezes the list while the popup exits.
	const [browsing, setBrowsing] = useState(false)
	// The value the field held when browsing began leads the list, so it opens at the top rather
	// than scrolled down to that value among its alphabetical neighbours.
	const [lead, setLead] = useState<string | null>(null)
	const [frozenQuery, setFrozenQuery] = useState<string | null>(null)
	// Opens on focus as well as on typing, so the levels show before anything is typed.
	const [open, setOpen] = useState(false)
	// A suggestion the user arrows or points to shows its levels in place of the typed text.
	const [pointed, setPointed] = useState<string | null>(null)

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
	const ordered =
		browsing && lead && matched.includes(lead)
			? [lead, ...matched.filter(s => s !== lead)]
			: matched
	const filteredItems = [...ordered, ...(activeIsNew ? [activeQuery] : [])]
	// While the text still equals the chosen value, Base UI lists every item in this order and
	// ignores filteredItems, so the same order leads here.
	const items = [...new Set([...filteredItems, ...known, ...(typed ? [typed] : [])])]
	const previewed = (pointed ?? frozenQuery ?? value).trim()
	const levels = index && previewed ? index.preview(previewed) : null

	return (
		<FormField id={id} autopopulated={autopopulated} errors={errors}>
			<Combobox<string>
				items={items}
				filteredItems={filteredItems}
				value={selected}
				inputValue={value}
				open={open}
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
						setPointed(null)
						onChange(next)
					}
				}}
				onOpenChange={(next, details) => {
					setOpen(next)
					setPointed(null)
					if (next) {
						setFrozenQuery(null)
						setBrowsing(details.reason !== "input-change")
						setLead(selected)
					}
				}}
				onItemHighlighted={(item, details) => {
					// Typing auto-highlights the first match; only a deliberate move previews it.
					if (details.reason !== "none") setPointed(item ?? null)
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
					onFocus={() => {
						if (open) return
						setOpen(true)
						setFrozenQuery(null)
						setBrowsing(true)
						setLead(selected)
					}}
				/>
				<ComboboxContent
					className={cn("w-(--anchor-width) min-w-0", !levels && "data-empty:hidden")}
				>
					{/* About four suggestions, so the levels below stay in view above a phone keyboard. */}
					<ComboboxList className="max-h-[min(--spacing(30),calc(var(--available-height)---spacing(28)))]">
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
					{levels ? <LocationLevels levels={levels} /> : null}
				</ComboboxContent>
			</Combobox>
		</FormField>
	)
}

/**
 * Where the typed or pointed-to text would be stored: one thin row per level, inner to outer,
 * each with its icon and the part it holds. An empty level names itself faintly; a new part and
 * the hidden default say so at the end of their row.
 */
function LocationLevels({ levels }: { levels: ReturnType<LocationIndex["preview"]> }) {
	if (typeof levels === "string")
		return (
			<p
				role="alert"
				className="border-t border-border/50 px-3 py-2 text-xs text-destructive"
			>
				{levels}
			</p>
		)
	return (
		<dl
			aria-label="Stored as"
			className="grid gap-px border-t border-border/50 px-3 py-1.5 text-xs/relaxed"
		>
			{LOCATION_TYPES.map(type => {
				const level = levels.levels[type]
				const label = LOCATION_TYPE_LABELS[type]
				return (
					<div key={type} className="flex min-w-0 items-center gap-2">
						<UiIcon
							icon={LOCATION_TYPE_ICONS[type]}
							aria-hidden
							className={cn(
								"size-3.5 shrink-0",
								level && !level.hidden
									? "text-foreground/75"
									: "text-muted-foreground/60",
							)}
						/>
						<dt className="sr-only">{label}</dt>
						<dd
							className={cn(
								"flex min-w-0 flex-1 items-center gap-2",
								!level && "text-muted-foreground/60",
								level?.hidden && "text-muted-foreground",
							)}
						>
							<span className="min-w-0 truncate">{level?.name ?? label}</span>
							{level?.hidden || level?.isNew ? (
								<span className="ml-auto shrink-0 text-[0.6875rem] text-muted-foreground">
									{level.hidden ? "Default" : "New"}
								</span>
							) : null}
						</dd>
					</div>
				)
			})}
		</dl>
	)
}
