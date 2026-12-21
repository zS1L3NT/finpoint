import { CheckIcon, MinusIcon } from "lucide-react"
import { checkboxClassName } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

export type CheckState = boolean | "indeterminate"

// The Checkbox primitive's DOM for a checkbox outside a form, without its Radix providers: a table
// of rows mounts one per row, and the primitive costs a dozen components and two commits each.
export default function TableCheckbox({
	checked,
	disabled,
	className,
	onKeyDown,
	...props
}: Omit<React.ComponentProps<"button">, "type" | "role" | "value"> & { checked: CheckState }) {
	const state = checked === "indeterminate" ? "indeterminate" : checked ? "checked" : "unchecked"
	const dataDisabled = disabled ? "" : undefined
	return (
		<button
			{...props}
			type="button"
			role="checkbox"
			aria-checked={checked === "indeterminate" ? "mixed" : checked}
			data-state={state}
			data-disabled={dataDisabled}
			data-slot="checkbox"
			disabled={disabled}
			value="on"
			className={cn(checkboxClassName, className)}
			onKeyDown={event => {
				onKeyDown?.(event)
				if (event.key === "Enter") event.preventDefault()
			}}
		>
			{checked ? (
				<span
					data-state={state}
					data-disabled={dataDisabled}
					data-slot="checkbox-indicator"
					className="grid place-content-center text-current [&>svg]:size-3.5"
					style={{ pointerEvents: "none" }}
				>
					{checked === "indeterminate" ? <MinusIcon /> : <CheckIcon />}
				</span>
			) : null}
		</button>
	)
}
