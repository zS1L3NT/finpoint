import {
	type ColumnDef,
	flexRender,
	getCoreRowModel,
	type Row,
	useReactTable,
} from "@tanstack/react-table"
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual"
import {
	Component,
	Fragment,
	memo,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react"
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
import { usePrinting } from "@/hooks/use-printing"
import { useRowEntrance } from "@/hooks/use-row-cascade"
import { leaveScrollToBrowser, useVirtualScrollMargin } from "@/hooks/use-virtual-scroll-margin"
import { animateRowLeave, animateRowSlide, type RowEntrance, rowEnter } from "@/lib/motion"
import { cn } from "@/lib/utils"

// Read against the page: at its end a leaving row shortens it, and the browser scrolls to fit.
const pageTop = (element: HTMLElement) => element.getBoundingClientRect().top + window.scrollY

// Matches the @[1024px]/table container query (64rem at the 16px desktop root).
const TABLE_BREAKPOINT_PX = 1024
const VIRTUAL_THRESHOLD = 40
const VIRTUAL_OVERSCAN = 8
// The tallest usual heights at a 16px root: the End key aims at the page's end as it is when
// pressed, so a list that grows while its rows are measured would stop short.
const ITEM_HEIGHT = { table: { group: 29, row: 53 }, list: { group: 33, row: 61 } }
const rootFontSize = () =>
	typeof document === "undefined"
		? 16
		: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
const estimateItemHeight = (mode: TreeMode, kind: "group" | "row") =>
	Math.ceil(ITEM_HEIGHT[mode][kind] * (rootFontSize() / 16))
const HEADER_HEIGHT = "2.5rem"
const CARD_BORDERS = "2px"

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

type VirtualWindow = {
	entries: { index: number; gapBefore: number }[]
	bottomPad: number
	totalSize: number
	isWindowed: boolean
	scrollOffset: number
	measure: (node: HTMLElement | null) => void
}

function modeForWidth(width: number): TreeMode {
	return width >= TABLE_BREAKPOINT_PX ? "table" : "list"
}

// Tab leaves a row through its neighbours, a group heading among them.
const FOCUS_NEIGHBOURS = 2

/**
 * The rows in view, plus the first ones and the ones around the last focused row: a focused row
 * that unmounts loses the keyboard, and with it Page Down, the arrow keys and the place Tab
 * continues from.
 */
function pinnedRangeExtractor(
	pinCount: number,
	focused: number,
	range: { startIndex: number; endIndex: number; overscan: number; count: number },
) {
	const start = Math.max(range.startIndex - range.overscan, 0)
	const end = Math.min(range.endIndex + range.overscan, range.count - 1)
	const indices = new Set<number>()
	for (let i = 0; i < Math.min(pinCount, range.count); i++) indices.add(i)
	for (let i = start; i <= end; i++) indices.add(i)
	if (focused >= 0) {
		const last = Math.min(focused + FOCUS_NEIGHBOURS, range.count - 1)
		for (let i = Math.max(focused - FOCUS_NEIGHBOURS, 0); i <= last; i++) indices.add(i)
	}
	return [...indices].sort((a, b) => a - b)
}

function toVirtualWindow(
	count: number,
	scrollMargin: number,
	scrollOffset: number,
	totalSize: number,
	items: { index: number; start: number; end: number }[],
	measure: (node: HTMLElement | null) => void,
): VirtualWindow {
	const entries = items.map((item, pos) => {
		const prev = pos > 0 ? items[pos - 1] : undefined
		const gapBefore = prev
			? item.index > prev.index + 1
				? Math.max(0, item.start - prev.end)
				: 0
			: item.index > 0
				? Math.max(0, item.start - scrollMargin)
				: 0
		return { index: item.index, gapBefore }
	})
	const last = items.at(-1)
	const bottomPad =
		last && last.index < count - 1 ? Math.max(0, totalSize - (last.end - scrollMargin)) : 0
	return {
		entries,
		bottomPad,
		totalSize,
		isWindowed: items.length < count,
		scrollOffset,
		measure,
	}
}

// WebKit moves the page while rows are swapped: up, as if a new spacer inside a size container had
// no height yet, and along with the row its scroll anchoring chose. A card that holds its full
// height and offers no anchor stays put.
const steadyCard = (win: VirtualWindow | null, hasHeader: boolean) =>
	win
		? {
				minHeight: `calc(${win.totalSize}px + ${CARD_BORDERS}${hasHeader ? ` + ${HEADER_HEIGHT}` : ""})`,
				overflowAnchor: "none" as const,
			}
		: undefined

function ElementVirtualWindow<TData>({
	items,
	mode,
	scrollElement,
	targetRef,
	extraOffsetRef,
	focusedKeyRef,
	showsAll,
	children,
}: {
	items: DisplayItem<TData>[]
	mode: TreeMode
	scrollElement: HTMLElement | null
	targetRef: React.RefObject<HTMLElement | null>
	extraOffsetRef?: React.RefObject<HTMLElement | null>
	focusedKeyRef: React.RefObject<string | null>
	showsAll: boolean
	children: (win: VirtualWindow) => React.ReactNode
}) {
	"use no memo"
	const scrollMargin = useVirtualScrollMargin(targetRef, scrollElement, extraOffsetRef)
	const pinCount = items[0]?.kind === "group" ? 2 : 1
	const focusedIndex = () =>
		focusedKeyRef.current === null
			? -1
			: items.findIndex(item => item.key === focusedKeyRef.current)
	const virtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => scrollElement,
		getItemKey: index => items[index]?.key ?? index,
		estimateSize: index => estimateItemHeight(mode, items[index]?.kind ?? "row"),
		overscan: VIRTUAL_OVERSCAN,
		rangeExtractor: range =>
			showsAll
				? Array.from({ length: range.count }, (_, index) => index)
				: pinnedRangeExtractor(pinCount, focusedIndex(), range),
		scrollMargin,
		useFlushSync: false,
		initialRect: {
			width: scrollElement?.clientWidth || 576,
			height:
				scrollElement?.clientHeight ||
				(typeof window !== "undefined" ? window.innerHeight : 900),
		},
	})
	virtualizer.shouldAdjustScrollPositionOnItemSizeChange = leaveScrollToBrowser
	return children(
		toVirtualWindow(
			items.length,
			scrollMargin,
			virtualizer.scrollOffset ?? 0,
			virtualizer.getTotalSize(),
			virtualizer.getVirtualItems(),
			virtualizer.measureElement,
		),
	)
}

