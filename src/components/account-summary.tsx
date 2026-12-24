import { DateTime } from "luxon"
import { dayLabel } from "@/components/table/row-groups"
import { bankMeta } from "@/lib/banks"
import { baseCurrency, formatCurrency, formatMoney, type Money } from "@/lib/currencies"
import { themeColor } from "@/lib/palette"
import { cn } from "@/lib/utils"
import type { AccountActivity } from "@/logic/accounts"
import type { Account } from "@/types"

export function AccountBadge({ account }: { account: Account }) {
	const bank = bankMeta(account.bank)
	return (
		<span
			aria-hidden="true"
			className={cn(
				"grid size-10 shrink-0 place-items-center rounded-lg text-xs font-bold text-white",
				account.closed_at && "opacity-50 grayscale",
			)}
			style={{ backgroundColor: themeColor(bank.color) }}
		>
			{bank.short}
		</span>
	)
}

export function accountSummary({
	bank,
	closed_at,
	last_activity,
}: Account & Pick<AccountActivity, "last_activity">) {
	const { label } = bankMeta(bank)
	if (closed_at) return `${label} · closed ${DateTime.fromISO(closed_at).toFormat("d MMM yyyy")}`
	if (!last_activity) return `${label} · no activity yet`
	const day = dayLabel(last_activity.slice(0, 10))
	return `${label} · last activity ${day.replace(/^(Today|Yesterday)$/, word => word.toLowerCase())}`
}

/** One currency's name, its base value when it is foreign, and the amount in it. */
export function CurrencyAmount({
	money,
	label = money.currency ?? baseCurrency(),
}: {
	money: Money
	label?: string
}) {
	return (
		<>
			<span className="flex justify-between gap-3 text-[0.6875rem] text-muted-foreground">
				<span className="font-medium">{label}</span>
				{money.currency ? (
					<span className="tabular-nums">{formatCurrency(money.amount)}</span>
				) : null}
			</span>
			<span className="text-sm font-semibold tabular-nums">{formatMoney(money)}</span>
		</>
	)
}
