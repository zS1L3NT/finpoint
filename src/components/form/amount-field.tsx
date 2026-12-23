import { useEffect, useRef, useState } from "react"
import {
	AUTOPOPULATED_BORDER,
	FormField,
	type FormFieldProps,
	INCOMPLETE_BORDER,
} from "@/components/form/field"
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
	baseCurrency,
	type Currency,
	currencyDecimals,
	currencySymbol,
	roundCurrency,
} from "@/lib/currencies"
import { cn } from "@/lib/utils"

type Props = FormFieldProps & {
	ariaLabel?: string
	value: number
	currency?: Currency
	placeholder?: string
	min?: number
	max?: number
	suffix?: React.ReactNode
	hint?: React.ReactNode
	incomplete?: boolean
	onChange: (value: number) => void
}

// An exiting card can still render once with its value gone, so a missing one stays plain text.
const format = (value: number, decimals: number) =>
	typeof value === "number" && !Number.isInteger(value) ? value.toFixed(decimals) : `${value}`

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
	suffix,
	hint,
	incomplete,
	onChange,
}: Props) {
	const decimals = currencyDecimals(currency)
	const symbol = currencySymbol(currency)
	const [text, setText] = useState(() => format(value, decimals))
	const synced = useRef(value)

	const canBeNegative = min === undefined || min < 0
	const invalid = !!errors?.length
	const autopopulatedHint = text === format(value, decimals) ? autopopulated : undefined
	const negative = text.startsWith("-")

	const commitText = (raw: string) => {
		if (!canBeNegative && raw.startsWith("-")) {
			return
		}

		if (raw === "" || raw === "-") {
			setText(raw)
			return
		}

		if ((decimals ? /^-?\d*\.?\d{0,2}$/ : /^-?\d*$/).test(raw)) {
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
				roundCurrency((Number(text) || 0) + 10 ** -decimals * direction, currency),
			),
		)
		setText(format(next, decimals))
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
			setText(format(value, decimals))
		}
	}, [value, decimals])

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
						{symbol}
					</span>
					<Input
						id={id}
						name={id}
						type="text"
						inputMode={decimals ? "decimal" : "numeric"}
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
							"tabular-nums",
							symbol === "$" ? "pl-6" : symbol.length > 1 ? "pl-10" : "pl-7",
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
			{hint ? <FieldDescription className="tabular-nums">{hint}</FieldDescription> : null}
		</FormField>
	)
}
