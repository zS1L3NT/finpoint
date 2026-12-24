import { type ForeignMoney, formatCurrency, formatMoney, formatRate } from "@/lib/currencies"

/** What a payment took from each exchange, when it used more than one. */
export default function CurrencyParts({
	parts,
	rates,
}: {
	parts: ForeignMoney[]
	rates?: boolean
}) {
	return (
		<ul className="grid gap-1 tabular-nums">
			{parts.map((part, i) => (
				<li key={i} className="grid gap-0.5">
					<span>
						{formatMoney(part)} for {formatCurrency(part.amount)}
					</span>
					{rates ? (
						<span className="text-xs text-muted-foreground">{formatRate(part)}</span>
					) : null}
				</li>
			))}
		</ul>
	)
}
