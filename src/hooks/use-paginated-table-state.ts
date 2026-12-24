"use client"

// Search text, page and page size live in the URL search params so links stay
// shareable. Typing in search edits one history entry rather than adding one per key.
// Without a `per_page` param the page size follows the Settings default, so it stays
// undefined until the settings load.
import { useCallback } from "react"
import { useDefaultPageSize } from "@/hooks/use-settings"
import { useUrlParams } from "@/hooks/use-url-params"
import { paginateItems, parsePage, parsePageSize } from "@/logic/pagination"

export function usePaginatedTableState() {
	const { params, setParams } = useUrlParams()
	const defaultPageSize = useDefaultPageSize()

	const query = params.get("query") ?? ""
	const page = params.get("page") ?? "1"
	const pageSize =
		params.get("per_page") ??
		(defaultPageSize === undefined ? undefined : String(defaultPageSize))

	const paginate = useCallback(
		<T>(items: T[]) => paginateItems(items, parsePage(page), parsePageSize(pageSize ?? null)),
		[page, pageSize],
	)

	// Keystrokes before the first commit keep pushing: the router lets the latest supersede the
	// pending push, so a burst still adds one entry, whereas a replace would supersede it and add none.
	const handleQueryChange = (value: string) =>
		setParams({ query: value || null, page: null }, { replace: url => !!url.get("query") })

	return { query, params, pageSize, paginate, handleQueryChange, setParams }
}
