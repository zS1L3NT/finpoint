import { useForm } from "@tanstack/react-form"
import { usePathname } from "next/navigation"
import { toast } from "sonner"
import AmountField from "@/components/form/amount-field"
import DateRange from "@/components/form/date-range"
import TextField from "@/components/form/text-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { useHistory } from "@/history"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { createBudget, deleteBudget, updateBudget } from "@/logic/budgets"
import { deleteFailureMessage } from "@/logic/validate"
import { pathBudget, pathBudgets } from "@/routes"
import type { Budget } from "@/types"

const COPY = {
	create: {
		title: "Create Budget",
		description:
			"Set a target amount and date window. Records can be auto-attached when they land inside the budget period.",
		automatic:
			"Attach records that land inside the date range as soon as the budget is created.",
		submit: "Create budget",
		failure: "Unable to create this budget.",
	},
	edit: {
		title: "Edit Budget",
		description:
			"Update the target spend or switch between automatic and manual record assignment.",
		automatic:
			"When enabled, updates will also pull in records that fall inside the budget date range.",
		submit: "Save changes",
		failure: "Unable to save this budget.",
	},
}

/** Creates a budget, or edits `budget`; an edit latches its close and can delete the budget. */
export default function BudgetDialog({
	budget,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	budget?: Budget
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const mode = budget ? "edit" : "create"
	const copy = COPY[mode]

	const latch = useDialogCloseAnimation(isOpen, onOpenChange)
	const { open, setIsOpen, onOpenChangeComplete } = budget
		? latch
		: { open: isOpen, setIsOpen: onOpenChange, onOpenChangeComplete: undefined }
	const { navigateBack } = useHistory()
	const pathname = usePathname()

	const { mergeErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()
	const { locked, run } = useSubmitLock(isOpen)

	const form = useForm({
		defaultValues: {
			name: budget?.name ?? "",
			amount: budget?.amount ?? 0,
			start_date: budget?.start_date ?? "",
			end_date: budget?.end_date ?? "",
			automatic: budget ? !!budget.automatic : true,
		},
		onSubmit: ({ value }) =>
			run(async () => {
				try {
					await (budget ? updateBudget(budget.id, value) : createBudget(value))
					setIsOpen(false)
					return true
				} catch (cause) {
					return failSave(cause, copy.failure)
				}
			}),
	})

	const handleDelete = async () => {
		if (!budget) return
		await run(async () => {
			try {
				await deleteBudget(budget.id)
				setIsOpen(false)

				if (pathname === pathBudget(budget.id)) {
					navigateBack({ name: "Budgets", url: pathBudgets() })
				}
				return true
			} catch (cause) {
				toast.error(deleteFailureMessage(cause, "Unable to delete this budget."))
				return false
			}
		})
	}

	return (
		<Dialog
			open={open}
			onOpenChangeComplete={onOpenChangeComplete}
			onOpenChange={isOpen => {
				setIsOpen(isOpen)
				if (isOpen) {
					form.reset()
					resetApiErrors()
				}
			}}
		>
			{trigger && <DialogTrigger render={trigger} />}
			<DialogContent className="md:max-w-2xl">
				<DialogHeader>
					<DialogTitle>{copy.title}</DialogTitle>
					<DialogDescription>{copy.description}</DialogDescription>
				</DialogHeader>

				<form
					id={`budget-${mode}-form`}
					className="grid gap-6"
					onSubmit={event => {
						event.preventDefault()
						void form.handleSubmit()
					}}
				>
					<FieldGroup className="grid gap-4 md:grid-cols-2">
						<form.Field name="name">
							{field => (
								<TextField
									id={field.name}
									label="Name"
									value={field.state.value}
									errors={mergeErrors(field.state.meta.errors, field.name)}
									onChange={value => {
										field.handleChange(value)
										clearApiError(field.name)
									}}
								/>
							)}
						</form.Field>
						<form.Field name="amount">
							{field => (
								<AmountField
									id={field.name}
									label="Amount"
									value={field.state.value}
									min={0}
									errors={mergeErrors(field.state.meta.errors, field.name)}
									onChange={value => {
										field.handleChange(value)
										clearApiError(field.name)
									}}
								/>
							)}
						</form.Field>
						<form.Field name="start_date">
							{startField => (
								<form.Field name="end_date">
									{endField => (
										<DateRange
											id={`budget_${mode}_date_range`}
											label="Date range"
											value={{
												start: startField.state.value || null,
												end: endField.state.value || null,
											}}
											className="md:col-span-2"
											errors={[
												...mergeErrors(
													startField.state.meta.errors,
													startField.name,
												),
												...mergeErrors(
													endField.state.meta.errors,
													endField.name,
												),
											]}
											onChange={range => {
												startField.handleChange(range.start ?? "")
												endField.handleChange(range.end ?? "")
												clearApiError(startField.name)
												clearApiError(endField.name)
											}}
										/>
									)}
								</form.Field>
							)}
						</form.Field>
					</FieldGroup>

					<form.Field name="automatic">
						{field => (
							<Field orientation="horizontal">
								<Checkbox
									checked={field.state.value}
									onCheckedChange={checked =>
										field.handleChange(checked === true)
									}
									id={field.name}
								/>
								<div className="space-y-1">
									<FieldLabel htmlFor={field.name}>Automatic attach</FieldLabel>
									<FieldDescription>{copy.automatic}</FieldDescription>
								</div>
							</Field>
						)}
					</form.Field>
				</form>

				<DialogFooter>
					{budget && (
						<Button
							type="button"
							variant="destructive"
							className="mr-auto"
							disabled={locked}
							onClick={handleDelete}
						>
							<IconifyIcon icon="lucide:trash-2" /> Delete
						</Button>
					)}
					<DialogClose
						render={
							<Button type="button" variant="outline">
								Cancel
							</Button>
						}
					/>
					<Button type="submit" form={`budget-${mode}-form`} disabled={locked}>
						{copy.submit}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
