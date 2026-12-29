"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { motion } from "framer-motion"
import { useMemo, useState } from "react"
import { AccountBadge, accountSummary, CurrencyAmount } from "@/components/account-summary"
import AccountDialog from "@/components/dialogs/account"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import PaginationHeader from "@/components/table/pagination-header"
import { isInteractiveTarget } from "@/components/table/row-groups"
import { Button } from "@/components/ui/button"
import { useHistory } from "@/history"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { useNavigate } from "@/hooks/use-url-params"
import { baseCurrency, holdings } from "@/lib/currencies"
import { cardEnter } from "@/lib/motion"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"
import { type AccountActivity, listAccounts, searchAccounts } from "@/logic/accounts"
import { pathAccount, pathAllocator } from "@/routes"
import type { Account } from "@/types"

type AccountRow = Account & AccountActivity

const ACCOUNT_STATES = [
	{ label: "Open", closed: false },
	{ label: "Closed", closed: true },
]

export default function AccountsPage() {
	const [creating, setCreating] = useState(false)
	const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null)

	const { query: typed, restored, handleQueryChange } = usePaginatedTableState()

	const loaded = useLiveQuery(() => listAccounts(), [])
	const { list, query } = useDeferredList(
		useMemo(() => ({ list: loaded, query: typed }), [loaded, typed]),
		() => restored,
	)
	const accounts = list && searchAccounts(list, query)

	return (
		<>
			<PageContent>
				<PageHeader
					title="Accounts"
					subtitle="Balances and activity across imported and manual Accounts."
				/>
				<PaginationHeader
					query={typed}
					onQueryChange={handleQueryChange}
					searchPlaceholder="Search Accounts..."
					actions={
						accounts === undefined ? null : (
							<AccountDialog
								isOpen={creating}
								setIsOpen={setCreating}
								trigger={
									<Button className="w-full sm:w-auto">
										<IconifyIcon icon="lucide:plus" />
										Create Manual Account
									</Button>
								}
							/>
						)
					}
				/>

				{accounts === undefined ? null : accounts.length === 0 ? (
					<p className="rounded-xl border border-dashed p-10 text-center text-xs text-muted-foreground">
						{query
							? "No Accounts match your search."
							: "No Accounts yet. Import a bank export or create a Manual Account."}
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
	const navigate = useNavigate()
	const { handlePush } = useHistory()
	const net = account.inflow_30d - account.outflow_30d
	const open = () => {
		handlePush("Accounts")()
		navigate(pathAccount(account.id))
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
				<AccountBadge account={account} />
				<div className="min-w-0 flex-1">
					<h4 className="truncate text-sm font-semibold">{account.name}</h4>
					<p className="truncate text-xs text-muted-foreground">
						{accountSummary(account)}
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

			<div className="flex items-start justify-between gap-3">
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
				{!account.closed_at && (account.inflow_30d || account.outflow_30d) ? (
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

			<ul aria-label="Currencies" className="flex flex-wrap gap-2">
				{holdings(account).map(money => (
					<li
						key={money.currency ?? baseCurrency()}
						className="grid min-w-20 rounded-lg bg-muted/60 px-2.5 py-1.5"
					>
						<CurrencyAmount money={money} />
					</li>
				))}
			</ul>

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
							navigate(pathAllocator({ account_id: account.id }))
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
