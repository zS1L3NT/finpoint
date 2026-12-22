"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { use, useMemo, useState } from "react"
import AccountDialog from "@/components/dialogs/account"
import StatementEntryDialog from "@/components/dialogs/pending-statement"
import StatementDialog from "@/components/dialogs/statement"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import { Metric, MetricGrid } from "@/components/metric"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import { byDay } from "@/components/table/row-groups"
import { useStatementColumns, useStatementMobileRow } from "@/components/table/statement-columns"
import { Button } from "@/components/ui/button"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { bankMeta } from "@/lib/banks"
import { formatCurrency, formatDatetime, pluralize } from "@/lib/utils"
import { getAccount } from "@/logic/accounts"
import { listStatements } from "@/logic/statements"
import { pathAccounts } from "@/routes"
import type { Statement } from "@/types"

export default function AccountPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = use(params)
	const [isEditingAccount, setIsEditingAccount] = useState(false)
	const [creating, setCreating] = useState(false)
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)

	const { pageSize, paginate } = usePaginatedTableState()

	const account = useLiveQuery(() => (id ? getAccount(id).catch(() => null) : null), [id])
	const statementsQuery = useLiveQuery(() => listStatements({ account_id: id ?? null }), [id])
	const statements = statementsQuery ?? []
	const paginated = useMemo(() => paginate(statements), [paginate, statements])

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

	return (
		<>
			<PageContent>
				<PageHeader
					title={account.name}
					subtitle={
						account.origin === "manual"
							? `Manual Account · ${formatCurrency(account.balance)}`
							: `${bankMeta(account.bank).label} Account · ID ${account.id}`
					}
					actions={
						<>
							{account.origin === "manual" && !account.closed_at ? (
								<StatementEntryDialog
									manual
									accounts={[account]}
									isOpen={creating}
									setIsOpen={setCreating}
									trigger={
										<Button className="w-full sm:w-auto">
											<IconifyIcon icon="lucide:plus" />
											Create Statement
										</Button>
									}
								/>
							) : null}
							<AccountDialog
								account={account}
								isOpen={isEditingAccount}
								setIsOpen={setIsEditingAccount}
								trigger={
									<Button
										variant={
											account.origin === "manual" ? "outline" : "default"
										}
										className="w-full sm:w-auto"
									>
										<IconifyIcon icon="lucide:pencil" /> Edit Account
									</Button>
								}
							/>
						</>
					}
					back={{
						name: "Accounts",
						url: pathAccounts(),
					}}
				/>

				<MetricGrid>
					<Metric
						icon="lucide:credit-card"
						label="Statements"
						value={account.statements_count.toLocaleString()}
						detail={
							account.last_activity
								? `Last activity ${formatDatetime(account.last_activity)}`
								: "No activity yet"
						}
					/>
					<Metric
						icon="lucide:link-2-off"
						label="Unallocated"
						value={account.unallocated_count.toLocaleString()}
						detail={
							account.pending_count
								? pluralize(account.pending_count, "Pending Statement")
								: "No Pending Statements"
						}
						tone={account.unallocated_count ? "negative" : "positive"}
					/>
					<Metric
						icon="lucide:arrow-down-left"
						label="Money in · 30 days"
						value={formatCurrency(account.inflow_30d)}
						detail={
							account.origin === "manual"
								? "Confirmed Statements"
								: "Imported and Pending Statements"
						}
					/>
					<Metric
						icon="lucide:arrow-up-right"
						label="Money out · 30 days"
						value={formatCurrency(account.outflow_30d)}
						detail={`Net ${formatCurrency(account.inflow_30d - account.outflow_30d)}`}
					/>
				</MetricGrid>

				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					loading={statementsQuery === undefined || pageSize === undefined}
					footer={{
						summary: `Showing ${paginated.data.length} of ${pluralize(paginated.total, "Statement")}.`,
					}}
					mobileRow={mobileRow}
					groupBy={byDay<Statement>("Statement")}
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
