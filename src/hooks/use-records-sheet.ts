"use client"

import { useUrlParams } from "@/hooks/use-url-params"
import { clearParams, presentParams } from "@/logic/filter-params"
import { MONTHLY_FILTERS } from "@/logic/monthly"
import { pathDashboard } from "@/routes"

export type RecordsSheetFilters = Partial<Record<keyof typeof MONTHLY_FILTERS.params, string>>

const cleared = clearParams(MONTHLY_FILTERS)

/**
 * The Dashboard's Records sheet lives in its URL (`records=1` plus the filters), next to the
 * Dashboard's own `month`, `year` and `scope`, so a drill survives a reload and Back closes it.
 */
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
			setParams({ ...cleared, records: "1", ...filters }, { urgent: true }),
		close: () => setParams(cleared, { replace: true, urgent: true }),
	}
}
