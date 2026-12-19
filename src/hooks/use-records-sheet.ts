"use client"

import { useUrlParams } from "@/hooks/use-url-params"
import { clearParams, presentParams } from "@/logic/filter-params"
import { MONTHLY_FILTERS } from "@/logic/monthly"
import { pathDashboard } from "@/routes"

export type RecordsSheetFilters = Partial<Record<keyof typeof MONTHLY_FILTERS.params, string>>

const cleared = clearParams(MONTHLY_FILTERS)

export function useRecordsSheet() {
	const { params, setParams } = useUrlParams()

	const href = (filters: RecordsSheetFilters = {}) =>
		pathDashboard({
			...Object.fromEntries([...params].filter(([key]) => !(key in cleared))),
			records: "1",
			...filters,
		})

	return {
		filters: params.has("records") ? presentParams(MONTHLY_FILTERS, params) : null,
		href,
		open: (filters?: RecordsSheetFilters) =>
			setParams({ ...cleared, records: "1", ...filters }),
		close: () => setParams(cleared, { replace: true }),
	}
}
