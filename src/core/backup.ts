// Owns: the versioned JSON backup as plain data: its shape, the legacy upgrades and the checks.
// Invariants: parseImportFile upgrades and checks the whole file or throws; rows pointing at missing
// rows are rejected, never repaired; every row's core fields have their stored type; a Statement has a
// native amount exactly when it has a currency, on the same side of zero as its base amount; a Monthly
// Budget keeps only id, name, colour, order and archived, with no groups (D-091).

import { type ForeignMoney, isCurrency, type Money } from "@/core/currencies"
import {
	migrateRecordChoices,
	migrateRecordPlaces,
	migrateRuleActionPlaces,
	placeLegacyLocations,
	splitAccountCurrencies,
	withoutActionModes,
} from "@/core/legacy-rows"
import {
	type AccountRow,
	type FinpointSettings,
	TABLES,
	type TableName,
	type Tables,
} from "@/core/rows"
import { DEFAULT_LOCATION, DEFAULT_SETTINGS } from "@/core/settings"
import { TREATMENT_VALUES } from "@/lib/analytics"
import { fitsInside, LOCATION_TYPES, type LocationType } from "@/lib/locations"
import type { RuleField } from "@/types"

export const EXPORT_VERSION = 14

export type FinpointExport = {
	app: "finpoint"
	version: number
	exported_at: string
	settings: FinpointSettings
	tables: Record<TableName, unknown[]>
	/** The log of changes made outside the app (`src/core/change-files.ts`), only in the copy on Drive. */
	changes?: unknown
}

type RawBackup = Partial<Omit<FinpointExport, "settings">> & {
	settings?: Partial<FinpointSettings>
}

type UpgradedBackup = RawBackup & Pick<FinpointExport, "tables">

declare const validatedBackup: unique symbol
export type ValidatedBackup = Omit<FinpointExport, "tables"> & {
	tables: Tables
	readonly [validatedBackup]: true
}

/** The backup is of a later version than this one can read. */
export class NewerBackupError extends Error {}

const isText = (value: unknown) => typeof value === "string"
const isRow = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null

const FIELD_KINDS = {
	text: isText,
	number: (value: unknown) => typeof value === "number" && Number.isFinite(value),
	flag: (value: unknown) => typeof value === "boolean",
	"text or null": (value: unknown) => value == null || isText(value),
	"number or null": (value: unknown) =>
		value == null || (typeof value === "number" && Number.isFinite(value)),
}

const ACTION_VALUES: Record<RuleField, (value: unknown) => boolean> = {
	title: FIELD_KINDS.text,
	people: value => Array.isArray(value) && value.every(isText),
	location: value => isRow(value) && isText(value.from) && FIELD_KINDS["text or null"](value.to),
	category_id: FIELD_KINDS.text,
	analytics_treatment: FIELD_KINDS.text,
	monthly_budget_id: FIELD_KINDS["text or null"],
}

const hasRuleShape = ({ conditions, actions }: Record<string, unknown>) =>
	isRow(conditions) &&
	isText(conditions.mode) &&
	Array.isArray(conditions.items) &&
	conditions.items.every(item => isRow(item) && isText(item.operator) && isText(item.value)) &&
	isRow(actions) &&
	Object.entries(actions).every(
		([field, action]) =>
			!(field in ACTION_VALUES) ||
			(isRow(action) && ACTION_VALUES[field as RuleField](action.value)),
	)

const isForeignMoney = (value: unknown): value is ForeignMoney =>
	isRow(value) &&
	isCurrency(value.currency) &&
	FIELD_KINDS.number(value.amount) &&
	FIELD_KINDS.number(value.native_amount)

const hasForeignMoney = (value: unknown) =>
	Array.isArray(value) &&
	value.every(isForeignMoney) &&
	new Set(value.map(({ currency }) => currency)).size === value.length

