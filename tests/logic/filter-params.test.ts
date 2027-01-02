import { expect, test } from "bun:test"
import { createCategory } from "@/logic/categories"
import {
	clearParams,
	countFilters,
	countPanelFilters,
	type FilterSpec,
	parseFilters,
	presentParams,
	rawParams,
} from "@/logic/filter-params"
import { getMonthlyRecords, MONTHLY_FILTERS, parseMonthlyFilters } from "@/logic/monthly"
import { listRecords, parseRecordFilters, RECORD_FILTERS } from "@/logic/records"
import { ALLOCATOR_FILTERS, parseStatementFilters, STATEMENT_FILTERS } from "@/logic/statements"
import { workspace } from "../support/database"
import {
	applyChanges,
	assertCoverage,
	type Baseline,
	LISTS,
	type ListName,
} from "../support/filter-params-baseline"
import { createRecord } from "../support/record-writes"
import recorded from "./filter-params.base.json"

workspace("empty")

const url = (query: string) => new URLSearchParams(query)

test("Statement list URL: an absent, false and true flag are three filters, and 1 or 0 is no filter", () => {
	expect(parseStatementFilters(url("")).is_pending).toBeUndefined()
	expect(parseStatementFilters(url("is_pending=false")).is_pending).toBe(false)
	expect(parseStatementFilters(url("is_pending=true")).is_pending).toBe(true)
	expect(parseStatementFilters(url("is_unallocated=false")).is_unallocated).toBe(false)
	expect(parseStatementFilters(url("is_unallocated=true")).is_unallocated).toBe(true)
	expect(parseStatementFilters(url("is_pending=1")).is_pending).toBeUndefined()
	expect(parseStatementFilters(url("is_pending=0")).is_pending).toBeUndefined()
	expect(parseStatementFilters(url("is_unallocated=1")).is_unallocated).toBeUndefined()
	expect(parseStatementFilters(url("is_unallocated=0")).is_unallocated).toBeUndefined()
})

test("Statement list URL: reads back the Account, dates and amounts the page writes; all or empty is no Account", () => {
	expect(
		parseStatementFilters(
			url(
				"account_id=dbs&start_date=2026-10-01&end_date=2026-10-31&min_amount=-50.5&max_amount=0",
			),
		),
	).toEqual({
		account_id: "dbs",
		is_pending: undefined,
		is_unallocated: undefined,
		start_date: "2026-10-01",
		end_date: "2026-10-31",
		min_amount: -50.5,
		max_amount: 0,
	})
	expect(parseStatementFilters(url("account_id=all")).account_id).toBeUndefined()
	expect(parseStatementFilters(url("account_id=")).account_id).toBeUndefined()
	expect(parseStatementFilters(url("start_date=&end_date=")).start_date).toBeUndefined()
})

test("list URL: an empty or non-numeric amount is no filter, and zero is a filter, on Statements and Records", () => {
	for (const parse of [parseStatementFilters, parseRecordFilters]) {
		expect(parse(url("min_amount=&max_amount=abc"))).toMatchObject({
			min_amount: undefined,
			max_amount: undefined,
		})
		expect(parse(url("min_amount=Infinity")).min_amount).toBeUndefined()
		expect(parse(url("min_amount=0")).min_amount).toBe(0)
		expect(parse(url("max_amount=12.5")).max_amount).toBe(12.5)
	}
})

test("Record list URL: is_allocated reads absent, false, true and the legacy 1 and 0; show_unbudgeted reads 1, true and 0 only", () => {
	expect(parseRecordFilters(url("")).is_allocated).toBeUndefined()
	expect(parseRecordFilters(url("is_allocated=false")).is_allocated).toBe(false)
	expect(parseRecordFilters(url("is_allocated=true")).is_allocated).toBe(true)
	expect(parseRecordFilters(url("is_allocated=1")).is_allocated).toBe(true)
	expect(parseRecordFilters(url("is_allocated=0")).is_allocated).toBe(false)
	expect(parseRecordFilters(url("is_allocated=yes")).is_allocated).toBeUndefined()
	expect(parseRecordFilters(url("show_unbudgeted=1")).show_unbudgeted).toBe(true)
	expect(parseRecordFilters(url("show_unbudgeted=true")).show_unbudgeted).toBe(true)
	expect(parseRecordFilters(url("show_unbudgeted=0")).show_unbudgeted).toBe(false)
	expect(parseRecordFilters(url("show_unbudgeted=yes")).show_unbudgeted).toBeUndefined()
})

