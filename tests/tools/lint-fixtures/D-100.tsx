// D-100 past mistake. Lines 528-531 of `git show 6418555a:'app/(month)/page.tsx'`, verbatim.
// Only the wrapper is added.
export const Metric = () => (
	<DashboardMetric
		label="Total surplus rate"
		value={
			summary.surplus_rate === null ? "—" : `${summary.surplus_rate.toFixed(1)}%`
		}
	/>
)