/** Base money alone, or an amount in another currency beside it. */
const isMoney = (row: Record<string, unknown>) =>
	row.currency === undefined ? row.native_amount === undefined : isForeignMoney(row)

const ROW_FIELDS: Partial<
	Record<
		TableName,
		{
			label: string
			fields: Record<string, keyof typeof FIELD_KINDS>
			shape?: (row: Record<string, unknown>) => boolean
		}
	>
> = {
	statement_rules: {
		label: "Statement Rule",
		fields: {
			id: "text",
			name: "text",
			enabled: "flag",
			created_at: "text",
			updated_at: "text",
		},
		shape: hasRuleShape,
	},
	accounts: {
		label: "Account",
		fields: {
			id: "text",
			name: "text",
			opening_balance: "number",
			closed_at: "text or null",
			bank: "text",
		},
		shape: row =>
			(row.origin === "imported" || row.origin === "manual") &&
			(row.opening_currencies === undefined || hasForeignMoney(row.opening_currencies)),
	},
	statements: {
		label: "Statement",
		fields: {
			id: "text",
			datetime: "text",
			description: "text",
			amount: "number",
			index: "number",
			is_pending: "number",
		},
		shape: row =>
			isMoney(row) &&
			(!isForeignMoney(row) || Math.sign(row.native_amount) === Math.sign(row.amount)),
	},
	categories: {
		label: "Category",
		fields: { id: "text", name: "text", icon: "text", color: "text" },
	},
	records: {
		label: "Record",
		fields: {
			id: "text",
			title: "text",
			description: "text or null",
			datetime: "text",
			amount: "number",
			revision: "number",
		},
		shape: isMoney,
	},
	allocations: { label: "Allocation", fields: { amount: "number" }, shape: isMoney },
	budgets: {
		label: "Budget",
		fields: {
			id: "text",
			name: "text",
			amount: "number",
			start_date: "text",
			end_date: "text",
			automatic: "flag",
		},
	},
	monthly_budgets: {
		label: "Monthly Budget",
		fields: {
			id: "text",
			name: "text",
			color: "text",
			display_order: "number",
			archived: "flag",
		},
	},
	monthly_budget_defaults: {
		label: "Monthly Budget amount",
		fields: { effective_month: "text", amount: "number or null" },
	},
	monthly_budget_amounts: {
		label: "Monthly Budget amount",
		fields: { month: "text", amount: "number or null" },
	},
	analytics_months: {
		label: "Analytics month",
		fields: {
			month: "text",
			coverage: "text",
			covered_through: "text or null",
			excluded_from_comparisons: "flag",
		},
	},
}

/**
 * Upgrades, then validates, the whole file before anything is replaced. The order of the stages
 * is the order of the errors: a backup that fails two checks reports the first one. `newId` names
 * the Locations a backup older than version 10 kept as text.
 */
export function parseImportFile(text: string, newId: () => string): ValidatedBackup {
	const parsed = JSON.parse(text) as RawBackup
	const originalVersion = parsed?.version ?? 0
	upgradeLegacyBackup(parsed, originalVersion)
	validateBackupEnvelope(parsed)
	upgradeRecordRows(parsed, originalVersion, newId)
	validateRecordAndLocationRows(parsed.tables)
	validateRowFields(parsed.tables)
	const settings = parseBackupSettings(parsed.settings)
	checkBaseCurrency(parsed.tables, settings)
	const dismissals = normalizeDismissals(parsed.tables)
	checkReferences(parsed.tables)
	return {
		...(parsed as Omit<FinpointExport, "settings">),
		tables: {
			...parsed.tables,
			categories: (parsed.tables.categories as Record<string, unknown>[]).map(category => ({
				...category,
				analytics_treatment: category.analytics_treatment ?? "automatic",
			})),
			duplicate_dismissals: dismissals,
		},
		settings,
	} as ValidatedBackup
}

