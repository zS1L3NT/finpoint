import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import TextField from "@/components/form/text-field"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSeed } from "@/hooks/use-seed"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { updateAccount } from "@/logic/accounts"
import type { Account } from "@/types"

export default function AccountDialog({
	account,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	account: Account
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [name, setName] = useState(account.name)
	const [openingBalance, setOpeningBalance] = useState(account.opening_balance)
	const [closed, setClosed] = useState(!!account.closed_at)
	const { getApiFieldErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? account.id : null, () => {
		setName(account.name)
		setOpeningBalance(account.opening_balance)
		setClosed(!!account.closed_at)
		resetApiErrors()
	})

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				await updateAccount(account.id, { name, opening_balance: openingBalance, closed })
				setIsOpen(false)
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this Account.")
			}
		})
	}

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			{trigger ? <DialogTrigger render={trigger} /> : null}
			<DialogContent className="md:max-w-md">
				<DialogHeader>
					<DialogTitle>Edit Account</DialogTitle>
				</DialogHeader>

				<form id="account-form" className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<TextField
						id="name"
						label="Name"
						value={name}
						errors={getApiFieldErrors("name")}
						onChange={value => {
							setName(value)
							clearApiError("name")
						}}
					/>
					<AmountField
						id="opening_balance"
						label="Opening balance"
						description="What it held before its first Statement."
						value={openingBalance}
						errors={getApiFieldErrors("opening_balance")}
						onChange={value => {
							setOpeningBalance(value)
							clearApiError("opening_balance")
						}}
					/>
					<Field orientation="horizontal" className="border-t pt-4">
						<Checkbox
							id="account-closed"
							checked={closed}
							onCheckedChange={value => setClosed(value === true)}
						/>
						<div>
							<FieldLabel htmlFor="account-closed">Close Account</FieldLabel>
							<p className="text-xs text-muted-foreground">
								Its Statements and balance stay.
							</p>
						</div>
					</Field>
				</form>

				<DialogFooter>
					<DialogClose
						render={
							<Button type="button" variant="outline">
								Cancel
							</Button>
						}
					/>
					<Button type="submit" form="account-form" disabled={locked}>
						Save changes
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
