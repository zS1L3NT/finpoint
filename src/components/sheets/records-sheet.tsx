"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { DateTime } from "luxon"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import { UiIcon as IconifyIcon } from "@/components/icon"
import DataTable from "@/components/table/data-table"
import { useRecordColumns, useRecordMobileRow } from "@/components/table/record-columns"
import { byDay } from "@/components/table/row-groups"
import { Button } from "@/components/ui/button"
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet"
import { useIsMobile } from "@/hooks/use-mobile"
import { useMonthParams } from "@/hooks/use-month-params"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { type RecordsSheetFilters, useRecordsSheet } from "@/hooks/use-records-sheet"
import { type AnalyticsTreatment, treatmentLabel } from "@/lib/analytics"
import { pluralize } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { getMonthlyRecords, parseMonthlyFilters } from "@/logic/monthly"
import { pathRecords } from "@/routes"
import type { Record } from "@/types"

const byRecordDay = byDay<Record>("Record")

export default function RecordsSheet() {
	const router = useRouter()
	const { month, year } = useMonthParams()
	const { filters, close } = useRecordsSheet()
	const isMobile = useIsMobile()
	const categories = useLiveQuery(() => listCategories(), [])
	const { editingRecord, handleEdit, setEditingRecord } = useRecordEditor()
	// The Record editor mounts inside the sheet, so the sheet keeps focus and pointer input on it.
	const [content, setContent] = useState<HTMLDivElement | null>(null)
	const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
	const columns = useRecordColumns<Record>({ onOpen: handleEdit, grouped: true })
	const mobileRow = useRecordMobileRow<Record>({ onOpen: handleEdit, grouped: true })

	// Keep the last filters while the sheet slides out, so its content does not blank mid-exit.
	const key = filters ? JSON.stringify(filters) : null
	const [shownKey, setShownKey] = useState(key)
	if (key !== null && key !== shownKey) setShownKey(key)
	const shown: RecordsSheetFilters | null = shownKey ? JSON.parse(shownKey) : null

	// A sheet opened from the Dashboard pushed a history entry, so closing pops it; one that
	// was already open on load has nothing to pop and is closed in place.
	const opened = useRef(false)
	const wasOpen = useRef(!!filters)
	useEffect(() => {
		opened.current = !!filters && (opened.current || !wasOpen.current)
		wasOpen.current = !!filters
	}, [!!filters])
	const dismiss = () => (opened.current ? router.back() : close())

	const start = shown?.start_date ? DateTime.fromISO(shown.start_date) : null
	const end = shown?.end_date ? DateTime.fromISO(shown.end_date) : null
	const at = start?.isValid ? start : DateTime.fromFormat(`${month} ${year}`, "MMMM yyyy")
	const data = useLiveQuery(
		() =>
			shown
				? getMonthlyRecords(
						at.toFormat("MMMM"),
						at.year,
						parseMonthlyFilters(new Map(Object.entries(shown))),
					).catch(() => null)
				: null,
		[shownKey, month, year],
	)

	const categoryIds = shown?.category_ids?.split(",") ?? []
	const titleText = [
		...(categories ?? [])
			.flatMap(category => [category, ...category.children])
			.filter(category => categoryIds.includes(category.id))
			.map(category => category.name),
		data?.monthlyBudget?.name,
		shown?.show_unbudgeted === "true" ? "Unbudgeted" : null,
		shown?.treatment ? treatmentLabel(shown.treatment as AnalyticsTreatment) : null,
		shown?.effective_income === "true" ? "Income" : null,
		shown?.effective_contributions === "true" ? "Contributions" : null,
		shown?.effective_withdrawals === "true" ? "Withdrawals" : null,
		shown?.is_allocated === "false" ? "Incomplete" : null,
	]
		.filter(Boolean)
		.join(" · ")
	const title = titleText || "Records"
	const period =
		start?.isValid &&
		end?.isValid &&
		!(start.day === 1 && end.hasSame(end.endOf("month"), "day"))
			? start.hasSame(end, "day")
				? start.toFormat("cccc, d MMMM yyyy")
				: `${start.toFormat("d MMM")} - ${end.toFormat("d MMM yyyy")}`
			: at.toFormat("MMMM yyyy")
	const records = data?.records ?? []
	const later = data?.future_records ?? []

	return (
		<Sheet open={!!filters} onOpenChange={isOpen => !isOpen && dismiss()}>
			<SheetContent
				ref={setContent}
				onEscapeKeyDown={event => editingRecord && event.preventDefault()}
				side={isMobile ? "bottom" : "right"}
				overlayClassName="supports-backdrop-filter:backdrop-blur-xs"
				className="gap-0 data-[side=bottom]:max-h-[85dvh] data-[side=bottom]:rounded-t-2xl md:data-[side=right]:max-w-xl"
			>
				{isMobile ? (
					<span
						aria-hidden="true"
						className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40"
					/>
				) : null}
				<SheetHeader className="gap-1 border-b p-4 pr-12 md:px-6">
					<SheetTitle className="text-base">{title}</SheetTitle>
					<SheetDescription>
						{period}
						{data ? ` · ${pluralize(records.length + later.length, "Record")}` : ""}
					</SheetDescription>
				</SheetHeader>
				<div
					ref={setScrollElement}
					className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-4 md:px-6"
				>
					{data === null ? (
						<p className="text-muted-foreground">These Records could not be loaded.</p>
					) : data ? (
						<>
							{records.length ? (
								<DataTable
									data={records}
									columns={columns}
									mobileRow={mobileRow}
									groupBy={byRecordDay}
									layout="list"
									virtualize
									scrollElement={scrollElement}
									onRowClick={handleEdit}
								/>
							) : later.length ? null : (
								<p className="text-muted-foreground">No matching Records</p>
							)}
							{later.length ? (
								<section className="grid gap-3">
									<div>
										<h3 className="text-sm font-semibold">
											{data.period.is_future
												? "Future-dated Records"
												: "Later this month"}
										</h3>
										<p className="text-muted-foreground">
											Excluded from actual totals.
										</p>
									</div>
									<div className="opacity-80">
										<DataTable
											data={later}
											columns={columns}
											mobileRow={mobileRow}
											groupBy={byRecordDay}
											layout="list"
											virtualize
											scrollElement={scrollElement}
											onRowClick={handleEdit}
										/>
									</div>
								</section>
							) : null}
						</>
					) : null}
				</div>
				<div className="border-t p-4 md:px-6">
					<Button variant="outline" size="sm" asChild>
						<Link
							href={pathRecords({
								start_date:
									shown?.start_date ??
									at.startOf("month").toISODate() ??
									undefined,
								end_date:
									shown?.end_date ?? at.endOf("month").toISODate() ?? undefined,
								category_ids: shown?.category_ids,
								is_allocated: shown?.is_allocated,
								monthly_budget_id: shown?.monthly_budget_id,
								show_unbudgeted: shown?.show_unbudgeted,
								effective_income: shown?.effective_income,
								effective_spending: shown?.effective_spending,
								effective_contributions: shown?.effective_contributions,
								effective_withdrawals: shown?.effective_withdrawals,
								treatment: shown?.treatment,
							})}
						>
							Open in Records <IconifyIcon icon="lucide:arrow-up-right" />
						</Link>
					</Button>
				</div>
				{editingRecord ? (
					<RecordEditorDialog
						record={editingRecord}
						statements={editingRecord.statements}
						categories={categories ?? []}
						container={content}
						isOpen
						setIsOpen={isOpen => {
							if (!isOpen) setEditingRecord(null)
						}}
					/>
				) : null}
			</SheetContent>
		</Sheet>
	)
}