function WindowVirtualWindow<TData>({
	items,
	mode,
	targetRef,
	extraOffsetRef,
	focusedKeyRef,
	showsAll,
	children,
}: {
	items: DisplayItem<TData>[]
	mode: TreeMode
	targetRef: React.RefObject<HTMLElement | null>
	extraOffsetRef?: React.RefObject<HTMLElement | null>
	focusedKeyRef: React.RefObject<string | null>
	showsAll: boolean
	children: (win: VirtualWindow) => React.ReactNode
}) {
	"use no memo"
	const scrollMargin = useVirtualScrollMargin(targetRef, undefined, extraOffsetRef)
	const pinCount = items[0]?.kind === "group" ? 2 : 1
	const focusedIndex = () =>
		focusedKeyRef.current === null
			? -1
			: items.findIndex(item => item.key === focusedKeyRef.current)
	const virtualizer = useWindowVirtualizer({
		count: items.length,
		getItemKey: index => items[index]?.key ?? index,
		estimateSize: index => estimateItemHeight(mode, items[index]?.kind ?? "row"),
		overscan: VIRTUAL_OVERSCAN,
		rangeExtractor: range =>
			showsAll
				? Array.from({ length: range.count }, (_, index) => index)
				: pinnedRangeExtractor(pinCount, focusedIndex(), range),
		scrollMargin,
		useFlushSync: false,
		initialRect: {
			width: typeof window !== "undefined" ? window.innerWidth : 1280,
			height: typeof window !== "undefined" ? window.innerHeight : 900,
		},
	})
	virtualizer.shouldAdjustScrollPositionOnItemSizeChange = leaveScrollToBrowser
	return children(
		toVirtualWindow(
			items.length,
			scrollMargin,
			virtualizer.scrollOffset ?? 0,
			virtualizer.getTotalSize(),
			virtualizer.getVirtualItems(),
			virtualizer.measureElement,
		),
	)
}

