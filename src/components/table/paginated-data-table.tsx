import type { ColumnDef, Row } from "@tanstack/react-table"
import { memo, useMemo } from "react"
import DataTable from "@/components/table/data-table"
import PaginationFooter from "@/components/table/pagination-footer"
import PaginationHeader from "@/components/table/pagination-header"
import type { RowGroup } from "@/components/table/row-groups"
import type { Paginated } from "@/types"

function PaginatedDataTable<TData extends { id: string }, TValue>({
	paginated,
	columns,
	header,
	footer,
	selectedIds,
	emptyMessage = "No results.",
	mobileRow,
	listHeader,
	loading,
	groupBy,
	onRowClick,
}: {
	paginated: Paginated<TData>
	columns: ColumnDef<TData, TValue>[]
	header?: React.ComponentProps<typeof PaginationHeader>
	footer: { summary: React.ReactNode }
	selectedIds?: string[]
	emptyMessage?: string
	mobileRow?: (row: Row<TData>) => React.ReactNode
	listHeader?: React.ReactNode
	loading?: boolean
	groupBy?: RowGroup<TData>
	onRowClick?: (row: TData) => void
}) {
	const tableFooter = useMemo(
		() => (
			<PaginationFooter
				summary={loading ? null : footer.summary}
				page={paginated.current_page}
				lastPage={paginated.last_page}
			/>
		),
		[loading, footer.summary, paginated.current_page, paginated.last_page],
	)
	return (
		<div className="flex min-w-0 flex-col gap-4">
			{header ? <PaginationHeader {...header} /> : null}
			<DataTable
				data={paginated.data}
				columns={columns}
				footer={tableFooter}
				selectedIds={selectedIds}
				emptyMessage={emptyMessage}
				mobileRow={mobileRow}
				listHeader={listHeader}
				loading={loading}
				pageKey={`${paginated.current_page}:${paginated.per_page}`}
				groupBy={groupBy}
				onRowClick={onRowClick}
			/>
		</div>
	)
}

export default memo(PaginatedDataTable) as typeof PaginatedDataTable
