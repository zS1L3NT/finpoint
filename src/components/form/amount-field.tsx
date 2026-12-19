import { useEffect, useRef, useState } from "react"
import {
	AUTOPOPULATED_BORDER,
	FormField,
	type FormFieldProps,
	INCOMPLETE_BORDER,
} from "@/components/form/field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn, round2 } from "@/lib/utils"

type Props = FormFieldProps & {
	/** Names the input when `label` is left out, as in a card whose title already says what it is. */
	ariaLabel?: string
	value: number
	placeholder?: string
	min?: number
	max?: number
	suffix?: React.ReactNode
	/** Marks an amount that does not match its Allocations yet. */
	incomplete?: boolean
	onChange: (value: number) => void
}

/** Two decimals once the value has cents, so -14.5 reads as -14.50 like the header above it. */
// An exiting card can still render once with its value gone, so a missing one stays plain text.
const format = (value: number) =>
	typeof value === "number" && !Number.isInteger(value) ? value.toFixed(2) : `${value}`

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
	placeholder,
	min,
	max,
	suffix,
	incomplete,
	onChange,
}: Props) {
	const [text, setText] = useState(() => format(value))
	const synced = useRef(value)

	const canBeNegative = min === undefined || min < 0
	const invalid = !!errors?.length
	const autopopulatedHint = text === format(value) ? autopopulated : undefined
	const negative = text.startsWith("-")

	const commitText = (raw: string) => {
		if (!canBeNegative && raw.startsWith("-")) {
			return
		}

		if (raw === "" || raw === "-") {
			setText(raw)
			return
		}

		if (/^-?\d*\.?\d{0,2}$/.test(raw)) {
			setText(raw)
			const next = Number(raw)
			if (!Number.isNaN(next)) {
				synced.current = next
				onChange(next)
			}
		}
	}

	const stepValue = (direction: -1 | 1) => {
		const next = Math.min(
			max ?? Number.POSITIVE_INFINITY,
			Math.max(
				min ?? Number.NEGATIVE_INFINITY,
				round2((Number(text) || 0) + 0.01 * direction),
			),
		)
		setText(format(next))
		onChange(next)
	}

	const toggleSign = () => {
		if (negative) {
			commitText(text.slice(1))
			return
		}

		commitText(text === "" || text === "0" ? "-" : `-${text}`)
	}

	useEffect(() => {
		if (synced.current !== value) {
			synced.current = value
			setText(format(value))
		}
	}, [value])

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
			<div className="flex min-w-0 items-center gap-2">
				<div className="relative min-w-0 flex-1">
					<span
						className={cn(
							"pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground select-none md:text-xs/relaxed",
						)}
					>
						$
					</span>
					<Input
						id={id}
						name={id}
						type="text"
						inputMode="decimal"
						placeholder={placeholder}
						aria-label={ariaLabel}
						min={min}
						max={max}
						value={text}
						onChange={e => commitText(e.target.value)}
						onKeyDown={e => {
							if (e.key === "ArrowUp" || e.key === "ArrowDown") {
								e.preventDefault()
								stepValue(e.key === "ArrowUp" ? 1 : -1)
							}
						}}
						aria-invalid={invalid}
						aria-describedby={
							autopopulatedHint && !invalid ? `${id}-autopopulated` : undefined
						}
						disabled={disabled}
						className={cn(
							"pl-6 tabular-nums",
							canBeNegative ? "pr-10" : null,
							invalid
								? "border-destructive"
								: incomplete
									? INCOMPLETE_BORDER
									: autopopulatedHint
										? AUTOPOPULATED_BORDER
										: null,
						)}
					/>
					{canBeNegative ? (
						<Button
							type="button"
							variant="ghost"
							size="xs"
							className="absolute top-1/2 right-1 h-5 -translate-y-1/2 px-1.5 font-mono text-[0.6875rem] text-muted-foreground hover:text-foreground"
							aria-label={negative ? "Make amount positive" : "Make amount negative"}
							title={negative ? "Make amount positive" : "Make amount negative"}
							disabled={disabled}
							onClick={toggleSign}
						>
							+/-
						</Button>
					) : null}
				</div>
				{suffix ? (
					<span className="min-w-20 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
						{suffix}
					</span>
				) : null}
			</div>
		</FormField>
	)
}
