// D-039 past mistake. Lines 280-283 and 343-347 of `git show 143a26d1^:'app/(month)/page.tsx'`,
// verbatim (`143a26d1` shortened these descriptions). Only the wrappers are added.
export const Calendar = () => (
	<CardDescription>
		Stronger colour means more spending. Select a day to open
		its Records.
	</CardDescription>
)

export const Day = () => (
	<CardDescription>
		Net daily spending across all monthly budgets, including
		refunds. Hold or hover over a day to read it, and tap or click
		it to open its Records.
	</CardDescription>
)
