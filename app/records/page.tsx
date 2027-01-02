"use client"

import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useMemo, useState } from "react"
import RecordCreatorDialog from "@/components/dialogs/record-creator"
import RecordEditorDialog from "@/components/dialogs/record-editor"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import PaginatedDataTable from "@/components/table/paginated-data-table"
import { useRecordColumns, useRecordMobileRow } from "@/components/table/record-columns"
import { useRecordFilters } from "@/components/table/record-filters"
import { byDay } from "@/components/table/row-groups"
import { Button } from "@/components/ui/button"
import { useCloseWhenUnlinked } from "@/hooks/use-close-when-unlinked"
import { useDeferredList } from "@/hooks/use-deferred-list"
import { usePaginatedTableState } from "@/hooks/use-paginated-table-state"
import { useRecordEditor } from "@/hooks/use-record-editor"
import { useUrlParams } from "@/hooks/use-url-params"
import { pluralize } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { listRecords, parseRecordFilters, searchRecords } from "@/logic/records"
import type { CategoryWithChildren, Record } from "@/types"

export default function RecordsPage() {
	const { params: searchParams } = useUrlParams()
	const filters = useMemo(() => parseRecordFilters(searchParams), [searchParams])

	const categories = useLiveQuery(() => listCategories(), []) ?? []
	const listFilters = useRecordFilters(categories)
	const { editingRecord, handleEdit, dropPendingEdit, setEditingRecord } = useRecordEditor()
	const { query, restored, pageSize, paginate, handleQueryChange, setParams } =
		usePaginatedTableState()

	// `?record=` opens one over the list: the links that once led to a Record's own page.
	const linked = searchParams.get("record")
	useEffect(() => {
		if (!linked) return
		void handleEdit({ id: linked })
		return dropPendingEdit
	}, [linked, handleEdit, dropPendingEdit])
	useCloseWhenUnlinked(linked, () => setEditingRecord(null))
	const closeRecord = () => {
		setEditingRecord(null)
		if (linked) setParams({ record: null }, { replace: true })
	}

	const recordsQuery = useLiveQuery(() => listRecords(filters), [JSON.stringify(filters)])
	const listInput = useDeferredList(
		useMemo(
			() => ({ recordsQuery, query, pageSize, paginate }),
			[recordsQuery, query, pageSize, paginate],
		),
		(shown, next) =>
			restored || (shown.recordsQuery === next.recordsQuery && shown.query === next.query),
	)
	const records = useMemo(
		() => searchRecords(listInput.recordsQuery ?? [], listInput.query),
		[listInput.recordsQuery, listInput.query],
	)
	const paginated = useMemo(
		() =>
			listInput.recordsQuery === undefined || listInput.pageSize === undefined
				? undefined
				: listInput.paginate(records),
		[listInput.recordsQuery, listInput.pageSize, listInput.paginate, records],
	)
	const columns = useRecordColumns<Record>({ onOpen: handleEdit, grouped: true })
	const mobileRow = useRecordMobileRow<Record>({ onOpen: handleEdit, grouped: true })
	const tableHeader = useMemo(
		() => ({
			query,
			onQueryChange: handleQueryChange,
			searchPlaceholder: "Search title, People, Location, description...",
			filters: listFilters,
			actions: <RecordCreatorHost categories={categories} />,
		}),
		[query, handleQueryChange, listFilters, categories],
	)
	const tableFooter = useMemo(
		() => ({
			summary: paginated
				? `Showing ${paginated.data.length} of ${pluralize(paginated.total, "Record")}.`
				: null,
		}),
		[paginated],
	)

	if (recordsQuery === undefined || pageSize === undefined || paginated === undefined) return null

	return (
		<>
			<PageContent>
				<PageHeader
					title="Records"
					subtitle="The expenses, income and transfers behind your bank activity."
				/>
				<PaginatedDataTable
					paginated={paginated}
					columns={columns}
					header={tableHeader}
					footer={tableFooter}
					mobileRow={mobileRow}
					groupBy={byDay<Record>("Record")}
					onRowClick={handleEdit}
					emptyMessage="No Records found."
					loading={recordsQuery === undefined || pageSize === undefined}
				/>
			</PageContent>

			{editingRecord ? (
				<RecordEditorDialog
					key={editingRecord.id}
					record={editingRecord}
					statements={editingRecord.statements}
					categories={categories}
					isOpen
					setIsOpen={isOpen => {
						if (!isOpen) closeRecord()
					}}
				/>
			) : null}
		</>
	)
}

function RecordCreatorHost({ categories }: { categories: CategoryWithChildren[] }) {
	const [isOpen, setIsOpen] = useState(false)

	return (
		<RecordCreatorDialog
			statements={[]}
			categories={categories}
			isOpen={isOpen}
			setIsOpen={setIsOpen}
			trigger={
				<Button className="w-full sm:w-auto">
					<IconifyIcon icon="lucide:plus" /> Create Record
				</Button>
			}
		/>
	)
}
