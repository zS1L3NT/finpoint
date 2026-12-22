import { DateTime } from "luxon"
import { useState } from "react"
import MoneyField from "@/components/form/money-field"
import SelectField from "@/components/form/select-field"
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
import {
	CURRENCIES,
	type Currency,
	foreignCurrency,
	formatMoney,
	type Money,
	moneyIn,
	roundCurrency,
	sgdAtRate,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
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
	const [currency, setCurrency] = useState<Currency>(account?.currency ?? "SGD")
	const [entered, setEntered] = useState<Money>()
	const [closed, setClosed] = useState(!!account?.closed_at)
	const { getApiFieldErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? (account?.id ?? "create") : null, () => {
		setName(account?.name ?? "")
		setCurrency(account?.currency ?? "SGD")
		setEntered(undefined)
		setClosed(!!account?.closed_at)
		resetApiErrors()
	})

	const foreign = foreignCurrency({ currency })
	const current: Money = {
		amount: account?.balance ?? 0,
		native_amount: foreign && (account?.native_balance ?? 0),
	}
	const balance = entered ?? current

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				if (account)
					await updateAccount(account.id, {
						name,
						balance: entered?.amount,
						native_balance: entered?.native_amount,
						closed,
					})
				else
					await createManualAccount({
						name,
						currency,
						balance: balance.amount,
						native_balance: balance.native_amount,
					})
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
					{account ? null : (
						<SelectField
							id="currency"
							label="Currency"
							value={currency}
							errors={getApiFieldErrors("currency")}
							items={CURRENCIES.map(({ code, name }) => ({
								value: code,
								label: `${code} · ${name}`,
							}))}
							onChange={value => {
								const next = value as Currency
								setCurrency(next)
								setEntered(
									moneyIn(
										balance.native_amount ?? balance.amount,
										foreignCurrency({ currency: next }),
										() => undefined,
									),
								)
								clearApiError("currency")
								clearApiError("balance")
								clearApiError("native_balance")
							}}
						/>
					)}
					<div className="grid gap-2">
						<MoneyField
							key={currency}
							id="balance"
							label={account ? "Current balance" : "Opening balance"}
							description={
								!account || account.origin === "manual"
									? undefined
									: account.last_activity
										? `At your bank after its latest Statement here, ${DateTime.fromSQL(account.last_activity).toFormat("d MMM yyyy")}${account.pending_count ? ", counting Pending ones" : ""}.`
										: "At your bank, before any Statement is imported."
							}
							value={balance}
							currency={foreign}
							errors={getApiFieldErrors("balance")}
							nativeErrors={getApiFieldErrors("native_balance")}
							convert={native => sgdAtRate(native, current)}
							onChange={value => {
								setEntered(value)
								clearApiError("balance")
								clearApiError("native_balance")
							}}
						/>
						{account ? (
							<p className="flex justify-between gap-3 text-xs text-muted-foreground">
								Opening balance
								<span className="tabular-nums">
									{formatMoney(
										{
											amount: round2(
												account.opening_balance +
													balance.amount -
													current.amount,
											),
											native_amount:
												foreign &&
												roundCurrency(
													(account.native_opening_balance ?? 0) +
														(balance.native_amount ?? 0) -
														(current.native_amount ?? 0),
													foreign,
												),
										},
										account,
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
