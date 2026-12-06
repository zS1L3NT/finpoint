import { type FinpointSettings, readSettings, replaceSettings } from "@/data/settings"
import { MAX_PAGE_SIZE } from "@/logic/pagination"
import { Validator } from "@/logic/validate"

export async function getSettings(): Promise<FinpointSettings> {
	return readSettings()
}

export async function updateSettings(settings: FinpointSettings): Promise<void> {
	const v = new Validator()
	const date = settings.default_filter_start_date
		? v.date(settings.default_filter_start_date, "default_filter_start_date")
		: null
	if (date) {
		const [year = 0, month = 0, day = 0] = date.split("-").map(Number)
		const parsed = new Date(Date.UTC(year, month - 1, day))
		if (
			parsed.getUTCFullYear() !== year ||
			parsed.getUTCMonth() !== month - 1 ||
			parsed.getUTCDate() !== day
		) {
			v.reject("default_filter_start_date", "Enter a valid date.")
		}
	}
	const pageSize = settings.default_page_size
	if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
		v.reject("default_page_size", `Enter a whole number from 1 to ${MAX_PAGE_SIZE}.`)
	}
	v.throwIfInvalid()

	await replaceSettings({
		default_filter_start_date: date,
		default_filter_end_date_today: settings.default_filter_end_date_today,
		default_page_size: pageSize,
	})
}
