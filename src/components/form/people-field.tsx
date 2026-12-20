import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { useState } from "react"
import { AUTOPOPULATED_BORDER, FormField, type FormFieldProps } from "@/components/form/field"
import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxContent,
	ComboboxItem,
	ComboboxList,
	ComboboxValue,
	useComboboxAnchor,
} from "@/components/ui/combobox"

type Props = FormFieldProps & {
	value: string[]
	placeholder?: string
	suggestions: string[]
	onChange: (value: string[]) => void
}

export default function PeopleField({
	id,
	label,
	description,
	autopopulated,
	errors,
	disabled,
	className,
	value,
	placeholder,
	suggestions,
	onChange,
}: Props) {
	const invalid = !!errors?.length
	const hinted = !!autopopulated && !invalid
	const anchor = useComboboxAnchor()
	const [query, setQuery] = useState("")
	const typed = query.trim()
	const isNew =
		!!typed &&
		![...value, ...suggestions].some(person => person.toLowerCase() === typed.toLowerCase())
	const items = [...new Set([...suggestions, ...value, ...(isNew ? [typed] : [])])]
	// Filter here as ComboboxField does: Base UI 1.4 keeps filtering by the query from before a
	// pick, so the next name typed would still list the last one's matches.
	const { contains } = ComboboxPrimitive.useFilter()
	const filteredItems = typed ? items.filter(item => contains(item, typed)) : []

	return (
		<FormField
			id={id}
			label={label}
			description={description}
			autopopulated={autopopulated}
			errors={errors}
			disabled={disabled}
			className={className}
		>
			<Combobox
				multiple
				items={items}
				filteredItems={filteredItems}
				value={value}
				onValueChange={onChange}
				inputValue={query}
				onInputValueChange={setQuery}
				disabled={disabled}
				autoHighlight
			>
				<ComboboxChips ref={anchor} className={hinted ? AUTOPOPULATED_BORDER : undefined}>
					<ComboboxValue>
						{(people: string[]) =>
							people.map(person => <ComboboxChip key={person}>{person}</ComboboxChip>)
						}
					</ComboboxValue>
					<ComboboxChipsInput
						id={id}
						name={id}
						placeholder={value.length ? undefined : placeholder}
						disabled={disabled}
						aria-invalid={invalid}
						aria-describedby={hinted ? `${id}-autopopulated` : undefined}
						onBlur={event => {
							if (
								isNew &&
								!(event.relatedTarget as Element | null)?.closest(
									"[data-slot=combobox-content]",
								)
							) {
								onChange([...value, typed])
								setQuery("")
							}
						}}
					/>
				</ComboboxChips>
				<ComboboxContent anchor={anchor} className="data-empty:hidden">
					<ComboboxList>
						{(person: string) => (
							<ComboboxItem key={person} value={person}>
								{isNew && person === typed ? `Add “${person}”` : person}
							</ComboboxItem>
						)}
					</ComboboxList>
				</ComboboxContent>
			</Combobox>
		</FormField>
	)
}
