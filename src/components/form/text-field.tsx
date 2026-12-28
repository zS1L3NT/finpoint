import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { defaultRangeExtractor, observeElementRect, useVirtualizer } from "@tanstack/react-virtual"
import { useRef, useState } from "react"
import { AUTOPOPULATED_BORDER, FormField, type FormFieldProps } from "@/components/form/field"
import {
	Combobox,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
} from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const VIRTUAL_THRESHOLD = 100
const OPTION_HEIGHT = 28
const LIST_PADDING = 4

type Props = FormFieldProps & {
	value: string
	placeholder?: string
	suggestions?: string[]
	type?: "text" | "email" | "tel" | "url" | "search" | "password"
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
	// Picking freezes the list while the popup exits (same Base UI 1.4 workaround as
	// ComboboxField).
	const [frozenQuery, setFrozenQuery] = useState<string | null>(null)
	const [highlighted, setHighlighted] = useState(-1)

	const options = [...new Set(suggestions.filter(s => s.trim()))]
	const typed = value.trim()
	const selected = options.find(s => s === value) ?? null
	const activeQuery = frozenQuery ?? typed
	const isNew = (query: string) =>
		!!query && !options.some(s => s.toLowerCase() === query.toLowerCase())
	const activeIsNew = isNew(activeQuery)
	// Only what the text matches: an empty field lists nothing. Existing options stay first so
	// Enter completes a known value; a new value is offered last as Use “…” (mirroring
	// PeopleField's Add “…”).
	const filteredItems = [
		...(activeQuery ? options.filter(s => contains(s, activeQuery)) : []),
		...(activeIsNew ? [activeQuery] : []),
	]
	// Base UI lists every item, ignoring filteredItems, while the text still equals the chosen
	// value; holding only the matches keeps that list to them too.
	const items = [...new Set([...filteredItems, ...(selected ? [selected] : [])])]

	return (
		<Combobox<string>
			items={items}
			filteredItems={filteredItems}
			virtualized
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
					onChange(next)
				}
			}}
			onOpenChange={open => {
				if (open) setFrozenQuery(null)
			}}
			onItemHighlighted={(_, { index }) => setHighlighted(index)}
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
				<SuggestionList
					items={filteredItems}
					highlighted={filteredItems.length > VIRTUAL_THRESHOLD ? highlighted : -1}
					created={activeIsNew ? activeQuery : null}
				/>
			</ComboboxContent>
		</Combobox>
	)
}

function SuggestionList({
	items,
	highlighted,
	created,
}: {
	items: string[]
	/** The highlighted option's index, or -1; a short list mounts every option, so it needs none. */
	highlighted: number
	/** The option that offers the typed text as a new value. */
	created: string | null
}) {
	"use no memo"
	const element = useRef<HTMLDivElement>(null)
	const blank = useRef<HTMLDivElement>(null)
	const windowed = items.length > VIRTUAL_THRESHOLD
	const virtualizer = useVirtualizer({
		count: items.length,
		enabled: windowed,
		getScrollElement: () => element.current,
		getItemKey: index => items[index] ?? index,
		estimateSize: () => OPTION_HEIGHT,
		overscan: 8,
		initialRect: { width: 0, height: 288 },
		// Base UI sets the height the list is limited to only once it has placed the popup; until
		// then the list is as tall as all its options.
		observeElementRect: (instance, callback) =>
			observeElementRect(instance, rect =>
				callback({ ...rect, height: Math.min(rect.height, window.innerHeight) }),
			),
		scrollMargin: LIST_PADDING,
		// Base UI clicks, scrolls to and announces the highlighted option through its element.
		rangeExtractor: range => {
			const indexes = defaultRangeExtractor(range)
			if (highlighted < 0 || highlighted >= range.count || indexes.includes(highlighted))
				return indexes
			return [...indexes, highlighted].sort((a, b) => a - b)
		},
	})

	const option = (suggestion: string, index: number, gap = 0) => {
		const isNew = suggestion === created
		return (
			<ComboboxItem
				key={suggestion}
				index={index}
				value={suggestion}
				className={cn(!isNew && "pr-7")}
				{...(windowed && {
					ref: virtualizer.measureElement,
					"data-index": index,
					style: { marginTop: gap },
					"aria-setsize": items.length,
					"aria-posinset": index + 1,
					// A jump puts the pointer over the gap where options are not mounted yet, which
					// Base UI would take for leaving the list and drop the highlight.
					onPointerLeave: event => {
						if (event.relatedTarget === blank.current) event.preventBaseUIHandler()
					},
				})}
			>
				<span className="truncate">{isNew ? `Use “${suggestion}”` : suggestion}</span>
			</ComboboxItem>
		)
	}
	const shown = virtualizer.getVirtualItems()

	return (
		<ComboboxList ref={element}>
			{windowed ? (
				<div
					ref={blank}
					role="presentation"
					className="flow-root"
					style={{
						paddingBottom:
							virtualizer.getTotalSize() + LIST_PADDING - (shown.at(-1)?.end ?? 0),
					}}
				>
					{shown.map(({ index, start }, i) =>
						option(
							items[index] ?? "",
							index,
							start - (shown[i - 1]?.end ?? LIST_PADDING),
						),
					)}
				</div>
			) : (
				items.map((suggestion, index) => option(suggestion, index))
			)}
		</ComboboxList>
	)
}
