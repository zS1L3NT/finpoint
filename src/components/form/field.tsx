import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"

/** Border for an input whose value was filled in for the user: the only visible mark. */
export const AUTOPOPULATED_BORDER = "border-emerald-600 dark:border-emerald-400"

/** Border for an amount that does not match its Allocations yet, so the Record stays Incomplete. */
export const INCOMPLETE_BORDER = "border-amber-600 dark:border-amber-400"

export type FormFieldProps = {
	id: string
	label?: React.ReactNode
	description?: React.ReactNode
	autopopulated?: string
	errors?: FieldErrorItem[]
	disabled?: boolean
	className?: string
}

export function FormField({
	id,
	label,
	description,
	autopopulated,
	errors,
	disabled,
	children,
	...props
}: FormFieldProps & { children: React.ReactNode }) {
	return (
		<Field data-invalid={!!errors?.length} data-disabled={disabled || undefined} {...props}>
			{label ? <FieldLabel htmlFor={id}>{label}</FieldLabel> : null}
			{description ? <FieldDescription>{description}</FieldDescription> : null}
			{children}
			{/* A filled-in value is marked by the field's green border alone; where it came from is
			    read out to screen readers, not shown. */}
			{autopopulated && !errors?.length ? (
				<span id={`${id}-autopopulated`} className="sr-only">
					{autopopulated}
				</span>
			) : null}
			<FieldError errors={errors} />
		</Field>
	)
}
