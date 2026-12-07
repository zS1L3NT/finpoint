import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { Fragment, useState } from "react"
import { AUTOPOPULATED_BORDER, FormField, type FormFieldProps } from "@/components/form/field"
import { UiIcon } from "@/components/icon"
import {
	Combobox,
	ComboboxCollection,
	ComboboxContent,
	ComboboxGroup,
	ComboboxInput,
	ComboboxItem,
	ComboboxLabel,
	ComboboxList,
	ComboboxSeparator,
} from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type SuggestionGroup = { kind: "existing" | "new"; label: string; items: string[] }

type Props = FormFieldProps & {
	value: string
	placeholder?: string
	suggestions?: string[]
	type?: "text" | "email" | "tel" | "url" | "search" | "password"
	/** Names an input that has no visible label of its own. */
	ariaLabel?: string
	onChange: (value: string) => void
}

export default function TextField({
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
	type = "text",
	ariaLabel,
	onChange,
}: Props) {
	const invalid = !!errors?.length
	const hinted = !!autopopulated && !invalid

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
			{suggestions ? (
				<SuggestedInput
					id={id}
					type={type}
					placeholder={placeholder}
					disabled={disabled}
					value={value}
					suggestions={suggestions}
					ariaLabel={ariaLabel}
					invalid={invalid}
					hinted={hinted}
					onChange={onChange}
				/>
			) : (
				<Input
					id={id}
					name={id}
					type={type}
					placeholder={placeholder}
					value={value}
					disabled={disabled}
					onChange={e => onChange(e.target.value)}
					aria-label={ariaLabel}
					aria-invalid={invalid}
					aria-describedby={hinted ? `${id}-autopopulated` : undefined}
					className={hinted ? AUTOPOPULATED_BORDER : undefined}
				/>
			)}
		</FormField>
	)
}

function SuggestedInput({
	id,
	type,
	placeholder,
	disabled,
	value,
	suggestions,
	ariaLabel,
	invalid,
	hinted,
	onChange,
}: {
	id: string
	type: NonNullable<Props["type"]>
	placeholder?: string
	disabled?: boolean
	value: string
	suggestions: string[]
	ariaLabel?: string
	invalid: boolean
	hinted: boolean
	onChange: (value: string) => void
}) {
	const { contains } = ComboboxPrimitive.useFilter()
	// Opening a field that already holds an existing option browses all suggestions until typed
	// into; picking freezes the list while the popup exits (same Base UI 1.4 workaround as
	// ComboboxField).
	const [browsing, setBrowsing] = useState(false)
	const [frozenQuery, setFrozenQuery] = useState<string | null>(null)

	const options = [...new Set(suggestions.filter(s => s.trim()))]
	const typed = value.trim()
	const selected = options.find(s => s === value) ?? null
	const activeQuery = frozenQuery ?? (browsing && selected ? "" : typed)
	const matchedExisting = activeQuery ? options.filter(s => contains(s, activeQuery)) : options
	const isNew = (query: string) =>
		!!query && !options.some(s => s.toLowerCase() === query.toLowerCase())
	// Matching existing options stay first so Enter completes a known value; a new value sits in
	// its own labelled section below so making something new is distinct from picking one.
	const buildGroups = (existing: string[], query: string): SuggestionGroup[] => [
		...(existing.length
			? [{ kind: "existing" as const, label: "Existing", items: existing }]
			: []),
		...(isNew(query) ? [{ kind: "new" as const, label: "New", items: [query] }] : []),
	]
	const items = buildGroups(options, typed)
	const filteredItems = buildGroups(matchedExisting, activeQuery)

	return (
		<Combobox<string>
			items={items}
			filteredItems={filteredItems}
			value={selected}
			inputValue={value}
			onValueChange={(next, details) => {
				if (details.reason === "item-press" && next !== null) {
					setFrozenQuery(activeQuery)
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
			disabled={disabled}
			autoHighlight
		>
			<ComboboxInput
				id={id}
				name={id}
				type={type}
				placeholder={placeholder}
				disabled={disabled}
				aria-label={ariaLabel}
				aria-invalid={invalid}
				aria-describedby={hinted ? `${id}-autopopulated` : undefined}
				className={hinted ? AUTOPOPULATED_BORDER : undefined}
				showTrigger={false}
			/>
			<ComboboxContent className="w-(--anchor-width) min-w-0 data-empty:hidden">
				<ComboboxList>
					{(group: SuggestionGroup, index: number) => (
						<Fragment key={group.kind}>
							{index > 0 ? <ComboboxSeparator /> : null}
							<ComboboxGroup items={group.items}>
								<ComboboxLabel className="py-1 text-[0.6875rem] font-medium">
									{group.label}
								</ComboboxLabel>
								<ComboboxCollection>
									{(suggestion: string) => (
										<ComboboxItem
											key={suggestion}
											value={suggestion}
											className={cn(group.kind === "existing" && "pr-7")}
										>
											{group.kind === "new" ? (
												<>
													<UiIcon
														icon="lucide:plus"
														aria-hidden="true"
														className="text-muted-foreground"
													/>
													<span className="truncate">
														Use “{suggestion}”
													</span>
												</>
											) : (
												<span className="truncate">{suggestion}</span>
											)}
										</ComboboxItem>
									)}
								</ComboboxCollection>
							</ComboboxGroup>
						</Fragment>
					)}
				</ComboboxList>
			</ComboboxContent>
		</Combobox>
	)
}
