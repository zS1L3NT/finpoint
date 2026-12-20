import type { Measure } from "./bench-probe"

export type Sample = {
	side: "base" | "head"
	row: string
	kind: "route" | "interaction"
	measure?: Measure & { busy?: boolean }
	error?: string
}

type Meta = {
	base: string
	head: string
	scale: number
	records: number
	statements: number
	cpu: number
	repeat: number
	machine: string
}

type Column = { label: string; key: keyof Measure }

const ROUTE_COLUMNS: Column[] = [
	{ label: "Settle ms", key: "settle" },
	{ label: "Long tasks", key: "longTasks" },
	{ label: "Longest ms", key: "longest" },
	{ label: "TBT ms", key: "tbt" },
	{ label: "Commits", key: "commits" },
	{ label: "Components", key: "fibers" },
]
const INTERACTION_COLUMNS: Column[] = [
	{ label: "INP ms", key: "inp" },
	{ label: "Settle ms", key: "settle" },
	{ label: "Long tasks", key: "longTasks" },
	{ label: "Longest ms", key: "longest" },
	{ label: "TBT ms", key: "tbt" },
	{ label: "Dropped frames", key: "dropped" },
	{ label: "Commits", key: "commits" },
	{ label: "Components", key: "fibers" },
]
const HEADLINE: Record<Sample["kind"], Column[]> = {
	route: [ROUTE_COLUMNS[0] as Column, ROUTE_COLUMNS[3] as Column],
	interaction: [INTERACTION_COLUMNS[0] as Column, INTERACTION_COLUMNS[4] as Column],
}

export function median(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b)
	const middle = sorted.length >> 1
	return sorted.length % 2
		? (sorted[middle] ?? 0)
		: ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

/** "1,240", rounded to a whole number. */
export const whole = (value: number) => Math.round(value).toLocaleString("en-US")

/** The change from `base` to `head`: a percentage, or the count when there was nothing before. */
export function change(base: number, head: number) {
	if (Math.round(base) === Math.round(head)) return "0"
	if (!Math.round(base)) return `+${whole(head)}`
	const percent = Math.round(((head - base) / base) * 100)
	return `${percent > 0 ? "+" : ""}${percent}%`
}

export function report({ samples, meta }: { samples: Sample[]; meta: Meta }) {
	const rows = (kind: Sample["kind"]) => [
		...new Set(samples.filter(s => s.kind === kind).map(s => s.row)),
	]
	const values = (kind: Sample["kind"], row: string, side: Sample["side"], key: keyof Measure) =>
		samples
			.filter(s => s.kind === kind && s.row === row && s.side === side && s.measure)
			.map(s => (s.measure as Measure)[key])
	const cell = (kind: Sample["kind"], row: string, key: keyof Measure) => {
		const [base, head] = (["base", "head"] as const).map(side =>
			values(kind, row, side, key),
		) as [number[], number[]]
		if (!base.length || !head.length) return "n/a"
		const [b, h] = [median(base), median(head)] as [number, number]
		return `${whole(b)} → ${whole(h)} (${change(b, h)})`
	}
	const table = (kind: Sample["kind"], label: string, columns: Column[]) => [
		`| ${label} | ${columns.map(c => c.label).join(" | ")} |`,
		`| --- | ${columns.map(() => "---:").join(" | ")} |`,
		...rows(kind).map(
			row => `| ${row} | ${columns.map(c => cell(kind, row, c.key)).join(" | ")} |`,
		),
	]
	const spread = (kind: Sample["kind"], row: string, key: keyof Measure) =>
		(["base", "head"] as const)
			.map(side => {
				const v = values(kind, row, side, key)
				return v.length ? `${whole(Math.min(...v))}-${whole(Math.max(...v))}` : "n/a"
			})
			.join(" / ")
	const gaps = (["route", "interaction"] as const).flatMap(kind =>
		rows(kind).flatMap(row =>
			HEADLINE[kind].flatMap(({ key }) => {
				const sides = (["base", "head"] as const).map(side => values(kind, row, side, key))
				// A side with no samples failed; its gap would read as 100%.
				if (sides.some(v => !v.length)) return []
				const [b, h] = sides.map(median) as [number, number]
				return [{ row, key, b, h, gap: b || h ? Math.abs(h - b) / Math.max(b, h) : 0 }]
			}),
		),
	)
	const failed = samples.filter(s => s.error)
	const busy = samples.filter(s => s.measure?.busy)

	return [
		`# Bench: ${meta.base} against ${meta.head}`,
		"",
		`${meta.scale}× the dense scenario (${whole(meta.records)} Records, ${whole(meta.statements)} Statements), ${meta.cpu > 1 ? `CPU throttled ${meta.cpu}×` : "no CPU throttle"}, median of ${meta.repeat} ${meta.repeat === 1 ? "run" : "runs"}, ${meta.machine}. Each cell reads base → head (change).`,
		"",
		"## Routes",
		"",
		...table("route", "Route", ROUTE_COLUMNS),
		"",
		"## Interactions",
		"",
		...table("interaction", "Interaction", INTERACTION_COLUMNS),
		"",
		...(meta.repeat > 1
			? [
					"## Spread across runs",
					"",
					"Lowest-highest, base / head.",
					"",
					"| Row | Settle or INP ms | TBT ms |",
					"| --- | ---: | ---: |",
					...(["route", "interaction"] as const).flatMap(kind =>
						rows(kind).map(row => {
							const [first, second] = HEADLINE[kind] as [Column, Column]
							return `| ${row} | ${spread(kind, row, first.key)} | ${spread(kind, row, second.key)} |`
						}),
					),
					"",
				]
			: []),
		"## Largest base-head gap in the medians",
		"",
		...gaps
			.sort((a, b) => b.gap - a.gap)
			.slice(0, 5)
			.map(
				g =>
					`- ${g.row}, ${g.key}: ${whole(g.b)} → ${whole(g.h)} (${Math.round(g.gap * 100)}% of the larger)`,
			),
		...(failed.length
			? [
					"",
					"## Not measured",
					"",
					...failed.map(s => `- ${s.side} ${s.row}: ${s.error}`),
				]
			: []),
		...(busy.length
			? [
					"",
					"## Still changing when the wait ended",
					"",
					...busy.map(s => `- ${s.side} ${s.row}`),
				]
			: []),
		"",
	].join("\n")
}
