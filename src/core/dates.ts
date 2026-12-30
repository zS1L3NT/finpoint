// Owns: the shapes a stored datetime takes and whether one falls in a period.

/** "yyyy-MM-ddTHH:mm" (form input) -> "yyyy-MM-dd HH:mm" (stored). */
export function inputToStored(input: string): string {
	return input.replace("T", " ")
}

export function inPeriod(datetime: string, period: { start_date: string; end_date: string }) {
	const day = datetime.slice(0, 10)
	return period.start_date <= day && day <= period.end_date
}