/** Throws when a backup of these rows, all of them current, could not be restored. */
export function checkWorkspace({ settings, ...tables }: Tables & Pick<FinpointExport, "settings">) {
	validateRecordAndLocationRows(tables)
	validateRowFields(tables)
	checkBaseCurrency(tables, settings)
	checkReferences(tables)
}

function checkBaseCurrency(
	{ accounts, statements, records, allocations }: FinpointExport["tables"],
	{ base_currency }: FinpointSettings,
) {
	if (foreignCurrencies(accounts, []).has(base_currency))
		throw new Error("This backup contains an invalid Account.")
	if (foreignCurrencies([], statements).has(base_currency))
		throw new Error("This backup contains an invalid Statement.")
	if (foreignCurrencies([], [...records, ...allocations]).has(base_currency))
		throw new Error("This backup contains an invalid Record.")
}

function checkReferences(tables: FinpointExport["tables"]) {
	const broken = brokenReferences(tables)
	if (broken.length)
		throw new Error(
			`This backup refers to rows that are not in it: ${broken.slice(0, 3).join("; ")}${broken.length > 3 ? `; and ${broken.length - 3} more` : ""}. Nothing was changed.`,
		)
}

/** Brings a backup written by version 1 to 13 up to `EXPORT_VERSION`, for the tables that changed. */
function upgradeLegacyBackup(parsed: RawBackup, originalVersion: number): void {
	if (parsed && [1, 2, 3].includes(parsed.version ?? 0) && parsed.tables) {
		parsed.tables.duplicate_dismissals ??= []
		if (parsed.version === 3) parsed.version = 7
	}
	if (parsed && (parsed.version === 1 || parsed.version === 2) && parsed.tables) {
		const legacy = parsed.tables as Record<string, unknown[]>
		for (const [old, current] of [
			["buckets", "monthly_budgets"],
			["bucket_defaults", "monthly_budget_defaults"],
			["bucket_targets", "monthly_budget_amounts"],
		] as const) {
			if (!Array.isArray(legacy[old])) throw new Error("This backup file looks incomplete.")
			legacy[current] = legacy[old].map(value => {
				const { bucket_id, ...row } = value as Record<string, unknown>
				return old === "buckets" ? row : { ...row, monthly_budget_id: bucket_id }
			})
			delete legacy[old]
		}
		if (Array.isArray(legacy.records))
			legacy.records = legacy.records.map(value => {
				const { bucket_id, bucket_source, ...row } = value as Record<string, unknown>
				return {
					...row,
					monthly_budget_id: bucket_id ?? null,
					monthly_budget_source: bucket_source ?? null,
				}
			})
		if (Array.isArray(legacy.categories))
			legacy.categories = legacy.categories.map(value => {
				const { default_bucket_id, ...row } = value as Record<string, unknown>
				return { ...row, default_monthly_budget_id: default_bucket_id ?? null }
			})
		parsed.version = 7
	}
	if (parsed && parsed.tables && [1, 2, 3, 4].includes(originalVersion)) {
		parsed.tables.statement_rules = []
		if (parsed.version === 4) parsed.version = 7
	}
	if (parsed?.version === 5 && Array.isArray(parsed.tables?.statement_rules)) {
		parsed.tables.statement_rules = parsed.tables.statement_rules.map(value => {
			const rule = value as { actions: Record<string, { value: unknown }> }
			return { ...rule, actions: withoutActionModes(rule.actions) }
		})
		parsed.version = 7
	}
	if (parsed?.version === 6) parsed.version = 7
	if (parsed?.version === 7 || parsed?.version === 8 || parsed?.version === 9) {
		if (parsed.tables) (parsed.tables as Record<string, unknown[]>).locations = []
		parsed.version = 10
	}
	if (parsed?.version === 10) {
		if (Array.isArray(parsed.tables?.accounts))
			parsed.tables.accounts = parsed.tables.accounts.map(value => {
				if (!isRow(value)) return value
				const { balance, ...row } = value
				// A row that already holds an opening balance keeps it.
				return { opening_balance: balance, closed_at: null, ...row }
			})
		parsed.version = 11
	}
	if (parsed?.version === 11) {
		if (Array.isArray(parsed.tables?.accounts))
			parsed.tables.accounts = parsed.tables.accounts.map(row =>
				isRow(row) ? { ...row, origin: "imported" } : row,
			)
		parsed.version = 12
	}
	if (parsed?.version === 12 || parsed?.version === 13) {
		const { accounts, statements } = parsed.tables ?? {}
		if (
			parsed.tables &&
			Array.isArray(accounts) &&
			accounts.every(isRow) &&
			Array.isArray(statements) &&
			statements.every(isRow)
		)
			Object.assign(parsed.tables, splitAccountCurrencies(accounts, statements))
		parsed.version = EXPORT_VERSION
	}
}

