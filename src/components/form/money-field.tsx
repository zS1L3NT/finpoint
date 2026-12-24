import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import type { FormFieldProps } from "@/components/form/field"
import SelectField from "@/components/form/select-field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"
import {
	baseCurrency,
	CURRENCIES,
	type ForeignCurrency,
	formatRate,
	isForeignCurrency,
	type Money,
	moneyIn,
} from "@/lib/currencies"
import { cn } from "@/lib/utils"

type Props = Omit<FormFieldProps, "disabled" | "className"> & {
	/** In a foreign currency the field takes both amounts. */
	value: Money
	nativeErrors?: FieldErrorItem[]
	placeholder?: string
	incomplete?: boolean
	min?: number
	/** Lets the user choose the currency. */
	currencySelect?: boolean
	/** The base value to fill in for a native amount, until the user enters their own. */
	convert?: (native: number, currency: ForeignCurrency) => number | undefined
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
	min,
	currencySelect,
	convert,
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
				min={min}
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
				min={min}
				hint={formatRate(value)}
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
			min={min}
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
					<SelectField
						id="currency"
						label="Currency"
						value={currency ?? baseCurrency()}
						items={CURRENCIES.map(({ code, name }) => ({
							value: code,
							label: `${code} · ${name}`,
							short: code,
						}))}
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
				) : null}
				{amount}
			</div>
		</div>
	)
}
