// Owns: client-side paging: every list filters in logic/*, then slices here so the table keeps
// its Paginated<T> shape.
// Entry points: paginateItems, parsePage, parsePageSize, PAGE_SIZES, MAX_PAGE_SIZE.
// Invariants: lists offer 25, 50 and 100 rows and take a custom size up to MAX_PAGE_SIZE; the
// default is one Settings value (D-003).

import { DEFAULT_SETTINGS } from "@/data/settings"
import type { Paginated } from "@/types"

export const PAGE_SIZES = [25, 50, 100]
export const MAX_PAGE_SIZE = 250
const DEFAULT_PAGE_SIZE = DEFAULT_SETTINGS.default_page_size

export function paginateItems<T>(items: T[], page: number, perPage: number): Paginated<T> {
	const safePerPage = Math.min(Math.max(1, perPage || DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE)
	const total = items.length
	const last_page = Math.max(1, Math.ceil(total / safePerPage))
	const current_page = Math.min(Math.max(1, page || 1), last_page)
	return {
		data: items.slice((current_page - 1) * safePerPage, current_page * safePerPage),
		total,
		per_page: safePerPage,
		current_page,
		last_page,
	}
}

export function parsePage(value: string | null, fallback = 1): number {
	const page = Number(value ?? fallback)
	return Number.isFinite(page) && page >= 1 ? Math.floor(page) : fallback
}

export function parsePageSize(value: string | null, fallback = DEFAULT_PAGE_SIZE): number {
	const size = Number(value ?? fallback)
	if (!Number.isFinite(size)) return fallback
	return Math.min(Math.max(1, Math.floor(size)), MAX_PAGE_SIZE)
}
