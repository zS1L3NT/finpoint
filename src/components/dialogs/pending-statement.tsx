import { DateTime } from "luxon"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { PreviewSection } from "@/components/dialogs/item-preview"
import AmountField from "@/components/form/amount-field"
import DatetimeField from "@/components/form/datetime-field"
import SelectField from "@/components/form/select-field"
import TextareaField from "@/components/form/textarea-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { bankMeta } from "@/lib/banks"
import { cn } from "@/lib/utils"
import {
	createManualStatement,
	createPendingStatement,
	deleteManualStatement,
	deletePendingStatement,
	updateManualStatement,
	updatePendingStatement,
} from "@/logic/statements"
import { deleteFailureMessage } from "@/logic/validate"
import type { Account, Statement } from "@/types"

export default function StatementEntryDialog({
	manual = false,
	accounts,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	manual?: boolean
	accounts: Account[]
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const { locked, run } = useSubmitLock(isOpen)

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			{trigger ? <DialogTrigger render={trigger} /> : null}
			<DialogContent className="md:max-w-lg">
				<DialogHeader>
					<DialogTitle>
						{manual ? "Create Statement" : "Create Pending Statement"}
					</DialogTitle>
					<DialogDescription>
						{manual
							? "This Statement is confirmed immediately. Use a negative amount for money out."
							: "Replaced when the matching imported Statement arrives."}
					</DialogDescription>
				</DialogHeader>
				{isOpen ? (
					<StatementEntryForm
						manual={manual}
						accounts={accounts}
						locked={locked}
						run={run}
						onDone={() => setIsOpen(false)}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	)
}

export function StatementEntryForm({
	manual,
	statement,
	accounts,
	locked,
	run,
	focusFirstField = false,
	onDone,
	onDeleted,
	aside,
}: {
	manual: boolean
	statement?: Statement
	accounts: Account[]
	locked: boolean
	run: (operation: () => Promise<boolean>) => Promise<void>
	focusFirstField?: boolean
	onDone: () => void
	onDeleted?: () => void
	aside?: React.ReactNode
}) {
	const [values, setValues] = useState(() =>
		statement
			? {
					account_id: statement.account.id,
					datetime: statement.datetime.replace(" ", "T"),
					amount: statement.amount,
					description: statement.description,
				}
			: {
					account_id: accounts[0]?.id ?? "",
					datetime: (manual ? DateTime.now() : DateTime.now().startOf("day")).toFormat(
						"yyyy-MM-dd'T'HH:mm",
					),
					amount: 0,
					description: "",
				},
	)
	const [armed, setArmed] = useState(false)
	const { getApiFieldErrors, clearApiError, failSave } = useApiFormErrors()
	const formElement = useRef<HTMLFormElement>(null)
	useEffect(() => {
		// Fine pointers only: on touch screens a focused field would raise the keyboard unasked.
		if (focusFirstField && matchMedia("(pointer: fine)").matches) {
			formElement.current?.querySelector<HTMLElement>("button, input")?.focus()
		}
	}, [focusFirstField])

	const defaultAccountId = accounts[0]?.id
	if (!statement && !values.account_id && defaultAccountId) {
		setValues(current => ({ ...current, account_id: defaultAccountId }))
	}

	const setValue = <TKey extends keyof typeof values>(
		field: TKey,
		value: (typeof values)[TKey],
	) => {
		setValues(current => ({ ...current, [field]: value }))
		clearApiError(field)
	}

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()

		await run(async () => {
			try {
				if (statement)
					await (manual ? updateManualStatement : updatePendingStatement)(
						statement.id,
						values,
					)
				else if (manual) await createManualStatement(values)
				else await createPendingStatement(values)
				onDone()
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this Statement.")
			}
		})
	}

	const handleDelete = async () => {
		if (!statement) return
		if (!armed) {
			setArmed(true)
			return
		}

		await run(async () => {
			try {
				await (manual ? deleteManualStatement : deletePendingStatement)(statement.id)
				onDeleted?.()
				return true
			} catch (cause) {
				setArmed(false)
				toast.error(deleteFailureMessage(cause, "Unable to delete this Statement."))
				return false
			}
		})
	}

	const deletion = (className: string) =>
		statement ? (
			<div
				className={cn("flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center", className)}
			>
				<Button
					type="button"
					variant="destructive"
					className="disabled:bg-muted disabled:text-muted-foreground disabled:opacity-70 dark:disabled:bg-muted"
					disabled={locked}
					onClick={() => void handleDelete()}
				>
					<IconifyIcon icon="lucide:trash-2" data-icon="inline-start" />
					{armed
						? manual
							? "Yes, delete Statement"
							: "Yes, delete Pending Statement"
						: "Delete"}
				</Button>
				{statement.allocation_count === 0 ? null : (
					<p className="text-xs text-muted-foreground">
						Deleting also removes it from its Records.
					</p>
				)}
			</div>
		) : null

	const fields = (
		<form
			id="pending-statement-form"
			ref={formElement}
			className="flex flex-col gap-4"
			onSubmit={handleSubmit}
		>
			<FieldGroup>
				<SelectField
					id="account_id"
					label="Account"
					value={values.account_id}
					errors={getApiFieldErrors("account_id")}
					placeholder="Select an Account"
					items={accounts.map(account => ({
						value: account.id,
						label: `${account.name} · ${bankMeta(account.bank).label}`,
					}))}
					onChange={value => setValue("account_id", value)}
				/>
				<DatetimeField
					id="datetime"
					value={values.datetime}
					errors={getApiFieldErrors("datetime")}
					onChange={value => setValue("datetime", value)}
				/>
				<AmountField
					id="amount"
					label="Amount"
					value={values.amount}
					errors={getApiFieldErrors("amount")}
					onChange={value => setValue("amount", value)}
				/>
				<TextareaField
					id="description"
					label="Description"
					value={values.description}
					errors={getApiFieldErrors("description")}
					placeholder={
						manual ? "Describe the activity" : "Describe the pending account activity"
					}
					onChange={value => setValue("description", value)}
				/>
			</FieldGroup>
		</form>
	)

	return (
		<>
			<DialogBody>
				<div
					className={cn(
						"grid gap-6 lg:gap-8",
						aside && "fade-in animate-in duration-150 ease-out lg:grid-cols-[2fr_3fr]",
					)}
				>
					{aside ? (
						<PreviewSection title="Statement information">{fields}</PreviewSection>
					) : (
						fields
					)}
					{aside}
					{deletion("sm:hidden [&>button]:w-full")}
				</div>
			</DialogBody>

			<DialogFooter className="sm:items-center">
				{deletion("mr-auto max-sm:hidden")}
				<Button type="button" variant="outline" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" form="pending-statement-form" disabled={locked}>
					{statement
						? "Save changes"
						: manual
							? "Create Statement"
							: "Create Pending Statement"}
				</Button>
			</DialogFooter>
		</>
	)
}
