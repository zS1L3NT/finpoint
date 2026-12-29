"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import StatementDialog from "@/components/dialogs/statement"
import StatementEntryDialog from "@/components/dialogs/statement-entry"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import { byDay } from "@/components/table/row-groups"
import { useStatementColumns, useStatementMobileRow } from "@/components/table/statement-columns"
import StatementFilterBar from "@/components/table/statement-filter-bar"
import { Button } from "@/components/ui/button"
import { useHistory } from "@/history"
import { useCloseWhenUnlinked } from "@/hooks/use-close-when-unlinked"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { useUrlParams } from "@/hooks/use-url-params"
import { pluralize, selectableAccounts } from "@/lib/utils"
import { listAccounts } from "@/logic/accounts"
import { rawParams } from "@/logic/filter-params"
import {
	filterStatements,
	getStatement,
	listStatements,
	parseStatementFilters,
	STATEMENT_FILTERS,
} from "@/logic/statements"
import type { Statement } from "@/types"

export default function StatementsPage() {
	const { latest } = useHistory()
	const [isCreatingStatement, setIsCreatingStatement] = useState(false)
	const { params: searchParams } = useUrlParams()
	const {
		account_id: accountId,
		is_pending: isPending,
		is_unallocated: isUnallocated,
		start_date: startDate,
		end_date: endDate,
		min_amount: minAmount,
		max_amount: maxAmount,
	} = rawParams(STATEMENT_FILTERS, searchParams)
	const filters = useMemo(
		() =>
			parseStatementFilters(
				new URLSearchParams(
					Object.entries({
						account_id: accountId,
						is_pending: isPending,
						is_unallocated: isUnallocated,
						start_date: startDate,
						end_date: endDate,
						min_amount: minAmount,
						max_amount: maxAmount,
					}).filter((entry): entry is [string, string] => entry[1] !== null),
				),
			),
		[accountId, isPending, isUnallocated, startDate, endDate, minAmount, maxAmount],
	)

	const { query, restored, pageSize, paginate, handleQueryChange, setParams } =
		usePaginatedTableState()

	// `?statement=` opens one over the list: the links that once led to a Statement's own page.
	const [openStatement, setOpenStatement] = useState<Statement | null>(null)
	const linked = searchParams.get("statement")
	useEffect(() => {
		if (!linked) return
		let isLinked = true
		getStatement(linked).then(
			statement => isLinked && setOpenStatement(statement),
			() => isLinked && toast.error("Unable to open this Statement."),
		)
		return () => {
			isLinked = false
		}
	}, [linked])
	useCloseWhenUnlinked(linked, () => setOpenStatement(null))
	const closeStatement = () => {
		setOpenStatement(null)
		if (linked) setParams({ statement: null }, { replace: true })
	}

	const accounts = useLiveQuery(() => listAccounts(), [])
	const statementsQuery = useLiveQuery(() => listStatements(), [])
	const listInput = useDeferredList(
		useMemo(
			() => ({ statementsQuery, filters, query, pageSize, paginate }),
			[statementsQuery, filters, query, pageSize, paginate],
		),
		(shown, next) =>
			restored ||
			(shown.statementsQuery === next.statementsQuery &&
				shown.filters === next.filters &&
				shown.query === next.query),
	)
	const statements = useMemo(
		() =>
			filterStatements(listInput.statementsQuery ?? [], {
				...listInput.filters,
				query: listInput.query || null,
				exclude_closed: true,
			}),
		[listInput.statementsQuery, listInput.filters, listInput.query],
	)
	const paginated = useMemo(
		() =>
			listInput.statementsQuery === undefined || listInput.pageSize === undefined
				? undefined
				: listInput.paginate(statements),
		[listInput.statementsQuery, listInput.pageSize, listInput.paginate, statements],
	)
	const columns = useStatementColumns<Statement>({
		onOpen: setOpenStatement,
		grouped: true,
	})
	const mobileRow = useStatementMobileRow<Statement>({
		onOpen: setOpenStatement,
		grouped: true,
	})
	const tableHeader = useMemo(
		() => ({
			query,
			onQueryChange: handleQueryChange,
			searchPlaceholder: "Search descriptions...",
			filters: (
				<StatementFilterBar
					spec={STATEMENT_FILTERS}
					accounts={accounts ?? []}
					dateRangeId="statements_date_range"
				/>
			),
			actions: (
				<StatementEntryDialog
					accounts={selectableAccounts(accounts ?? [])}
					isOpen={isCreatingStatement}
					setIsOpen={setIsCreatingStatement}
					trigger={
						<Button className="w-full sm:w-auto">
							<IconifyIcon icon="lucide:plus" /> Create Statement
						</Button>
					}
				/>
			),
		}),
		[query, handleQueryChange, accounts, isCreatingStatement],
	)
	const tableFooter = useMemo(
		() => ({
			summary: paginated
				? `Showing ${paginated.data.length} of ${pluralize(paginated.total, "Statement")}.`
				: null,
		}),
		[paginated],
	)

	if (
		accounts === undefined ||
		statementsQuery === undefined ||
		pageSize === undefined ||
		paginated === undefined
	)
		return null

	return (
		<>
			<PageContent>
				<PageHeader
					title="Statements"
					subtitle="Imported and manually entered activity across your Accounts."
					back={latest ?? undefined}
				/>

				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					header={tableHeader}
					footer={tableFooter}
					mobileRow={mobileRow}
					groupBy={byDay<Statement>("Statement")}
					onRowClick={setOpenStatement}
					emptyMessage="No Statements found."
					loading={statementsQuery === undefined || pageSize === undefined}
				/>
			</PageContent>

			{openStatement ? (
				<StatementDialog
					statement={openStatement}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) closeStatement()
					}}
				/>
			) : null}
		</>
	)
}