test("Record list URL: category ids read as a list, empty entries are dropped and an empty list is no filter", () => {
	expect(parseRecordFilters(url("category_ids=food")).category_ids).toEqual(["food"])
	expect(parseRecordFilters(url("category_ids=food,coffee,,rent")).category_ids).toEqual([
		"food",
		"coffee",
		"rent",
	])
	expect(parseRecordFilters(url("category_ids=")).category_ids).toBeUndefined()
	expect(parseRecordFilters(url("category_ids=,")).category_ids).toBeUndefined()
	expect(parseRecordFilters(url("")).category_ids).toBeUndefined()
})

test("Record list URL: reads back the dates, Location, Monthly Budget, treatment and amount the page writes", () => {
	expect(
		parseRecordFilters(
			url(
				"start_date=2026-10-01&location=loc&monthly_budget_id=mb&treatment=spending&max_amount=12",
			),
		),
	).toMatchObject({
		start_date: "2026-10-01",
		end_date: undefined,
		location: "loc",
		monthly_budget_id: "mb",
		treatment: "spending",
		max_amount: 12,
	})
	expect(parseRecordFilters(url("treatment=&monthly_budget_id="))).toMatchObject({
		treatment: undefined,
		monthly_budget_id: undefined,
	})
})

test("Record list URL: reads the spending-only and other effective filters a Dashboard drill sets, as true or 1", () => {
	expect(parseRecordFilters(url("effective_spending=true")).effective_spending).toBe(true)
	expect(parseRecordFilters(url("effective_spending=1")).effective_spending).toBe(true)
	expect(parseRecordFilters(url("")).effective_spending).toBeUndefined()
	expect(
		parseRecordFilters(
			url("effective_income=true&effective_contributions=1&effective_withdrawals=false"),
		),
	).toMatchObject({
		effective_income: true,
		effective_contributions: true,
		effective_withdrawals: false,
	})
})

test("Records sheet URL: reads every filter a Dashboard drill writes, and nothing when the URL names none", () => {
	expect(
		parseMonthlyFilters(
			url(
				"category_ids=food,coffee&effective_spending=true&show_unbudgeted=true&start_date=2026-10-01&end_date=2026-10-31&monthly_budget_id=mb&treatment=spending&is_allocated=false&effective_income=true&effective_contributions=true&effective_withdrawals=true",
			),
		),
	).toEqual({
		category_ids: ["food", "coffee"],
		is_allocated: false,
		monthly_budget_id: "mb",
		show_unbudgeted: true,
		effective_income: true,
		effective_spending: true,
		effective_contributions: true,
		effective_withdrawals: true,
		treatment: "spending",
		start_date: "2026-10-01",
		end_date: "2026-10-31",
	})
	expect(Object.values(parseMonthlyFilters(url(""))).every(value => value === undefined)).toBe(
		true,
	)
})

test("Records sheet URL: keeps 1 and 0 for is_allocated but reads its other flags as true or false only", () => {
	expect(parseMonthlyFilters(url("is_allocated=1")).is_allocated).toBe(true)
	expect(parseMonthlyFilters(url("is_allocated=0")).is_allocated).toBe(false)
	expect(parseMonthlyFilters(url("show_unbudgeted=1")).show_unbudgeted).toBeUndefined()
	expect(parseMonthlyFilters(url("effective_spending=1")).effective_spending).toBeUndefined()
	expect(parseMonthlyFilters(url("effective_income=0")).effective_income).toBeUndefined()
	expect(parseMonthlyFilters(url("show_unbudgeted=false")).show_unbudgeted).toBe(false)
	// The sheet also reads its filters from a plain map of the same params.
	expect(
		parseMonthlyFilters(
			new Map([
				["category_ids", "food"],
				["is_allocated", "false"],
			]),
		),
	).toMatchObject({ category_ids: ["food"], is_allocated: false })
})

