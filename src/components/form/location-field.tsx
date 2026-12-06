import type { FieldErrorItem } from "@/components/form/field"
import TextField from "@/components/form/text-field"
import { UiIcon } from "@/components/icon"
import { Field, FieldLabel } from "@/components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

export type LocationInput = { location: string; to_location: string; split_location: boolean }

/** One place, or where the Record went from and to; both modes stay named on screen. */
export default function LocationField({
	id,
	label,
	value,
	placeholder,
	suggestions,
	autopopulated,
	errors,
	onChange,
}: {
	id: string
	label?: string
	value: LocationInput
	placeholder?: string
	suggestions: string[]
	autopopulated?: string
	errors: { location: FieldErrorItem[]; to_location: FieldErrorItem[] }
	onChange: (value: LocationInput) => void
}) {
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
					<TextField
						id={id}
						placeholder="From"
						ariaLabel="From location"
						autopopulated={autopopulated}
						value={value.location}
						suggestions={suggestions}
						errors={errors.location}
						onChange={location => onChange({ ...value, location })}
					/>
					<span aria-hidden="true" className="flex h-7 items-center justify-center">
						<UiIcon icon="lucide:map-pin" className="size-4 text-foreground/75" />
					</span>
					<TextField
						id={`${id}-to`}
						placeholder="To"
						ariaLabel="To location"
						value={value.to_location}
						suggestions={suggestions}
						errors={errors.to_location}
						onChange={to_location => onChange({ ...value, to_location })}
					/>
				</div>
			) : (
				<TextField
					id={id}
					placeholder={placeholder}
					autopopulated={autopopulated}
					value={value.location}
					suggestions={suggestions}
					errors={errors.location}
					onChange={location => onChange({ ...value, location })}
				/>
			)}
		</Field>
	)
}