function validateBackupEnvelope(parsed: RawBackup): asserts parsed is UpgradedBackup {
	if (parsed?.app !== "finpoint" || typeof parsed !== "object" || !parsed.tables) {
		throw new Error("This file is not a Finpoint backup.")
	}
	if ((parsed.version ?? 0) > EXPORT_VERSION) {
		throw new NewerBackupError("This backup was made by a newer Finpoint version.")
	}
	if (parsed.version !== EXPORT_VERSION) throw new Error("Unsupported backup version.")
	for (const table of TABLES) {
		if (!Array.isArray(parsed.tables?.[table])) {
			throw new Error("This backup file looks incomplete.")
		}
	}
}

function upgradeRecordRows(
	parsed: UpgradedBackup,
	originalVersion: number,
	newId: () => string,
): void {
	parsed.tables.monthly_budgets = (
		parsed.tables.monthly_budgets as Record<string, unknown>[]
	).map(monthlyBudgetFields)
	const categoryIds = new Set((parsed.tables.categories as { id: string }[]).map(c => c.id))
	if (originalVersion < 7)
		parsed.tables.records = (parsed.tables.records as Record<string, unknown>[]).map(row =>
			migrateRecordChoices(row, categoryIds.has(String(row.category_id))),
		)
	if (originalVersion < 9) {
		parsed.tables.records = (parsed.tables.records as Record<string, unknown>[]).map(
			migrateRecordPlaces,
		)
		parsed.tables.statement_rules = (
			parsed.tables.statement_rules as { actions: Record<string, { value: unknown }> }[]
		).map(rule => ({ ...rule, actions: migrateRuleActionPlaces(rule.actions) }))
	}
	if (originalVersion < 10) {
		for (const row of parsed.tables.records as Record<string, unknown>[])
			if (
				!(row.location == null || isText(row.location)) ||
				!(row.to_location == null || (isText(row.to_location) && row.location != null))
			)
				throw new Error("This backup contains an invalid Record People or Location.")
		const { locations, records } = placeLegacyLocations(
			parsed.tables.records as Record<string, unknown>[],
			DEFAULT_LOCATION,
			newId,
		)
		parsed.tables.locations = locations
		parsed.tables.records = records
	}
}

