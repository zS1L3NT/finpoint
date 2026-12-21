import type { ColumnDef, Row } from "@tanstack/react-table"
import { createContext, memo, useContext, useMemo } from "react"
import DataTable from "@/components/table/data-table"
import PaginationFooter from "@/components/table/pagination-footer"
import PaginationHeader from "@/components/table/pagination-header"
import type { RowGroup } from "@/components/table/row-groups"
import type { Paginated } from "@/types"

const HeaderContext = createContext<React.ComponentProps<typeof PaginationHeader> | null>(null)

function TableHeader() {
	const header = useContext(HeaderContext)
	return header ? <PaginationHeader {...header} /> : null
}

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
	const liveHeader = useMemo(() => <TableHeader />, [])
	return (
		<HeaderContext value={header ?? null}>
			<DataTable
				data={paginated.data}
				columns={columns}
				header={liveHeader}
				footer={
					<PaginationFooter
						summary={loading ? null : footer.summary}
						page={paginated.current_page}
						lastPage={paginated.last_page}
					/>
				}
				selectedIds={selectedIds}
				emptyMessage={emptyMessage}
				mobileRow={mobileRow}
				listHeader={listHeader}
				loading={loading}
				pageKey={`${paginated.current_page}:${paginated.per_page}`}
				groupBy={groupBy}
				onRowClick={onRowClick}
			/>
		</HeaderContext>
	)
}

export default memo(PaginatedDataTable) as typeof PaginatedDataTable
