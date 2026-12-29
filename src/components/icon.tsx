import { CircleQuestionMark, type LucideIcon } from "lucide-react"
import type { IconName } from "lucide-react/dynamic"
import { useEffect, useState } from "react"
import { ICON_PACKS } from "@/components/icon-packs"
import { ICONS } from "@/components/icons"
import { themeColor } from "@/lib/palette"
import { cn } from "@/lib/utils"

type IconPack = (typeof ICON_PACKS)[number]

const packByName = new Map(
	ICON_PACKS.flatMap(pack => pack.names.split(" ").map(name => [name, pack] as const)),
)
export const ICON_NAMES = [...packByName.keys()] as IconName[]

const loadedIcons = new Map<string, LucideIcon>()
const loadingPacks = new Map<IconPack, Promise<void>>()

function normalize(name: string) {
	return name.trim().replace(/^lucide:/, "")
}

function loadIcon(name: string) {
	const pack = packByName.get(name)
	if (!pack || loadedIcons.has(name)) return Promise.resolve()

	const loading = loadingPacks.get(pack)
	if (loading) return loading

	const promise = pack
		.load()
		.then(module => {
			for (const [key, icon] of Object.entries(module)) loadedIcons.set(key, icon)
		})
		.finally(() => loadingPacks.delete(pack))
	loadingPacks.set(pack, promise)
	return promise
}

export async function preloadCategoryIcons(icons: string[]) {
	await Promise.allSettled(
		[...new Set(icons.map(normalize))].filter(name => !ICONS[name]).map(loadIcon),
	)
}

function DynamicUiIcon({
	name,
	...props
}: { name: string } & Omit<React.ComponentProps<"svg">, "name">) {
	const [Component, setComponent] = useState<LucideIcon | null>(
		() => loadedIcons.get(name) ?? null,
	)
	// Fade in only when the icon resolves after mount, so cached icons never flash.
	const [resolvedLate, setResolvedLate] = useState(false)

	useEffect(() => {
		let cancelled = false
		loadIcon(name)
			.then(() => {
				if (cancelled) return
				setResolvedLate(true)
				setComponent(() => loadedIcons.get(name) ?? null)
			})
			.catch(() => undefined)
		return () => {
			cancelled = true
		}
	}, [name])

	// Reserve the icon's box while loading instead of flashing a question mark.
	if (!Component) return <svg aria-hidden {...props} />
	return (
		<Component
			{...props}
			className={cn(
				resolvedLate && "animate-in fade-in duration-150 ease-out",
				props.className,
			)}
		/>
	)
}

/** Drop-in for the old Iconify runtime icon: bundled SVG, same props. */
export function UiIcon({ icon, ...props }: { icon?: string | null } & React.ComponentProps<"svg">) {
	if (!icon?.trim()) return null
	const name = normalize(icon)
	const Component = ICONS[name]

	if (Component) return <Component {...props} />
	if (!packByName.has(name)) return <CircleQuestionMark {...props} />
	const Loaded = loadedIcons.get(name)
	if (Loaded) return <Loaded {...props} />

	return <DynamicUiIcon key={name} {...props} name={name} />
}

export default function Icon({
	icon,
	color,
	size = 20,
	className,
}: {
	icon?: string | null
	color?: string | null
	size?: number
	className?: string
}) {
	return (
		<div
			className={cn("flex shrink-0 justify-center items-center rounded", className)}
			style={{ width: size * 2, height: size * 2, backgroundColor: themeColor(color) }}
		>
			<UiIcon
				icon={icon ?? "circle-question-mark"}
				color="white"
				width={size}
				height={size}
			/>
		</div>
	)
}
