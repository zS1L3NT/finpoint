import { useState } from "react"
import CurrencyParts from "@/components/currency-parts"
import AmountField from "@/components/form/amount-field"
import CurrencySelect from "@/components/form/currency-select"
import { FormField, type FormFieldProps } from "@/components/form/field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"
import {
	baseCurrency,
	type ForeignCurrency,
	formatRate,
	isForeignCurrency,
	type Money,
	moneyIn,
} from "@/lib/currencies"
import { cn } from "@/lib/utils"
import type { LotPart } from "@/logic/currency-lots"

type Props = Omit<FormFieldProps, "disabled" | "className"> & {
	/** In a foreign currency the field takes both amounts. */
	value: Money
	nativeErrors?: FieldErrorItem[]
	placeholder?: string
	incomplete?: boolean
	/** Lets the user choose the currency. */
	currencySelect?: boolean
	/** The base value to fill in for a native amount, until the user enters their own. */
	convert?: (native: number, currency: ForeignCurrency) => number | undefined
	/** What a payment takes at each rate. */
	parts?: LotPart[]
	onChange: (value: Money) => void
}

export default function MoneyField({
	id,
	label,
	description,
	autopopulated,
	errors,
	value,
	nativeErrors,
	placeholder,
	incomplete,
	currencySelect,
	convert,
	parts = [],
	onChange,
}: Props) {
	const [entered, setEntered] = useState(false)
	const { currency } = value

	const amount = currency ? (
		<>
			<AmountField
				key={currency}
				id={`native_${id}`}
				label={label}
				description={description}
				errors={nativeErrors}
				value={value.native_amount ?? 0}
				currency={currency}
				onChange={native_amount =>
					onChange({
						currency,
						native_amount,
						amount: entered
							? Math.abs(value.amount) * (native_amount < 0 ? -1 : 1)
							: (convert?.(native_amount, currency) ?? 0),
					})
				}
			/>
			<AmountField
				id={id}
				label={`${baseCurrency()} value`}
				className={currencySelect ? "col-span-2 @md:col-span-1" : undefined}
				errors={errors}
				value={value.amount}
				hint={
					parts.length > 1 ? (
						<CurrencyParts parts={parts} />
					) : (
						formatRate(parts[0]?.bought ?? value)
					)
				}
				onChange={amount => {
					setEntered(true)
					onChange({ ...value, amount })
				}}
			/>
		</>
	) : (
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

	if (!currencySelect && !currency) return amount

	return (
		<div className="@container">
			<div
				className={cn(
					"grid items-start gap-3",
					!currencySelect
						? "grid-cols-2"
						: currency
							? "grid-cols-[5rem_minmax(0,1fr)] @md:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)]"
							: "grid-cols-[5rem_minmax(0,1fr)]",
				)}
			>
				{currencySelect ? (
					<FormField id="currency" label="Currency">
						<CurrencySelect
							id="currency"
							short
							value={currency ?? baseCurrency()}
							className="w-full"
							onChange={next => {
								setEntered(false)
								onChange(
									moneyIn(
										value.native_amount ?? value.amount,
										isForeignCurrency(next) ? next : undefined,
										convert,
									),
								)
							}}
						/>
					</FormField>
				) : null}
				{amount}
			</div>
		</div>
	)
}
