import type { ColumnDef, Row } from "@tanstack/react-table"
import Link from "next/link"
import { useMemo } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { formatRowTime } from "@/components/table/record-columns"
import { Badge } from "@/components/ui/badge"
import { formatNative } from "@/lib/currencies"
import { classForCurrency, cn, formatCurrency, round2 } from "@/lib/utils"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { pathAllocatorDuplicates, pathAllocatorPending, pathStatement } from "@/routes"
import type { Allocation, Statement } from "@/types"

type StatementRow = Statement & { pivot?: Allocation }

type StatementTableOptions = {
	amount?: "amount" | "allocable" | "allocated"
	showAccount?: boolean
	onOpen?: (statement: Statement) => void
	grouped?: boolean
	/** Leads with the amount in the Statement's own currency, its base value below. */
	native?: boolean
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
				<Badge variant="warning" className="shrink-0" title={pendingStatus(statement)}>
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

function StatementAmount({
	statement,
	amount,
	nativeFirst,
}: {
	statement: StatementRow
	amount: StatementTableOptions["amount"]
	nativeFirst: boolean
}) {
	const allocable = round2(statement.allocable_amount)
	const native = formatNative(statement)
	const value = formatCurrency(statement.amount)
	return (
		<span className="grid justify-items-end gap-0.5 text-right">
			<span className={cn("font-medium tabular-nums", classForCurrency(statement.amount))}>
				{nativeFirst && native ? native : value}
			</span>
			{native ? (
				<span className="text-[0.6875rem] text-muted-foreground tabular-nums">
					{nativeFirst ? value : native}
				</span>
			) : null}
			{amount === "allocated" ? (
				<span className="text-[0.6875rem] text-muted-foreground tabular-nums">
					{formatCurrency(statement.pivot?.amount ?? 0)} here
				</span>
			) : isOverAllocated(statement.amount, allocable) ? (
				<span className="text-[0.6875rem] font-medium text-foreground tabular-nums">
					{formatCurrency(Math.abs(allocable))} over
				</span>
			) : allocable !== statement.amount && (amount === "allocable" || allocable !== 0) ? (
				<span className="text-[0.6875rem] text-muted-foreground tabular-nums">
					{allocable === 0 ? "Fully allocated" : `${formatCurrency(allocable)} left`}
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
	native = false,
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
						) : null}
					</div>
				),
			},
			{
				id: "amount",
				header: () => <span className="block text-right">Amount</span>,
				meta: { width: "w-40" },
				cell: ({ row }) => (
					<StatementAmount
						statement={row.original}
						amount={amount}
						nativeFirst={native}
					/>
				),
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
		[amount, showAccount, onOpen, grouped, native],
	)
}

export function useStatementMobileRow<TStatement extends StatementRow>({
	amount = "amount",
	showAccount = true,
	onOpen,
	leading,
	grouped = false,
	native = false,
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
									{[showAccount ? statement.account.name : null, time]
										.filter(Boolean)
										.join(" · ")}
								</span>
							</p>
						</div>
					</div>
					<StatementAmount statement={statement} amount={amount} nativeFirst={native} />
					<span />
				</>
			)
		},
		[amount, showAccount, onOpen, leading, grouped, native],
	)
}
