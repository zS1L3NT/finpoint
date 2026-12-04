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
			<ToggleGroupItem value="single" className="h-5 px-2 text-[0.6875rem]">
				One place
			</ToggleGroupItem>
			<ToggleGroupItem
				value="split"
				aria-label="From and to"
				className="h-5 px-2 text-[0.6875rem]"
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
			<div className="grid min-w-0 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
				<TextField
					id={id}
					placeholder={value.split_location ? "From" : placeholder}
					ariaLabel={value.split_location ? "From location" : undefined}
					autopopulated={autopopulated}
					value={value.location}
					suggestions={suggestions}
					errors={errors.location}
					className={value.split_location ? undefined : "sm:col-span-3"}
					onChange={location => onChange({ ...value, location })}
				/>
				{value.split_location ? (
					<>
						<UiIcon
							icon="lucide:arrow-right"
							aria-hidden
							className="mt-2 hidden size-3.5 text-muted-foreground sm:block"
						/>
						<TextField
							id={`${id}-to`}
							placeholder="To"
							ariaLabel="To location"
							value={value.to_location}
							suggestions={suggestions}
							errors={errors.to_location}
							onChange={to_location => onChange({ ...value, to_location })}
						/>
					</>
				) : null}
			</div>
		</Field>
	)
}
