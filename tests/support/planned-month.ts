// The populated workspace with an October whose every Dashboard figure can be worked out by hand: spending
// still to come, up to the month's last minute, an archived Monthly Budget, money out of savings, and
// September spending on both sides of the 15th.
import { fixture, IDS } from "../fixtures"

export function plannedMonth() {
	const data = fixture("populated")
	const { daily, travelArchived } = IDS.monthlyBudgets
	const { dining, groceries } = IDS.categories
	const record = (id: string, datetime: string, amount: number, category_id: string) => ({
		id,
		title: id,
		datetime,
		amount,
		category_id,
		description: null,
		people: [],
		location_id: null,
		to_location_id: null,
		treatment_choice: { kind: "category" },
		monthly_budget_choice: { kind: "category" },
		revision: 1,
	})
	data.stores.records?.push(
		record("p-early-september", "2026-09-10 12:00", -60, groceries),
		record("p-late-september", "2026-09-28 12:00", -21, groceries),
		{
			...record("p-trip", "2026-10-02 12:00", -30, dining),
			monthly_budget_choice: { kind: "explicit", id: travelArchived },
		},
		record("p-out-of-savings", "2026-10-06 12:00", 50, "t1-cat-saving"),
		record("p-later", "2026-10-20 12:00", -40, dining),
		record("p-last-minute", "2026-10-31 23:59", -10, groceries),
	)
	const amounts = data.stores.monthly_budget_amounts ?? []
	const own = amounts.find(row => row.month === "2026-10-01" && row.monthly_budget_id === daily)
	if (!own) throw new Error("The populated fixture has no October amount for Daily.")
	own.amount = 620
	return data
}
