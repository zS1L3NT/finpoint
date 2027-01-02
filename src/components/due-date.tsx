import { DateTime } from "luxon"

export default function DueDate({ date }: { date: string }) {
	const today = DateTime.now()
	const due = DateTime.fromISO(date)
	const late = date < today.toFormat("yyyy-MM-dd")
	return (
		<span className={late ? "text-destructive" : undefined}>
			{late ? "Overdue" : "Due"}{" "}
			{due.toFormat(due.hasSame(today, "year") ? "d MMM" : "d MMM yyyy")}
		</span>
	)
}
