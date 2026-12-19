// Owns: checkbox selection of table rows, shared by the Workflows allocate list and a Budget's
// Records: Shift+click ranges, a select-all checkbox, the day-group checkboxes, the select column,
// Clear with focus return, and Escape to clear.
// Invariants: the page owns `selectedIds` (and prunes it, which differs per page); the hook only
// adds and removes ids. The row and select-all checkboxes take the page's `targetClassName` (the
// Workflows one is a 44px target, D-080) so a click near one never opens the row's preview; the
// day-group checkboxes keep the primitive's own target. The select-all checkbox carries
// `data-select-all` so Clear can return focus to it.

import type { ColumnDef } from "@tanstack/react-table"
import { useEffect, useRef } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { TABLE_WIDTH_CLASSNAMES } from "@/lib/table-width-classnames"

type Options<T> = {
	/** The rows in display order: Shift+click ranges and select-all cover exactly these. */
	rows: T[]
	selectedIds: string[]
	setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
	rowLabel: (row: T) => string
	allLabel: string
	groupLabel: (dayKey: string) => string
	/** Widens the row and select-all checkboxes' click target past the box, clear of the row. */
	targetClassName: string
}

export function useTableSelection<T extends { id: string }>({
	rows,
	selectedIds,
	setSelectedIds,
	rowLabel,
	allLabel,
	groupLabel,
	targetClassName,
}: Options<T>) {
	// Shift+click ticks or unticks every row between the last checkbox clicked and this one.
	const anchorId = useRef<string | null>(null)
	const setIds = (ids: string[], pick: boolean) =>
		setSelectedIds(prev =>
			pick
				? [...prev, ...ids.filter(id => !prev.includes(id))]
				: prev.filter(id => !ids.includes(id)),
		)
	const toggleRow = (row: T, range: boolean) => {
		const pick = !selectedIds.includes(row.id)
		const order = rows.map(r => r.id)
		const from = anchorId.current ? order.indexOf(anchorId.current) : -1
		const to = order.indexOf(row.id)
		const ids =
			range && from >= 0 && to >= 0
				? order.slice(Math.min(from, to), Math.max(from, to) + 1)
				: [row.id]
		anchorId.current = row.id
		setIds(ids, pick)
	}
	const groupState = (ids: string[]) => {
		const picked = ids.filter(id => selectedIds.includes(id)).length
		return picked === 0 ? false : picked === ids.length ? true : ("indeterminate" as const)
	}
	const allIds = rows.map(row => row.id)
	const allState = groupState(allIds)
	const clearSelection = () => {
		setSelectedIds([])
		// The bar holding Clear goes away, so focus lands on the visible select-all checkbox.
		const box = [...document.querySelectorAll<HTMLElement>("[data-select-all]")].find(
			element => element.offsetParent,
		)
		box?.focus()
	}
	// Escape clears the selection unless it is closing something else first.
	const hasSelection = selectedIds.length > 0
	useEffect(() => {
		if (!hasSelection) return
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return
			if (event.target instanceof Element && event.target.closest("input, textarea, select"))
				return
			if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]'))
				return
			setSelectedIds([])
		}
		window.addEventListener("keydown", onKeyDown)
		return () => window.removeEventListener("keydown", onKeyDown)
	}, [hasSelection, setSelectedIds])

	const rowCheckbox = (row: T) => (
		<Checkbox
			checked={selectedIds.includes(row.id)}
			// The checkbox handles its own click, so Shift is known and the row never opens.
			onClick={event => {
				event.preventDefault()
				toggleRow(row, event.shiftKey)
			}}
			aria-label={rowLabel(row)}
			className={targetClassName}
		/>
	)
	const allCheckbox = (
		<Checkbox
			data-select-all
			checked={allState}
			disabled={!allIds.length}
			onCheckedChange={() => setIds(allIds, allState !== true)}
			aria-label={allLabel}
			className={targetClassName}
		/>
	)
	const selectColumn: ColumnDef<T> = {
		id: "select",
		// No side padding on the header or the cells, so every checkbox shares one centred rail.
		meta: { width: `${TABLE_WIDTH_CLASSNAMES.CHECKBOX} px-0` },
		header: () => <div className="flex justify-center">{allCheckbox}</div>,
		cell: ({ row }) => (
			<div className="flex items-center justify-center">{rowCheckbox(row.original)}</div>
		),
	}
	/** The leading cell of a day group: ticks or unticks every row of that day. */
	const groupLeading = (key: string, dayRows: T[]) => {
		const ids = dayRows.map(row => row.id)
		const state = groupState(ids)
		return (
			<span className="flex w-6 shrink-0 justify-center">
				<Checkbox
					checked={state}
					onCheckedChange={() => setIds(ids, state !== true)}
					aria-label={groupLabel(key)}
				/>
			</span>
		)
	}

	return { selectColumn, allCheckbox, rowCheckbox, groupLeading, clearSelection }
}