const HEIR_FRAMES = 120

/**
 * A dialog returns focus to the row that opened it. When the dialog deleted that row, the row
 * after it takes the focus, so Tab goes on from there and not from the top of the page.
 */
function useFocusHeir<TData>(
	containerRef: React.RefObject<HTMLElement | null>,
	focusedKeyRef: React.RefObject<string | null>,
	items: DisplayItem<TData>[],
) {
	const shownRef = useRef(items)
	const frameRef = useRef(0)
	useEffect(() => () => cancelAnimationFrame(frameRef.current), [])
	useLayoutEffect(() => {
		const shown = shownRef.current
		shownRef.current = items
		const key = focusedKeyRef.current
		if (shown === items || key === null || items.some(item => item.key === key)) return
		const container = containerRef.current
		const isDialogOpen = () => document.querySelector("[role=dialog]") !== null
		if (!container || container.closest("[role=dialog]") || !isDialogOpen()) return
		const kept = new Set(items.map(item => item.key))
		const stays = (item: DisplayItem<TData>) => item.kind === "row" && kept.has(item.key)
		const from = shown.findIndex(item => item.key === key)
		const heir = shown.slice(from + 1).find(stays) ?? shown.slice(0, from).findLast(stays)
		if (from < 0 || !heir) return
		focusedKeyRef.current = heir.key
		const hand = (left: number) => {
			if (isDialogOpen()) {
				if (left > 0) frameRef.current = requestAnimationFrame(() => hand(left - 1))
				return
			}
			if (document.activeElement !== document.body) return
			const index = shownRef.current.findIndex(item => item.key === heir.key)
			container
				.querySelector<HTMLElement>(`[data-index="${index}"] a[href]`)
				?.focus({ preventScroll: true })
		}
		cancelAnimationFrame(frameRef.current)
		frameRef.current = requestAnimationFrame(() => hand(HEIR_FRAMES))
	}, [items])
}

/** Runs `run` while the page still shows what it did before this update. */
class BeforeCommit extends Component<{ run: () => void }> {
	override getSnapshotBeforeUpdate() {
		this.props.run()
		return null
	}
	override componentDidUpdate() {
		// React asks for this method beside getSnapshotBeforeUpdate.
	}
	override render() {
		return null
	}
}

