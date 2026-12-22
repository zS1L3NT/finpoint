"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { motion } from "framer-motion"
import { DateTime } from "luxon"
import { useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"
import AccountDialog from "@/components/dialogs/account"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import { ClearFiltersButton, FilterBar, FilterSelect } from "@/components/table/filter-bar"
import PaginationHeader from "@/components/table/pagination-header"
import { dayLabel, isInteractiveTarget } from "@/components/table/row-groups"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SelectItem } from "@/components/ui/select"
import { useHistory } from "@/history"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { bankMeta } from "@/lib/banks"
import { cardEnter } from "@/lib/motion"
import { themeColor } from "@/lib/palette"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"
import {
	ACCOUNT_FILTERS,
	type AccountActivity,
	listAccounts,
	parseAccountFilters,
} from "@/logic/accounts"
import { clearParams, countFilters } from "@/logic/filter-params"
import { pathAccount, pathAllocator } from "@/routes"
import type { Account } from "@/types"

type AccountRow = Account & AccountActivity

const ACCOUNT_STATES = [
	{ label: "Open", closed: false },
	{ label: "Closed", closed: true },
]

export default function AccountsPage() {
	const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null)
	const searchParams = useSearchParams()
	const { is_closed } = parseAccountFilters(searchParams)

	const { query, handleQueryChange, setParams } = usePaginatedTableState()

	const accounts = useLiveQuery(() => listAccounts({ query, is_closed }), [query, is_closed])

	return (
		<>
			<PageContent>
				<PageHeader title="Accounts" subtitle="Created automatically by the Importer." />

				<PaginationHeader
					query={query}
					onQueryChange={handleQueryChange}
					searchPlaceholder="Search Accounts..."
					filters={
						<FilterBar>
							<FilterSelect
								name="status"
								icon="lucide:archive"
								value={is_closed === undefined ? null : String(is_closed)}
								onValueChange={value => setParams({ is_closed: value })}
							>
								<SelectItem value="all">Any status</SelectItem>
								<SelectItem value="false">Open</SelectItem>
								<SelectItem value="true">Closed</SelectItem>
							</FilterSelect>
							<ClearFiltersButton
								count={countFilters(ACCOUNT_FILTERS, searchParams)}
								onClear={() => setParams(clearParams(ACCOUNT_FILTERS))}
							/>
						</FilterBar>
					}
				/>

				{accounts === undefined ? null : accounts.length === 0 ? (
					<p className="rounded-xl border border-dashed p-10 text-center text-xs text-muted-foreground">
						{query
							? "No Accounts match your search."
							: is_closed !== undefined
								? "No Accounts match your filters."
								: "No Accounts yet. Import a bank export to create one."}
					</p>
				) : (
					ACCOUNT_STATES.map(({ label, closed }) => {
						const items = accounts.filter(account => !!account.closed_at === closed)
						const offset = closed ? accounts.length - items.length : 0
						return items.length ? (
							<section key={label} className="grid gap-3">
								<h3 className="text-sm font-semibold text-muted-foreground">
									{label} · {items.length}
								</h3>
								<div className="grid gap-4 @2xl/page:grid-cols-2 @5xl/page:grid-cols-3">
									{items.map((account, index) => (
										<motion.div
											key={account.id}
											className="grid min-w-0 grid-cols-1"
											{...cardEnter(offset + index)}
										>
											<AccountCard
												account={account}
												onEdit={() => setEditingAccount(account)}
											/>
										</motion.div>
									))}
								</div>
							</section>
						) : null
					})
				)}
			</PageContent>

			{editingAccount ? (
				<AccountDialog
					account={editingAccount}
					isOpen
					setIsOpen={open => {
						if (!open) setEditingAccount(null)
					}}
				/>
			) : null}
		</>
	)
}

