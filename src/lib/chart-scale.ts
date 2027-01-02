function quantile(sorted: number[], q: number) {
	const position = (sorted.length - 1) * q
	const lower = sorted[Math.floor(position)] ?? 0
	const upper = sorted[Math.ceil(position)] ?? lower
	return lower + (upper - lower) * (position - Math.floor(position))
}

/**
 * Top of a spending scale: the largest value, unless it is an outlier past the Tukey fence
 * (Q3 + 1.5 IQR), in which case the fence. One big purchase then shares the top of the scale
 * instead of flattening every ordinary value. Values at or below zero are ignored.
 */
export function scaleCap(values: number[]) {
	const sorted = values.filter(value => value > 0).sort((a, b) => a - b)
	const max = sorted.at(-1) ?? 0
	if (sorted.length < 4) return max
	const q1 = quantile(sorted, 0.25)
	const q3 = quantile(sorted, 0.75)
	return Math.min(max, q3 + 1.5 * (q3 - q1))
}