function useLeavingItems<TData>(
	rowsKey: string,
	mode: TreeMode | null,
	items: DisplayItem<TData>[],
	selected: Set<string> | undefined,
) {
	"use no memo"
	const enabled = selected !== undefined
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
	let closesAtOnce = false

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
			const newlyKeys = new Set(newlyLeaving.map(item => item.key))
			closesAtOnce = prev.items.some(
				item =>
					!currentByKey.has(item.key) &&
					!newlyKeys.has(item.key) &&
					!leavingRef.current.has(item.key) &&
					!dismissedRef.current.has(item.key),
			)
			if (leavingRef.current.size > 0 || newlyLeaving.length > 0) {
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

	const readTops = () => {
		const tops = new Map<string, number>()
		for (const [key, element] of nodesRef.current) {
			if (!element.isConnected || leavingRef.current.has(key)) continue
			tops.set(key, pageTop(element))
		}
		flipTopsRef.current = tops
	}
	// A search that drops unselected rows takes them out at once; the rows left still slide.
	const holdTops = () => {
		if (closesAtOnce && !flipTopsRef.current) readTops()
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
					const dy = oldTop - pageTop(element)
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
				readTops()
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
			selected: selected ?? new Set(),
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

	return { displayItems, refFor, holdTops }
}

const clickRow = <TData,>(row: TData, onRowClick?: (row: TData) => void) =>
	onRowClick
		? (event: React.MouseEvent) => {
				if (!isInteractiveTarget(event.target)) onRowClick(row)
			}
		: undefined

function ListRowView<TData>({
	ref,
	row,
	mobileRow,
	selected,
	onRowClick,
	index,
	entrance,
	skipEnter,
	dataIndex,
	role,
	ariaSetsize,
	ariaPosinset,
}: {
	ref?: React.Ref<HTMLDivElement>
	row: Row<TData>
	mobileRow: (row: Row<TData>) => React.ReactNode
	selected?: boolean
	onRowClick?: (row: TData) => void
	index: number
	entrance: RowEntrance
	skipEnter: boolean
	dataIndex?: number
	role?: string
	ariaSetsize?: number
	ariaPosinset?: number
}) {
	return (
		<MobileRow
			ref={ref}
			data-index={dataIndex}
			role={role}
			aria-setsize={ariaSetsize}
			aria-posinset={ariaPosinset}
			index={index}
			entrance={entrance}
			skipEnter={skipEnter}
			data-state={selected && "selected"}
			onClick={clickRow(row.original, onRowClick)}
			className={cn(
				"px-3 py-2.5 text-sm transition-colors duration-150 ease-out data-[state=selected]:bg-muted",
				onRowClick && "cursor-pointer hover:bg-muted/50 active:bg-muted/60",
			)}
		>
			{mobileRow(row)}
		</MobileRow>
	)
}

function TableRowView<TData>({
	ref,
	row,
	selected,
	onRowClick,
	index,
	entrance,
	skipEnter,
	dataIndex,
	ariaRowIndex,
}: {
	ref?: React.Ref<HTMLTableRowElement>
	row: Row<TData>
	selected?: boolean
	onRowClick?: (row: TData) => void
	index: number
	entrance: RowEntrance
	skipEnter: boolean
	dataIndex?: number
	ariaRowIndex?: number
}) {
	const enter = skipEnter ? undefined : rowEnter(index, entrance)
	return (
		<TableRow
			ref={ref}
			data-index={dataIndex}
			aria-rowindex={ariaRowIndex}
			style={enter?.style}
			data-state={selected && "selected"}
			onClick={clickRow(row.original, onRowClick)}
			className={cn(
				enter?.className,
				onRowClick && "cursor-pointer hover:bg-muted/50 active:bg-muted/60",
			)}
		>
			{row.getVisibleCells().map(cell => (
				<TableCell
					key={cell.id}
					className={
						cell.column.columnDef.meta && "width" in cell.column.columnDef.meta
							? `${cell.column.columnDef.meta?.width}`
							: undefined
					}
				>
					{flexRender(cell.column.columnDef.cell, cell.getContext())}
				</TableCell>
			))}
		</TableRow>
	)
}

// DataTable renders every row again on a selection or scroll update, so the rows bail out on
// their own props: a tick re-renders the rows whose `selected` changed, a scroll only mounts rows.
const ListRowItem = memo(ListRowView) as typeof ListRowView
const TableRowItem = memo(TableRowView) as typeof TableRowView
const TableGroupItem = memo(GroupHeaderRow) as typeof GroupHeaderRow
const ListGroupItem = memo(MobileGroupHeader) as typeof MobileGroupHeader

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
	virtualize = false,
	scrollElement,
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
	virtualize?: boolean
	scrollElement?: HTMLElement | null
	onRowClick?: (row: TData) => void
}) {
	const containerRef = useRef<HTMLDivElement>(null)
	const listBodyRef = useRef<HTMLDivElement>(null)
	const listHeaderRef = useRef<HTMLDivElement>(null)
	const tableBodyRef = useRef<HTMLTableSectionElement>(null)
	const measureRef = useRef<((node: HTMLElement | null) => void) | null>(null)
	const itemRefsRef = useRef<Map<string, (node: HTMLElement | null) => void>>(new Map())
	const focusedKeyRef = useRef<string | null>(null)

	const fixedMode: TreeMode | null = !mobileRow ? "table" : layout === "auto" ? null : layout
	const [measuredMode, setMeasuredMode] = useState<TreeMode | null>(null)
	const printing = usePrinting()
	const activeMode = fixedMode ?? measuredMode
	// The paper's width, which only the print layout knows, picks the layout by its CSS.
	const paperMode: TreeMode | null =
		printing && fixedMode === null && activeMode !== null
			? activeMode === "list"
				? "table"
				: "list"
			: null

	useLayoutEffect(() => {
		// A list that followed the paper would mount its rows again, and lose focus with them.
		if (fixedMode !== null || printing) return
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
	}, [fixedMode, printing])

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
	// never replaying on pure removals, selection updates, scroll, or container breakpoint switches.
	const mountRef = useRef<{
		rowsKey: string
		mode: TreeMode
		entrance: RowEntrance
		skip: boolean
		scrolled: boolean
		mountedKeys: Set<string>
		silentKeys: Set<string>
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
				scrolled: false,
				mountedKeys: new Set(),
				silentKeys: new Set(),
				indices: new Map(),
			}
		} else if (prev.mode !== activeMode) {
			mountRef.current = {
				rowsKey,
				mode: activeMode,
				entrance: prev.entrance,
				skip: true,
				scrolled: prev.scrolled,
				mountedKeys: new Set(),
				silentKeys: new Set(),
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

	const rawItems = useMemo(() => {
		const items: DisplayItem<TData>[] = []
		if (activeMode === null || loading) return items
		const starts = groupStarts(
			rows.map(row => row.original),
			groupBy,
		)
		rows.forEach((row, index) => {
			const group = starts.get(index)
			if (group && groupBy) {
				items.push({
					kind: "group",
					key: `group-${group.key}`,
					ids: group.rows.map(r => r.id),
					groupKey: group.key,
					rows: group.rows,
					index,
				})
			}
			items.push({
				kind: "row",
				key: row.id,
				ids: [row.id],
				row,
				index,
			})
		})
		return items
	}, [activeMode, loading, rows, groupBy])
	const selected = useMemo(() => (selectedIds ? new Set(selectedIds) : undefined), [selectedIds])
	const { displayItems, refFor, holdTops } = useLeavingItems(
		rowsKey,
		activeMode,
		rawItems,
		selected,
	)
	const refForRef = useRef(refFor)
	refForRef.current = refFor
	useFocusHeir(containerRef, focusedKeyRef, displayItems)

	const combinedRefFor = (key: string) => {
		if (!virtualize) return refFor(key)
		let callback = itemRefsRef.current.get(key)
		if (!callback) {
			callback = (node: HTMLElement | null) => {
				refForRef.current(key)?.(node)
				measureRef.current?.(node)
			}
			itemRefsRef.current.set(key, callback)
		}
		return callback
	}

	const columnInfo = useMemo(
		() =>
			activeMode === "table" || paperMode === "table"
				? table.getVisibleLeafColumns().map(column => ({
						id: column.id,
						className:
							column.columnDef.meta && "width" in column.columnDef.meta
								? `${column.columnDef.meta.width}`
								: undefined,
					}))
				: null,
		[activeMode, paperMode, table, columns],
	)

	const shouldVirtualize =
		virtualize && activeMode !== null && !loading && displayItems.length > VIRTUAL_THRESHOLD
	const headerGroups =
		activeMode === "table" || paperMode === "table" ? table.getHeaderGroups() : []

	const renderList = (win: VirtualWindow | null, isPaperCopy = false) => {
		if (!mobileRow) return null
		if (!isPaperCopy) measureRef.current = win?.measure ?? null
		if (mount && win && win.scrollOffset > 0) mount.scrolled = true
		const sliceEntries = win
			? win.entries
			: displayItems.map((_, index) => ({ index, gapBefore: 0 }))
		const prevMounted = mount?.mountedKeys
		const nextMounted = new Set<string>()
		const isWindowed = win?.isWindowed ?? false
		const totalCount = displayItems.length

		const content = (
			<div
				ref={isPaperCopy ? undefined : listBodyRef}
				role={isWindowed ? "list" : undefined}
				className={cn(
					MOBILE_LIST_CLASS,
					"min-w-0 content-start divide-y overflow-hidden rounded-lg border bg-card",
					paperMode && "@[1024px]/table:hidden",
				)}
				style={printing ? undefined : steadyCard(win, Boolean(listHeader))}
			>
				{listHeader ? (
					<div
						ref={isPaperCopy ? undefined : listHeaderRef}
						className="col-span-full flex h-10 items-center gap-3 px-3 text-sm font-medium"
					>
						{listHeader}
					</div>
				) : null}
				<Fragment key={rowsKey}>
					{loading ? null : displayItems.length ? (
						<>
							{sliceEntries.map(({ index: itemIndex, gapBefore }) => {
								const item = displayItems[itemIndex]
								if (!item) return null
								nextMounted.add(item.key)
								const itemSkipEnter =
									isPaperCopy ||
									(printing && !prevMounted?.has(item.key)) ||
									skipEnter ||
									Boolean(mount?.silentKeys.has(item.key)) ||
									Boolean(mount?.scrolled && !prevMounted?.has(item.key))
								if (itemSkipEnter && !isPaperCopy) mount?.silentKeys.add(item.key)
								const index = enterIndexFor(item.key, item.index)
								const spacer =
									gapBefore > 0 ? (
										<div
											key={`gap-${itemIndex}`}
											aria-hidden="true"
											className="col-span-full"
											style={{ height: gapBefore, borderBottomWidth: 0 }}
										/>
									) : null
								if (item.kind === "group" && groupBy) {
									return (
										<Fragment key={item.key}>
											{spacer}
											<ListGroupItem
												ref={
													isPaperCopy
														? undefined
														: combinedRefFor(item.key)
												}
												dataIndex={win ? itemIndex : undefined}
												role={isWindowed ? "listitem" : undefined}
												ariaSetsize={isWindowed ? totalCount : undefined}
												ariaPosinset={
													isWindowed ? itemIndex + 1 : undefined
												}
												group={groupBy}
												groupKey={item.groupKey}
												rows={item.rows}
												index={index}
												entrance={mountEntrance}
												skipEnter={itemSkipEnter}
											/>
										</Fragment>
									)
								}
								if (item.kind !== "row") return null
								return (
									<Fragment key={item.key}>
										{spacer}
										<ListRowItem
											ref={isPaperCopy ? undefined : combinedRefFor(item.key)}
											row={item.row}
											mobileRow={mobileRow}
											selected={selected && selected.has(item.row.id)}
											onRowClick={onRowClick}
											index={index}
											entrance={mountEntrance}
											skipEnter={itemSkipEnter}
											dataIndex={win ? itemIndex : undefined}
											role={isWindowed ? "listitem" : undefined}
											ariaSetsize={isWindowed ? totalCount : undefined}
											ariaPosinset={isWindowed ? itemIndex + 1 : undefined}
										/>
									</Fragment>
								)
							})}
							{win && win.bottomPad > 0 ? (
								<div
									aria-hidden="true"
									className="col-span-full"
									style={{ height: win.bottomPad, borderBottomWidth: 0 }}
								/>
							) : null}
						</>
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
		)
		if (mount && !isPaperCopy && !loading && displayItems.length)
			mount.mountedKeys = nextMounted
		return content
	}

	const renderTable = (win: VirtualWindow | null, isPaperCopy = false) => {
		if (!columnInfo) return null
		if (!isPaperCopy) measureRef.current = win?.measure ?? null
		if (mount && win && win.scrollOffset > 0) mount.scrolled = true
		const sliceEntries = win
			? win.entries
			: displayItems.map((_, index) => ({ index, gapBefore: 0 }))
		const prevMounted = mount?.mountedKeys
		const nextMounted = new Set<string>()
		const headerRowCount = headerGroups.length
		const totalRowCount = headerRowCount + displayItems.length

		const content = (
			<div
				className={cn(
					"overflow-hidden rounded-lg border bg-card",
					paperMode && "hidden @[1024px]/table:block",
				)}
				style={printing ? undefined : steadyCard(win, true)}
			>
				<Table
					className="table-fixed overflow-hidden"
					aria-rowcount={virtualize && !loading ? totalRowCount : undefined}
				>
					<TableHeader>
						{headerGroups.map((headerGroup, headerIndex) => (
							<TableRow
								key={headerGroup.id}
								aria-rowindex={virtualize ? headerIndex + 1 : undefined}
							>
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
					<TableBody
						ref={isPaperCopy ? undefined : tableBodyRef}
						key={loading ? "loading" : "rows"}
					>
						<Fragment key={rowsKey}>
							{loading ? null : displayItems.length ? (
								<>
									{sliceEntries.map(({ index: itemIndex, gapBefore }) => {
										const item = displayItems[itemIndex]
										if (!item) return null
										nextMounted.add(item.key)
										const itemSkipEnter =
											isPaperCopy ||
											(printing && !prevMounted?.has(item.key)) ||
											skipEnter ||
											Boolean(mount?.silentKeys.has(item.key)) ||
											Boolean(mount?.scrolled && !prevMounted?.has(item.key))
										if (itemSkipEnter && !isPaperCopy)
											mount?.silentKeys.add(item.key)
										const index = enterIndexFor(item.key, item.index)
										const ariaRowIndex = virtualize
											? headerRowCount + itemIndex + 1
											: undefined
										const spacer =
											gapBefore > 0 ? (
												<tr
													key={`gap-${itemIndex}`}
													aria-hidden="true"
													role="presentation"
													className="border-0"
												>
													<td
														colSpan={columns.length}
														className="p-0"
														style={{ height: gapBefore }}
													/>
												</tr>
											) : null
										if (item.kind === "group" && groupBy) {
											return (
												<Fragment key={item.key}>
													{spacer}
													<TableGroupItem
														ref={
															isPaperCopy
																? undefined
																: combinedRefFor(item.key)
														}
														dataIndex={win ? itemIndex : undefined}
														ariaRowIndex={ariaRowIndex}
														group={groupBy}
														groupKey={item.groupKey}
														rows={item.rows}
														columns={columnInfo}
														index={index}
														entrance={mountEntrance}
														skipEnter={itemSkipEnter}
													/>
												</Fragment>
											)
										}
										if (item.kind !== "row") return null
										return (
											<Fragment key={item.key}>
												{spacer}
												<TableRowItem
													ref={
														isPaperCopy
															? undefined
															: combinedRefFor(item.key)
													}
													row={item.row}
													selected={selected && selected.has(item.row.id)}
													onRowClick={onRowClick}
													index={index}
													entrance={mountEntrance}
													skipEnter={itemSkipEnter}
													dataIndex={win ? itemIndex : undefined}
													ariaRowIndex={ariaRowIndex}
												/>
											</Fragment>
										)
									})}
									{win && win.bottomPad > 0 ? (
										<tr
											aria-hidden="true"
											role="presentation"
											className="border-0"
										>
											<td
												colSpan={columns.length}
												className="p-0"
												style={{ height: win.bottomPad }}
											/>
										</tr>
									) : null}
								</>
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
		)
		if (mount && !isPaperCopy && !loading && displayItems.length)
			mount.mountedKeys = nextMounted
		return content
	}

	const renderBody = (win: VirtualWindow | null) =>
		activeMode === "list" ? renderList(win) : activeMode === "table" ? renderTable(win) : null

	const targetRef = activeMode === "list" ? listBodyRef : tableBodyRef
	const extraOffsetRef = activeMode === "list" && listHeader ? listHeaderRef : undefined

	return (
		<div
			ref={containerRef}
			className="@container/table flex min-w-0 flex-col gap-4"
			onFocusCapture={event => {
				const index = event.target.closest<HTMLElement>("[data-index]")?.dataset.index
				focusedKeyRef.current = displayItems[Number(index ?? -1)]?.key ?? null
			}}
		>
			{header ? header : null}
			<BeforeCommit run={holdTops} />

			{shouldVirtualize ? (
				scrollElement !== undefined ? (
					<ElementVirtualWindow
						items={displayItems}
						mode={activeMode}
						scrollElement={scrollElement}
						targetRef={targetRef}
						extraOffsetRef={extraOffsetRef}
						focusedKeyRef={focusedKeyRef}
						showsAll={printing}
					>
						{renderBody}
					</ElementVirtualWindow>
				) : (
					<WindowVirtualWindow
						items={displayItems}
						mode={activeMode}
						targetRef={targetRef}
						extraOffsetRef={extraOffsetRef}
						focusedKeyRef={focusedKeyRef}
						showsAll={printing}
					>
						{renderBody}
					</WindowVirtualWindow>
				)
			) : (
				renderBody(null)
			)}
			{paperMode === "list" ? renderList(null, true) : null}
			{paperMode === "table" ? renderTable(null, true) : null}

			{footer}
		</div>
	)
}

export default memo(DataTable) as typeof DataTable
