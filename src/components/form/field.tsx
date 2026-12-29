import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import type { FieldErrorItem } from "@/hooks/use-api-form-errors"

// iOS Safari zooms the page into a focused text field whose text is under 16px, so every text field
// is text-base on touch; a button that acts as a field takes the same size to match them.
export const FIELD_TRIGGER =
	"text-sm font-normal md:text-xs/relaxed pointer-coarse:min-h-9 pointer-coarse:text-base"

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
