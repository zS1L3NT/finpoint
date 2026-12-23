import { beforeEach, expect, test } from "bun:test"
import { db } from "@/data/db"
import { exportData, importData, parseImportFile } from "@/data/export-import"
import { formatBalance, formatRate, setBaseCurrency } from "@/lib/currencies"
import { createManualAccount, getAccount } from "@/logic/accounts"
import { PAGE_SIZES, paginateItems, parsePage, parsePageSize } from "@/logic/pagination"
import { getRecord } from "@/logic/records"
import { getSettings, updateSettings } from "@/logic/settings"
import { listStatementRules, saveStatementRule } from "@/logic/statement-rules"
import { createStatement } from "@/logic/statements"
import { workspace } from "../support/database"
import { createRecord } from "../support/record-writes"
import { validationErrors as fieldErrors } from "../support/validation-errors"

workspace("empty")

const defaults = {
	default_filter_start_date: null,
	default_filter_end_date_today: false,
	default_page_size: 25,
	default_location_country: "Singapore",
	default_location_city: "Singapore",
	base_currency: "SGD" as const,
}

beforeEach(async () => {
	await db.categories.add({
		id: "fun",
		name: "Fun",
		icon: "x",
		color: "#123456",
		parent_category_id: null,
		analytics_treatment: "spending",
		default_monthly_budget_id: null,
	})
})

test("rows per page: lists offer 25, 50 and 100, and one Settings value, 25 until changed, is every table's default (D-003)", async () => {
	expect(PAGE_SIZES).toEqual([25, 50, 100])
	expect((await getSettings()).default_page_size).toBe(25)
	const rows = Array.from({ length: 120 }, (_, i) => i)
	expect(parsePageSize(null, (await getSettings()).default_page_size)).toBe(25)
	expect(paginateItems(rows, 1, parsePageSize(null)).data).toHaveLength(25)

	await updateSettings({ ...defaults, default_page_size: 37 })
	const saved = (await getSettings()).default_page_size
	expect(saved).toBe(37)
	expect(paginateItems(rows, 1, parsePageSize(null, saved))).toMatchObject({
		per_page: 37,
		last_page: 4,
	})
	expect(parsePageSize("100", saved)).toBe(100)
	expect(parsePageSize("40", saved)).toBe(40)
})

test("rows per page: must be a whole number from 1 to 250, and a bad value leaves the setting unchanged", async () => {
	for (const size of [0, 251, 2.5, Number.NaN])
		expect(await fieldErrors(updateSettings({ ...defaults, default_page_size: size }))).toEqual(
			{
				default_page_size: ["Enter a whole number, 1-250."],
			},
		)
	expect((await getSettings()).default_page_size).toBe(25)
	await updateSettings({ ...defaults, default_page_size: 1 })
	expect((await getSettings()).default_page_size).toBe(1)
	await updateSettings({ ...defaults, default_page_size: 250 })
	expect((await getSettings()).default_page_size).toBe(250)
	expect(parsePageSize("400")).toBe(250)
	expect(parsePageSize("0")).toBe(1)
	expect(parsePageSize("abc", 50)).toBe(50)
})

test("rows per page: saving it keeps the default filters", async () => {
	await updateSettings({ ...defaults, default_filter_start_date: "2026-10-01" })
	await updateSettings({ ...(await getSettings()), default_page_size: 50 })

	expect(await getSettings()).toEqual({
		...defaults,
		default_filter_start_date: "2026-10-01",
		default_page_size: 50,
	})
})

test("rows per page: a custom number survives a backup round trip", async () => {
	await updateSettings({ ...defaults, default_page_size: 37 })
	const backup = parseImportFile(JSON.stringify(await exportData()))
	await updateSettings({ ...defaults, default_page_size: 25 })
	expect((await getSettings()).default_page_size).toBe(25)
	await importData(backup)
	expect((await getSettings()).default_page_size).toBe(37)
})