function validateRecordAndLocationRows(tables: FinpointExport["tables"]): void {
	for (const row of tables.records as Record<string, unknown>[]) {
		if (
			!Array.isArray(row.people) ||
			!row.people.every(isText) ||
			!(row.location_id == null || isText(row.location_id)) ||
			!(
				row.to_location_id == null ||
				(isText(row.to_location_id) && row.location_id != null)
			) ||
			// Location text belongs to older backups, which were converted above.
			row.location != null ||
			row.to_location != null
		)
			throw new Error("This backup contains an invalid Record People or Location.")
	}
	const locationTypes = new Map(
		(tables.locations as Record<string, unknown>[]).map(row => [row.id, row.type]),
	)
	for (const row of tables.locations as Record<string, unknown>[]) {
		const parentType = row.parent_id == null ? null : locationTypes.get(row.parent_id)
		if (
			!isText(row.id) ||
			// Only a Place may hold commas: old text the upgrade could not split stays in one.
			!(
				isText(row.name) &&
				(row.name as string).trim() &&
				(row.type === "place" || !(row.name as string).includes(","))
			) ||
			!LOCATION_TYPES.includes(row.type as LocationType) ||
			!(row.parent_id === null || isText(row.parent_id)) ||
			(parentType != null &&
				!(
					LOCATION_TYPES.includes(parentType as LocationType) &&
					fitsInside(row.type as LocationType, parentType as LocationType)
				))
		)
			throw new Error("This backup contains an invalid Location.")
	}
	for (const row of tables.records as Record<string, unknown>[]) {
		const treatment = row.treatment_choice as Record<string, unknown> | undefined
		const budget = row.monthly_budget_choice as Record<string, unknown> | undefined
		const validTreatment =
			treatment &&
			((treatment.kind === "category" && Object.keys(treatment).length === 1) ||
				(treatment.kind === "explicit" &&
					Object.keys(treatment).length === 2 &&
					typeof treatment.value === "string" &&
					(TREATMENT_VALUES as readonly string[]).includes(treatment.value)))
		const validBudget =
			budget &&
			(((budget.kind === "category" || budget.kind === "unbudgeted") &&
				Object.keys(budget).length === 1) ||
				(budget.kind === "explicit" &&
					Object.keys(budget).length === 2 &&
					typeof budget.id === "string" &&
					budget.id.length > 0))
		if (
			!validTreatment ||
			!validBudget ||
			[
				"analytics_treatment",
				"analytics_treatment_source",
				"monthly_budget_id",
				"monthly_budget_source",
			].some(key => key in row)
		)
			throw new Error("This backup contains an invalid Record choice.")
	}
}

function validateRowFields(tables: FinpointExport["tables"]): void {
	for (const [table, { label, fields, shape }] of Object.entries(ROW_FIELDS))
		for (const row of tables[table as TableName])
			if (
				!isRow(row) ||
				Object.entries(fields).some(([field, kind]) => !FIELD_KINDS[kind](row[field])) ||
				(shape && !shape(row))
			)
				throw new Error(`This backup contains an invalid ${label}.`)
}

function parseBackupSettings(settings: Partial<FinpointSettings> | undefined): FinpointSettings {
	const startDate = settings?.default_filter_start_date
	if (startDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
		throw new Error("This backup contains an invalid default filter date.")
	}
	const endDateToday = settings?.default_filter_end_date_today
	if (endDateToday != null && typeof endDateToday !== "boolean") {
		throw new Error("This backup contains an invalid default end-date setting.")
	}
	const country = settings?.default_location_country
	const city = settings?.default_location_city
	if (
		(country != null && !(isText(country) && country.trim())) ||
		(city != null && !(isText(city) && city.trim()))
	)
		throw new Error("This backup contains an invalid default location.")
	const pageSize = settings?.default_page_size
	if (pageSize != null && !(Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 250)) {
		throw new Error("This backup contains an invalid default rows per page.")
	}
	const baseCurrency = settings?.base_currency ?? DEFAULT_SETTINGS.base_currency
	if (!isCurrency(baseCurrency)) throw new Error("This backup contains an invalid base currency.")
	return {
		default_filter_start_date: startDate ?? DEFAULT_SETTINGS.default_filter_start_date,
		default_filter_end_date_today:
			endDateToday ?? DEFAULT_SETTINGS.default_filter_end_date_today,
		default_page_size: pageSize ?? DEFAULT_SETTINGS.default_page_size,
		default_location_country:
			country === undefined ? DEFAULT_SETTINGS.default_location_country : country,
		default_location_city: city === undefined ? DEFAULT_SETTINGS.default_location_city : city,
		base_currency: baseCurrency,
	}
}

