import {
	type ColumnDef,
	flexRender,
	getCoreRowModel,
	type Row,
	useReactTable,
} from "@tanstack/react-table"
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react"
import {
	GroupHeaderRow,
	groupStarts,
	isInteractiveTarget,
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
import { animateRowLeave, animateRowSlide, type RowEntrance, rowEnter } from "@/lib/motion"
import { cn } from "@/lib/utils"

// Matches Tailwind's @5xl/table container query (--container-5xl: 64rem).
const TABLE_BREAKPOINT_REM = 64

type TableLayout = "auto" | "list" | "table"
type TreeMode = "list" | "table"

type DisplayItem<TData> =
	| {
			kind: "group"
			key: string
			ids: string[]
			groupKey: string
			rows: TData[]
			index: number
	  }
	| {
			kind: "row"
			key: string
			ids: string[]
			row: Row<TData>
			index: number
	  }

function modeForWidth(width: number): TreeMode {
	const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
	return width >= TABLE_BREAKPOINT_REM * root ? "table" : "list"
}

function useLeavingItems<TData>(
	enabled: boolean,
	rowsKey: string,
	mode: TreeMode | null,
	items: DisplayItem<TData>[],
	selectedIds: string[] | undefined,
) {
	const [, setTick] = useState(0)
	const contextKey = `${mode ?? ""}|${rowsKey}`
	const contextKeyRef = useRef("")
	const prevRef = useRef<{
		rowsKey: string
		mode: TreeMode
		items: DisplayItem<TData>[]
		selected: Set<string>
	} | null>(null)
	const leavingRef = useRef<Map<string, { item: DisplayItem<TData>; anim?: Animation }>>(
		new Map(),
	)
	const dismissedRef = useRef<Set<string>>(new Set())
	const nodesRef = useRef<Map<string, HTMLElement>>(new Map())
	const refCallbacksRef = useRef<Map<string, (node: HTMLElement | null) => void>>(new Map())
	const flipTopsRef = useRef<Map<string, number> | null>(null)
	const slideAnimsRef = useRef<Map<HTMLElement, Animation>>(new Map())

	let displayItems = items
	let newlyLeaving: DisplayItem<TData>[] = []

	if (enabled && mode !== null) {
		const prev = prevRef.current
		if (prev && prev.rowsKey === rowsKey && prev.mode === mode) {
			const currentByKey = new Map(items.map(item => [item.key, item]))
			newlyLeaving = prev.items.filter(
				item =>
					!currentByKey.has(item.key) &&
					!leavingRef.current.has(item.key) &&
					!dismissedRef.current.has(item.key) &&
					item.ids.length > 0 &&
					item.ids.every(id => prev.selected.has(id)),
			)
			if (leavingRef.current.size > 0 || newlyLeaving.length > 0) {
				const newlyKeys = new Set(newlyLeaving.map(item => item.key))
				const merged: DisplayItem<TData>[] = []
				const seen = new Set<string>()
				for (const item of prev.items) {
					const fresh = currentByKey.get(item.key)
					const leaving = leavingRef.current.get(item.key)
					if (fresh) {
						merged.push(fresh)
						seen.add(fresh.key)
					} else if (leaving) {
						merged.push(leaving.item)
						seen.add(item.key)
					} else if (newlyKeys.has(item.key)) {
						merged.push(item)
						seen.add(item.key)
					}
				}
				for (const item of items) {
					if (!seen.has(item.key)) merged.push(item)
				}
				displayItems = merged
			}
		}
	}

	const cancelAll = () => {
		for (const entry of leavingRef.current.values()) entry.anim?.cancel()
		for (const anim of slideAnimsRef.current.values()) anim.cancel()
		leavingRef.current.clear()
		dismissedRef.current.clear()
		slideAnimsRef.current.clear()
		flipTopsRef.current = null
	}

	useEffect(
		() => () => {
			contextKeyRef.current = ""
			for (const entry of leavingRef.current.values()) entry.anim?.cancel()
			for (const anim of slideAnimsRef.current.values()) anim.cancel()
		},
		[],
	)

	useLayoutEffect(() => {
		if (!enabled || mode === null) {
			if (leavingRef.current.size || slideAnimsRef.current.size || flipTopsRef.current) {
				cancelAll()
			}
			contextKeyRef.current = ""
			prevRef.current = null
			return
		}
		if (contextKeyRef.current !== contextKey) {
			cancelAll()
			contextKeyRef.current = contextKey
		}

		const snapshot = flipTopsRef.current
		if (snapshot) {
			flipTopsRef.current = null
			if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
				for (const [key, element] of nodesRef.current) {
					if (!element.isConnected) continue
					const oldTop = snapshot.get(key)
					if (oldTop === undefined) continue
					slideAnimsRef.current.get(element)?.cancel()
					slideAnimsRef.current.delete(element)
					const dy = oldTop - element.getBoundingClientRect().top
					if (Math.abs(dy) > 0.5) {
						const anim = animateRowSlide(element, dy)
						slideAnimsRef.current.set(element, anim)
						void anim.finished
							.catch(() => undefined)
							.finally(() => {
								if (slideAnimsRef.current.get(element) === anim) {
									slideAnimsRef.current.delete(element)
								}
							})
					}
				}
			}
		}

		for (const item of items) {
			const leaving = leavingRef.current.get(item.key)
			if (leaving) {
				leaving.anim?.cancel()
				leavingRef.current.delete(item.key)
			}
			dismissedRef.current.delete(item.key)
		}

		if (newlyLeaving.length > 0) {
			const batchContext = contextKey
			const batchKeys: string[] = []
			const finished: Promise<unknown>[] = []
			for (const item of newlyLeaving) {
				batchKeys.push(item.key)
				const element = nodesRef.current.get(item.key)
				const anim = element ? animateRowLeave(element) : undefined
				leavingRef.current.set(item.key, { item, anim })
				if (anim) finished.push(anim.finished.catch(() => undefined))
			}
			void Promise.all(finished).then(() => {
				if (contextKeyRef.current !== batchContext) return
				if (!batchKeys.some(key => leavingRef.current.has(key))) return
				const tops = new Map<string, number>()
				for (const [key, element] of nodesRef.current) {
					if (!element.isConnected || leavingRef.current.has(key)) continue
					tops.set(key, element.getBoundingClientRect().top)
				}
				flipTopsRef.current = tops
				for (const key of batchKeys) {
					leavingRef.current.delete(key)
					dismissedRef.current.add(key)
				}
				setTick(tick => tick + 1)
			})
		}

		prevRef.current = {
			rowsKey,
			mode,
			items: displayItems,
			selected: new Set(selectedIds),
		}
	})

	const refFor = (key: string) => {
		if (!enabled) return undefined
		let callback = refCallbacksRef.current.get(key)
		if (!callback) {
			callback = (node: HTMLElement | null) => {
				if (node) nodesRef.current.set(key, node)
				else nodesRef.current.delete(key)
			}
			refCallbacksRef.current.set(key, callback)
		}
		return callback
	}

	return { displayItems, refFor }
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

	// Freeze each rowsKey's entrance mode and per-row index so CSS @keyframes play only on mount,
	// never replaying on pure removals, selection updates, or container breakpoint switches.
	const mountRef = useRef<{
		rowsKey: string
		mode: TreeMode
		entrance: RowEntrance
		skip: boolean
		indices: Map<string, number>
	} | null>(null)
	if (activeMode !== null) {
		const prev = mountRef.current
		if (!prev || prev.rowsKey !== rowsKey) {
			mountRef.current = {
				rowsKey,
				mode: activeMode,
				entrance,
				skip: false,
				indices: new Map(),
			}
		} else if (prev.mode !== activeMode) {
			mountRef.current = {
				rowsKey,
				mode: activeMode,
				entrance: prev.entrance,
				skip: true,
				indices: new Map(),
			}
		}
	}
	const mount = mountRef.current
	const enterIndexFor = (key: string, fallback: number) => {
		if (!mount) return fallback
		const existing = mount.indices.get(key)
		if (existing !== undefined) return existing
		mount.indices.set(key, fallback)
		return fallback
	}
	const mountEntrance = mount?.entrance ?? entrance
	const skipEnter = mount?.skip ?? false

	const starts =
		activeMode === null || loading
			? null
			: groupStarts(
					rows.map(row => row.original),
					groupBy,
				)
	const rawItems: DisplayItem<TData>[] = []
	if (activeMode !== null && !loading) {
		rows.forEach((row, index) => {
			const group = starts?.get(index)
			if (group && groupBy) {
				rawItems.push({
					kind: "group",
					key: `group-${group.key}`,
					ids: group.rows.map(r => r.id),
					groupKey: group.key,
					rows: group.rows,
					index,
				})
			}
			rawItems.push({
				kind: "row",
				key: row.id,
				ids: [row.id],
				row,
				index,
			})
		})
	}
	const { displayItems, refFor } = useLeavingItems(
		Boolean(selectedIds),
		rowsKey,
		activeMode,
		rawItems,
		selectedIds,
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
						{loading ? null : displayItems.length ? (
							displayItems.map(item => {
								const index = enterIndexFor(item.key, item.index)
								if (item.kind === "group" && groupBy) {
									return (
										<MobileGroupHeader
											key={item.key}
											ref={refFor(item.key)}
											group={groupBy}
											groupKey={item.groupKey}
											rows={item.rows}
											index={index}
											entrance={mountEntrance}
											skipEnter={skipEnter}
										/>
									)
								}
								if (item.kind !== "row") return null
								const row = item.row
								return (
									<MobileRow
										key={item.key}
										ref={refFor(item.key)}
										index={index}
										entrance={mountEntrance}
										skipEnter={skipEnter}
										data-state={selectedIds?.includes(row.id) && "selected"}
										onClick={onRowClick ? clickRow(row.original) : undefined}
										className={cn(
											"px-3 py-2.5 text-sm transition-colors duration-150 ease-out data-[state=selected]:bg-muted",
											onRowClick &&
												"cursor-pointer hover:bg-muted/50 active:bg-muted/60",
										)}
									>
										{mobileRow(row)}
									</MobileRow>
								)
							})
						) : (
							<div
								key="empty"
								className="col-span-full p-8 text-center text-sm text-muted-foreground"
							>
								{emptyMessage}
							</div>
						)}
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
								{loading ? null : displayItems.length ? (
									displayItems.map(item => {
										const index = enterIndexFor(item.key, item.index)
										const enter = skipEnter
											? undefined
											: rowEnter(index, mountEntrance)
										if (item.kind === "group" && groupBy) {
											return (
												<GroupHeaderRow
													key={item.key}
													ref={refFor(item.key)}
													group={groupBy}
													groupKey={item.groupKey}
													rows={item.rows}
													columns={columnInfo}
													enter={enter}
												/>
											)
										}
										if (item.kind !== "row") return null
										const row = item.row
										return (
											<TableRow
												key={item.key}
												ref={refFor(item.key)}
												style={enter?.style}
												data-state={
													selectedIds?.includes(row.id) && "selected"
												}
												onClick={
													onRowClick ? clickRow(row.original) : undefined
												}
												className={cn(
													enter?.className,
													onRowClick &&
														"cursor-pointer hover:bg-muted/50 active:bg-muted/60",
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
											</TableRow>
										)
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
