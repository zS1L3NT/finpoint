import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import type { FormFieldProps } from "@/components/form/field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"
import { type Currency, formatRate, type Money } from "@/lib/currencies"

type Props = Omit<FormFieldProps, "disabled" | "className"> & {
	value: Money
	/** The Account's currency when it is not SGD; the field then takes both amounts. */
	currency?: Currency
	nativeErrors?: FieldErrorItem[]
	placeholder?: string
	incomplete?: boolean
	/** The SGD value to fill in for a native amount, until the user enters their own. */
	convert?: (native: number) => number | undefined
	onChange: (value: Money) => void
}

export default function MoneyField({
	id,
	label,
	description,
	autopopulated,
	errors,
	value,
	currency,
	nativeErrors,
	placeholder,
	incomplete,
	convert,
	onChange,
}: Props) {
	const [entered, setEntered] = useState(false)

	if (!currency) {
		return (
			<AmountField
				id={id}
				label={label}
				description={description}
				autopopulated={autopopulated}
				errors={errors}
				value={value.amount}
				placeholder={placeholder}
				incomplete={incomplete}
				onChange={amount => onChange({ amount })}
			/>
		)
	}

	return (
		<div className="grid grid-cols-2 items-start gap-3">
			<AmountField
				id={`native_${id}`}
				label={label}
				description={description}
				errors={nativeErrors}
				value={value.native_amount ?? 0}
				currency={currency}
				onChange={native_amount =>
					onChange({
						native_amount,
						amount: entered
							? Math.abs(value.amount) * (native_amount < 0 ? -1 : 1)
							: (convert?.(native_amount) ?? 0),
					})
				}
			/>
			<AmountField
				id={id}
				label="SGD value"
				errors={errors}
				value={value.amount}
				hint={formatRate(value, currency)}
				onChange={amount => {
					setEntered(true)
					onChange({ ...value, amount })
				}}
			/>
		</div>
	)
}
