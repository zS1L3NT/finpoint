// Owns: checkbox selection of table rows, shared by the Workflows allocate list and a Budget's
// Records: Shift+click ranges, a select-all checkbox, the day-group checkboxes, the select column,
// Clear with focus return, and Escape to clear.
// Invariants: the page owns `selectedIds` (and prunes it, which differs per page); the hook only
// adds and removes ids. The row and select-all checkboxes take the page's `targetClassName` (the
// Workflows one is a 44px target, D-080) so a click near one never opens the row's preview; the
// day-group checkboxes keep the primitive's own target. The select-all checkbox carries
// `data-select-all` so Clear can return focus to it. Every checkbox subscribes to a store that
// mirrors `selectedIds`, so ticking one re-renders that checkbox, its day group and select-all,
// never the table's other rows; `selectColumn`, `rowCheckbox`, `allCheckbox` and `groupLeading`
// keep one identity for the page's lifetime, so a table never remounts them.

import type { ColumnDef } from "@tanstack/react-table"
import { memo, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"
import TableCheckbox, { type CheckState } from "@/components/table/table-checkbox"
import { TABLE_WIDTH_CLASSNAMES } from "@/lib/table-width-classnames"

type Options<T> = {
	/** The rows in display order: Shift+click ranges and select-all cover exactly these. */
	rows: T[]
	selectedIds: string[]
	setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
	rowLabel: (row: T) => string
	allLabel: string
	groupLabel: (dayKey: string) => string
	targetClassName: string
}

const sameIds = (a: string[], b: string[]) =>
	a === b || (a.length === b.length && a.every((id, i) => id === b[i]))

class SelectionStore<T extends { id: string }> {
	options: Options<T>
	private ids: string[]
	private picked: Set<string>
	private anchorId: string | null = null
	private listeners = new Set<() => void>()

	constructor(options: Options<T>) {
		this.options = options
		this.ids = options.selectedIds
		this.picked = new Set(options.selectedIds)
	}

	has = (id: string) => this.picked.has(id)

	subscribe = (listener: () => void) => {
		this.listeners.add(listener)
		return () => {
			this.listeners.delete(listener)
		}
	}

	private notify() {
		for (const listener of this.listeners) listener()
	}

	configure(options: Options<T>) {
		this.options = options
		this.sync(options.selectedIds)
	}

	sync(ids: string[]) {
		if (sameIds(ids, this.ids)) return
		this.ids = ids
		this.picked = new Set(ids)
		this.notify()
	}

	state(items: { id: string }[]): CheckState {
		let count = 0
		for (const item of items) if (this.picked.has(item.id)) count++
		return count === 0 ? false : count === items.length ? true : "indeterminate"
	}

	setIds(ids: string[], pick: boolean) {
		const next = pick
			? [...this.ids, ...ids.filter(id => !this.picked.has(id))]
			: this.ids.filter(id => !ids.includes(id))
		this.sync(next)
		this.options.setSelectedIds(next)
	}

	toggleRow(row: T, range: boolean) {
		const pick = !this.picked.has(row.id)
		const order = this.options.rows.map(r => r.id)
		const from = this.anchorId ? order.indexOf(this.anchorId) : -1
		const to = order.indexOf(row.id)
		const ids =
			range && from >= 0 && to >= 0
				? order.slice(Math.min(from, to), Math.max(from, to) + 1)
				: [row.id]
		this.anchorId = row.id
		this.setIds(ids, pick)
	}
}

function useCheckState<T extends { id: string }>(
	store: SelectionStore<T>,
	items: () => { id: string }[],
) {
	return useSyncExternalStore(
		store.subscribe,
		() => store.state(items()),
		() => false as CheckState,
	)
}

function RowCheckbox<T extends { id: string }>({
	store,
	row,
}: {
	store: SelectionStore<T>
	row: T
}) {
	const checked = useSyncExternalStore(
		store.subscribe,
		() => store.has(row.id),
		() => false,
	)
	return (
		<TableCheckbox
			checked={checked}
			// The checkbox handles its own click, so Shift is known and the row never opens.
			onClick={event => {
				event.preventDefault()
				store.toggleRow(row, event.shiftKey)
			}}
			aria-label={store.options.rowLabel(row)}
			className={store.options.targetClassName}
		/>
	)
}

function AllCheckbox<T extends { id: string }>({
	store,
	rows,
}: {
	store: SelectionStore<T>
	rows: T[]
}) {
	const state = useCheckState(store, () => rows)
	return (
		<TableCheckbox
			data-select-all
			checked={state}
			disabled={!rows.length}
			onClick={() =>
				store.setIds(
					rows.map(row => row.id),
					state !== true,
				)
			}
			aria-label={store.options.allLabel}
			className={store.options.targetClassName}
		/>
	)
}

function GroupCheckbox<T extends { id: string }>({
	store,
	groupKey,
	rows,
}: {
	store: SelectionStore<T>
	groupKey: string
	rows: T[]
}) {
	const state = useCheckState(store, () => rows)
	return (
		<span className="flex w-6 shrink-0 justify-center">
			<TableCheckbox
				checked={state}
				onClick={() =>
					store.setIds(
						rows.map(row => row.id),
						state !== true,
					)
				}
				aria-label={store.options.groupLabel(groupKey)}
			/>
		</span>
	)
}

const MemoRowCheckbox = memo(RowCheckbox) as typeof RowCheckbox
const MemoAllCheckbox = memo(AllCheckbox) as typeof AllCheckbox
const MemoGroupCheckbox = memo(GroupCheckbox) as typeof GroupCheckbox

export function useTableSelection<T extends { id: string }>(options: Options<T>) {
	const { rows, selectedIds, setSelectedIds } = options
	const [store] = useState(() => new SelectionStore(options))
	useLayoutEffect(() => {
		store.configure(options)
	})

	const clearSelection = () => {
		store.sync([])
		setSelectedIds([])
		const box = [...document.querySelectorAll<HTMLElement>("[data-select-all]")].find(
			element => element.offsetParent,
		)
		box?.focus()
	}
	const hasSelection = selectedIds.length > 0
	useEffect(() => {
		if (!hasSelection) return
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return
			if (event.target instanceof Element && event.target.closest("input, textarea, select"))
				return
			if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]'))
				return
			store.sync([])
			setSelectedIds([])
		}
		window.addEventListener("keydown", onKeyDown)
		return () => window.removeEventListener("keydown", onKeyDown)
	}, [hasSelection, setSelectedIds, store])

	const allCheckbox = useMemo(() => <MemoAllCheckbox store={store} rows={rows} />, [store, rows])
	const stable = useMemo(() => {
		const selectColumn: ColumnDef<T> = {
			id: "select",
			meta: { width: `${TABLE_WIDTH_CLASSNAMES.CHECKBOX} px-0` },
			header: ({ table }) => (
				<div className="flex justify-center">
					<MemoAllCheckbox store={store} rows={table.options.data} />
				</div>
			),
			cell: ({ row }) => (
				<div className="flex items-center justify-center">
					<MemoRowCheckbox store={store} row={row.original} />
				</div>
			),
		}
		return {
			selectColumn,
			rowCheckbox: (row: T) => <MemoRowCheckbox store={store} row={row} />,
			groupLeading: (key: string, dayRows: T[]) => (
				<MemoGroupCheckbox store={store} groupKey={key} rows={dayRows} />
			),
		}
	}, [store])

	return { allCheckbox, clearSelection, ...stable }
}