/** Every currency other than the base one that an Account or a Statement is in. */
export function foreignCurrencies(accounts: unknown[], money: unknown[]) {
	return new Set(
		[
			...(accounts as AccountRow[]).flatMap(account => account.opening_currencies ?? []),
			...(money as Money[]),
		].flatMap(({ currency }) => currency ?? []),
	)
}

function normalizeDismissals(tables: FinpointExport["tables"]) {
	const statementIds = new Set((tables.statements as { id?: unknown }[]).map(s => s.id))
	const dismissals = new Map<string, { statement_id: string; other_statement_id: string }>()
	for (const row of tables.duplicate_dismissals as Record<string, unknown>[]) {
		const { statement_id: a, other_statement_id: b } = row
		if (typeof a !== "string" || typeof b !== "string" || a === b) continue
		if (!statementIds.has(a) || !statementIds.has(b)) continue
		// Dismissals are keyed by the ordered pair, so restore that order for hand-edited backups.
		const [statement_id, other_statement_id] = a < b ? [a, b] : [b, a]
		dismissals.set(JSON.stringify([statement_id, other_statement_id]), {
			statement_id,
			other_statement_id,
		})
	}
	return [...dismissals.values()]
}

function brokenReferences(tables: Record<TableName, unknown[]>): string[] {
	const rows = (table: TableName) => tables[table] as Record<string, unknown>[]
	const ids = (table: TableName) => new Set(rows(table).map(row => row.id))
	const accounts = ids("accounts")
	const statements = ids("statements")
	const categories = ids("categories")
	const records = ids("records")
	const budgets = ids("budgets")
	const monthlyBudgets = ids("monthly_budgets")
	const locations = ids("locations")
	const lines: string[] = []
	const check = (
		table: TableName,
		label: string,
		field: (row: Record<string, unknown>) => unknown,
		parents: Set<unknown>,
		parent: string,
		required = false,
	) => {
		const count = rows(table).filter(row => {
			const value = field(row)
			return (required || value != null) && !parents.has(value)
		}).length
		if (count) lines.push(`${count} ${label} with a missing ${parent}`)
	}
	check("statements", "Statements", r => r.account_id, accounts, "Account", true)
	check("records", "Records", r => r.category_id, categories, "Category", true)
	check(
		"records",
		"Records",
		r => (r.monthly_budget_choice as { id?: unknown } | undefined)?.id,
		monthlyBudgets,
		"Monthly Budget",
	)
	check("records", "Records", r => r.location_id, locations, "Location")
	check("records", "Records", r => r.to_location_id, locations, "Location")
	check("locations", "Locations", r => r.parent_id, locations, "parent Location")
	check("categories", "Categories", r => r.parent_category_id, categories, "parent Category")
	check(
		"categories",
		"Categories",
		r => r.default_monthly_budget_id,
		monthlyBudgets,
		"default Monthly Budget",
	)
	check("allocations", "allocations", r => r.statement_id, statements, "Statement", true)
	check("allocations", "allocations", r => r.record_id, records, "Record", true)
	check("budget_records", "Budget links", r => r.budget_id, budgets, "Budget", true)
	check("budget_records", "Budget links", r => r.record_id, records, "Record", true)
	for (const table of ["monthly_budget_defaults", "monthly_budget_amounts"] as const)
		check(
			table,
			"Monthly Budget amounts",
			r => r.monthly_budget_id,
			monthlyBudgets,
			"Monthly Budget",
			true,
		)
	const action = (key: string) => (r: Record<string, unknown>) =>
		(r.actions as Record<string, { value?: unknown } | undefined> | undefined)?.[key]?.value
	check("statement_rules", "Statement Rules", action("category_id"), categories, "Category")
	check(
		"statement_rules",
		"Statement Rules",
		action("monthly_budget_id"),
		monthlyBudgets,
		"Monthly Budget",
	)
	return lines
}

export function monthlyBudgetFields({
	id,
	name,
	color,
	display_order,
	archived,
}: Record<string, unknown>) {
	return { id, name, color, display_order, archived }
}
