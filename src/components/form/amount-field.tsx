import { useEffect, useRef, useState } from "react"
import {
	AUTOPOPULATED_BORDER,
	FormField,
	type FormFieldProps,
	INCOMPLETE_BORDER,
} from "@/components/form/field"
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import {
	baseCurrency,
	type Currency,
	currencyDecimals,
	currencySymbol,
	roundCurrency,
} from "@/lib/currencies"
import { cn } from "@/lib/utils"

type AmountInputProps = {
	/** Empty while undefined. */
	value?: number
	currency?: Currency
	min?: number
	max?: number
	/** The sign of a number typed into the empty box; one typed over another keeps the other's. */
	usualSign?: 1 | -1
	/** Shows a whole amount with its decimals too. */
	padded?: boolean
	onChange: (value: number) => void
	/** Told when the box is emptied; without it the last amount stands. */
	onClear?: () => void
}

type Props = FormFieldProps &
	Omit<AmountInputProps, "padded"> & {
		ariaLabel?: string
		placeholder?: string
		/** Starts the box, before the currency's symbol. */
		prefix?: React.ReactNode
		/** Follows the digits: the same amount in another currency. */
		equivalent?: React.ReactNode
		suffix?: React.ReactNode
		hint?: React.ReactNode
		incomplete?: boolean
	}

// An exiting card can still render once with its value gone, so a missing one is an empty box.
const format = (value: number | undefined, decimals: number, padded?: boolean) =>
	value === undefined
		? ""
		: Number.isInteger(value) && !padded
			? `${value}`
			: value.toFixed(decimals)

/** The text of an amount while it is typed, and the props of the input that takes it. */
function useAmountInput({
	value,
	currency = baseCurrency(),
	min,
	max,
	usualSign,
	padded,
	onChange,
	onClear,
}: AmountInputProps) {
	const decimals = currencyDecimals(currency)
	const lowest = min ?? Number.NEGATIVE_INFINITY
	const highest = max ?? Number.POSITIVE_INFINITY
	const formatted = format(value, decimals, padded)
	const [text, setText] = useState(formatted)
	const synced = useRef(value)

	const typeText = (typed: string, inputType = "") => {
		const negative = text ? text.startsWith("-") : usualSign === -1
		const keepsSign = usualSign && /^[\d.]/.test(typed) && !inputType.startsWith("delete")
		commitText(negative && keepsSign ? `-${typed}` : typed)
	}

	const commitText = (raw: string) => {
		if (lowest >= 0 && raw.startsWith("-")) {
			return
		}

		if (raw === "" || raw === "-") {
			setText(raw)
			if (raw === "" && onClear) {
				synced.current = undefined
				onClear()
			}
			return
		}

		if ((decimals ? /^-?\d*\.?\d{0,2}$/ : /^-?\d*$/).test(raw)) {
			setText(raw)
			const next = Number(raw)
			if (!Number.isNaN(next)) {
				synced.current = next
				onChange(next || 0)
			}
		}
	}

	const stepValue = (direction: -1 | 1) => {
		const next = Math.min(
			highest,
			Math.max(
				lowest,
				roundCurrency((Number(text) || 0) + 10 ** -decimals * direction, currency),
			),
		)
		setText(format(next, decimals))
		onChange(next)
	}

	useEffect(() => {
		if ((synced.current || 0) !== (value || 0)) {
			synced.current = value
			setText(format(value, decimals, padded))
		}
	}, [value, decimals, padded])

	return {
		text,
		formatted,
		commitText,
		canBeNegative: lowest < 0,
		input: {
			type: "text",
			inputMode: decimals ? "decimal" : "numeric",
			value: text,
			onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
				typeText(e.target.value, (e.nativeEvent as InputEvent).inputType),
			onKeyDown: (e: React.KeyboardEvent) => {
				if (e.key === "ArrowUp" || e.key === "ArrowDown") {
					e.preventDefault()
					stepValue(e.key === "ArrowUp" ? 1 : -1)
				}
			},
		} as const,
	}
}

/** An input as wide as its text, so what follows it sits right after the digits. */
function FittedInput({ className, ...props }: React.ComponentProps<typeof InputGroupInput>) {
	return (
		<span
			data-text={props.value || props.placeholder}
			className="relative inline-grid max-w-full min-w-0 after:invisible after:overflow-hidden after:pr-0.5 after:whitespace-pre after:content-[attr(data-text)]"
		>
			<InputGroupInput
				{...props}
				className={cn(
					"absolute inset-0 h-auto p-0 text-[length:inherit] leading-[inherit] md:text-[length:inherit] md:leading-[inherit] pointer-coarse:h-auto pointer-coarse:text-[length:inherit] pointer-coarse:leading-[inherit]",
					className,
				)}
			/>
		</span>
	)
}

