import type { ColumnDef, Row } from "@tanstack/react-table"
import Link from "next/link"
import { useMemo } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { formatMoney } from "@/lib/currencies"
import { classForCurrency, cn, formatCurrency, pluralize, round2 } from "@/lib/utils"
import { moneyLeft, positiveMoney } from "@/logic/record-currency"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { pathAllocatorDuplicates, pathAllocatorPending, pathStatement } from "@/routes"
import type { Allocation, Statement } from "@/types"

type StatementRow = Statement & { pivot?: Allocation }

type StatementTableOptions = {
	amount?: "amount" | "allocable" | "allocated"
	showAccount?: boolean
	onOpen?: (statement: Statement) => void
	grouped?: boolean
}

export function pendingStatus({ pending_pair }: Statement) {
	return pending_pair ? "Bank copy may be here" : "Awaiting bank import"
}

export function StatementBadges({
	statement,
	showUnallocated,
}: {
	statement: Statement
	showUnallocated: boolean
}) {
	return (
		<>
			{statement.is_duplicate ? (
				<Badge variant="destructive" asChild>
					<Link
						href={pathAllocatorDuplicates({ statement_id: statement.id })}
						title="Possible duplicate Statement"
					>
						Duplicate?
					</Link>
				</Badge>
			) : statement.pending_pair ? (
				<Badge variant="destructive" asChild>
					<Link
						href={pathAllocatorPending({
							pending_statement_id: statement.pending_pair,
						})}
						title="A Pending Statement and its bank copy may both be here"
					>
						Replace?
					</Link>
				</Badge>
			) : null}
			{statement.is_pending ? (
				<Badge variant="pending" className="shrink-0" title={pendingStatus(statement)}>
					Pending
				</Badge>
			) : null}
			{showUnallocated && statement.is_unallocated ? (
				<Badge variant="outline" className="shrink-0 text-muted-foreground">
					Unallocated
				</Badge>
			) : null}
		</>
	)
}

function statementAllocationLabel(statement: Statement) {
	return statement.allocation_count > 0
		? pluralize(statement.allocation_count, "Allocation")
		: "Unallocated"
}

function StatementAmount({
	statement,
	amount,
}: {
	statement: StatementRow
	amount: StatementTableOptions["amount"]
}) {
	const allocable = round2(statement.allocable_amount)
	const baseValue = statement.currency ? formatCurrency(statement.amount) : null
	const over = amount !== "allocated" && isOverAllocated(statement.amount, allocable)
	const note =
		amount === "allocated"
			? `${formatMoney(statement.pivot ?? { amount: 0 })} here`
			: over
				? `${formatMoney(positiveMoney(moneyLeft(statement)))} over`
				: allocable !== statement.amount && (amount === "allocable" || allocable !== 0)
					? allocable === 0
						? "Fully allocated"
						: `${formatMoney(moneyLeft(statement))} left`
					: null
	return (
		<span className="grid justify-items-end gap-0.5 text-right">
			<span className={cn("font-medium tabular-nums", classForCurrency(statement.amount))}>
				{formatMoney(statement)}
			</span>
			{baseValue || note ? (
				<span className="text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums">
					{baseValue}
					{baseValue && note ? " · " : null}
					{note ? (
						<span className={over ? "font-medium text-foreground" : undefined}>
							{note}
						</span>
					) : null}
				</span>
			) : null}
		</span>
	)
}

function StatementTitle({
	statement,
	onOpen,
}: {
	statement: Statement
	onOpen?: (statement: Statement) => void
}) {
	return (
		<Link
			href={pathStatement(statement.id)}
			data-opens-in-place={onOpen ? true : undefined}
			className="min-w-0 truncate rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
			onClick={event => {
				if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
					return
				event.preventDefault()
				onOpen(statement)
			}}
		>
			{statement.description || "No description"}
		</Link>
	)
}

export function useStatementColumns<TStatement extends StatementRow>({
	amount = "amount",
	showAccount = true,
	onOpen,
	grouped = false,
}: StatementTableOptions): ColumnDef<TStatement>[] {
	return useMemo(
		(): ColumnDef<TStatement>[] => [
			{
				header: "Statement",
				meta: { width: "w-2/5" },
				cell: ({ row }) => (
					<div className="min-w-0">
						<p className="flex items-center gap-1.5">
							<StatementTitle statement={row.original} onOpen={onOpen} />
							<StatementBadges
								statement={row.original}
								showUnallocated={amount !== "allocable"}
							/>
						</p>
						{showAccount ? (
							<p className="flex items-center gap-1 truncate text-muted-foreground">
								<IconifyIcon icon="lucide:landmark" className="size-3 shrink-0" />
								{row.original.account.name}
							</p>
						) : (
							<p className="truncate text-xs text-muted-foreground">
								{statementAllocationLabel(row.original)}
							</p>
						)}
					</div>
				),
			},
			{
				id: "amount",
				header: () => <span className="block text-right">Amount</span>,
				meta: { width: "w-40" },
				cell: ({ row }) => <StatementAmount statement={row.original} amount={amount} />,
			},
			{
				header: grouped ? "Time" : "Date",
				meta: { width: "pl-8" },
				cell: ({ row }) => (
					<span className="text-muted-foreground tabular-nums">
						{formatRowTime(row.original.datetime, grouped)}
					</span>
				),
			},
		],
		[amount, showAccount, onOpen, grouped],
	)
}

export function useStatementMobileRow<TStatement extends StatementRow>({
	amount = "amount",
	showAccount = true,
	onOpen,
	leading,
	grouped = false,
}: StatementTableOptions & {
	leading?: (statement: TStatement) => React.ReactNode
}): (row: Row<TStatement>) => React.ReactNode {
	return useMemo(
		() => (row: Row<TStatement>) => {
			const statement = row.original
			const time = formatRowTime(statement.datetime, grouped)
			return (
				<>
					<div className="flex min-w-0 items-center gap-3">
						{leading?.(statement)}
						<div className="min-w-0 flex-1">
							<p className="flex">
								<StatementTitle statement={statement} onOpen={onOpen} />
							</p>
							<p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
								<StatementBadges
									statement={statement}
									showUnallocated={amount !== "allocable"}
								/>
								<span className="truncate">
									{[
										showAccount
											? statement.account.name
											: statementAllocationLabel(statement),
										time,
									]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</p>
						</div>
					</div>
					<StatementAmount statement={statement} amount={amount} />
					<span />
				</>
			)
		},
		[amount, showAccount, onOpen, leading, grouped],
	)
}
