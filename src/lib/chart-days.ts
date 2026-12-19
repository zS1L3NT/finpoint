export function dayTicks(length: number) {
	const ticks = [1]
	for (let day = 5; day < length - 2; day += 5) ticks.push(day)
	if (length > 1) ticks.push(length)
	return ticks
}