test("Category filter: a parent Category includes its child Categories on the Records list and the Records sheet", async () => {
	const food = await createCategory({ name: "Food", icon: "utensils", color: "#123456" })
	const coffee = await createCategory({
		name: "Coffee",
		icon: "coffee",
		color: "#123456",
		parent_category_id: food.id,
	})
	const rent = await createCategory({ name: "Rent", icon: "house", color: "#123456" })
	const add = (title: string, categoryId: string) =>
		createRecord({ title, amount: -5, datetime: "2026-10-03T12:00", categoryId })
	const meal = await add("Meal", food.id)
	const latte = await add("Latte", coffee.id)
	await add("October rent", rent.id)

	expect((await listRecords({ category_ids: [food.id] })).map(r => r.id).sort()).toEqual(
		[meal, latte].sort(),
	)
	expect((await listRecords({ category_ids: [coffee.id] })).map(r => r.id)).toEqual([latte])

	const sheet = (query: string) =>
		getMonthlyRecords("October", 2026, parseMonthlyFilters(url(query)))
	expect((await sheet(`category_ids=${food.id}`)).records.map(r => r.id).sort()).toEqual(
		[meal, latte].sort(),
	)
	expect((await sheet("category_ids=")).records).toHaveLength(3)
})

// The recording is what the Records list, the Statements list, the Allocator and the Dashboard's
// Records sheet did with each URL at ac15a40c (tests/support/filter-params-baseline.ts regenerates
// it from that commit): what they parsed, how many filters they counted, and what Clear left.
const base = recorded as unknown as Baseline
const RECORDS_URL = (spec: FilterSpec, params: URLSearchParams) => ({
	count: countFilters(spec, params),
	cleared: applyChanges(params, clearParams(spec)),
})
const AFTER: Record<ListName, (params: URLSearchParams) => { output: unknown; cleared: string }> = {
	records: params => {
		const { count, cleared } = RECORDS_URL(RECORD_FILTERS, params)
		return { output: { filters: parseRecordFilters(params), count }, cleared }
	},
	statements: params => {
		const { count, cleared } = RECORDS_URL(STATEMENT_FILTERS, params)
		return { output: { filters: parseStatementFilters(params), count }, cleared }
	},
	allocator: params => {
		const { count, cleared } = RECORDS_URL(ALLOCATOR_FILTERS, params)
		const filters = {
			...parseFilters(ALLOCATOR_FILTERS, params),
			query: null,
			is_unallocated: true,
		}
		return { output: { filters, count }, cleared }
	},
	sheet: params => ({
		output: {
			monthly: parseMonthlyFilters(params),
			filters: params.has("records") ? presentParams(MONTHLY_FILTERS, params) : null,
		},
		cleared: applyChanges(params, clearParams(MONTHLY_FILTERS)),
	}),
}

test("filter specs: the recording covers every param of every list, each coupled pair, and counts from none to many", () => {
	assertCoverage(base)
})

test("filter specs: every recorded URL parses, counts and clears on all four lists as it did at ac15a40c", () => {
	// Compared as JSON, so the key order the sheet's key and the live queries see is held too.
	const wrong = LISTS.flatMap(name =>
		base[name].rows.flatMap(([input, output, cleared], index) => {
			const actual = AFTER[name](new URLSearchParams(input))
			const expected = { output: base[name].outputs[output], cleared }
			return JSON.stringify(actual) === JSON.stringify(expected)
				? []
				: [{ name, index, input, expected, actual }]
		}),
	)
	expect({ count: wrong.length, first: wrong.slice(0, 3) }).toEqual({ count: 0, first: [] })
})

