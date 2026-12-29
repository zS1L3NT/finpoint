import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"

// On touch, root rem scaling puts text-sm above iOS Safari's 16px auto-zoom floor; a button that
// acts as a field keeps text-sm across breakpoints so form controls match inputs on phones and tablets.
export const FIELD_TRIGGER = "text-sm font-normal md:text-xs/relaxed pointer-coarse:text-sm"

export const AUTOPOPULATED_BORDER = "border-emerald-600 dark:border-emerald-400"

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
			{autopopulated && !errors?.length ? (
				<span id={`${id}-autopopulated`} className="sr-only">
					{autopopulated}
				</span>
			) : null}
			<FieldError errors={errors} />
		</Field>
	)
}
