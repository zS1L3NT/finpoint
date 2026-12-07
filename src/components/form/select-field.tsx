import { AUTOPOPULATED_BORDER, FormField, type FormFieldProps } from "@/components/form/field"
import { FieldDescription } from "@/components/ui/field"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

type Props = FormFieldProps & {
	value: string
	placeholder?: string
	/** `short` is what the trigger shows when that item is chosen, for long menu labels. */
	items: { value: string; label: string; short?: string; disabled?: boolean }[]
	/** A muted line under the control, such as where the chosen value comes from. */
	hint?: React.ReactNode
	onChange: (value: string) => void
}

export default function SelectField({
	id,
	label,
	description,
	autopopulated,
	errors,
	disabled,
	className,
	value,
	placeholder,
	items,
	hint,
	onChange,
}: Props) {
	const invalid = !!errors?.length
	const short = items.find(item => item.value === value)?.short
	const hinted = !!autopopulated && !invalid

	return (
		<FormField
			id={id}
			label={label}
			description={description}
			autopopulated={autopopulated}
			errors={errors}
			disabled={disabled}
			className={className}
		>
			<Select value={value} onValueChange={onChange} disabled={disabled}>
				<SelectTrigger
					className={cn(
						"w-full text-sm md:text-xs/relaxed",
						hinted && AUTOPOPULATED_BORDER,
					)}
					id={id}
					aria-invalid={invalid}
					aria-describedby={hinted ? `${id}-autopopulated` : undefined}
				>
					<SelectValue placeholder={placeholder}>{short}</SelectValue>
				</SelectTrigger>
				<SelectContent>
					<SelectGroup>
						{items.map(item => (
							<SelectItem
								key={item.value}
								value={item.value}
								disabled={item.disabled}
							>
								{item.label}
							</SelectItem>
						))}
					</SelectGroup>
				</SelectContent>
			</Select>
			{hint ? <FieldDescription className="-mt-1 last:-mt-1">{hint}</FieldDescription> : null}
		</FormField>
	)
}
