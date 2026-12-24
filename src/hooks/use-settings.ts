import { useLiveQuery } from "dexie-react-hooks"
import { baseCurrency, setBaseCurrency } from "@/lib/currencies"
import { getSettings } from "@/logic/settings"

export function useSettings() {
	return useLiveQuery(() => getSettings(), [])
}

export function useDefaultFilterStartDate(): string | null {
	return useSettings()?.default_filter_start_date ?? null
}

export function useDefaultFilterEndDateToday(): boolean {
	return useSettings()?.default_filter_end_date_today ?? false
}

export function useDefaultPageSize(): number | undefined {
	return useSettings()?.default_page_size
}

/** Keeps the currency every amount is shown in on the saved one, in every tab and after a restore. */
export function useBaseCurrency() {
	const saved = useLiveQuery(async () => {
		const { base_currency } = await getSettings()
		setBaseCurrency(base_currency)
		return base_currency
	}, [])
	return saved ?? baseCurrency()
}
