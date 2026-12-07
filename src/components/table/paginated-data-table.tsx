import {
	type ColumnDef,
	flexRender,
	getCoreRowModel,
	type Row,
	useReactTable,
} from "@tanstack/react-table"
import { Fragment, memo } from "react"
import PaginationFooter from "@/components/table/pagination-footer"
import PaginationHeader from "@/components/table/pagination-header"
import {
	GroupHeaderRow,
	groupStarts,
	isInteractiveTarget,
	LeavingRows,
	MOBILE_LIST_CLASS,
	MobileGroupHeader,
	MobileRow,
	type RowGroup,
} from "@/components/table/row-groups"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table"
import { useRowEntrance } from "@/hooks/use-row-cascade"
import { rowEnter, rowLeave } from "@/lib/motion"
import { cn } from "@/lib/utils"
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
	/** Heads the narrow-screen list, which otherwise has no header row. */
	listHeader?: React.ReactNode
	loading?: boolean
	groupBy?: RowGroup<TData>
	onRowClick?: (row: TData) => void
}) {
	const table = useReactTable({
		data: paginated.data,
		columns,
		getCoreRowModel: getCoreRowModel(),
		getRowId: row => row.id,
	})
	const rows = table.getRowModel().rows
	const { entrance, rowsKey } = useRowEntrance(
		loading ?? false,
		rows.map(row => row.id).join("|"),
		`${paginated.current_page}:${paginated.per_page}`,
	)
	const starts = groupStarts(
		rows.map(row => row.original),
		groupBy,
	)
	const columnInfo = table.getVisibleLeafColumns().map(column => ({
		id: column.id,
		className:
			column.columnDef.meta && "width" in column.columnDef.meta
				? `${column.columnDef.meta.width}`
				: undefined,
	}))
	const clickRow = (row: TData) => (event: React.MouseEvent) => {
		if (onRowClick && !isInteractiveTarget(event.target)) onRowClick(row)
	}
	// Only selectable tables animate rows leaving; elsewhere removals stay immediate.
	const Leaving = selectedIds ? LeavingRows : Fragment
	const leave = (ids: string[]) =>
		selectedIds ? rowLeave(ids.every(id => selectedIds.includes(id))) : undefined

	return (
		<div className="@container/table flex min-w-0 flex-col gap-4">
			{header ? <PaginationHeader {...header} /> : null}

			{mobileRow ? (
				<div
					className={cn(
						MOBILE_LIST_CLASS,
						"min-w-0 divide-y overflow-hidden rounded-lg border bg-card @5xl/table:hidden",
					)}
				>
					{listHeader ? (
						<div className="col-span-full flex h-10 items-center gap-3 px-3 text-sm font-medium">
							{listHeader}
						</div>
					) : null}
					<Fragment key={rowsKey}>
						<Leaving>
							{loading ? null : rows.length ? (
								rows.flatMap((row, index) => {
									const group = starts.get(index)
									return [
										group && groupBy ? (
											<MobileGroupHeader
												key={`group-${group.key}`}
												group={groupBy}
												groupKey={group.key}
												rows={group.rows}
												index={index}
												entrance={entrance}
												leave={leave(group.rows.map(r => r.id))}
											/>
										) : null,
										<MobileRow
											key={row.id}
											index={index}
											entrance={entrance}
											{...leave([row.id])}
											data-state={selectedIds?.includes(row.id) && "selected"}
											onClick={
												onRowClick ? clickRow(row.original) : undefined
											}
											className={cn(
												"px-3 py-2.5 text-sm transition-colors duration-150 ease-out data-[state=selected]:bg-muted",
												onRowClick && "cursor-pointer active:bg-muted/60",
											)}
										>
											{mobileRow(row)}
										</MobileRow>,
									]
								})
							) : (
								<div
									key="empty"
									className="col-span-full p-8 text-center text-sm text-muted-foreground"
								>
									{emptyMessage}
								</div>
							)}
						</Leaving>
					</Fragment>
				</div>
			) : null}

			<div
				className={cn(
					"overflow-hidden rounded-lg border bg-card",
					mobileRow ? "hidden @5xl/table:block" : null,
				)}
			>
				<Table className="table-fixed overflow-hidden">
					<TableHeader>
						{table.getHeaderGroups().map(headerGroup => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map(header => (
									<TableHead
										key={header.id}
										className={
											header.column.columnDef.meta &&
											"width" in header.column.columnDef.meta
												? `${header.column.columnDef.meta?.width}`
												: undefined
										}
									>
										{header.isPlaceholder
											? null
											: flexRender(
													header.column.columnDef.header,
													header.getContext(),
												)}
									</TableHead>
								))}
							</TableRow>
						))}
					</TableHeader>
					<TableBody key={loading ? "loading" : "rows"}>
						<Fragment key={rowsKey}>
							<Leaving>
								{loading ? null : rows.length ? (
									rows.flatMap((row, index) => {
										const group = starts.get(index)
										return [
											group && groupBy ? (
												<GroupHeaderRow
													key={`group-${group.key}`}
													group={groupBy}
													groupKey={group.key}
													rows={group.rows}
													columns={columnInfo}
													enter={{
														...rowEnter(index, entrance),
														...leave(group.rows.map(r => r.id)),
													}}
												/>
											) : null,
											<TableRow
												key={row.id}
												{...rowEnter(index, entrance)}
												{...leave([row.id])}
												data-state={
													selectedIds?.includes(row.id) && "selected"
												}
												onClick={
													onRowClick ? clickRow(row.original) : undefined
												}
												className={cn(
													onRowClick &&
														"cursor-pointer active:bg-muted/60",
												)}
											>
												{row.getVisibleCells().map(cell => (
													<TableCell
														key={cell.id}
														className={
															cell.column.columnDef.meta &&
															"width" in cell.column.columnDef.meta
																? `${cell.column.columnDef.meta?.width}`
																: undefined
														}
													>
														{flexRender(
															cell.column.columnDef.cell,
															cell.getContext(),
														)}
													</TableCell>
												))}
											</TableRow>,
										]
									})
								) : (
									<TableRow key="empty">
										<TableCell
											colSpan={columns.length}
											className="h-24 text-center text-muted-foreground"
										>
											{emptyMessage}
										</TableCell>
									</TableRow>
								)}
							</Leaving>
						</Fragment>
					</TableBody>
				</Table>
			</div>

			{footer ? (
				<PaginationFooter
					summary={loading ? null : footer.summary}
					page={paginated.current_page}
					lastPage={paginated.last_page}
				/>
			) : null}
		</div>
	)
}

export default memo(PaginatedDataTable) as typeof PaginatedDataTable
