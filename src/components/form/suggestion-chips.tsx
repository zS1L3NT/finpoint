import { motion } from "framer-motion"
import { UiIcon } from "@/components/icon"
import { TRANSITION } from "@/lib/motion"

export default function SuggestionChips({
	label,
	items,
	disabled,
}: {
	label: string
	items: { label: string; reason: string; onApply: () => void }[]
	disabled?: boolean
}) {
	if (!items.length) return null
	return (
		<div className="flex flex-wrap gap-1.5" aria-label={label}>
			{items.map((item, index) => (
				<motion.button
					key={item.label}
					initial={{ opacity: 0, y: 4 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ ...TRANSITION.fast, delay: index * 0.03 }}
					type="button"
					title={item.reason}
					disabled={disabled}
					className="flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground transition-colors duration-150 ease-out hover:border-solid hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
					onClick={item.onApply}
				>
					<UiIcon icon="lucide:sparkles" className="size-3 shrink-0" />
					<span className="truncate">{item.label}</span>
				</motion.button>
			))}
		</div>
	)
}