test("filter specs: a param reads back as the URL holds it, null when absent, and an Account of all stays all", () => {
	expect(rawParams(STATEMENT_FILTERS, url("account_id=all&is_pending=1&min_amount="))).toEqual({
		account_id: "all",
		is_pending: "1",
		is_unallocated: null,
		start_date: null,
		end_date: null,
		min_amount: "",
		max_amount: null,
	})
	expect(rawParams(MONTHLY_FILTERS, new Map([["treatment", "spending"]])).treatment).toBe(
		"spending",
	)
	expect(rawParams(MONTHLY_FILTERS, new Map()).treatment).toBeNull()
})

test("filter specs: Clear names every param of the list and what the list reads elsewhere, and no other", () => {
	expect(Object.keys(clearParams(ALLOCATOR_FILTERS)).sort()).toEqual(
		[
			"account_id",
			"end_date",
			"is_pending",
			"max_amount",
			"min_amount",
			"page",
			"query",
			"start_date",
		].sort(),
	)
	// `records` leads, so a drill that spreads this and sets `records` keeps it ahead of its filters in the URL.
	expect(Object.keys(clearParams(MONTHLY_FILTERS))[0]).toBe("records")
	expect(Object.keys(clearParams(MONTHLY_FILTERS))).not.toContain("query")
	expect(Object.values(clearParams(RECORD_FILTERS)).every(value => value === null)).toBe(true)
})

test("filter specs: the count reads a pair through its first param present, even when empty, and counts raw values as typed", () => {
	const count = (spec: FilterSpec, query: string) => countFilters(spec, url(query))
	expect(count(RECORD_FILTERS, "start_date=&end_date=2026-10-31")).toBe(0)
	expect(count(RECORD_FILTERS, "end_date=2026-10-31")).toBe(1)
	expect(count(RECORD_FILTERS, "min_amount=&max_amount=5")).toBe(0)
	expect(count(RECORD_FILTERS, "monthly_budget_id=&show_unbudgeted=1")).toBe(0)
	expect(count(RECORD_FILTERS, "show_unbudgeted=1")).toBe(1)
	expect(count(RECORD_FILTERS, "monthly_budget_id=mb&show_unbudgeted=1")).toBe(1)
	expect(count(RECORD_FILTERS, "is_allocated=maybe&treatment=x")).toBe(2)
	expect(count(RECORD_FILTERS, "status=pending")).toBe(1)
	expect(count(RECORD_FILTERS, "is_allocated=false&status=pending")).toBe(1)
	expect(count(RECORD_FILTERS, "effective_income=maybe&category_ids=,")).toBe(0)
	expect(count(RECORD_FILTERS, "effective_income=1&effective_withdrawals=false")).toBe(1)
	expect(count(STATEMENT_FILTERS, "account_id=all&is_pending=1")).toBe(1)
	expect(count(STATEMENT_FILTERS, "account_id=dbs&query=a")).toBe(2)
	expect(count(ALLOCATOR_FILTERS, "is_unallocated=true")).toBe(0)
	// The Records sheet shows no filter count.
	expect(count(MONTHLY_FILTERS, "treatment=x&start_date=2026-10-01&records=1")).toBe(0)
})

test("filter specs: the Filters button counts every active filter but the search, which has its own box", () => {
	const count = (spec: FilterSpec, query: string) => countPanelFilters(spec, url(query))
	expect(count(RECORD_FILTERS, "query=kopi")).toBe(0)
	expect(count(RECORD_FILTERS, "query=kopi&page=2&status=pending&location=l-mall")).toBe(2)
	expect(count(RECORD_FILTERS, "start_date=2026-10-01&end_date=2026-10-31")).toBe(1)
	expect(count(ALLOCATOR_FILTERS, "query=kopi&account_id=dbs&is_unallocated=true")).toBe(1)
})