/** An amount typed inside another field's box, whose sign it takes. */
export function InlineAmount({
	id,
	label,
	placeholder,
	invalid,
	incomplete,
	negative,
	...props
}: Omit<AmountInputProps, "min" | "max" | "usualSign" | "padded"> & {
	id: string
	label: string
	placeholder?: string
	invalid?: boolean
	incomplete?: boolean
	negative?: boolean
}) {
	const { text, commitText, input } = useAmountInput({ ...props, min: 0, padded: true })
	return (
		<label
			className={cn(
				"inline-flex max-w-full min-w-0 cursor-text rounded border border-foreground/15 bg-foreground/5 px-1.5 text-xs/[1.125rem] font-normal text-muted-foreground transition-colors duration-120 ease-out focus-within:border-ring focus-within:text-foreground focus-within:ring-2 focus-within:ring-ring/30 hover:border-foreground/30 hover:text-foreground max-sm:px-2 max-sm:py-0.5 pointer-coarse:text-base/6",
				invalid
					? "border-destructive"
					: incomplete && "border-amber-600/60 bg-amber-500/10 dark:border-amber-400/60",
			)}
		>
			<FittedInput
				{...input}
				id={id}
				name={id}
				value={
					text &&
					`${negative ? "-" : ""}${currencySymbol(props.currency ?? baseCurrency())}${text}`
				}
				onChange={e => commitText(e.target.value.replace(/[^\d.]/g, ""))}
				data-slot="inline-amount"
				placeholder={placeholder}
				aria-label={label}
				aria-invalid={invalid}
			/>
		</label>
	)
}

export default function AmountField({
	id,
	label,
	description,
	autopopulated,
	errors,
	disabled,
	className,
	ariaLabel,
	value,
	currency = baseCurrency(),
	placeholder,
	min,
	max,
	usualSign,
	prefix,
	equivalent,
	suffix,
	hint,
	incomplete,
	onChange,
	onClear,
}: Props) {
	const { text, formatted, commitText, canBeNegative, input } = useAmountInput({
		value,
		currency,
		min,
		max,
		usualSign,
		onChange,
		onClear,
	})

	const invalid = !!errors?.length
	const autopopulatedHint = text === formatted ? autopopulated : undefined
	const negative = text.startsWith("-")

	const toggleSign = () => {
		if (negative) {
			commitText(text.slice(1))
			return
		}

		commitText(text === "" || text === "0" ? "-" : `-${text}`)
	}

	const Amount = equivalent ? FittedInput : InputGroupInput

	return (
		<FormField
			id={id}
			label={label}
			description={description}
			autopopulated={autopopulatedHint}
			errors={errors}
			disabled={disabled}
			className={className}
		>
			<InputGroup
				className={cn(
					"h-auto min-h-7 cursor-text",
					equivalent && "max-sm:min-h-9",
					invalid
						? "border-destructive"
						: incomplete
							? INCOMPLETE_BORDER
							: autopopulatedHint
								? AUTOPOPULATED_BORDER
								: null,
				)}
				onMouseDown={e => {
					// Keeps the focus where it is until the click moves it.
					const target = e.target as Element
					if (e.currentTarget.contains(target) && !target.closest("button, input, label"))
						e.preventDefault()
				}}
				onClick={e => {
					const target = e.target as Element
					if (!e.currentTarget.contains(target) || target.closest("button, input, label"))
						return
					const input = e.currentTarget.querySelector<HTMLInputElement>(
						"[data-slot=input-group-control]",
					)
					input?.focus()
					input?.setSelectionRange(text.length, text.length)
				}}
			>
				{prefix}
				<span className="pl-2.5 text-sm text-muted-foreground select-none md:text-xs/relaxed pointer-coarse:text-base">
					{currencySymbol(currency)}
				</span>
				<div
					className={cn(
						"flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 py-0.5 pr-2 pl-1.5 text-sm/5 tabular-nums md:text-xs/5 pointer-coarse:text-base/6",
						equivalent && text && "font-medium",
					)}
				>
					<Amount
						{...input}
						id={id}
						name={id}
						placeholder={placeholder}
						aria-label={ariaLabel}
						min={min}
						max={max}
						aria-invalid={invalid}
						aria-describedby={
							autopopulatedHint && !invalid ? `${id}-autopopulated` : undefined
						}
						disabled={disabled}
						className="h-auto p-0 pointer-coarse:h-auto"
					/>
					{equivalent}
				</div>
				{suffix ? (
					<span className="shrink-0 pr-2 text-xs text-muted-foreground tabular-nums">
						{suffix}
					</span>
				) : null}
				{canBeNegative ? (
					<Button
						type="button"
						variant="ghost"
						size="xs"
						className="mr-1 h-5 shrink-0 px-1.5 text-[0.6875rem] leading-none tracking-wide text-muted-foreground hover:text-foreground"
						aria-label={negative ? "Make amount positive" : "Make amount negative"}
						title={negative ? "Make amount positive" : "Make amount negative"}
						disabled={disabled}
						onClick={toggleSign}
					>
						+/-
					</Button>
				) : null}
			</InputGroup>
			{hint ? <FieldDescription className="tabular-nums">{hint}</FieldDescription> : null}
		</FormField>
	)
}
