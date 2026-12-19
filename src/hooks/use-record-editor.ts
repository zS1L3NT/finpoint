import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"
import { getRecord, type RecordDetail } from "@/logic/records"
import type { Record } from "@/types"

export function useRecordEditor() {
	const [editingRecord, setEditingRecord] = useState<RecordDetail | null>(null)
	const latest = useRef(0)

	const handleEdit = useCallback(async (record: Pick<Record, "id">) => {
		const request = ++latest.current
		try {
			const detail = await getRecord(record.id)
			if (request === latest.current) setEditingRecord(detail)
		} catch {
			if (request === latest.current) toast.error("Unable to open this Record.")
		}
	}, [])

	const dropPendingEdit = useCallback(() => {
		latest.current++
	}, [])

	return {
		editingRecord,
		handleEdit,
		dropPendingEdit,
		setEditingRecord,
	}
}