test("default Location: the default country and city stay hidden, and changing them keeps Records and Statement Rules in place", async () => {
	expect(await getSettings()).toMatchObject({
		default_location_country: "Singapore",
		default_location_city: "Singapore",
	})
	const at = (title: string, location: string) =>
		createRecord({
			title,
			amount: -10,
			datetime: "2026-10-01T12:00",
			categoryId: "fun",
			location,
		})
	const climb = await at("Climbing", "Camp5, Paradigm Mall, Johor Bahru, Malaysia")
	const bugis = await at("Shopping", "Bugis, Singapore")
	expect((await getRecord(bugis)).location).toBe("Bugis")
	await saveStatementRule({
		name: "Climb",
		enabled: true,
		conditions: { mode: "all", items: [{ operator: "contains", value: "camp" }] },
		actions: {
			location: { value: { from: "Camp5, Paradigm Mall, Johor Bahru, Malaysia", to: null } },
		},
	})
	const settings = await getSettings()

	expect(
		await fieldErrors(updateSettings({ ...settings, default_location_country: "Narnia" })),
	).toEqual({
		default_location_country: ["Choose a country from the list."],
	})
	expect((await getSettings()).default_location_country).toBe("Singapore")

	await updateSettings({
		...settings,
		default_location_country: "malaysia",
		default_location_city: "Johor Bahru",
	})
	expect(await getSettings()).toMatchObject({
		default_location_country: "Malaysia",
		default_location_city: "Johor Bahru",
	})
	expect((await getRecord(climb)).location).toBe("Camp5, Paradigm Mall")
	expect((await getRecord(bugis)).location).toBe("Bugis, Singapore")
	expect((await listStatementRules())[0]?.actions.location?.value).toEqual({
		from: "Camp5, Paradigm Mall",
		to: null,
	})
	const dinner = await at("Dinner", "Din Tai Fung, Paradigm Mall")
	expect((await getRecord(dinner)).location_parts.map(part => part.name)).toEqual([
		"Din Tai Fung",
		"Paradigm Mall",
	])
	expect((await getRecord(dinner)).location_parts[1]?.id).toBe(
		(await getRecord(climb)).location_parts[1]?.id,
	)
})

test("default filters: the start date must be a real date, and the end-date-today switch is kept", async () => {
	for (const date of ["2026-02-30", "2026-13-01", "01/10/2026"])
		expect(
			Object.keys(
				await fieldErrors(updateSettings({ ...defaults, default_filter_start_date: date })),
			),
		).toEqual(["default_filter_start_date"])
	expect((await getSettings()).default_filter_start_date).toBeNull()
	await updateSettings({
		...defaults,
		default_filter_start_date: "2028-02-29",
		default_filter_end_date_today: true,
	})
	expect(await getSettings()).toMatchObject({
		default_filter_start_date: "2028-02-29",
		default_filter_end_date_today: true,
	})
	await updateSettings({ ...defaults, default_filter_start_date: "" })
	expect((await getSettings()).default_filter_start_date).toBeNull()
})

test("default filters: a start date in the first century is refused, though a Record date check would pass it", async () => {
	// Settings re-reads the date through Date.UTC, which takes years 0-99 as 1900-1999, so such a
	// date, which a restored backup can hold, never saves as the default filter.
	for (const date of ["0000-02-29", "0050-01-01", "0099-12-31"])
		expect(
			Object.keys(
				await fieldErrors(updateSettings({ ...defaults, default_filter_start_date: date })),
			),
		).toEqual(["default_filter_start_date"])
	expect((await getSettings()).default_filter_start_date).toBeNull()
	await updateSettings({ ...defaults, default_filter_start_date: "0100-01-01" })
	expect((await getSettings()).default_filter_start_date).toBe("0100-01-01")
})

test("default Location: a city with a comma is refused, a city needs a country, and leaving them out keeps the saved ones", async () => {
	expect(
		await fieldErrors(updateSettings({ ...defaults, default_location_city: "Johor, Bahru" })),
	).toEqual({
		default_location_city: ["Leave commas out of a city."],
	})
	await updateSettings({
		...defaults,
		default_location_country: " ",
		default_location_city: "Johor Bahru",
	})
	expect(await getSettings()).toMatchObject({
		default_location_country: null,
		default_location_city: null,
	})
	await updateSettings({
		...defaults,
		default_location_country: "Japan",
		default_location_city: " Tokyo ",
	})
	const { default_location_country: _, default_location_city: __, ...rest } = defaults
	await updateSettings({ ...rest, default_page_size: 50 } as typeof defaults)
	expect(await getSettings()).toMatchObject({
		default_location_country: "Japan",
		default_location_city: "Tokyo",
		default_page_size: 50,
	})
})

