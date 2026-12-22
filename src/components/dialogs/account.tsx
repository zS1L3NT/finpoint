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
import { type AccountActivity, createManualAccount, updateAccount } from "@/logic/accounts"
import type { Account } from "@/types"

export default function AccountDialog({
	account,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	account?: Account & AccountActivity
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [name, setName] = useState(account?.name ?? "")
	const [balance, setBalance] = useState<number>()
	const [closed, setClosed] = useState(!!account?.closed_at)
	const { getApiFieldErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? (account?.id ?? "create") : null, () => {
		setName(account?.name ?? "")
		setBalance(undefined)
		setClosed(!!account?.closed_at)
		resetApiErrors()
	})

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				if (account) await updateAccount(account.id, { name, balance, closed })
				else await createManualAccount({ name, balance: balance ?? 0 })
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
					<DialogTitle>{account ? "Edit Account" : "Create Manual Account"}</DialogTitle>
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
							label={account ? "Current balance" : "Opening balance"}
							description={
								!account
									? "Enter the amount in SGD before the first Statement."
									: account.origin === "manual"
										? "Changing this balance adjusts the opening balance."
										: account.last_activity
											? `At your bank after its latest Statement here, ${DateTime.fromSQL(account.last_activity).toFormat("d MMM yyyy")}${account.pending_count ? ", counting Pending ones" : ""}.`
											: "At your bank, before any Statement is imported."
							}
							value={balance ?? account?.balance ?? 0}
							errors={getApiFieldErrors("balance")}
							onChange={value => {
								setBalance(value)
								clearApiError("balance")
							}}
						/>
						{account ? (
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
						) : null}
					</div>
					{account ? (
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
					) : null}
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
						{account ? "Save changes" : "Create Manual Account"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
