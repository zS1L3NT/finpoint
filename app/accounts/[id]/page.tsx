"use client"

import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { use, useMemo, useState } from "react"
import { AccountBadge, accountSummary, CurrencyAmount } from "@/components/account-summary"
import AccountDialog from "@/components/dialogs/account"
import StatementDialog from "@/components/dialogs/statement"
import StatementEntryDialog from "@/components/dialogs/statement-entry"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import PaginationHeader from "@/components/table/pagination-header"
import { byDay } from "@/components/table/row-groups"
import { useStatementColumns, useStatementMobileRow } from "@/components/table/statement-columns"
import { Button } from "@/components/ui/button"
import ValueSwap from "@/components/value-swap"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { baseCurrency, formatCurrency, formatMoney, holdings } from "@/lib/currencies"
import { cn, pluralize } from "@/lib/utils"
import { getAccount } from "@/logic/accounts"
import { filterStatements, listStatements } from "@/logic/statements"
import { pathAccounts, pathAllocator, pathAllocatorPending } from "@/routes"
import type { Statement } from "@/types"

export default function AccountPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = use(params)
	const [isEditingAccount, setIsEditingAccount] = useState(false)
	const [creating, setCreating] = useState(false)
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)

	const {
		query,
		params: search,
		restored,
		pageSize,
		paginate,
		handleQueryChange,
		setParams,
	} = usePaginatedTableState()

	const account = useLiveQuery(() => (id ? getAccount(id).catch(() => null) : null), [id])
	const held = account ? holdings(account) : []
	const currencies = held.some(({ currency }) => currency) ? held : []
	const chosen = search.get("currency")
	const selected = currencies.find(({ currency = baseCurrency() }) => currency === chosen)
	const code = selected && (selected.currency ?? baseCurrency())
	const statementsQuery = useLiveQuery(() => listStatements({ account_id: id }), [id])
	const list = useDeferredList(
		useMemo(
			() => ({ statementsQuery, query, chosen, pageSize, paginate }),
			[statementsQuery, query, chosen, pageSize, paginate],
		),
		(shown, next) =>
			restored ||
			(shown.statementsQuery === next.statementsQuery &&
				shown.query === next.query &&
				shown.chosen === next.chosen),
	)
	const listCode = currencies
		.map(({ currency = baseCurrency() }) => currency)
		.find(currency => currency === list.chosen)
	const statements = useMemo(
		() =>
			filterStatements(list.statementsQuery ?? [], { query: list.query }).filter(
				({ currency = baseCurrency() }) => !listCode || currency === listCode,
			),
		[list.statementsQuery, list.query, listCode],
	)
	const paginated = useMemo(() => list.paginate(statements), [list.paginate, statements])

	const columns = useStatementColumns<Statement>({
		showAccount: false,
		onOpen: setOpenStatement,
		grouped: true,
	})
	const mobileRow = useStatementMobileRow<Statement>({
		showAccount: false,
		onOpen: setOpenStatement,
		grouped: true,
	})

	// undefined means the live query is still resolving; only null is genuinely missing.
	if (account === undefined) return null

	if (!account) {
		return (
			<>
				<PageContent>
					<p className="text-xs text-muted-foreground">Account not found.</p>
				</PageContent>
			</>
		)
	}

	const flow = code
		? (account.flows_30d[code] ?? { inflow: 0, outflow: 0 })
		: { inflow: account.inflow_30d, outflow: account.outflow_30d }

	return (
		<>
			<PageContent>
				<PageHeader
					leading={<AccountBadge account={account} />}
					title={account.name}
					subtitle={accountSummary(account)}
					actions={
						<div className="flex gap-2 *:flex-1 sm:*:flex-none">
							{account.closed_at ? null : (
								<StatementEntryDialog
									accounts={[account]}
									isOpen={creating}
									setIsOpen={setCreating}
									trigger={
										<Button>
											<IconifyIcon icon="lucide:plus" />
											Create Statement
										</Button>
									}
								/>
							)}
							<AccountDialog
								account={account}
								isOpen={isEditingAccount}
								setIsOpen={setIsEditingAccount}
								trigger={
									<Button variant="outline">
										<IconifyIcon icon="lucide:pencil" /> Edit Account
									</Button>
								}
							/>
						</div>
					}
					back={{
						name: "Accounts",
						url: pathAccounts(),
					}}
				/>

				{account.unallocated_count || account.pending_count ? (
					<section
						aria-label="Review this Account"
						className="flex flex-wrap items-center gap-2"
					>
						{[
							{
								count: account.pending_count,
								label: "Pending Statement",
								icon: "lucide:circle-dashed",
								href: pathAllocatorPending({ account_id: account.id }),
							},
							{
								count: account.unallocated_count,
								label: "Unallocated Statement",
								icon: "lucide:inbox",
								href: pathAllocator({ account_id: account.id }),
							},
						].map(({ count, label, icon, href }) =>
							count ? (
								<Button
									key={label}
									variant="outline"
									size="sm"
									className="active:not-aria-[haspopup]:scale-100"
									asChild
								>
									<Link href={href}>
										<IconifyIcon icon={icon} />
										{pluralize(count, label)}
									</Link>
								</Button>
							) : null,
						)}
					</section>
				) : null}

				<div className="grid gap-4 rounded-xl border bg-card p-4">
					<section
						aria-label="Balance"
						className="flex flex-wrap items-start gap-x-8 gap-y-4"
					>
						<div className="min-w-0 @2xl/page:min-w-72">
							<p className="text-xs text-muted-foreground">
								{selected ? `${code} balance` : "Balance"}
							</p>
							<div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5">
								<p
									className={cn(
										"text-3xl font-semibold tracking-tight tabular-nums",
										account.closed_at && "text-muted-foreground",
									)}
								>
									<ValueSwap
										value={
											selected
												? formatMoney(selected)
												: formatCurrency(account.balance)
										}
									/>
								</p>
								{selected?.currency ? (
									<p className="text-xs text-muted-foreground tabular-nums">
										Worth {formatCurrency(selected.amount)}
									</p>
								) : null}
							</div>
						</div>
						{account.closed_at ? null : (
							<dl className="flex gap-8">
								{[
									{ label: "Money in · 30 days", amount: flow.inflow },
									{ label: "Money out · 30 days", amount: flow.outflow },
								].map(({ label, amount }) => (
									<div key={label}>
										<dt className="text-xs text-muted-foreground">{label}</dt>
										<dd className="mt-1 text-lg font-semibold tabular-nums">
											<ValueSwap value={formatCurrency(amount, code)} />
										</dd>
									</div>
								))}
							</dl>
						)}
					</section>

					{currencies.length ? (
						<fieldset aria-label="Currencies" className="flex flex-wrap gap-2">
							{[undefined, ...currencies].map(money => {
								const value = money && (money.currency ?? baseCurrency())
								return (
									<button
										key={value ?? "all"}
										type="button"
										aria-pressed={value === code}
										onClick={() =>
											setParams({ currency: value ?? null, page: null })
										}
										className="grid min-w-20 cursor-pointer rounded-lg border bg-background px-2.5 py-2 text-left transition-colors duration-150 ease-out outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:border-foreground"
									>
										{money ? (
											<CurrencyAmount money={money} />
										) : (
											<CurrencyAmount
												label="All"
												money={{ amount: account.balance }}
											/>
										)}
									</button>
								)
							})}
						</fieldset>
					) : null}
				</div>

				<PaginationHeader
					query={query}
					onQueryChange={handleQueryChange}
					searchPlaceholder="Search Statements..."
				/>

				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					loading={list.statementsQuery === undefined || list.pageSize === undefined}
					footer={{
						summary: `Showing ${paginated.data.length} of ${pluralize(paginated.total, "Statement")}.`,
					}}
					mobileRow={mobileRow}
					groupBy={byDay<Statement>(
						"Statement",
						row => (listCode && row.native_amount) ?? row.amount,
						undefined,
						listCode,
					)}
					onRowClick={setOpenStatement}
					emptyMessage="No Statements found."
				/>
			</PageContent>

			{openStatement ? (
				<StatementDialog
					statement={openStatement}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) setOpenStatement(null)
					}}
				/>
			) : null}
		</>
	)
}
