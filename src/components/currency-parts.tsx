import { formatCurrency, formatMoney, formatRate } from "@/lib/currencies"
import type { LotPart } from "@/logic/currency-lots"

/** What a payment took from each exchange, when it used more than one. */
export default function CurrencyParts({ parts, rates }: { parts: LotPart[]; rates?: boolean }) {
	return (
		<ul className="grid gap-1 tabular-nums">
			{parts.map((part, i) => (
				<li key={i} className="grid gap-0.5">
					<span>
						{formatMoney(part)} for {formatCurrency(part.amount)}
					</span>
					{rates ? (
						<span className="text-xs text-muted-foreground">
							{formatRate(part.bought)}
						</span>
					) : null}
				</li>
			))}
		</ul>
	)
}
