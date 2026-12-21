import {
	type ColumnDef,
	flexRender,
	getCoreRowModel,
	type Row,
	useReactTable,
} from "@tanstack/react-table"
import { Fragment, memo, useLayoutEffect, useRef, useState } from "react"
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

// Matches Tailwind's @5xl/table container query (--container-5xl: 64rem).
const TABLE_BREAKPOINT_REM = 64

type TableLayout = "auto" | "list" | "table"
type TreeMode = "list" | "table"

function modeForWidth(width: number): TreeMode {
	const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
	return width >= TABLE_BREAKPOINT_REM * root ? "table" : "list"
}

function DataTable<TData extends { id: string }, TValue>({
	data,
	columns,
	header,
	footer,
	selectedIds,
	emptyMessage,
	mobileRow,
	listHeader,
	loading,
	pageKey,
	groupBy,
	layout = "auto",
	onRowClick,
}: {
	data: TData[]
	columns: ColumnDef<TData, TValue>[]
	header?: React.ReactNode
	footer?: React.ReactNode
	selectedIds?: string[]
	emptyMessage?: string
	mobileRow?: (row: Row<TData>) => React.ReactNode
	listHeader?: React.ReactNode
	loading?: boolean
	pageKey?: string
	groupBy?: RowGroup<TData>
	layout?: TableLayout
	onRowClick?: (row: TData) => void
}) {
	const containerRef = useRef<HTMLDivElement>(null)
	const fixedMode: TreeMode | null = !mobileRow ? "table" : layout === "auto" ? null : layout
	const [measuredMode, setMeasuredMode] = useState<TreeMode | null>(null)
	const activeMode = fixedMode ?? measuredMode

	useLayoutEffect(() => {
		if (fixedMode !== null) return
		const element = containerRef.current
		if (!element) return
		setMeasuredMode(modeForWidth(element.getBoundingClientRect().width))
		const observer = new ResizeObserver(entries => {
			const entry = entries[0]
			if (!entry) return
			const width = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width
			setMeasuredMode(modeForWidth(width))
		})
		observer.observe(element)
		return () => observer.disconnect()
	}, [fixedMode])

	const table = useReactTable({
		data,
		columns,
		getCoreRowModel: getCoreRowModel(),
		getRowId: row => row.id,
	})
	const rows = table.getRowModel().rows
	const { entrance, rowsKey } = useRowEntrance(
		loading ?? false,
		rows.map(row => row.id).join("|"),
		pageKey,
	)
	const lastRenderedRef = useRef<{ mode: TreeMode; rowsKey: string } | null>(null)
	const skipEnter =
		activeMode !== null &&
		lastRenderedRef.current !== null &&
		lastRenderedRef.current.mode !== activeMode &&
		lastRenderedRef.current.rowsKey === rowsKey

	useLayoutEffect(() => {
		if (activeMode !== null) lastRenderedRef.current = { mode: activeMode, rowsKey }
	}, [activeMode, rowsKey])

	const starts =
		activeMode === null
			? null
			: groupStarts(
					rows.map(row => row.original),
					groupBy,
				)
	const columnInfo =
		activeMode === "table"
			? table.getVisibleLeafColumns().map(column => ({
					id: column.id,
					className:
						column.columnDef.meta && "width" in column.columnDef.meta
							? `${column.columnDef.meta.width}`
							: undefined,
				}))
			: null
	const clickRow = (row: TData) => (event: React.MouseEvent) => {
		if (onRowClick && !isInteractiveTarget(event.target)) onRowClick(row)
	}
	const Leaving = selectedIds ? LeavingRows : Fragment
	const leave = (ids: string[]) =>
		selectedIds ? rowLeave(ids.every(id => selectedIds.includes(id))) : undefined
	const noEnter = skipEnter ? ({ initial: false } as const) : undefined

	return (
		<div ref={containerRef} className="@container/table flex min-w-0 flex-col gap-4">
			{header ? header : null}

			{activeMode === "list" && mobileRow ? (
				<div
					className={cn(
						MOBILE_LIST_CLASS,
						"min-w-0 divide-y overflow-hidden rounded-lg border bg-card",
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
									const group = starts?.get(index)
									return [
										group && groupBy ? (
											<MobileGroupHeader
												key={`group-${group.key}`}
												group={groupBy}
												groupKey={group.key}
												rows={group.rows}
												index={index}
												entrance={entrance}
												leave={{
													...leave(group.rows.map(r => r.id)),
													...noEnter,
												}}
											/>
										) : null,
										<MobileRow
											key={row.id}
											index={index}
											entrance={entrance}
											{...leave([row.id])}
											{...noEnter}
											data-state={selectedIds?.includes(row.id) && "selected"}
											onClick={
												onRowClick ? clickRow(row.original) : undefined
											}
											className={cn(
												"px-3 py-2.5 text-sm transition-colors duration-150 ease-out data-[state=selected]:bg-muted",
												onRowClick &&
													"cursor-pointer hover:bg-muted/50 active:bg-muted/60",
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
			) : activeMode === "table" && columnInfo ? (
				<div className="overflow-hidden rounded-lg border bg-card">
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
											const group = starts?.get(index)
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
															...noEnter,
														}}
													/>
												) : null,
												<TableRow
													key={row.id}
													{...rowEnter(index, entrance)}
													{...leave([row.id])}
													{...noEnter}
													data-state={
														selectedIds?.includes(row.id) && "selected"
													}
													onClick={
														onRowClick
															? clickRow(row.original)
															: undefined
													}
													className={cn(
														onRowClick &&
															"cursor-pointer hover:bg-muted/50 active:bg-muted/60",
													)}
												>
													{row.getVisibleCells().map(cell => (
														<TableCell
															key={cell.id}
															className={
																cell.column.columnDef.meta &&
																"width" in
																	cell.column.columnDef.meta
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
			) : null}

			{footer}
		</div>
	)
}

export default memo(DataTable) as typeof DataTable
