// Owns: the Settings a workspace starts with.
// Invariants: the default page size is 25 until changed (D-003).

import { DEFAULT_BASE_CURRENCY } from "@/core/currencies"
import type { FinpointSettings } from "@/core/rows"

/** Records made before Locations had defaults left Singapore out. */
export const DEFAULT_LOCATION = { country: "Singapore", city: "Singapore" }

export const DEFAULT_SETTINGS: FinpointSettings = {
	default_filter_start_date: null,
	default_filter_end_date_today: false,
	default_page_size: 25,
	default_location_country: DEFAULT_LOCATION.country,
	default_location_city: DEFAULT_LOCATION.city,
	base_currency: DEFAULT_BASE_CURRENCY,
}