test("page number: a missing, invalid or too-small page reads as the fallback, and a page past the last shows the last", () => {
	expect(parsePage(null)).toBe(1)
	expect(parsePage("3")).toBe(3)
	expect(parsePage("2.7")).toBe(2)
	expect(parsePage("0")).toBe(1)
	expect(parsePage("-4", 2)).toBe(2)
	expect(parsePage("abc", 5)).toBe(5)
	expect(parsePage(null, 4)).toBe(4)
	const rows = Array.from({ length: 30 }, (_, i) => i)
	expect(paginateItems(rows, 9, 25)).toMatchObject({ current_page: 2, last_page: 2, total: 30 })
	expect(paginateItems(rows, 9, 25).data).toEqual([25, 26, 27, 28, 29])
	expect(paginateItems(rows, 0, 500)).toMatchObject({
		current_page: 1,
		per_page: 250,
		last_page: 1,
	})
	expect(paginateItems([], 3, 25)).toMatchObject({ current_page: 1, last_page: 1, data: [] })
})

test("base currency: naming another one converts no amount, survives a backup, and is refused when an Account holds it", async () => {
	const wallet = await createManualAccount({
		name: "Wallet",
		balance: 12.34,
		currencies: [{ currency: "KRW", amount: 100, native_amount: 110000 }],
	})
	const before = await getAccount(wallet.id)
	expect((await getSettings()).base_currency).toBe("SGD")
	await expect(
		fieldErrors(() => updateSettings({ ...defaults, base_currency: "KRW" })),
	).resolves.toEqual({ base_currency: ["An Account already holds KRW."] })

	const unnamed = await exportData()
	await updateSettings({ ...defaults, base_currency: "JPY" })
	await updateSettings({ ...defaults, base_currency: undefined, default_page_size: 50 })
	expect((await getSettings()).base_currency).toBe("JPY")
	const named = await exportData()
	expect(named.tables).toEqual(unnamed.tables)
	try {
		setBaseCurrency("JPY")
		// Two decimals stay, though yen has none, so no part of an amount is hidden.
		expect(formatBalance(await getAccount(wallet.id))).toBe("JP¥112.34 (JP¥12.34 · ₩110,000)")
		expect(formatRate({ amount: 100, currency: "KRW", native_amount: 110000 })).toBe(
			"JP¥1 = ₩1,100.00",
		)
		// SGD is now a currency like any other, and yen is not foreign.
		const statement = {
			account_id: wallet.id,
			datetime: "2026-10-14T12:00",
			description: "Kaya toast",
			native_amount: -5,
			amount: -500,
		}
		await createStatement({ ...statement, currency: "SGD" })
		expect((await getAccount(wallet.id)).currencies).toContainEqual(
			expect.objectContaining({ currency: "SGD", amount: -500, native_amount: -5 }),
		)
		await expect(
			fieldErrors(() => createStatement({ ...statement, currency: "JPY" })),
		).resolves.toHaveProperty("currency")
	} finally {
		setBaseCurrency("SGD")
	}

	await importData(unnamed)
	expect((await getSettings()).base_currency).toBe("SGD")
	expect(await getAccount(wallet.id)).toEqual(before)
	await importData(named)
	expect((await getSettings()).base_currency).toBe("JPY")
	const text = (base_currency: unknown) =>
		JSON.stringify({ ...named, settings: { ...named.settings, base_currency } })
	expect(() => parseImportFile(text("XYZ"))).toThrow("invalid base currency")
	expect(() => parseImportFile(text("KRW"))).toThrow("invalid Account")
	expect(parseImportFile(text(undefined)).settings.base_currency).toBe("SGD")
})
