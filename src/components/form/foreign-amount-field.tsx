import AmountField, { InlineAmount } from "@/components/form/amount-field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"
import { baseCurrency, type ForeignCurrency } from "@/lib/currencies"
import { formatCurrency } from "@/lib/utils"

type Props = Omit<
	React.ComponentProps<typeof AmountField>,
	"id" | "value" | "currency" | "equivalent" | "onChange" | "onClear"
> & {
	/** Of the base amount; the foreign one is `nativeId`. */
	id: string
	nativeId: string
	currency: ForeignCurrency
	amount: number
	/** Empty until the user knows it. */
	native?: number
	nativeErrors: FieldErrorItem[]
	onNativeChange: (native?: number) => void
	/** Without it the base value is only shown. */
	onAmountChange?: (amount: number) => void
}

/** One amount in a foreign currency, with its base value right after it. */
export default function ForeignAmountField({
	id,
	nativeId,
	currency,
	amount,
	native,
	errors = [],
	nativeErrors,
	incomplete,
	onNativeChange,
	onAmountChange,
	...props
}: Props) {
	const sign = (native || amount) < 0 ? -1 : 1
	const unpriced = !!onAmountChange && !!native && !amount

	return (
		<AmountField
			key={currency}
			{...props}
			id={nativeId}
			currency={currency}
			value={native}
			errors={[...nativeErrors, ...errors]}
			incomplete={incomplete || unpriced}
			equivalent={
				onAmountChange ? (
					<InlineAmount
						id={id}
						label={`${baseCurrency()} value`}
						placeholder={`Enter ${baseCurrency()}`}
						value={amount ? Math.abs(amount) : undefined}
						negative={sign < 0}
						invalid={!!errors.length}
						incomplete={unpriced}
						onChange={value => onAmountChange(value * sign || 0)}
						onClear={() => onAmountChange(0)}
					/>
				) : (
					<span className="text-xs font-normal text-muted-foreground select-none">
						{formatCurrency(amount)}
					</span>
				)
			}
			onChange={onNativeChange}
			onClear={() => onNativeChange(undefined)}
		/>
	)
}