function AccountCard({ account, onEdit }: { account: AccountRow; onEdit: () => void }) {
	const router = useRouter()
	const { handlePush } = useHistory()
	const bank = bankMeta(account.bank)
	const moved = account.inflow_30d + account.outflow_30d
	const net = account.inflow_30d - account.outflow_30d
	const open = () => {
		handlePush("Accounts")()
		router.push(pathAccount(account.id))
	}

	return (
		<article
			className={cn(
				"group flex min-w-0 cursor-pointer flex-col gap-4 rounded-xl border p-4 transition-[box-shadow,transform] duration-150 ease-out hover:shadow-md active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100",
				account.closed_at ? "bg-muted/30" : "bg-card",
			)}
			onClick={event => {
				if (!isInteractiveTarget(event.target)) open()
			}}
			onKeyDown={event => {
				if (event.key === "Enter" && event.target === event.currentTarget) open()
			}}
			tabIndex={0}
		>
			<header className="flex items-start gap-3">
				<span
					className={cn(
						"grid size-10 shrink-0 place-items-center rounded-lg text-xs font-bold text-white",
						account.closed_at && "opacity-50 grayscale",
					)}
					style={{ backgroundColor: themeColor(bank.color) }}
				>
					{bank.short}
				</span>
				<div className="min-w-0 flex-1">
					<h4 className="truncate text-sm font-semibold">{account.name}</h4>
					<p className="truncate text-xs text-muted-foreground">
						{bank.label}
						{account.closed_at
							? ` · closed ${DateTime.fromISO(account.closed_at).toFormat("d MMM yyyy")}`
							: account.last_activity
								? ` · last activity ${dayLabel(account.last_activity.slice(0, 10)).replace(/^(Today|Yesterday)$/, day => day.toLowerCase())}`
								: " · no activity yet"}
					</p>
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					title="Edit"
					aria-label={`Edit ${account.name}`}
					className="-mt-1 -mr-1 opacity-60 group-hover:opacity-100"
					onClick={onEdit}
				>
					<IconifyIcon icon="lucide:pencil" />
				</Button>
			</header>

			<div className="flex items-end justify-between gap-3">
				<div className="min-w-0">
					<p className="text-xs text-muted-foreground">Balance</p>
					<p
						className={cn(
							"mt-0.5 truncate text-2xl font-semibold tracking-tight tabular-nums",
							account.closed_at && "text-muted-foreground",
						)}
					>
						{formatCurrency(account.balance)}
					</p>
				</div>
				{account.closed_at ? (
					<Badge variant="secondary">Closed</Badge>
				) : moved ? (
					<div className="shrink-0 text-right">
						<p className="text-xs text-muted-foreground">Net · 30 days</p>
						<p
							className={cn(
								"mt-0.5 text-sm font-semibold tabular-nums",
								classForCurrency(net),
							)}
						>
							{formatCurrency(net)}
						</p>
					</div>
				) : null}
			</div>

			{account.closed_at ? null : moved ? (
				<div className="grid gap-2">
					<div
						aria-hidden="true"
						className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted"
					>
						<span
							className="bg-creative"
							style={{ width: `${(account.inflow_30d / moved) * 100}%` }}
						/>
						<span className="flex-1 bg-destructive" />
					</div>
					<dl className="flex justify-between gap-3 text-xs">
						{[
							{ label: "In", amount: account.inflow_30d },
							{ label: "Out", amount: 0 - account.outflow_30d },
						].map(({ label, amount }) => (
							<div key={label} className="flex min-w-0 gap-1.5">
								<dt className="text-muted-foreground">{label}</dt>
								<dd className="truncate font-medium tabular-nums">
									{formatCurrency(amount)}
								</dd>
							</div>
						))}
					</dl>
				</div>
			) : (
				<p className="text-xs text-muted-foreground">No money in or out for 30 days</p>
			)}

			<footer className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
				<span>
					{pluralize(account.statements_count, "Statement").replace(
						String(account.statements_count),
						account.statements_count.toLocaleString(),
					)}
				</span>
				{account.unallocated_count ? (
					<a
						href={pathAllocator({ account_id: account.id })}
						onClick={event => {
							event.preventDefault()
							handlePush("Accounts")()
							router.push(pathAllocator({ account_id: account.id }))
						}}
						className="font-medium text-amber-700 hover:underline dark:text-amber-400"
					>
						{account.unallocated_count} unallocated
					</a>
				) : (
					<span className="text-creative">All allocated</span>
				)}
				{account.pending_count ? <span>{account.pending_count} pending</span> : null}
			</footer>
		</article>
	)
}
