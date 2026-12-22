import { DateTime } from "luxon"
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
import { formatCurrency, round2 } from "@/lib/utils"
import { type AccountActivity, updateAccount } from "@/logic/accounts"
import type { Account } from "@/types"

export default function AccountDialog({
	account,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	account: Account & AccountActivity
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [name, setName] = useState(account.name)
	const [balance, setBalance] = useState<number>()
	const [closed, setClosed] = useState(!!account.closed_at)
	const { getApiFieldErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? account.id : null, () => {
		setName(account.name)
		setBalance(undefined)
		setClosed(!!account.closed_at)
		resetApiErrors()
	})

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				await updateAccount(account.id, { name, balance, closed })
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
					<div className="grid gap-2">
						<AmountField
							id="balance"
							label="Current balance"
							description={
								account.last_activity
									? `At your bank after its latest Statement here, ${DateTime.fromSQL(account.last_activity).toFormat("d MMM yyyy")}${account.pending_count ? ", counting Pending ones" : ""}.`
									: "At your bank, before any Statement is imported."
							}
							value={balance ?? account.balance}
							errors={getApiFieldErrors("balance")}
							onChange={value => {
								setBalance(value)
								clearApiError("balance")
							}}
						/>
						<p className="flex justify-between gap-3 text-xs text-muted-foreground">
							Opening balance
							<span className="tabular-nums">
								{formatCurrency(
									round2(
										account.opening_balance +
											(balance ?? account.balance) -
											account.balance,
									),
								)}
							</span>
						</p>
					</div>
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
