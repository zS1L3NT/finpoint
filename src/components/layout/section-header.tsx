import { UiIcon as IconifyIcon } from "@/components/icon"
import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export default function SectionHeader({
	icon,
	title,
	description,
	badge,
}: {
	icon: string
	title: string
	description?: string
	badge?: React.ReactNode
}) {
	return (
		<CardHeader className="flex flex-row items-start gap-3 border-b py-4">
			<span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
				<IconifyIcon icon={icon} className="size-4" />
			</span>
			<div className="grid min-w-0 flex-1 gap-1">
				<CardTitle className={badge ? "flex items-center gap-2" : undefined}>
					{title}
					{badge}
				</CardTitle>
				{description ? <CardDescription>{description}</CardDescription> : null}
			</div>
		</CardHeader>
	)
}
